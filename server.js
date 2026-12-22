require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const path = require('path');
const fs = require('fs');
const morgan = require('morgan');
const { connectDB, getDBStatus } = require('./config/db');
const { getJwtSecret, requireAuth, requireRole } = require('./middleware/auth');
const { attachRequestContext, sanitizeInput, apiLimiter, errorHandler } = require('./middleware/security');
const { logSecurityEvent, queryAuditLogs, readRawAuditLog } = require('./services/auditLogger');
const { expireStalePendingOrders } = require('./services/orderExpiry');
const { configRouter, adminConfigRouter } = require('./routes/configRoutes');
const { voucherRouter, adminVoucherRouter } = require('./routes/voucherRoutes');

// Khởi tạo Express app
const app = express();
const PORT = process.env.PORT || 3000;

app.disable('x-powered-by');

// Cấu hình CORS theo danh sách nguồn cho phép
const defaultOrigins = [
  'http://localhost:5173',
  'http://localhost:3000',
  `http://localhost:${PORT}`,
  'http://127.0.0.1:5173',
  'http://127.0.0.1:3000',
  `http://127.0.0.1:${PORT}`,
];
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean);
const originWhitelist = allowedOrigins.length ? allowedOrigins : defaultOrigins;

// Security HTTP headers
app.use(helmet({
  contentSecurityPolicy: false, // Tương thích ảnh Unsplash, VietQR & Vite inline scripts
  crossOriginResourcePolicy: false,
}));

app.use(cors({
  origin(origin, callback) {
    if (!origin || originWhitelist.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error('Origin không được phép truy cập API.'));
  },
}));

app.use(express.json({ limit: '20mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(morgan('dev'));

// Không cache phản hồi API (chống Web Cache Deception)
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

// Gắn Request ID, ghi Activity Log tự động, lọc NoSQL/Prototype Pollution & Rate Limit (chỉ trong /api)
app.use(attachRequestContext);
app.use('/api', sanitizeInput);
app.use('/api', apiLimiter);

// API Routes (Tự động chạy trên MongoDB Atlas hoặc File Database)
app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/stays', require('./routes/stayRoutes'));
app.use('/api/orders', require('./routes/orderRoutes'));
app.use('/api/categories', require('./routes/categoryRoutes'));
app.use('/api/reviews', require('./routes/reviewRoutes'));
app.use('/api/host-applications', require('./routes/hostAppRoutes'));
app.use('/api/config', configRouter);
app.use('/api/admin/config', adminConfigRouter);
app.use('/api/vouchers', voucherRouter);
app.use('/api/admin/vouchers', adminVoucherRouter);

// Nhật ký bảo mật & hoạt động (Chỉ Quản trị viên)
app.get('/api/admin/audit-logs', requireAuth, requireRole('admin'), (req, res) => {
  const { severity, category, event, actor, outcome, q, limit } = req.query;
  const result = queryAuditLogs({ severity, category, event, actor, outcome, q, limit });

  logSecurityEvent({
    event: 'ADMIN_VIEW_AUDIT_LOGS',
    severity: 'INFO',
    category: 'ADMIN',
    outcome: 'SUCCESS',
    req,
    detail: { severity: severity || 'ALL', returned: result.logs.length },
  });

  res.json({ success: true, total: result.total, logs: result.logs });
});

app.get('/api/admin/audit-logs/export', requireAuth, requireRole('admin'), (req, res) => {
  logSecurityEvent({
    event: 'ADMIN_EXPORT_AUDIT_LOGS',
    severity: 'INFO',
    category: 'ADMIN',
    outcome: 'SUCCESS',
    req,
  });

  const raw = readRawAuditLog();
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="di-tron-security-audit.jsonl"');
  res.send(raw);
});

// Trạng thái hệ thống & kết nối DB
app.get('/api/status', (req, res) => {
  const isMongo = getDBStatus();
  res.json({
    status: 'online',
    appName: 'Đi Trốn Homestay Marketplace',
    databaseMode: isMongo ? 'MongoDB Atlas' : 'File Database (JSON)',
    mongoDBConnected: isMongo,
    timestamp: new Date().toISOString(),
  });
});

// Production frontend build. During development Vite serves React separately.
const clientBuild = path.join(__dirname, 'dist');
if (fs.existsSync(clientBuild)) {
  app.use(express.static(clientBuild));
  app.get('*', (req, res, next) => {
    if (req.path.toLowerCase().startsWith('/api/')) return next();
    res.sendFile(path.join(clientBuild, 'index.html'));
  });
}

// Xử lý lỗi tập trung
app.use(errorHandler);

async function startServer() {
  // Kiểm tra JWT_SECRET hợp lệ trước khi nhận request
  getJwtSecret();

  const connected = await connectDB();
  if (!connected) {
    console.log('💡 HỆ THỐNG ĐANG SỬ DỤNG CHẾ ĐỘ: File Database (JSON)');
    console.log('📁 Dữ liệu được lưu tự động trong thư mục: data/');
    console.log('🚀 Bạn có thể chạy ngay toàn bộ website mà không cần cài đặt MongoDB!\n');
  }

  const server = app.listen(PORT, () => {
    logSecurityEvent({
      event: 'SYSTEM_STARTED',
      severity: 'INFO',
      category: 'SYSTEM',
      outcome: 'SUCCESS',
      detail: {
        port: Number(PORT),
        databaseMode: connected ? 'MongoDB Atlas' : 'File Database (JSON)',
        nodeEnv: process.env.NODE_ENV || 'development',
      },
    });
    console.log(`\n====================================================`);
    console.log(`🚀 Đi Trốn - Homestay Marketplace Server đang chạy!`);
    console.log(`📍 Địa chỉ website: http://localhost:${PORT}`);
    console.log(`📡 API Endpoints:   http://localhost:${PORT}/api/stays`);
    console.log(`📊 Kiểm tra DB:     http://localhost:${PORT}/api/status`);
    console.log(`====================================================\n`);
  });

  const expiryTimer = setInterval(() => {
    expireStalePendingOrders().catch((err) => {
      console.error('[OrderExpiry] Lỗi dọn đơn quá hạn:', err.message);
    });
  }, 60 * 1000);
  expiryTimer.unref();

  return server;
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('❌ Khởi động server thất bại:', err.message);
    process.exit(1);
  });
}

module.exports = { app, startServer };
