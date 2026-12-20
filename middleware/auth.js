const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { logSecurityEvent } = require('../services/auditLogger');

const DEV_FALLBACK_SECRET = 'ditron_dev_only_jwt_secret_change_me';
let warnedDefaultSecret = false;

function getJwtSecret() {
  const secret = (process.env.JWT_SECRET || '').trim();
  const isProd = process.env.NODE_ENV === 'production';

  if (isProd && (!secret || secret.length < 16 || secret === 'ditron_super_secret_jwt_key_2025' || secret === DEV_FALLBACK_SECRET)) {
    throw new Error('JWT_SECRET chưa được cấu hình an toàn cho môi trường production (>= 16 ký tự).');
  }

  if (!secret) {
    if (!warnedDefaultSecret) {
      console.warn('⚠️  [Security] JWT_SECRET chưa được cấu hình trong .env; đang dùng khóa tạm chỉ dành cho phát triển local.');
      warnedDefaultSecret = true;
    }
    return DEV_FALLBACK_SECRET;
  }

  return secret;
}

function publicUser(user) {
  if (!user) return null;
  const data = typeof user.toObject === 'function' ? user.toObject() : { ...user };
  delete data.password;
  delete data.matchPassword;
  delete data.save;
  return {
    ...data,
    isLocked: Boolean(data.isLocked),
    tokenVersion: Number(data.tokenVersion || 0),
  };
}

function signUserToken(user) {
  return jwt.sign(
    {
      id: String(user._id),
      role: user.role,
      tokenVersion: Number(user.tokenVersion || 0),
    },
    getJwtSecret(),
    { expiresIn: '7d' }
  );
}

function extractBearerToken(req) {
  const authHeader = req.headers?.authorization || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token || null;
}

async function resolveUserFromToken(token) {
  const payload = jwt.verify(token, getJwtSecret());
  if (!payload || !payload.id) {
    return { ok: false, status: 401, code: 'TOKEN_INVALID', message: 'Token không hợp lệ.' };
  }

  const user = await User.findById(payload.id);
  if (!user) {
    return { ok: false, status: 401, code: 'USER_NOT_FOUND', message: 'Phiên đăng nhập không còn hợp lệ.' };
  }

  if (user.isLocked) {
    return {
      ok: false,
      status: 403,
      code: 'ACCOUNT_LOCKED',
      user: publicUser(user),
      message: 'Tài khoản của bạn đang bị khóa. Vui lòng liên hệ quản trị viên.',
    };
  }

  const currentVersion = Number(user.tokenVersion || 0);
  const tokenVersion = Number(payload.tokenVersion || 0);
  if (tokenVersion !== currentVersion) {
    return {
      ok: false,
      status: 401,
      code: 'TOKEN_REVOKED',
      user: publicUser(user),
      message: 'Phiên đăng nhập đã bị thu hồi. Vui lòng đăng nhập lại.',
    };
  }

  return { ok: true, user, safeUser: publicUser(user), payload };
}

async function requireAuth(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    logSecurityEvent({
      event: 'AUTH_MISSING_TOKEN',
      severity: 'WARN',
      category: 'AUTH',
      outcome: 'BLOCKED',
      req,
      detail: { reason: 'Thiếu header Authorization Bearer' },
    });
    return res.status(401).json({ success: false, message: 'Vui lòng đăng nhập để thực hiện thao tác này.' });
  }

  try {
    const result = await resolveUserFromToken(token);
    if (!result.ok) {
      logSecurityEvent({
        event: result.code === 'ACCOUNT_LOCKED' ? 'AUTH_LOCKED_ACCOUNT_BLOCKED' : 'AUTH_TOKEN_REVOKED',
        severity: result.code === 'ACCOUNT_LOCKED' ? 'CRITICAL' : 'WARN',
        category: 'AUTH',
        outcome: 'BLOCKED',
        actor: result.user || null,
        req,
        detail: { reason: result.code },
      });
      return res.status(result.status).json({ success: false, message: result.message });
    }

    req.user = result.safeUser;
    req.userDoc = result.user;
    return next();
  } catch (err) {
    logSecurityEvent({
      event: 'AUTH_TOKEN_INVALID',
      severity: 'WARN',
      category: 'AUTH',
      outcome: 'BLOCKED',
      req,
      detail: { reason: err.name || 'JsonWebTokenError' },
    });
    return res.status(401).json({ success: false, message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' });
  }
}

async function optionalAuth(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) return next();

  try {
    const result = await resolveUserFromToken(token);
    if (result.ok) {
      req.user = result.safeUser;
      req.userDoc = result.user;
    }
  } catch {
    // Route công khai vẫn tiếp tục chạy với quyền ẩn danh nếu token hết hạn/không hợp lệ
  }
  return next();
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ success: false, message: 'Vui lòng đăng nhập để tiếp tục.' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      logSecurityEvent({
        event: 'AUTH_FORBIDDEN',
        severity: 'WARN',
        category: 'AUTH',
        outcome: 'BLOCKED',
        req,
        detail: {
          requiredRoles: allowedRoles,
          actualRole: req.user.role,
        },
      });
      return res.status(403).json({ success: false, message: 'Bạn không có quyền thực hiện thao tác này.' });
    }
    return next();
  };
}

module.exports = {
  getJwtSecret,
  publicUser,
  signUserToken,
  requireAuth,
  optionalAuth,
  requireRole,
};
