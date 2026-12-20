const express = require('express');
const Voucher = require('../models/Voucher');
const Stay = require('../models/Stay');
const { requireAuth, requireRole } = require('../middleware/auth');
const { logSecurityEvent } = require('../services/auditLogger');
const {
  normalizeVoucherCode,
  formatVoucherForPublic,
  countVoucherUsage,
  validateVoucher,
  validateVoucherPayload,
} = require('../services/voucherService');

const voucherRouter = express.Router();
const adminVoucherRouter = express.Router();

// GET /api/vouchers - Danh sách voucher đang hoạt động và còn hiệu lực (công khai)
voucherRouter.get('/', async (req, res, next) => {
  try {
    const nowMs = Date.now();
    const all = await Voucher.find({ isActive: true }).sort({ createdAt: -1 });
    const active = [];

    for (const voucher of all) {
      const fromMs = new Date(voucher.validFrom).getTime();
      const toMs = new Date(voucher.validTo).getTime();
      if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || nowMs < fromMs || nowMs > toMs) {
        continue;
      }
      const usage = await countVoucherUsage(voucher._id);
      const formatted = formatVoucherForPublic(voucher, usage);
      if (formatted.remainingTotal === 0) continue;
      active.push(formatted);
    }

    res.json({ success: true, count: active.length, vouchers: active });
  } catch (error) {
    next(error);
  }
});

// POST /api/vouchers/validate - Kiểm tra trước mức giảm giá phía máy chủ (không tin tiền từ client)
voucherRouter.post('/validate', requireAuth, async (req, res, next) => {
  try {
    const { code, items, stayId, nights, rooms } = req.body || {};
    const normalizedCode = normalizeVoucherCode(code);
    if (!normalizedCode) {
      return res.status(400).json({ success: false, valid: false, message: 'Vui lòng nhập mã giảm giá.' });
    }

    const requestItems = Array.isArray(items) && items.length
      ? items.slice(0, 10)
      : (stayId ? [{ stayId, nights, rooms }] : []);

    if (!requestItems.length) {
      return res.status(400).json({
        success: false,
        valid: false,
        message: 'Vui lòng chọn chỗ nghỉ và lịch lưu trú trước khi kiểm tra mã.',
      });
    }

    let computedSubtotal = 0;
    const stayTypes = [];

    for (const entry of requestItems) {
      const entryStayId = entry?.stayId;
      const entryNights = Number(entry?.nights) || 0;
      const entryRooms = entry?.rooms !== undefined ? Number(entry.rooms) : 1;
      if (!entryStayId || !Number.isInteger(entryNights) || entryNights < 1 || !Number.isInteger(entryRooms) || entryRooms < 1) {
        return res.status(400).json({
          success: false,
          valid: false,
          message: 'Thông tin chỗ nghỉ hoặc số đêm không hợp lệ.',
        });
      }
      const stay = await Stay.findById(entryStayId).catch(() => null);
      if (!stay || stay.status !== 'active') {
        return res.status(404).json({
          success: false,
          valid: false,
          message: 'Không tìm thấy chỗ nghỉ hợp lệ để kiểm tra voucher.',
        });
      }
      computedSubtotal += (Number(stay.price) || 0) * entryNights * entryRooms;
      if (stay.type) stayTypes.push(stay.type);
    }

    const result = await validateVoucher({
      code: normalizedCode,
      userId: req.user._id,
      userEmail: req.user.email,
      roomSubtotal: computedSubtotal,
      stayTypes,
    });

    if (!result.valid) {
      logSecurityEvent({
        event: 'VOUCHER_REJECTED',
        severity: 'INFO',
        category: 'VOUCHER',
        outcome: 'BLOCKED',
        req,
        target: { type: 'voucher', code: normalizedCode },
        detail: { reason: result.reason, context: 'VALIDATE', roomSubtotal: computedSubtotal },
      });
      return res.status(result.httpStatus).json({
        success: false,
        valid: false,
        reason: result.reason,
        message: result.message,
      });
    }

    res.json({
      success: true,
      valid: true,
      voucher: result.voucher,
      roomSubtotal: computedSubtotal,
      discountAmount: result.discountAmount,
      message: result.message,
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/admin/vouchers - Toàn bộ voucher kèm thống kê lượt dùng (Chỉ Quản trị viên)
adminVoucherRouter.get('/', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const all = await Voucher.find().sort({ createdAt: -1 });
    const vouchers = [];
    for (const v of all) {
      const usage = await countVoucherUsage(v._id);
      vouchers.push({
        ...formatVoucherForPublic(v, usage),
        usedCount: usage.usedCount,
        reservedCount: usage.reservedCount,
        totalActiveCount: usage.totalActiveCount,
        hasRedemptions: usage.totalRecords > 0,
      });
    }
    res.json({ success: true, count: vouchers.length, vouchers });
  } catch (error) {
    next(error);
  }
});

// POST /api/admin/vouchers - Tạo voucher mới (Chỉ Quản trị viên, chặn > 50%)
adminVoucherRouter.post('/', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const { data, errors } = validateVoucherPayload(req.body || {}, { isUpdate: false });
    if (errors.length > 0) {
      return res.status(400).json({ success: false, message: errors.join(' ') });
    }

    const existing = await Voucher.findOne({ code: data.code });
    if (existing) {
      return res.status(409).json({ success: false, message: `Mã voucher "${data.code}" đã tồn tại.` });
    }

    const voucher = await Voucher.create({
      ...data,
      updatedAt: new Date(),
    });

    logSecurityEvent({
      event: 'VOUCHER_CREATED',
      severity: 'INFO',
      category: 'VOUCHER',
      outcome: 'SUCCESS',
      req,
      target: { type: 'voucher', id: String(voucher._id), code: voucher.code },
      detail: {
        discountType: voucher.discountType,
        discountValue: voucher.discountValue,
        maxDiscountAmount: voucher.maxDiscountAmount,
        usageLimitTotal: voucher.usageLimitTotal,
        usageLimitPerUser: voucher.usageLimitPerUser,
      },
    });

    res.status(201).json({
      success: true,
      voucher: formatVoucherForPublic(voucher),
      message: `Đã tạo mã voucher ${voucher.code}.`,
    });
  } catch (error) {
    next(error);
  }
});

// PUT /api/admin/vouchers/:id - Cập nhật voucher (Chỉ Quản trị viên)
adminVoucherRouter.put('/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const current = await Voucher.findById(req.params.id);
    if (!current) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy voucher.' });
    }

    const merged = {
      discountType: req.body?.discountType ?? current.discountType,
      discountValue: req.body?.discountValue ?? current.discountValue,
      validFrom: req.body?.validFrom ?? current.validFrom,
      validTo: req.body?.validTo ?? current.validTo,
      ...req.body,
    };
    const { data, errors } = validateVoucherPayload(merged, { isUpdate: true });
    if (errors.length > 0) {
      return res.status(400).json({ success: false, message: errors.join(' ') });
    }

    const usage = await countVoucherUsage(current._id);
    if (data.code && data.code !== current.code) {
      if (usage.totalRecords > 0) {
        return res.status(409).json({
          success: false,
          message: 'Không thể đổi mã của voucher đã có lịch sử sử dụng.',
        });
      }
      const duplicate = await Voucher.findOne({ code: data.code });
      if (duplicate && String(duplicate._id) !== String(current._id)) {
        return res.status(409).json({ success: false, message: `Mã voucher "${data.code}" đã tồn tại.` });
      }
    }

    if (data.usageLimitTotal !== null && data.usageLimitTotal !== undefined && data.usageLimitTotal < usage.totalActiveCount) {
      return res.status(400).json({
        success: false,
        message: `Tổng lượt không thể nhỏ hơn số lượt đang giữ/đã dùng (${usage.totalActiveCount}).`,
      });
    }

    const updated = await Voucher.findByIdAndUpdate(current._id, {
      ...data,
      updatedAt: new Date(),
    }, { new: true });

    logSecurityEvent({
      event: 'VOUCHER_UPDATED',
      severity: 'INFO',
      category: 'VOUCHER',
      outcome: 'SUCCESS',
      req,
      target: { type: 'voucher', id: String(updated._id), code: updated.code },
      detail: { updatedFields: Object.keys(data) },
    });

    res.json({
      success: true,
      voucher: {
        ...formatVoucherForPublic(updated, usage),
        usedCount: usage.usedCount,
        reservedCount: usage.reservedCount,
        totalActiveCount: usage.totalActiveCount,
        hasRedemptions: usage.totalRecords > 0,
      },
      message: `Đã cập nhật voucher ${updated.code}.`,
    });
  } catch (error) {
    next(error);
  }
});

