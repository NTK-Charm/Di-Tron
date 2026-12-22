const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const User = require('../models/User');
const { publicUser, signUserToken, requireAuth, requireRole } = require('../middleware/auth');
const { authLimiter, isValidSingleEmail } = require('../middleware/security');
const { logSecurityEvent } = require('../services/auditLogger');

const COMMON_WEAK_PASSWORDS = new Set([
  '12345678', '123456789', '1234567890', 'password', 'password123',
  'qwertyui', 'qwerty123', 'admin123', 'admin1234', 'letmein1',
  '00000000', '11111111', 'ditron123', 'abc12345',
]);

function validateNewPassword(password, normalizedEmail) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return 'Mật khẩu phải từ 8 đến 128 ký tự.';
  }
  const emailLocalPart = String(normalizedEmail || '').split('@')[0] || '';
  const lowerPassword = password.toLowerCase();
  if (COMMON_WEAK_PASSWORDS.has(lowerPassword) || (emailLocalPart.length >= 4 && lowerPassword === emailLocalPart)) {
    return 'Mật khẩu quá phổ biến hoặc trùng với email. Vui lòng chọn mật khẩu mạnh hơn.';
  }
  return null;
}

// POST /api/auth/register - Đăng ký tài khoản mới
router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const { name, email, password, phone, role, consentAccepted } = req.body;

    if (typeof name !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ success: false, message: 'Vui lòng điền đầy đủ họ tên, email và mật khẩu.' });
    }
    if (consentAccepted !== true) {
      return res.status(400).json({ success: false, message: 'Bạn cần đồng ý với Điều khoản và Chính sách bảo vệ dữ liệu cá nhân để đăng ký.' });
    }

    const cleanName = name.trim();
    const normalizedEmail = email.trim().toLowerCase();

    if (cleanName.length < 2 || cleanName.length > 80) {
      return res.status(400).json({ success: false, message: 'Họ tên phải từ 2 đến 80 ký tự.' });
    }
    if (!isValidSingleEmail(normalizedEmail)) {
      return res.status(400).json({ success: false, message: 'Email không hợp lệ.' });
    }
    // Tối thiểu 8 ký tự kèm chặn mật khẩu phổ biến (NIST SP 800-63B-4 khuyến nghị >= 15 nếu không bật MFA)
    const passwordError = validateNewPassword(password, normalizedEmail);
    if (passwordError) {
      return res.status(400).json({ success: false, message: passwordError });
    }

    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      logSecurityEvent({
        event: 'AUTH_REGISTER_DUPLICATE',
        severity: 'INFO',
        category: 'AUTH',
        outcome: 'BLOCKED',
        req,
        detail: { email: normalizedEmail },
      });
      return res.status(400).json({ success: false, message: 'Email này đã được đăng ký tài khoản.' });
    }

    // Mọi đăng ký mới mặc định là guest — chặn tự đăng ký admin/owner (chỉ Quản trị viên cấp quyền owner)
    const requestedRole = String(role || 'guest').trim().toLowerCase();
    const assignedRole = 'guest';
    if (requestedRole === 'admin' || requestedRole === 'owner') {
      logSecurityEvent({
        event: 'AUTH_REGISTER_ROLE_DOWNGRADED',
        severity: 'WARN',
        category: 'AUTH',
        outcome: 'BLOCKED',
        req,
        detail: { email: normalizedEmail, requestedRole, assignedRole },
      });
    }

    const user = await User.create({
      name: cleanName,
      email: normalizedEmail,
      password,
      phone: typeof phone === 'string' ? phone.trim().slice(0, 20) : '',
      role: assignedRole,
      isLocked: false,
      tokenVersion: 0,
      consentAt: new Date(),
      consentVersion: User.CONSENT_VERSION,
    });

    const safeUser = publicUser(user);
    const token = signUserToken(user);

    logSecurityEvent({
      event: 'AUTH_REGISTER_SUCCESS',
      severity: 'INFO',
      category: 'AUTH',
      outcome: 'SUCCESS',
      actor: safeUser,
      req,
      target: { type: 'user', id: String(safeUser._id), email: safeUser.email },
      detail: { role: safeUser.role },
    });

    res.status(201).json({
      success: true,
      user: safeUser,
      token,
      message: 'Đăng ký tài khoản thành công!',
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/auth/login - Đăng nhập
router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const { email, password } = req.body;

    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      return res.status(400).json({ success: false, message: 'Vui lòng cung cấp email và mật khẩu.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail });

    if (user?.anonymized) {
      return res.status(401).json({ success: false, message: 'Email hoặc mật khẩu không chính xác.' });
    }

    if (!user) {
      logSecurityEvent({
        event: 'AUTH_LOGIN_FAILED',
        severity: 'WARN',
        category: 'AUTH',
        outcome: 'BLOCKED',
        req,
        detail: { email: normalizedEmail, reason: 'INVALID_CREDENTIALS' },
      });
      return res.status(401).json({ success: false, message: 'Email hoặc mật khẩu không chính xác.' });
    }

    const isMatch = await user.matchPassword(password);
    if (!isMatch) {
      logSecurityEvent({
        event: 'AUTH_LOGIN_FAILED',
        severity: 'WARN',
        category: 'AUTH',
        outcome: 'BLOCKED',
        req,
        detail: { email: normalizedEmail, reason: 'INVALID_CREDENTIALS' },
      });
      return res.status(401).json({ success: false, message: 'Email hoặc mật khẩu không chính xác.' });
    }

    const safeUser = publicUser(user);
    if (safeUser.isLocked) {
      logSecurityEvent({
        event: 'AUTH_LOCKED_LOGIN_BLOCKED',
        severity: 'CRITICAL',
        category: 'AUTH',
        outcome: 'BLOCKED',
        actor: safeUser,
        req,
        target: { type: 'user', id: String(safeUser._id), email: safeUser.email },
      });
      return res.status(403).json({
        success: false,
        message: 'Tài khoản của bạn đang bị khóa. Vui lòng liên hệ quản trị viên.',
      });
    }

    const token = signUserToken(user);

    logSecurityEvent({
      event: 'AUTH_LOGIN_SUCCESS',
      severity: 'INFO',
      category: 'AUTH',
      outcome: 'SUCCESS',
      actor: safeUser,
      req,
      target: { type: 'user', id: String(safeUser._id), email: safeUser.email },
    });

    res.json({
      success: true,
      user: safeUser,
      token,
      message: 'Đăng nhập thành công!',
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/auth/me - Lấy thông tin người dùng hiện tại từ JWT
router.get('/me', requireAuth, async (req, res) => {
  res.json({ success: true, user: req.user });
});

// PUT /api/auth/profile - Cập nhật hồ sơ của chính người dùng đã đăng nhập
router.put('/profile', requireAuth, async (req, res, next) => {
  try {
    const { email, name, phone } = req.body;

    if (typeof email === 'string' && email.trim() && email.trim().toLowerCase() !== req.user.email) {
      logSecurityEvent({
        event: 'AUTH_PROFILE_IDOR_IGNORED',
        severity: 'WARN',
        category: 'SECURITY',
        outcome: 'BLOCKED',
        req,
        detail: { attemptedEmail: email.trim().toLowerCase() },
      });
    }

    const changedFields = [];
    if (typeof name === 'string' && name.trim()) {
      const cleanName = name.trim();
      if (cleanName.length < 2 || cleanName.length > 80) {
        return res.status(400).json({ success: false, message: 'Họ tên phải từ 2 đến 80 ký tự.' });
      }
      req.userDoc.name = cleanName;
      changedFields.push('name');
    }
    if (phone !== undefined) {
      if (typeof phone !== 'string' || phone.trim().length > 20) {
        return res.status(400).json({ success: false, message: 'Số điện thoại không hợp lệ.' });
      }
      req.userDoc.phone = phone.trim();
      changedFields.push('phone');
    }

    await req.userDoc.save();
    const updatedUser = publicUser(req.userDoc);

    logSecurityEvent({
      event: 'AUTH_PROFILE_UPDATED',
      severity: 'INFO',
      category: 'AUTH',
      outcome: 'SUCCESS',
      actor: updatedUser,
      req,
      target: { type: 'user', id: String(updatedUser._id), email: updatedUser.email },
      detail: { changedFields },
    });

    res.json({ success: true, user: updatedUser, message: 'Cập nhật hồ sơ thành công!' });
  } catch (error) {
    next(error);
  }
});

// POST /api/auth/logout-all - Thu hồi toàn bộ token đang hoạt động của chính người dùng
router.post('/logout-all', requireAuth, async (req, res, next) => {
  try {
    req.userDoc.tokenVersion = Number(req.userDoc.tokenVersion || 0) + 1;
    await req.userDoc.save();

    logSecurityEvent({
      event: 'AUTH_LOGOUT_ALL',
      severity: 'WARN',
      category: 'AUTH',
      outcome: 'SUCCESS',
      req,
      target: { type: 'user', id: String(req.user._id), email: req.user.email },
      detail: { newTokenVersion: req.userDoc.tokenVersion },
    });

    res.json({
      success: true,
      message: 'Đã đăng xuất khỏi mọi thiết bị. Vui lòng đăng nhập lại.',
    });
  } catch (error) {
    next(error);
  }
});

// PUT /api/auth/password - Đổi mật khẩu và thu hồi các phiên đăng nhập cũ
router.put('/password', requireAuth, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (typeof currentPassword !== 'string' || !currentPassword
      || typeof newPassword !== 'string' || !newPassword) {
      return res.status(400).json({ success: false, message: 'Vui lòng cung cấp mật khẩu hiện tại và mật khẩu mới.' });
    }

    if (!await req.userDoc.matchPassword(currentPassword)) {
      return res.status(401).json({ success: false, message: 'Mật khẩu hiện tại không chính xác.' });
    }
    if (await req.userDoc.matchPassword(newPassword)) {
      return res.status(400).json({ success: false, message: 'Mật khẩu mới không được trùng với mật khẩu hiện tại.' });
    }

    const passwordError = validateNewPassword(newPassword, req.userDoc.email);
    if (passwordError) {
      return res.status(400).json({ success: false, message: passwordError });
    }

    req.userDoc.tokenVersion = Number(req.userDoc.tokenVersion || 0) + 1;
    await User.setPassword(req.userDoc, newPassword);

    logSecurityEvent({
      event: 'USER_PASSWORD_CHANGED',
      severity: 'INFO',
      category: 'AUTH',
      outcome: 'SUCCESS',
      actor: { _id: String(req.user._id), role: req.user.role },
      req,
      target: { type: 'user', id: String(req.user._id) },
      detail: { newTokenVersion: req.userDoc.tokenVersion },
    });

    res.json({ success: true, message: 'Đổi mật khẩu thành công. Vui lòng đăng nhập lại trên các thiết bị khác.' });
  } catch (error) {
    next(error);
  }
});

// POST /api/auth/account/delete - Ẩn danh tài khoản nhưng giữ nguyên lịch sử đơn hàng
router.post('/account/delete', requireAuth, async (req, res, next) => {
  try {
    const { currentPassword } = req.body;
    if (typeof currentPassword !== 'string' || !currentPassword) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập mật khẩu hiện tại để xác nhận ẩn danh tài khoản.' });
    }
    if (!await req.userDoc.matchPassword(currentPassword)) {
      return res.status(401).json({ success: false, message: 'Mật khẩu hiện tại không chính xác.' });
    }

    if (req.user.role === 'admin') {
      const administrators = await User.find({ role: 'admin' });
      const activeAdministrators = administrators.filter((administrator) => !administrator.anonymized && !administrator.isLocked);
      if (activeAdministrators.length <= 1) {
        return res.status(409).json({ success: false, message: 'Không thể ẩn danh tài khoản quản trị viên cuối cùng. Hãy cấp quyền quản trị cho người khác trước.' });
      }
    }

    const deletedAt = new Date();
    const userId = String(req.user._id);
    req.userDoc.name = 'Người dùng đã xóa';
    req.userDoc.email = `deleted_${userId}@anonymized.local`;
    req.userDoc.phone = '';
    req.userDoc.anonymized = true;
    req.userDoc.deletedAt = deletedAt;
    req.userDoc.tokenVersion = Number(req.userDoc.tokenVersion || 0) + 1;
    if (Object.prototype.hasOwnProperty.call(req.userDoc, 'avatar')) {
      delete req.userDoc.avatar;
    }
    await User.setPassword(req.userDoc, crypto.randomBytes(48).toString('hex'));
    req.user = { _id: userId, role: req.user.role };

    logSecurityEvent({
      event: 'USER_ACCOUNT_ANONYMIZED',
      severity: 'WARN',
      category: 'AUTH',
      outcome: 'SUCCESS',
      actor: { _id: userId, role: req.user.role },
      req,
      target: { type: 'user', id: userId },
      detail: { newTokenVersion: req.userDoc.tokenVersion },
    });

    res.json({ success: true, message: 'Tài khoản đã được ẩn danh. Các đơn đặt phòng được giữ nguyên.' });
  } catch (error) {
    next(error);
  }
});

// POST /api/auth/users - Tạo tài khoản guest hoặc owner (Chỉ Quản trị viên, NIST AC-2)
router.post('/users', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const { name, email, password, phone, role } = req.body;

    if (typeof name !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ success: false, message: 'Vui lòng điền đầy đủ họ tên, email và mật khẩu tạm.' });
    }

    const cleanName = name.trim();
    const normalizedEmail = email.trim().toLowerCase();
    const requestedRole = String(role || 'guest').trim().toLowerCase();

    if (cleanName.length < 2 || cleanName.length > 80) {
      return res.status(400).json({ success: false, message: 'Họ tên phải từ 2 đến 80 ký tự.' });
    }
    if (!isValidSingleEmail(normalizedEmail)) {
      return res.status(400).json({ success: false, message: 'Email không hợp lệ.' });
    }
    if (!['guest', 'owner'].includes(requestedRole)) {
      return res.status(400).json({ success: false, message: 'Quản trị viên chỉ được tạo tài khoản guest hoặc owner qua giao diện này.' });
    }
    const passwordError = validateNewPassword(password, normalizedEmail);
    if (passwordError) {
      return res.status(400).json({ success: false, message: passwordError });
    }

    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      return res.status(409).json({ success: false, message: 'Email này đã được đăng ký tài khoản.' });
    }

    const user = await User.create({
      name: cleanName,
      email: normalizedEmail,
      password,
      phone: typeof phone === 'string' ? phone.trim().slice(0, 20) : '',
      role: requestedRole,
      isLocked: false,
      tokenVersion: 0,
    });

    const safeUser = publicUser(user);

    logSecurityEvent({
      event: 'ADMIN_USER_CREATED',
      severity: 'WARN',
      category: 'ADMIN',
      outcome: 'SUCCESS',
      req,
      target: { type: 'user', id: String(safeUser._id), email: safeUser.email },
      detail: { role: safeUser.role },
    });

    res.status(201).json({
      success: true,
      user: safeUser,
      message: `Đã tạo tài khoản ${safeUser.email} (${safeUser.role}).`,
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/auth/users - Danh sách người dùng (Chỉ Quản trị viên)
router.get('/users', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const rawUsers = await User.find().select('-password').sort({ createdAt: -1 });
    const users = rawUsers.map(publicUser);

    logSecurityEvent({
      event: 'ADMIN_VIEW_USERS',
      severity: 'INFO',
      category: 'ADMIN',
      outcome: 'SUCCESS',
      req,
      detail: { count: users.length },
    });

    res.json({ success: true, users });
  } catch (error) {
    next(error);
  }
});

// PUT /api/auth/users/:id/role - Cấp hoặc thu hồi quyền Chủ nhà (Chỉ Quản trị viên)
router.put('/users/:id/role', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const nextRole = String(req.body.role || '').trim().toLowerCase();
    if (!['guest', 'owner'].includes(nextRole)) {
      return res.status(400).json({ success: false, message: 'Vai trò chỉ có thể chuyển giữa guest và owner.' });
    }

    const targetUser = await User.findById(req.params.id);
    if (!targetUser) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản.' });
    }
    if (targetUser.role === 'admin' || String(targetUser._id) === String(req.user._id)) {
      return res.status(400).json({ success: false, message: 'Không thể thay đổi vai trò của tài khoản quản trị.' });
    }

    const previousRole = targetUser.role;
    targetUser.role = nextRole;
    targetUser.tokenVersion = Number(targetUser.tokenVersion || 0) + 1;
    await targetUser.save();

    const safeTarget = publicUser(targetUser);

    logSecurityEvent({
      event: 'ADMIN_USER_ROLE_UPDATED',
      severity: 'WARN',
      category: 'ADMIN',
      outcome: 'SUCCESS',
      req,
      target: { type: 'user', id: String(safeTarget._id), email: safeTarget.email },
      detail: { fromRole: previousRole, toRole: nextRole, newTokenVersion: safeTarget.tokenVersion },
    });

    res.json({
      success: true,
      user: safeTarget,
      message: nextRole === 'owner'
        ? `Đã cấp quyền Chủ nhà cho ${safeTarget.email}. Người dùng cần đăng nhập lại để cập nhật phiên.`
        : `Đã chuyển ${safeTarget.email} về tài khoản Khách hàng.`,
    });
  } catch (error) {
    next(error);
  }
});

