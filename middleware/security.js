const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const { logSecurityEvent } = require('../services/auditLogger');

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SINGLE_EMAIL_REGEX = /^[^\s@,;\r\n<>()]+@[^\s@,;\r\n<>()]+\.[^\s@,;\r\n<>()]{2,}$/;
const SAFE_DATA_IMAGE_REGEX = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i;
const SENSITIVE_READ_PATTERN = /^\/api\/(orders|auth\/users|auth\/me)/i;

function escapeRegex(value) {
  return String(value ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isValidSingleEmail(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 160) return false;
  return SINGLE_EMAIL_REGEX.test(trimmed);
}

function isSafeImageSource(src) {
  if (typeof src !== 'string') return false;
  const trimmed = src.trim();
  if (!trimmed || /[\r\n"'<>]/.test(trimmed)) return false;

  if (SAFE_DATA_IMAGE_REGEX.test(trimmed)) return true;

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function sanitizeObject(value, removedKeys, prefix = '') {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item, idx) => sanitizeObject(item, removedKeys, `${prefix}[${idx}]`));
  }

  const clean = {};
  for (const [key, val] of Object.entries(value)) {
    const fullPath = prefix ? `${prefix}.${key}` : key;
    if (DANGEROUS_KEYS.has(key) || key.startsWith('$') || key.includes('.')) {
      removedKeys.push(fullPath);
      continue;
    }
    clean[key] = sanitizeObject(val, removedKeys, fullPath);
  }
  return clean;
}

function sanitizeInput(req, res, next) {
  const removedKeys = [];

  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeObject(req.body, removedKeys, 'body');
  }
  if (req.query && typeof req.query === 'object') {
    req.query = sanitizeObject(req.query, removedKeys, 'query');
  }
  if (req.params && typeof req.params === 'object') {
    req.params = sanitizeObject(req.params, removedKeys, 'params');
  }

  if (removedKeys.length > 0) {
    logSecurityEvent({
      event: 'INPUT_SANITIZED_SUSPICIOUS_KEYS',
      severity: 'WARN',
      category: 'SECURITY',
      outcome: 'BLOCKED',
      req,
      detail: { removedKeys: removedKeys.slice(0, 20) },
    });
  }

  return next();
}

function attachRequestContext(req, res, next) {
  req.requestId = `req_${crypto.randomBytes(4).toString('hex')}`;
  res.setHeader('X-Request-Id', req.requestId);
  const startedAt = Date.now();

  res.on('finish', () => {
    const cleanPath = (req.originalUrl || req.url || '').split('?')[0];
    if (!cleanPath.toLowerCase().startsWith('/api/')) return;

    const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
    const isError = res.statusCode >= 400;
    const isSensitiveRead = SENSITIVE_READ_PATTERN.test(cleanPath);

    if (!isMutation && !isError && !isSensitiveRead) return;

    const severity = res.statusCode >= 500 ? 'CRITICAL' : res.statusCode >= 400 ? 'WARN' : 'INFO';
    const outcome = res.statusCode >= 500 ? 'FAILED' : res.statusCode >= 400 ? 'BLOCKED' : 'SUCCESS';

    logSecurityEvent({
      event: 'HTTP_ACTIVITY',
      severity,
      category: 'HTTP',
      outcome,
      req,
      detail: {
        statusCode: res.statusCode,
        durationMs: Date.now() - startedAt,
        queryKeys: Object.keys(req.query || {}),
      },
    });
  });

  return next();
}

function createRateLimiter({ windowMs, max, name, message }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      logSecurityEvent({
        event: 'RATE_LIMIT_TRIGGERED',
        severity: 'WARN',
        category: 'SECURITY',
        outcome: 'BLOCKED',
        req,
        detail: { limiter: name, max, windowMs },
      });
      res.status(429).json({
        success: false,
        message: message || 'Bạn gửi quá nhiều yêu cầu. Vui lòng thử lại sau ít phút.',
      });
    },
  });
}

const apiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: Number(process.env.RATE_LIMIT_API_MAX) || 150,
  name: 'api_global',
  message: 'Hệ thống nhận quá nhiều yêu cầu từ IP của bạn. Vui lòng thử lại sau 1 phút.',
});

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_AUTH_MAX) || 10,
  name: 'auth_sensitive',
  message: 'Quá nhiều lần thử đăng nhập/đăng ký. Vui lòng thử lại sau 15 phút.',
});

const orderLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_ORDER_MAX) || 15,
  name: 'order_create',
  message: 'Bạn thao tác đặt phòng quá nhanh. Vui lòng thử lại sau ít phút.',
});

const voucherValidateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_VOUCHER_MAX) || 30,
  name: 'voucher_validate',
  message: 'Bạn kiểm tra mã giảm giá quá nhiều lần. Vui lòng thử lại sau ít phút.',
});

function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    return res.status(400).json({ success: false, message: 'Dữ liệu JSON gửi lên không hợp lệ.' });
  }
  if (err?.name === 'ValidationError' || err?.name === 'CastError') {
    return res.status(400).json({ success: false, message: 'Dữ liệu đầu vào không hợp lệ.' });
  }
  if (err?.code === 11000) {
    return res.status(409).json({ success: false, message: 'Dữ liệu đã tồn tại trong hệ thống.' });
  }

  logSecurityEvent({
    event: 'SERVER_ERROR',
    severity: 'CRITICAL',
    category: 'SYSTEM',
    outcome: 'FAILED',
    req,
    detail: { name: err?.name || 'Error', message: err?.message || 'Unknown error' },
  });

  const isProd = process.env.NODE_ENV === 'production';
  return res.status(err?.status || 500).json({
    success: false,
    message: isProd ? 'Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.' : (err?.message || 'Lỗi máy chủ.'),
  });
}

module.exports = {
  escapeRegex,
  isValidSingleEmail,
  isSafeImageSource,
  sanitizeObject,
  sanitizeInput,
  attachRequestContext,
  apiLimiter,
  authLimiter,
  orderLimiter,
  voucherValidateLimiter,
  errorHandler,
};
