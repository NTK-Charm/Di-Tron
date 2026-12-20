const Voucher = require('../models/Voucher');
const VoucherRedemption = require('../models/VoucherRedemption');
const { logSecurityEvent } = require('./auditLogger');
const { withVoucherLock } = require('./lockService');

const VOUCHER_CODE_REGEX = /^[A-Z0-9_-]{4,24}$/;
const MAX_PERCENT_DISCOUNT = 50;

function parseValidDateInput(raw) {
  if (raw instanceof Date) {
    return Number.isFinite(raw.getTime()) ? raw : null;
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

function normalizeVoucherCode(raw) {
  return String(raw || '').trim().toUpperCase();
}

function formatVoucherForPublic(voucher, usage = null) {
  const plain = typeof voucher.toObject === 'function' ? voucher.toObject() : voucher;
  const usedActive = usage ? usage.totalActiveCount : 0;
  const totalLimit = plain.usageLimitTotal !== null && plain.usageLimitTotal !== undefined
    ? Number(plain.usageLimitTotal)
    : null;
  return {
    _id: String(plain._id),
    code: plain.code,
    title: plain.title,
    description: plain.description || '',
    discountType: plain.discountType,
    discountValue: Number(plain.discountValue),
    maxDiscountAmount: plain.maxDiscountAmount !== null && plain.maxDiscountAmount !== undefined
      ? Number(plain.maxDiscountAmount)
      : null,
    minOrderValue: Number(plain.minOrderValue || 0),
    applicableTypes: Array.isArray(plain.applicableTypes) ? plain.applicableTypes : [],
    validFrom: plain.validFrom,
    validTo: plain.validTo,
    usageLimitTotal: totalLimit,
    usageLimitPerUser: Number(plain.usageLimitPerUser || 1),
    remainingTotal: totalLimit === null ? null : Math.max(0, totalLimit - usedActive),
    isActive: Boolean(plain.isActive),
  };
}

async function countVoucherUsage(voucherId) {
  const all = await VoucherRedemption.find({ voucherId: String(voucherId) });
  let usedCount = 0;
  let reservedCount = 0;
  for (const r of all) {
    if (r.status === 'used') usedCount += 1;
    else if (r.status === 'reserved') reservedCount += 1;
  }
  return {
    usedCount,
    reservedCount,
    totalActiveCount: usedCount + reservedCount,
    totalRecords: all.length,
    records: all,
  };
}

function computeVoucherDiscount(voucher, roomSubtotal) {
  const subtotal = Math.max(0, Number(roomSubtotal) || 0);
  if (subtotal <= 0) {
    return { ok: false, reason: 'EMPTY_SUBTOTAL', message: 'Chưa có tiền phòng hợp lệ để áp dụng mã giảm giá.' };
  }

  let discount = 0;
  const hasCap = voucher.maxDiscountAmount !== null
    && voucher.maxDiscountAmount !== undefined
    && Number(voucher.maxDiscountAmount) > 0;
  const cap = hasCap ? Math.round(Number(voucher.maxDiscountAmount)) : null;

  if (voucher.discountType === 'percent') {
    discount = Math.round((subtotal * Number(voucher.discountValue)) / 100);
    if (cap !== null) discount = Math.min(discount, cap);
    discount = Math.min(discount, subtotal);
  } else {
    discount = Math.round(Number(voucher.discountValue));
    if (cap !== null) discount = Math.min(discount, cap);
    if (discount > subtotal) {
      return {
        ok: false,
        reason: 'DISCOUNT_EXCEEDS_SUBTOTAL',
        message: 'Giá trị giảm của mã vượt quá tiền phòng đơn này.',
      };
    }
  }

  return { ok: true, discountAmount: Math.max(0, discount) };
}

async function validateVoucher({ code, userId, userEmail, roomSubtotal, stayTypes = [], now = new Date() }) {
  const normalized = normalizeVoucherCode(code);
  if (!VOUCHER_CODE_REGEX.test(normalized)) {
    return {
      valid: false,
      code: normalized,
      httpStatus: 400,
      reason: 'INVALID_FORMAT',
      message: 'Mã giảm giá không hợp lệ.',
    };
  }

  const voucher = await Voucher.findOne({ code: normalized });
  if (!voucher) {
    return {
      valid: false,
      code: normalized,
      httpStatus: 400,
      reason: 'NOT_FOUND',
      message: 'Mã giảm giá không tồn tại.',
    };
  }

  if (!voucher.isActive) {
    return {
      valid: false,
      code: normalized,
      httpStatus: 400,
      reason: 'INACTIVE',
      message: 'Mã giảm giá hiện đang tạm ngưng áp dụng.',
    };
  }

  const nowMs = now.getTime();
  const fromMs = new Date(voucher.validFrom).getTime();
  const toMs = new Date(voucher.validTo).getTime();
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || nowMs < fromMs || nowMs > toMs) {
    return {
      valid: false,
      code: normalized,
      httpStatus: 400,
      reason: 'EXPIRED_OR_NOT_STARTED',
      message: nowMs < fromMs ? 'Mã giảm giá chưa đến thời gian áp dụng.' : 'Mã giảm giá đã hết hạn.',
    };
  }

  const allowedTypes = Array.isArray(voucher.applicableTypes)
    ? voucher.applicableTypes.map((t) => String(t).trim()).filter(Boolean)
    : [];
  if (allowedTypes.length > 0) {
    const unsupported = stayTypes.length === 0 || stayTypes.some((type) => !allowedTypes.includes(type));
    if (unsupported) {
      return {
        valid: false,
        code: normalized,
        httpStatus: 400,
        reason: 'TYPE_NOT_APPLICABLE',
        message: `Mã ${normalized} chỉ áp dụng cho loại hình: ${allowedTypes.join(', ')}.`,
      };
    }
  }

  const subtotal = Math.max(0, Number(roomSubtotal) || 0);
  const minOrder = Number(voucher.minOrderValue || 0);
  if (subtotal < minOrder) {
    return {
      valid: false,
      code: normalized,
      httpStatus: 400,
      reason: 'MIN_ORDER_NOT_MET',
      message: `Đơn tối thiểu ${minOrder.toLocaleString('vi-VN')}đ tiền phòng để dùng mã ${normalized}.`,
    };
  }

  const discountCalc = computeVoucherDiscount(voucher, subtotal);
  if (!discountCalc.ok) {
    return {
      valid: false,
      code: normalized,
      httpStatus: 400,
      reason: discountCalc.reason,
      message: discountCalc.message,
    };
  }

  const usage = await countVoucherUsage(voucher._id);
  const totalLimit = voucher.usageLimitTotal !== null && voucher.usageLimitTotal !== undefined
    ? Number(voucher.usageLimitTotal)
    : null;
  if (totalLimit !== null && usage.totalActiveCount >= totalLimit) {
    return {
      valid: false,
      code: normalized,
      httpStatus: 409,
      reason: 'TOTAL_LIMIT_REACHED',
      message: `Mã ${normalized} đã hết lượt sử dụng.`,
    };
  }

  const perUserLimit = Math.max(1, Number(voucher.usageLimitPerUser || 1));
  const normalizedEmail = String(userEmail || '').trim().toLowerCase();
  const userActiveCount = usage.records.filter((r) => {
    if (!['reserved', 'used'].includes(r.status)) return false;
    if (userId && r.userId) return String(r.userId) === String(userId);
    return normalizedEmail && String(r.userEmail || '').toLowerCase() === normalizedEmail;
  }).length;

  if (userActiveCount >= perUserLimit) {
    return {
      valid: false,
      code: normalized,
      httpStatus: 409,
      reason: 'USER_LIMIT_REACHED',
      message: `Tài khoản của bạn đã dùng hết ${perUserLimit} lượt cho mã ${normalized}.`,
    };
  }

  return {
    valid: true,
    code: normalized,
    httpStatus: 200,
    voucher: formatVoucherForPublic(voucher, usage),
    voucherDoc: voucher,
    discountAmount: discountCalc.discountAmount,
    message: `Áp dụng thành công mã ${normalized}, giảm ${discountCalc.discountAmount.toLocaleString('vi-VN')}đ.`,
  };
}

async function reserveVoucherForOrder({ voucher, orderId, userId, userEmail, discountAmount }) {
  return VoucherRedemption.create({
    voucherId: String(voucher._id),
    voucherCode: voucher.code,
    orderId: String(orderId),
    userId: String(userId),
    userEmail: String(userEmail || '').trim().toLowerCase(),
    discountAmount: Math.max(0, Math.round(Number(discountAmount) || 0)),
    status: 'reserved',
    updatedAt: new Date(),
  });
}

async function markVoucherUsed(orderId) {
  const redemption = await VoucherRedemption.findOne({ orderId: String(orderId) });
  if (!redemption || redemption.status !== 'reserved') return null;
  return VoucherRedemption.findByIdAndUpdate(redemption._id, {
    status: 'used',
    updatedAt: new Date(),
  }, { new: true });
}

async function releaseVoucherForOrder(orderId, req = null, reason = 'ORDER_CANCELLED') {
  const redemption = await VoucherRedemption.findOne({ orderId: String(orderId) });
  if (!redemption || redemption.status === 'released') return null;
  if (reason === 'ORDER_HOLD_EXPIRED' && redemption.status === 'used') return null;

  const updated = await VoucherRedemption.findByIdAndUpdate(redemption._id, {
    status: 'released',
    updatedAt: new Date(),
  }, { new: true });

  logSecurityEvent({
    event: 'VOUCHER_RELEASED',
    severity: 'INFO',
    category: 'VOUCHER',
    outcome: 'SUCCESS',
    req: req || undefined,
    actor: req?.user || { id: 'system', email: 'system', role: 'system' },
    target: { type: 'voucher', code: redemption.voucherCode, orderId: String(orderId) },
    detail: { previousStatus: redemption.status, reason },
  });

  return updated;
}

function validateVoucherPayload(body = {}, { isUpdate = false } = {}) {
  const errors = [];
  const data = {};

  if (!isUpdate || body.code !== undefined) {
    const code = normalizeVoucherCode(body.code);
    if (!VOUCHER_CODE_REGEX.test(code)) {
      errors.push('Mã voucher phải gồm 4–24 ký tự in hoa, số, "_" hoặc "-".');
    } else {
      data.code = code;
    }
  }

  if (!isUpdate || body.title !== undefined) {
    const title = String(body.title || '').trim();
    if (!title || title.length > 120) {
      errors.push('Tiêu đề voucher là bắt buộc (1–120 ký tự).');
    } else {
      data.title = title;
    }
  }

  if (body.description !== undefined || !isUpdate) {
    data.description = String(body.description || '').trim().slice(0, 300);
  }

  if (!isUpdate || body.discountType !== undefined) {
    if (!['percent', 'fixed'].includes(body.discountType)) {
      errors.push('Loại giảm giá phải là "percent" hoặc "fixed".');
    } else {
      data.discountType = body.discountType;
    }
  }

  if (!isUpdate || body.discountValue !== undefined) {
    const val = Number(body.discountValue);
    if (!Number.isFinite(val) || val < 1) {
      errors.push('Giá trị giảm phải là số dương.');
    } else {
      data.discountValue = Math.round(val);
    }
  }

  const effectiveType = data.discountType || body.discountType;
  const effectiveValue = data.discountValue !== undefined ? data.discountValue : Number(body.discountValue);
  if (effectiveType === 'percent' && effectiveValue > MAX_PERCENT_DISCOUNT) {
    errors.push(`Không được tạo mã giảm quá ${MAX_PERCENT_DISCOUNT}% giá phòng.`);
  }

  if (body.maxDiscountAmount !== undefined) {
    if (body.maxDiscountAmount === null || body.maxDiscountAmount === '') {
      data.maxDiscountAmount = null;
    } else {
      const val = Number(body.maxDiscountAmount);
      if (!Number.isFinite(val) || val < 1) {
        errors.push('Mức giảm tối đa phải là số dương (hoặc để trống nếu không giới hạn).');
      } else {
        data.maxDiscountAmount = Math.round(val);
      }
    }
  } else if (!isUpdate) {
    data.maxDiscountAmount = null;
  }

  if (body.minOrderValue !== undefined) {
    const val = Number(body.minOrderValue || 0);
    if (!Number.isFinite(val) || val < 0) {
      errors.push('Giá trị đơn tối thiểu không được âm.');
    } else {
      data.minOrderValue = Math.round(val);
    }
  } else if (!isUpdate) {
    data.minOrderValue = 0;
  }

  if (body.applicableTypes !== undefined) {
    if (!Array.isArray(body.applicableTypes)) {
      errors.push('Danh sách loại hình áp dụng không hợp lệ.');
    } else {
      data.applicableTypes = [...new Set(body.applicableTypes.map((t) => String(t || '').trim()).filter(Boolean))].slice(0, 20);
    }
  } else if (!isUpdate) {
    data.applicableTypes = [];
  }

  if (!isUpdate || body.validFrom !== undefined) {
    const d = parseValidDateInput(body.validFrom);
    if (!d) {
      errors.push('Ngày bắt đầu hiệu lực không hợp lệ.');
    } else {
      data.validFrom = d;
    }
  }

  if (!isUpdate || body.validTo !== undefined) {
    const d = parseValidDateInput(body.validTo);
    if (!d) {
      errors.push('Ngày kết thúc hiệu lực không hợp lệ.');
    } else {
      data.validTo = d;
    }
  }

  if (data.validFrom && data.validTo && data.validTo.getTime() <= data.validFrom.getTime()) {
    errors.push('Ngày kết thúc hiệu lực phải sau ngày bắt đầu.');
  }

  if (body.usageLimitTotal !== undefined) {
    if (body.usageLimitTotal === null || body.usageLimitTotal === '') {
      data.usageLimitTotal = null;
    } else {
      const val = Number(body.usageLimitTotal);
      if (!Number.isInteger(val) || val < 1) {
        errors.push('Tổng số lượt dùng phải là số nguyên dương hoặc để trống.');
      } else {
        data.usageLimitTotal = val;
      }
    }
  } else if (!isUpdate) {
    data.usageLimitTotal = null;
  }

  if (body.usageLimitPerUser !== undefined) {
    const val = Number(body.usageLimitPerUser);
    if (!Number.isInteger(val) || val < 1 || val > 100) {
      errors.push('Số lượt mỗi tài khoản phải là số nguyên từ 1 đến 100.');
    } else {
      data.usageLimitPerUser = val;
    }
  } else if (!isUpdate) {
    data.usageLimitPerUser = 1;
  }

  if (data.usageLimitTotal !== null && data.usageLimitTotal !== undefined
    && data.usageLimitPerUser !== undefined && data.usageLimitPerUser > data.usageLimitTotal) {
    errors.push('Số lượt mỗi tài khoản không được vượt quá tổng số lượt dùng.');
  }

  if (body.isActive !== undefined) {
    data.isActive = Boolean(body.isActive);
  } else if (!isUpdate) {
    data.isActive = true;
  }

  return { data, errors };
}

module.exports = {
  VOUCHER_CODE_REGEX,
  MAX_PERCENT_DISCOUNT,
  withVoucherLock,
  normalizeVoucherCode,
  formatVoucherForPublic,
  countVoucherUsage,
  validateVoucher,
  reserveVoucherForOrder,
  markVoucherUsed,
  releaseVoucherForOrder,
  validateVoucherPayload,
};
