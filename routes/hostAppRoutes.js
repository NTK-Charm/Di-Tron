const express = require('express');
const HostApplication = require('../models/HostApplication');
const User = require('../models/User');
const { requireAuth, requireRole } = require('../middleware/auth');
const { logSecurityEvent } = require('../services/auditLogger');

const router = express.Router();
const APPLICATION_STATUSES = ['pending', 'approved', 'rejected'];

function validApplicationBody(body) {
  const { propertyName, description, contactPhone, area } = body || {};
  if (
    typeof propertyName !== 'string'
    || propertyName.trim().length < 2
    || propertyName.trim().length > 120
    || typeof description !== 'string'
    || description.trim().length < 20
    || description.trim().length > 2000
    || typeof area !== 'string'
    || area.trim().length < 2
    || area.trim().length > 120
  ) {
    return false;
  }

  if (typeof contactPhone !== 'string' || !/^\+?[\d\s().-]{8,20}$/.test(contactPhone.trim())) {
    return false;
  }
  const digits = contactPhone.replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15;
}

function isCastError(error) {
  return error?.name === 'CastError';
}

router.post('/', requireAuth, requireRole('guest'), async (req, res, next) => {
  try {
    if (!validApplicationBody(req.body)) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng nhập tên chỗ nghỉ, mô tả (20–2000 ký tự), số điện thoại và khu vực hợp lệ.',
      });
    }

    const userId = String(req.user._id);
    const pendingApplication = await HostApplication.findOne({ userId, status: 'pending' });
    if (pendingApplication) {
      logSecurityEvent({
        event: 'HOST_APP_SUBMISSION_BLOCKED',
        severity: 'INFO',
        category: 'HOST_APPLICATION',
        outcome: 'BLOCKED',
        req,
        target: { type: 'host_application', id: String(pendingApplication._id), userId },
        detail: { reason: 'PENDING_APPLICATION_EXISTS' },
      });
      return res.status(409).json({ success: false, message: 'Bạn đang có đơn đăng ký Chủ nhà chờ duyệt.' });
    }

    const submittedAt = new Date();
    const application = await HostApplication.create({
      userId,
      propertyName: req.body.propertyName.trim(),
      description: req.body.description.trim(),
      contactPhone: req.body.contactPhone.trim(),
      area: req.body.area.trim(),
      status: 'pending',
      createdAt: submittedAt,
      updatedAt: submittedAt,
    });

    logSecurityEvent({
      event: 'HOST_APP_SUBMITTED',
      severity: 'INFO',
      category: 'HOST_APPLICATION',
      outcome: 'SUCCESS',
      req,
      target: { type: 'host_application', id: String(application._id), userId },
    });

    return res.status(201).json({
      success: true,
      application,
      message: 'Đã gửi đơn đăng ký Chủ nhà. Vui lòng chờ quản trị viên xét duyệt.',
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({ success: false, message: 'Bạn đang có đơn đăng ký Chủ nhà chờ duyệt.' });
    }
    return next(error);
  }
});

router.get('/me', requireAuth, requireRole('guest'), async (req, res, next) => {
  try {
    const applications = await HostApplication.find({ userId: String(req.user._id) }).sort({ createdAt: -1 });
    return res.json({ success: true, applications });
  } catch (error) {
    return next(error);
  }
});

router.get('/', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const { status } = req.query;
    if (status !== undefined && (typeof status !== 'string' || !APPLICATION_STATUSES.includes(status))) {
      return res.status(400).json({ success: false, message: 'Bộ lọc trạng thái đơn không hợp lệ.' });
    }

    const criteria = status ? { status } : {};
    const applications = await HostApplication.find(criteria).sort({ createdAt: -1 });
    return res.json({ success: true, count: applications.length, applications });
  } catch (error) {
    return next(error);
  }
});

async function reviewApplication(req, res, next, decision) {
  try {
    const application = await HostApplication.findById(req.params.id);
    if (!application) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy đơn đăng ký Chủ nhà.' });
    }
    if (application.status !== 'pending') {
      return res.status(409).json({ success: false, message: 'Đơn này đã được xử lý trước đó.' });
    }

    let user = null;
    if (decision.status === 'approved') {
      user = await User.findById(application.userId);
      if (!user) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản gửi đơn.' });
      }
    }

    const reviewedAt = new Date();
    const updatedApplication = await HostApplication.findOneAndUpdate(
      { _id: req.params.id, status: 'pending' },
      {
        status: decision.status,
        reason: decision.reason || '',
        reviewedBy: String(req.user._id),
        reviewedAt,
        updatedAt: reviewedAt,
      },
      { new: true, runValidators: true }
    );

    if (!updatedApplication) {
      return res.status(409).json({ success: false, message: 'Đơn này vừa được xử lý bởi quản trị viên khác.' });
    }

    let safeUser;
    if (user) {
      user.role = 'owner';
      user.tokenVersion = Number(user.tokenVersion || 0) + 1;
      await user.save();
      safeUser = {
        _id: String(user._id),
        email: user.email,
        role: user.role,
        tokenVersion: user.tokenVersion,
      };
    }

    logSecurityEvent({
      event: decision.event,
      severity: decision.status === 'rejected' ? 'WARN' : 'INFO',
      category: 'HOST_APPLICATION',
      outcome: 'SUCCESS',
      req,
      target: {
        type: 'host_application',
        id: String(updatedApplication._id),
        userId: String(updatedApplication.userId),
      },
      detail: decision.status === 'rejected' ? { reason: decision.reason } : { newRole: 'owner' },
    });

    return res.json({
      success: true,
      application: updatedApplication,
      ...(safeUser ? { user: safeUser } : {}),
      message: decision.message,
    });
  } catch (error) {
    if (isCastError(error)) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy đơn đăng ký Chủ nhà.' });
    }
    return next(error);
  }
}

router.post('/:id/approve', requireAuth, requireRole('admin'), (req, res, next) => (
  reviewApplication(req, res, next, {
    status: 'approved',
    event: 'HOST_APP_APPROVED',
    message: 'Đã duyệt đơn và cấp quyền Chủ nhà. Người dùng cần đăng nhập lại.',
  })
));

router.post('/:id/reject', requireAuth, requireRole('admin'), (req, res, next) => {
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (!reason || reason.length > 500) {
    return res.status(400).json({ success: false, message: 'Vui lòng nhập lý do từ chối (tối đa 500 ký tự).' });
  }
  return reviewApplication(req, res, next, {
    status: 'rejected',
    reason,
    event: 'HOST_APP_REJECTED',
    message: 'Đã từ chối đơn đăng ký Chủ nhà.',
  });
});

module.exports = router;
