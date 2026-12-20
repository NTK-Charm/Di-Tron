const crypto = require('crypto');
const express = require('express');
const router = express.Router();
const Order = require('../models/Order');
const Stay = require('../models/Stay');
const { requireAuth, requireRole } = require('../middleware/auth');
const { orderLimiter, isValidSingleEmail } = require('../middleware/security');
const { sendOrderStatusEmail } = require('../services/mailService');
const { logSecurityEvent } = require('../services/auditLogger');

const SERVICE_FEE_PER_NIGHT = 50000;
const SERVER_VOUCHERS = {
  CHILL10: { discountPercent: 10 },
};

const VALID_STATUS_TRANSITIONS = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['completed', 'cancelled'],
  cancelled: [],
  completed: [],
};

// Khóa tuần tự theo từng chỗ nghỉ để chống Race Condition (Double Booking)
const stayLocks = new Map();
async function withStayLock(lockKey, task) {
  const prev = stayLocks.get(lockKey) || Promise.resolve();
  let release;
  const next = new Promise((resolve) => {
    release = resolve;
  });
  const chain = prev.then(() => next);
  stayLocks.set(lockKey, chain);

  await prev;
  try {
    return await task();
  } finally {
    release();
    if (stayLocks.get(lockKey) === chain) {
      stayLocks.delete(lockKey);
    }
  }
}

// Sinh mã đơn khó đoán: OD-YYYYMMDD-XXXXXXXX (chống Enumeration)
const generateOrderCode = () => {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomHex = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `OD-${dateStr}-${randomHex}`;
};

const todayVietnamKey = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
}).format(new Date());

const bookingMinutes = (date, time) => {
  const [year, month, day] = date.split('-').map(Number);
  const [hours, minutes] = time.split(':').map(Number);
  return Date.UTC(year, month - 1, day, hours, minutes) / 60000;
};

const stayNights = (checkin, checkout) => {
  const days = (Date.parse(`${checkout}T00:00:00Z`) - Date.parse(`${checkin}T00:00:00Z`)) / 86400000;
  return Number.isInteger(days) && days > 0 ? days : 0;
};