// PUT /api/auth/users/:id/lock - Khóa hoặc mở khóa tài khoản & thu hồi phiên ngay lập tức (Chỉ Quản trị viên)
router.put('/users/:id/lock', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const targetUser = await User.findById(req.params.id);
    if (!targetUser) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản.' });
    }

    if (String(targetUser._id) === String(req.user._id)) {
      return res.status(400).json({ success: false, message: 'Không thể tự khóa tài khoản đang đăng nhập.' });
    }

    const nextLocked = Boolean(req.body.isLocked);
    targetUser.isLocked = nextLocked;
    targetUser.tokenVersion = Number(targetUser.tokenVersion || 0) + 1;
    await targetUser.save();

    const safeTarget = publicUser(targetUser);

    logSecurityEvent({
      event: nextLocked ? 'ADMIN_USER_LOCKED' : 'ADMIN_USER_UNLOCKED',
      severity: 'CRITICAL',
      category: 'ADMIN',
      outcome: 'SUCCESS',
      req,
      target: { type: 'user', id: String(safeTarget._id), email: safeTarget.email },
      detail: {
        isLocked: nextLocked,
        newTokenVersion: safeTarget.tokenVersion,
        reason: typeof req.body.reason === 'string' ? req.body.reason.trim().slice(0, 200) : '',
      },
    });

    res.json({
      success: true,
      user: safeTarget,
      message: nextLocked
        ? `Đã khóa tài khoản ${safeTarget.email} và thu hồi mọi phiên đăng nhập.`
        : `Đã mở khóa tài khoản ${safeTarget.email}.`,
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
