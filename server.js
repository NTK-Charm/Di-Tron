require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const morgan = require('morgan');
const { connectDB, getDBStatus } = require('./config/db');

// Khởi tạo Express app
const app = express();
const PORT = process.env.PORT || 3000;

// Kết nối MongoDB Atlas (nếu có cấu hình .env)
connectDB().then((connected) => {
  if (!connected) {
    console.log('💡 HỆ THỐNG ĐANG SỬ DỤNG CHẾ ĐỘ: File Database (JSON)');
    console.log('📁 Dữ liệu được lưu tự động trong thư mục: TMDT/data/');
    console.log('🚀 Bạn có thể chạy ngay toàn bộ website mà không cần cài đặt MongoDB!\n');
  }
});

// Middlewares
app.use(cors());
app.use(express.json({ limit: '20mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(morgan('dev'));

// API Routes (Tự động chạy trên MongoDB Atlas hoặc File Database)
app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/stays', require('./routes/stayRoutes'));
app.use('/api/orders', require('./routes/orderRoutes'));
app.use('/api/categories', require('./routes/categoryRoutes'));
app.use('/api/reviews', require('./routes/reviewRoutes'));

// Trạng thái hệ thống & kết nối DB
app.get('/api/status', (req, res) => {
  const isMongo = getDBStatus();
  res.json({
    status: 'online',
    appName: 'Đi Trốn Homestay Marketplace',
    databaseMode: isMongo ? 'MongoDB Atlas' : 'File Database (JSON)',
    mongoDBConnected: isMongo,
    dataPath: isMongo ? 'Cloud Atlas' : 'TMDT/data/',
    timestamp: new Date().toISOString(),
  });
});

// Production frontend build. During development Vite serves React separately.
const clientBuild = path.join(__dirname, 'dist');
if (fs.existsSync(clientBuild)) {
  app.use(express.static(clientBuild));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(clientBuild, 'index.html'));
  });
}

// Khởi động Server
app.listen(PORT, () => {
  console.log(`\n====================================================`);
  console.log(`🚀 Đi Trốn - Homestay Marketplace Server đang chạy!`);
  console.log(`📍 Địa chỉ website: http://localhost:${PORT}`);
  console.log(`📡 API Endpoints:   http://localhost:${PORT}/api/stays`);
  console.log(`📊 Kiểm tra DB:     http://localhost:${PORT}/api/status`);
  console.log(`====================================================\n`);
});