const dateRangeKeys = (checkin, nights) => {
  const keys = [];
  for (let offset = 0; offset < nights; offset += 1) {
    const d = new Date(`${checkin}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + offset);
    keys.push(d.toISOString().slice(0, 10));
  }
  return keys;
};

// GET /api/orders - Lấy danh sách đơn đặt phòng theo phạm vi quyền
router.get('/', requireAuth, async (req, res, next) => {
  try {
    const { guestEmail, ownerEmail } = req.query;
    const filter = {};

    if (req.user.role === 'admin') {
      if (typeof guestEmail === 'string' && guestEmail.trim()) {
        filter.guestEmail = guestEmail.trim().toLowerCase();
      }
      if (typeof ownerEmail === 'string' && ownerEmail.trim()) {
        filter.ownerEmail = ownerEmail.trim().toLowerCase();
      }
    } else if (req.user.role === 'owner') {
      const requestedGuest = typeof guestEmail === 'string' ? guestEmail.trim().toLowerCase() : '';
      const requestedOwner = typeof ownerEmail === 'string' ? ownerEmail.trim().toLowerCase() : '';

      if (requestedGuest) {
        if (requestedGuest !== req.user.email) {
          logSecurityEvent({
            event: 'ORDER_LIST_IDOR_FILTERED',
            severity: 'WARN',
            category: 'ORDER',
            outcome: 'BLOCKED',
            req,
            detail: { attemptedGuestEmail: requestedGuest },
          });
        }
        filter.guestEmail = req.user.email;
      } else {
        if (requestedOwner && requestedOwner !== req.user.email) {
          logSecurityEvent({
            event: 'ORDER_LIST_IDOR_FILTERED',
            severity: 'WARN',
            category: 'ORDER',
            outcome: 'BLOCKED',
            req,
            detail: { attemptedOwnerEmail: requestedOwner },
          });
        }
        filter.ownerEmail = req.user.email;
      }
    } else {
      const requestedGuest = typeof guestEmail === 'string' ? guestEmail.trim().toLowerCase() : '';
      if ((requestedGuest && requestedGuest !== req.user.email) || ownerEmail) {
        logSecurityEvent({
          event: 'ORDER_LIST_IDOR_FILTERED',
          severity: 'WARN',
          category: 'ORDER',
          outcome: 'BLOCKED',
          req,
          detail: { attemptedGuestEmail: requestedGuest || null, attemptedOwnerEmail: ownerEmail || null },
        });
      }
      filter.guestEmail = req.user.email;
    }

    const orders = await Order.find(filter).sort({ createdAt: -1 });
    res.json({ success: true, count: orders.length, orders });
  } catch (error) {
    next(error);
  }
});

// POST /api/orders - Tạo đơn đặt phòng mới (Bắt buộc đăng nhập, server tự tính tiền & chống double booking)
router.post('/', requireAuth, orderLimiter, async (req, res, next) => {
  try {
    const {
      stayName,
      stayId,
      guestName,
      guestEmail,
      phone,
      checkin,
      checkout,
      checkinTime,
      checkoutTime,
      rooms,
      guests,
      total: clientTotal,
      paymentMethod,
      note,
      invoiceRequested,
      invoiceInfo,
      ownerEmail,
      voucherCode,
      discountAmount: clientDiscount,
    } = req.body;

    if ((!stayId && !stayName) || !guestName || !phone || !checkin || !checkout) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng cung cấp đầy đủ thông tin đặt phòng (chỗ ở, người đặt, số điện thoại, ngày nhận/trả phòng).',
      });
    }

    // Kiểm tra định dạng email nếu client có gửi kèm (chặn email injection chứa dấu phẩy / xuống dòng)
    if (guestEmail !== undefined && guestEmail !== '') {
      if (!isValidSingleEmail(String(guestEmail))) {
        logSecurityEvent({
          event: 'ORDER_INVALID_EMAIL_BLOCKED',
          severity: 'WARN',
          category: 'SECURITY',
          outcome: 'BLOCKED',
          req,
          detail: { attemptedEmail: String(guestEmail) },
        });
        return res.status(400).json({ success: false, message: 'Email khách hàng không hợp lệ.' });
      }
      if (String(guestEmail).trim().toLowerCase() !== req.user.email && req.user.role !== 'admin') {
        logSecurityEvent({
          event: 'ORDER_GUEST_EMAIL_OVERRIDDEN',
          severity: 'WARN',
          category: 'SECURITY',
          outcome: 'BLOCKED',
          req,
          detail: { attemptedEmail: String(guestEmail).trim().toLowerCase(), enforcedEmail: req.user.email },
        });
      }
    }

    const canonicalGuestEmail = req.user.role === 'admin' && guestEmail && isValidSingleEmail(String(guestEmail))
      ? String(guestEmail).trim().toLowerCase()
      : req.user.email;

    const arrivalTime = checkinTime || '14:00';
    const departureTime = checkoutTime || '11:00';
    const validDate = (value) => typeof value === 'string'
      && /^\d{4}-\d{2}-\d{2}$/.test(value)
      && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
    const validTime = (value) => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

    if (!validDate(checkin) || !validDate(checkout) || checkout <= checkin
      || !validTime(arrivalTime) || !validTime(departureTime)) {
      return res.status(400).json({ success: false, message: 'Ngày hoặc giờ nhận/trả phòng không hợp lệ.' });
    }

    if (checkin < todayVietnamKey()) {
      return res.status(400).json({ success: false, message: 'Ngày nhận phòng không thể ở quá khứ.' });
    }

    const serverRooms = rooms !== undefined ? Number(rooms) : 1;
    if (!Number.isInteger(serverRooms) || serverRooms < 1 || serverRooms > 20) {
      return res.status(400).json({ success: false, message: 'Số lượng phòng không hợp lệ (1–20).' });
    }

    if (invoiceRequested) {
      if (!invoiceInfo?.companyName?.trim()
        || !invoiceInfo?.taxCode?.trim()
        || !invoiceInfo?.address?.trim()
        || !isValidSingleEmail(String(invoiceInfo?.email || ''))) {
        return res.status(400).json({ success: false, message: 'Vui lòng nhập đầy đủ và hợp lệ thông tin xuất hóa đơn VAT.' });
      }
    }

    // Tìm chỗ nghỉ thật trong DB (chống giả mạo giá / chủ nhà)
    let bookedStay = null;
    if (stayId) {
      bookedStay = await Stay.findById(stayId).catch(() => null);
    }
    if (!bookedStay && typeof stayName === 'string' && stayName.trim()) {
      const stayCriteria = { name: stayName.trim() };
      if (typeof ownerEmail === 'string' && ownerEmail.trim()) {
        stayCriteria.ownerEmail = ownerEmail.trim().toLowerCase();
      }
      bookedStay = await Stay.findOne(stayCriteria);
    }
    if (!bookedStay) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy chỗ nghỉ hợp lệ để đặt phòng.' });
    }
    if (bookedStay.status !== 'active') {
      return res.status(400).json({ success: false, message: 'Chỗ nghỉ này hiện không mở đặt phòng.' });
    }

    // Kiểm tra mã voucher phía server (chỉ chấp nhận CHILL10)
    const normalizedVoucher = voucherCode ? String(voucherCode).trim().toUpperCase() : '';
    let activeVoucher = null;
    if (normalizedVoucher) {
      activeVoucher = SERVER_VOUCHERS[normalizedVoucher] || null;
      if (!activeVoucher) {
        logSecurityEvent({
          event: 'ORDER_INVALID_VOUCHER_BLOCKED',
          severity: 'WARN',
          category: 'ORDER',
          outcome: 'BLOCKED',
          req,
          detail: { voucherCode: normalizedVoucher },
        });
        return res.status(400).json({ success: false, message: 'Mã giảm giá không hợp lệ hoặc đã hết hạn.' });
      }
    }

    const serverNights = stayNights(checkin, checkout);
    if (!serverNights) {
      return res.status(400).json({ success: false, message: 'Số đêm lưu trú không hợp lệ.' });
    }

    const result = await withStayLock(String(bookedStay._id), async () => {
      // Kiểm tra ngày đã bị chủ nhà khóa
      const blockedSet = new Set(Array.isArray(bookedStay.blockedDates) ? bookedStay.blockedDates : []);
      const requestedNightsKeys = dateRangeKeys(checkin, serverNights);
      const blockedHit = requestedNightsKeys.find((dateKey) => blockedSet.has(dateKey));
      if (blockedHit) {
        logSecurityEvent({
          event: 'ORDER_BLOCKED_DATE_CONFLICT',
          severity: 'WARN',
          category: 'ORDER',
          outcome: 'BLOCKED',
          req,
          target: { type: 'stay', id: String(bookedStay._id), name: bookedStay.name },
          detail: { checkin, checkout, blockedDate: blockedHit },
        });
        return {
          status: 409,
          body: { success: false, message: `Ngày ${blockedHit} đã bị chủ nhà khóa lịch.` },
        };
      }

      // Kiểm tra trùng lịch & khoảng cách tối thiểu 2 tiếng dọn phòng
      const requestedStart = bookingMinutes(checkin, arrivalTime);
      const requestedEnd = bookingMinutes(checkout, departureTime);
      const canonicalStayId = String(bookedStay._id);
      const canonicalOwner = String(bookedStay.ownerEmail || '').trim().toLowerCase();

      const belongsToRequestedStay = (existing) => {
        const existingStayId = String(existing.stayId || '');
        if (existingStayId) return existingStayId === canonicalStayId;
        if ((existing.stayName || existing.stay) !== bookedStay.name) return false;
        const existingOwner = String(existing.ownerEmail || '').trim().toLowerCase();
        return !canonicalOwner || !existingOwner || canonicalOwner === existingOwner;
      };

      const existingOrders = await Order.find({});
      const hasCleaningGap = existingOrders
        .filter((existing) => belongsToRequestedStay(existing)
          && !['cancelled', 'Đã hủy'].includes(existing.status))
        .every((existing) => {
          const existingCheckin = existing.checkin || existing.arrival;
          const existingCheckout = existing.checkout || existing.departure;
          if (!existingCheckin || !existingCheckout) return true;
          const existingStart = bookingMinutes(existingCheckin, existing.checkinTime || '14:00');
          const existingEnd = bookingMinutes(existingCheckout, existing.checkoutTime || '11:00');
          if (!Number.isFinite(existingStart) || !Number.isFinite(existingEnd)) return true;
          return requestedStart >= existingEnd + 120 || requestedEnd + 120 <= existingStart;
        });

      if (!hasCleaningGap) {
        logSecurityEvent({
          event: 'ORDER_CONFLICT_BLOCKED',
          severity: 'WARN',
          category: 'ORDER',
          outcome: 'BLOCKED',
          req,
          target: { type: 'stay', id: canonicalStayId, name: bookedStay.name },
          detail: { checkin, checkout, checkinTime: arrivalTime, checkoutTime: departureTime },
        });
        return {
          status: 409,
          body: {
            success: false,
            message: 'Lịch đặt phòng cần cách lịch khách trước/sau ít nhất 2 tiếng để dọn dẹp.',
          },
        };
      }

      // Tính toàn bộ tiền phía server — không tin giá/giảm giá từ client
      const nightlyPrice = Number(bookedStay.price) || 0;
      const roomSubtotal = nightlyPrice * serverNights * serverRooms;
      const serviceFee = serverNights * SERVICE_FEE_PER_NIGHT;
      const serverDiscount = activeVoucher
        ? Math.round((roomSubtotal * activeVoucher.discountPercent) / 100)
        : 0;
      const serverTotal = Math.max(0, roomSubtotal + serviceFee - serverDiscount);

      const clientTotalNum = clientTotal !== undefined ? Number(clientTotal) : null;
      const clientDiscountNum = clientDiscount !== undefined ? Number(clientDiscount) : null;
      if ((clientTotalNum !== null && clientTotalNum !== serverTotal)
        || (clientDiscountNum !== null && clientDiscountNum !== serverDiscount)) {
        logSecurityEvent({
          event: 'ORDER_PRICE_TAMPER_DETECTED',
          severity: 'WARN',
          category: 'SECURITY',
          outcome: 'BLOCKED',
          req,
          target: { type: 'stay', id: canonicalStayId, name: bookedStay.name },
          detail: {
            clientTotal: clientTotalNum,
            serverTotal,
            clientDiscount: clientDiscountNum,
            serverDiscount,
          },
        });
      }

      const staySnapshot = {
        stayId: canonicalStayId,
        name: bookedStay.name,
        type: bookedStay.type,
        place: bookedStay.place,
        detail: bookedStay.detail,
        image: bookedStay.image,
        features: bookedStay.features,
        price: nightlyPrice,
      };

      const orderCode = generateOrderCode();
      const isBankTransfer = String(paymentMethod || '').toLowerCase().includes('chuyển khoản');

      const order = await Order.create({
        orderCode,
        stayName: bookedStay.name,
        stayId: bookedStay._id,
        staySnapshot,
        guestName: String(guestName).trim().slice(0, 80),
        guestEmail: canonicalGuestEmail,
        phone: String(phone).trim().slice(0, 20),
        checkin,
        checkout,
        checkinTime: arrivalTime,
        checkoutTime: departureTime,
        nights: serverNights,
        rooms: serverRooms,
        guests: typeof guests === 'string' && guests.trim() ? guests.trim().slice(0, 40) : '2 khách',
        total: serverTotal,
        voucherCode: activeVoucher ? normalizedVoucher : '',
        discountAmount: serverDiscount,
        paymentMethod: typeof paymentMethod === 'string' && paymentMethod.trim()
          ? paymentMethod.trim().slice(0, 80)
          : 'sandbox',
        paymentStatus: isBankTransfer ? 'reported_pending_verification' : 'not_required',
        status: isBankTransfer ? 'pending' : 'confirmed',
        note: typeof note === 'string' ? note.trim().slice(0, 300) : '',
        invoiceRequested: Boolean(invoiceRequested),
        invoiceInfo: invoiceRequested ? {
          companyName: invoiceInfo.companyName.trim().slice(0, 150),
          taxCode: invoiceInfo.taxCode.trim().slice(0, 30),
          address: invoiceInfo.address.trim().slice(0, 250),
          email: invoiceInfo.email.trim().toLowerCase(),
        } : undefined,
        ownerEmail: canonicalOwner,
      });

      logSecurityEvent({
        event: 'ORDER_CREATED',
        severity: 'INFO',
        category: 'ORDER',
        outcome: 'SUCCESS',
        req,
        target: { type: 'order', id: orderCode, stayId: canonicalStayId },
        detail: {
          stayName: bookedStay.name,
          checkin,
          checkout,
          nights: serverNights,
          rooms: serverRooms,
          total: serverTotal,
          voucherCode: order.voucherCode,
          discountAmount: serverDiscount,
          paymentMethod: order.paymentMethod,
          status: order.status,
        },
      });

      return {
        status: 201,
        order,
        body: {
          success: true,
          order,
          message: `Đặt phòng thành công! Mã đơn hàng: ${orderCode}`,
        },
      };
    });

    if (result.status === 201 && result.order) {
      sendOrderStatusEmail(result.order, 'created');
    }

    return res.status(result.status).json(result.body);
  } catch (error) {
    next(error);
  }
});

// PUT /api/orders/:id/status - Cập nhật trạng thái đơn hàng (RBAC + Ownership + State Machine)
router.put('/:id/status', requireAuth, async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!['confirmed', 'pending', 'cancelled', 'completed'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Trạng thái đơn hàng không hợp lệ.' });
    }

    const currentOrder = await Order.findById(req.params.id);
    if (!currentOrder) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng.' });
    }

    const orderTarget = { type: 'order', id: currentOrder.orderCode || String(currentOrder._id) };
    const isAdmin = req.user.role === 'admin';
    const isStayOwner = req.user.role === 'owner'
      && String(currentOrder.ownerEmail || '').toLowerCase() === req.user.email;
    const isGuestOwner = String(currentOrder.guestEmail || '').toLowerCase() === req.user.email;

    if (!isAdmin && !isStayOwner && !isGuestOwner) {
      logSecurityEvent({
        event: 'ORDER_ACCESS_DENIED',
        severity: 'WARN',
        category: 'ORDER',
        outcome: 'BLOCKED',
        req,
        target: orderTarget,
        detail: { attemptedStatus: status },
      });
      return res.status(403).json({ success: false, message: 'Bạn không có quyền cập nhật đơn hàng này.' });
    }

    // Khách đặt phòng chỉ được phép hủy đơn của chính mình
    if (!isAdmin && !isStayOwner && status !== 'cancelled') {
      logSecurityEvent({
        event: 'ORDER_ACCESS_DENIED',
        severity: 'WARN',
        category: 'ORDER',
        outcome: 'BLOCKED',
        req,
        target: orderTarget,
        detail: { attemptedStatus: status, reason: 'GUEST_ONLY_CANCEL' },
      });
      return res.status(403).json({ success: false, message: 'Khách hàng chỉ được phép hủy đơn đặt phòng của mình.' });
    }

    // Kiểm tra luồng chuyển trạng thái hợp lệ (chống đảo trạng thái spam email & giả xác nhận)
    const allowedTransitions = VALID_STATUS_TRANSITIONS[currentOrder.status] || [];
    if (!allowedTransitions.includes(status)) {
      logSecurityEvent({
        event: 'ORDER_INVALID_TRANSITION_BLOCKED',
        severity: 'WARN',
        category: 'ORDER',
        outcome: 'BLOCKED',
        req,
        target: orderTarget,
        detail: { from: currentOrder.status, to: status },
      });
      return res.status(400).json({
        success: false,
        message: `Không thể chuyển trạng thái đơn từ "${currentOrder.status}" sang "${status}".`,
      });
    }

    const updates = { status };
    if (status === 'confirmed') {
      if (currentOrder.paymentStatus === 'reported_pending_verification'
        || String(currentOrder.paymentMethod || '').toLowerCase().includes('chuyển khoản')) {
        updates.paymentStatus = 'paid';
      }
    }

    const order = await Order.findByIdAndUpdate(req.params.id, updates, { new: true });
    if (!order) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng.' });
    }

    logSecurityEvent({
      event: 'ORDER_STATUS_UPDATED',
      severity: 'INFO',
      category: 'ORDER',
      outcome: 'SUCCESS',
      req,
      target: orderTarget,
      detail: {
        from: currentOrder.status,
        to: status,
        paymentStatus: order.paymentStatus,
      },
    });

    if (currentOrder.status !== status && ['confirmed', 'completed', 'cancelled'].includes(status)) {
      sendOrderStatusEmail(order, status);
    }

    res.json({ success: true, order, message: `Đã cập nhật trạng thái đơn thành: ${status}` });
  } catch (error) {
    next(error);
  }
});

// DELETE /api/orders/:id - Xóa đơn hàng (Chỉ Quản trị viên)
router.delete('/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const order = await Order.findByIdAndDelete(req.params.id);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng để xóa.' });
    }

    logSecurityEvent({
      event: 'ORDER_DELETED',
      severity: 'WARN',
      category: 'ORDER',
      outcome: 'SUCCESS',
      req,
      target: { type: 'order', id: order.orderCode || String(order._id) },
      detail: { stayName: order.stayName, guestEmail: order.guestEmail },
    });

    res.json({ success: true, message: 'Đã xóa đơn hàng thành công.' });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
