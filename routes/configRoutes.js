const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const { logSecurityEvent } = require('../services/auditLogger');
const {
  getSystemConfig,
  toPublicConfig,
  validateConfigUpdates,
  updateSystemConfig,
} = require('../services/configService');

const configRouter = express.Router();
const adminConfigRouter = express.Router();

// GET /api/config - Lấy cấu hình vận hành công khai của sàn
configRouter.get('/', async (req, res, next) => {
  try {
    const config = await getSystemConfig();
    res.json({ success: true, config: toPublicConfig(config) });
  } catch (error) {
    next(error);
  }
});

// PUT /api/admin/config - Cập nhật cấu hình sàn (Chỉ Quản trị viên)
adminConfigRouter.put('/', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const { updates, errors } = validateConfigUpdates(req.body || {});
    if (errors.length > 0) {
      return res.status(400).json({ success: false, message: errors.join(' ') });
    }
    if (!Object.keys(updates).length) {
      return res.status(400).json({ success: false, message: 'Không có thông số cấu hình hợp lệ nào để cập nhật.' });
    }

    const { before, after, updatedFields } = await updateSystemConfig(updates, req.user.email);

    logSecurityEvent({
      event: 'CONFIG_UPDATED',
      severity: 'INFO',
      category: 'CONFIG',
      outcome: 'SUCCESS',
      req,
      target: { type: 'system_config', id: 'default' },
      detail: { updatedFields, before, after },
    });

    res.json({
      success: true,
      config: after,
      message: 'Đã cập nhật cấu hình sàn thành công.',
    });
  } catch (error) {
    next(error);
  }
});

module.exports = { configRouter, adminConfigRouter };