// PATCH /api/admin/vouchers/:id/toggle - Bật / tắt nhanh voucher (Chỉ Quản trị viên)
adminVoucherRouter.patch('/:id/toggle', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const current = await Voucher.findById(req.params.id);
    if (!current) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy voucher.' });
    }

    const nextState = req.body?.isActive !== undefined ? Boolean(req.body.isActive) : !current.isActive;
    const updated = await Voucher.findByIdAndUpdate(current._id, {
      isActive: nextState,
      updatedAt: new Date(),
    }, { new: true });

    logSecurityEvent({
      event: 'VOUCHER_TOGGLED',
      severity: 'INFO',
      category: 'VOUCHER',
      outcome: 'SUCCESS',
      req,
      target: { type: 'voucher', id: String(updated._id), code: updated.code },
      detail: { isActive: nextState },
    });

    res.json({
      success: true,
      voucher: formatVoucherForPublic(updated),
      message: nextState ? `Đã bật lại mã ${updated.code}.` : `Đã tạm ngưng mã ${updated.code}.`,
    });
  } catch (error) {
    next(error);
  }
});

// DELETE /api/admin/vouchers/:id - Chỉ cho xóa cứng voucher chưa từng có lượt dùng
adminVoucherRouter.delete('/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const current = await Voucher.findById(req.params.id);
    if (!current) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy voucher để xóa.' });
    }

    const usage = await countVoucherUsage(current._id);
    if (usage.totalRecords > 0) {
      logSecurityEvent({
        event: 'VOUCHER_DELETE_BLOCKED_USED',
        severity: 'WARN',
        category: 'VOUCHER',
        outcome: 'BLOCKED',
        req,
        target: { type: 'voucher', id: String(current._id), code: current.code },
        detail: { totalRecords: usage.totalRecords },
      });
      return res.status(409).json({
        success: false,
        message: 'Không thể xóa cứng voucher đã có lượt sử dụng. Vui lòng tắt trạng thái hoạt động thay thế.',
      });
    }

    await Voucher.findByIdAndDelete(current._id);

    logSecurityEvent({
      event: 'VOUCHER_DELETED',
      severity: 'WARN',
      category: 'VOUCHER',
      outcome: 'SUCCESS',
      req,
      target: { type: 'voucher', id: String(current._id), code: current.code },
    });

    res.json({ success: true, message: `Đã xóa mã voucher ${current.code}.` });
  } catch (error) {
    next(error);
  }
});

module.exports = { voucherRouter, adminVoucherRouter };
