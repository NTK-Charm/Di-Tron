const crypto = require('crypto');
const express = require('express');
const router = express.Router();
const Order = require('../models/Order');
const Stay = require('../models/Stay');
const { requireAuth, requireRole } = require('../middleware/auth');
const { orderLimiter, isValidSingleEmail } = require('../middleware/security');
const { sendOrderStatusEmail } = require('../services/mailService');
const { logSecurityEvent } = require('../services/auditLogger');
const {
  todayVietnamKey,
  nowVietnamMinutes,
  bookingMinutes,
  validDate,
  validTime,
  stayNights,
  resolveMaxGuests,
  parseGuestCount,
  findBlockedDateConflict,
  hasCleaningBufferConflict,
} = require('../services/bookingUtils');
const { getSystemConfig } = require('../services/configService');
const {
  withStayAndVoucherLock,
} = require('../services/lockService');
const {
  normalizeVoucherCode,
  validateVoucher,
  reserveVoucherForOrder,
  markVoucherUsed,
  releaseVoucherForOrder,
} = require('../services/voucherService');
const { expireStalePendingOrders } = require('../services/orderExpiry');

const PAYMENT_METHOD_RULES = {
  'Chuyển khoản ngân hàng': {
    label: 'Chuyển khoản ngân hàng',
    initialStatus: 'pending',
    initialPaymentStatus: 'reported_pending_verification',
  },
  'Thanh toán khi nhận phòng (COD)': {
    label: 'Thanh toán khi nhận phòng (COD)',
    initialStatus: 'pending',
    initialPaymentStatus: 'unpaid',
  },
  'Thanh toán sandbox': {
    label: 'Thanh toán sandbox',
    initialStatus: 'confirmed',
    initialPaymentStatus: 'paid',
  },
  sandbox: {
    label: 'Thanh toán sandbox',
    initialStatus: 'confirmed',
    initialPaymentStatus: 'paid',
  },
};

const VALID_STATUS_TRANSITIONS = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['completed', 'cancelled'],
  cancelled: [],
  completed: [],
  expired: [],
};

// Sinh mã đơn khó đoán: OD-YYYYMMDD-XXXXXXXX (chống Enumeration)
const generateOrderCode = () => {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomHex = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `OD-${dateStr}-${randomHex}`;
};

// GET /api/orders - Lấy danh sách đơn đặt phòng theo phạm vi quyền
router.get('/', requireAuth, async (req, res, next) => {
  try {
    await expireStalePendingOrders();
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

// POST /api/orders - Tạo đơn đặt phòng mới (Bắt buộc đăng nhập, tách quyền admin, server tự tính tiền & chống double booking)
router.post('/', requireAuth, orderLimiter, async (req, res, next) => {
  try {
    // Theo NIST SP 800-53 Rev. 5 AC-5 / AC-6(2): tài khoản quản trị không dùng để đặt phòng
    if (req.user.role === 'admin') {
      logSecurityEvent({
        event: 'ORDER_ADMIN_BOOKING_BLOCKED',
        severity: 'WARN',
        category: 'ORDER',
        outcome: 'BLOCKED',
        req,
      });
      return res.status(403).json({
        success: false,
        message: 'Tài khoản quản trị không được dùng để đặt phòng. Vui lòng sử dụng tài khoản khách hàng riêng.',
      });
    }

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

    const config = await getSystemConfig();
    const canonicalGuestEmail = req.user.email;

    const arrivalTime = checkinTime || config.defaultCheckinTime;
    const departureTime = checkoutTime || config.defaultCheckoutTime;

    if (!validDate(checkin) || !validDate(checkout) || checkout <= checkin
      || !validTime(arrivalTime) || !validTime(departureTime)) {
      return res.status(400).json({ success: false, message: 'Ngày hoặc giờ nhận/trả phòng không hợp lệ.' });
    }

    const checkinUtcMs = Date.parse(`${checkin}T${arrivalTime}:00+07:00`);
    if (checkin < todayVietnamKey() || (Number.isFinite(checkinUtcMs) && checkinUtcMs <= Date.now())) {
      return res.status(400).json({ success: false, message: 'Thời điểm nhận phòng không thể ở quá khứ.' });
    }

    const serverRooms = rooms !== undefined ? Number(rooms) : 1;
    if (!Number.isInteger(serverRooms) || serverRooms < 1 || serverRooms > 20) {
      return res.status(400).json({ success: false, message: 'Số lượng phòng không hợp lệ (1–20).' });
    }

    const rawPaymentMethod = typeof paymentMethod === 'string' && paymentMethod.trim()
      ? paymentMethod.trim()
      : 'Thanh toán khi nhận phòng (COD)';
    const paymentRule = PAYMENT_METHOD_RULES[rawPaymentMethod];
    if (!paymentRule) {
      return res.status(400).json({
        success: false,
        message: 'Phương thức thanh toán không hợp lệ.',
      });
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

    const canonicalOwner = String(bookedStay.ownerEmail || '').trim().toLowerCase();
    // Chặn chủ nhà tự đặt chỗ nghỉ của chính mình (tránh thao túng lịch / đánh giá ảo)
    if (canonicalOwner && req.user.email === canonicalOwner) {
      logSecurityEvent({
        event: 'ORDER_SELF_BOOKING_BLOCKED',
        severity: 'WARN',
        category: 'ORDER',
        outcome: 'BLOCKED',
        req,
        target: { type: 'stay', id: String(bookedStay._id), name: bookedStay.name },
      });
      return res.status(400).json({
        success: false,
        message: 'Bạn không thể tự đặt chỗ nghỉ của chính mình.',
      });
    }

    // Kiểm tra tồn kho đơn vị (mỗi chỗ nghỉ hiện quản lý 1 lịch đặt nguyên căn)
    const maxUnits = Math.max(1, Number(bookedStay.totalRooms) || 1);
    if (serverRooms > maxUnits) {
      return res.status(400).json({
        success: false,
        message: `Chỗ nghỉ này chỉ có tối đa ${maxUnits} đơn vị đặt phòng cùng lúc.`,
      });
    }

    // Kiểm tra sức chứa tối đa của chỗ nghỉ
    const maxGuests = resolveMaxGuests(bookedStay);
    const hasGuestsField = guests !== undefined && guests !== null && String(guests).trim() !== '';
    const guestCount = hasGuestsField ? parseGuestCount(guests) : Math.min(2, maxGuests);
    if (!guestCount || guestCount < 1) {
      return res.status(400).json({ success: false, message: 'Số lượng khách không hợp lệ.' });
    }
    if (guestCount > maxGuests) {
      logSecurityEvent({
        event: 'ORDER_CAPACITY_EXCEEDED',
        severity: 'WARN',
        category: 'ORDER',
        outcome: 'BLOCKED',
        req,
        target: { type: 'stay', id: String(bookedStay._id), name: bookedStay.name },
        detail: { guestCount, maxGuests },
      });
      return res.status(400).json({
        success: false,
        message: `Số lượng khách (${guestCount}) vượt quá sức chứa tối đa của chỗ nghỉ (${maxGuests} khách).`,
      });
    }

    const normalizedVoucher = voucherCode ? normalizeVoucherCode(voucherCode) : '';

    const serverNights = stayNights(checkin, checkout);
    if (!serverNights || serverNights > 365) {
      return res.status(400).json({ success: false, message: 'Số đêm lưu trú không hợp lệ (1–365).' });
    }

    await expireStalePendingOrders();

    const canonicalStayId = String(bookedStay._id);
    const runBookingCriticalSection = async () => {
      // Kiểm tra ngày đã bị chủ nhà khóa
      const blockedHit = findBlockedDateConflict(bookedStay, checkin, serverNights);
      if (blockedHit) {
        logSecurityEvent({
          event: 'ORDER_BLOCKED_DATE_CONFLICT',
          severity: 'WARN',
          category: 'ORDER',
          outcome: 'BLOCKED',
          req,
          target: { type: 'stay', id: canonicalStayId, name: bookedStay.name },
          detail: { checkin, checkout, blockedDate: blockedHit },
        });
        return {
          status: 409,
          body: { success: false, message: `Ngày ${blockedHit} đã bị chủ nhà khóa lịch.` },
        };
      }

      // Kiểm tra trùng lịch & khoảng đệm dọn phòng theo cấu hình sàn
      const existingOrders = await Order.find({});
      const conflict = hasCleaningBufferConflict({
        stay: bookedStay,
        orders: existingOrders,
        checkin,
        checkout,
        checkinTime: arrivalTime,
        checkoutTime: departureTime,
        cleaningBufferMinutes: config.cleaningBufferMinutes,
        defaultCheckinTime: config.defaultCheckinTime,
        defaultCheckoutTime: config.defaultCheckoutTime,
      });

      if (conflict) {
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
            message: `Lịch đặt phòng cần cách lịch khách trước/sau ít nhất ${config.cleaningBufferMinutes} phút để dọn dẹp.`,
          },
        };
      }

      // Tính toàn bộ tiền phía server — không tin giá/giảm giá từ client
      const nightlyPrice = Number(bookedStay.price) || 0;
      const roomSubtotal = nightlyPrice * serverNights * serverRooms;
      const serviceFee = serverNights * config.serviceFeePerNight;

      // Kiểm tra mã voucher động dưới khóa withVoucherLock (chống Race Condition vượt quota)
      let voucherResult = null;
      if (normalizedVoucher) {
        voucherResult = await validateVoucher({
          code: normalizedVoucher,
          userId: req.user._id,
          userEmail: canonicalGuestEmail,
          roomSubtotal,
          stayTypes: bookedStay.type ? [bookedStay.type] : [],
        });
        if (!voucherResult.valid) {
          logSecurityEvent({
            event: 'ORDER_INVALID_VOUCHER_BLOCKED',
            severity: 'WARN',
            category: 'ORDER',
            outcome: 'BLOCKED',
            req,
            detail: { voucherCode: normalizedVoucher, reason: voucherResult.reason },
          });
          logSecurityEvent({
            event: 'VOUCHER_REJECTED',
            severity: 'WARN',
            category: 'VOUCHER',
            outcome: 'BLOCKED',
            req,
            target: { type: 'voucher', code: normalizedVoucher },
            detail: { reason: voucherResult.reason, context: 'ORDER_CREATE' },
          });
          return {
            status: voucherResult.httpStatus,
            body: { success: false, message: voucherResult.message, reason: voucherResult.reason },
          };
        }
      }

      const serverDiscount = voucherResult ? voucherResult.discountAmount : 0;
      const serverTotal = Math.max(0, roomSubtotal + serviceFee - serverDiscount);

      // Hoa hồng tính công bằng trên tiền phòng sau giảm giá (không đánh phí chồng lên phí dịch vụ)
      const netRoomRevenue = Math.max(0, roomSubtotal - serverDiscount);
      const commissionRate = config.platformCommissionRate;
      const commissionAmount = Math.round(netRoomRevenue * commissionRate);
      const hostNetAmount = Math.max(0, netRoomRevenue - commissionAmount);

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

      // Hold TTL 2 mức tối ưu cho cả hai bên (luôn không vượt quá thời điểm nhận phòng)
      let expiresAt;
      if (paymentRule.initialStatus === 'pending') {
        const rawDeadlineMs = paymentRule.label === 'Chuyển khoản ngân hàng'
          ? Date.now() + config.pendingHoldMinutes * 60000
          : Date.now() + config.codHoldHours * 3600000;
        expiresAt = new Date(Number.isFinite(checkinUtcMs)
          ? Math.min(rawDeadlineMs, checkinUtcMs)
          : rawDeadlineMs);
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
        guests: `${guestCount} khách`,
        roomSubtotal,
        serviceFee,
        total: serverTotal,
        voucherCode: voucherResult ? normalizedVoucher : '',
        discountAmount: serverDiscount,
        commissionRate,
        commissionAmount,
        hostNetAmount,
        paymentMethod: paymentRule.label,
        paymentStatus: paymentRule.initialPaymentStatus,
        status: paymentRule.initialStatus,
        ...(expiresAt ? { expiresAt } : {}),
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

      if (voucherResult) {
        try {
          await reserveVoucherForOrder({
            voucher: voucherResult.voucherDoc,
            orderId: order._id,
            userId: req.user._id,
            userEmail: canonicalGuestEmail,
            discountAmount: serverDiscount,
          });
        } catch (voucherErr) {
          // Bù trừ khi trừ quota voucher thất bại (không xóa cứng Order)
          await Order.findByIdAndUpdate(order._id, {
            status: 'cancelled',
            paymentStatus: 'not_required',
            cancelledAt: new Date(),
            cancelledBy: 'system_rollback',
          });
          logSecurityEvent({
            event: 'ORDER_VOUCHER_RESERVE_FAILED',
            severity: 'CRITICAL',
            category: 'ORDER',
            outcome: 'FAILED',
            req,
            target: { type: 'order', id: orderCode, voucherCode: normalizedVoucher },
            detail: { message: voucherErr?.message || 'Unknown voucher reservation error' },
          });
          throw voucherErr;
        }

        let redemptionStatus = 'reserved';
        if (order.status === 'confirmed') {
          try {
            await markVoucherUsed(order._id);
            redemptionStatus = 'used';
          } catch (markErr) {
            logSecurityEvent({
              event: 'VOUCHER_MARK_USED_FAILED',
              severity: 'CRITICAL',
              category: 'VOUCHER',
              outcome: 'FAILED',
              req,
              target: { type: 'voucher', code: normalizedVoucher, orderId: orderCode },
              detail: { message: markErr?.message || 'Unknown markVoucherUsed error' },
            });
          }
        }
        logSecurityEvent({
          event: 'VOUCHER_APPLIED',
          severity: 'INFO',
          category: 'VOUCHER',
          outcome: 'SUCCESS',
          req,
          target: { type: 'voucher', code: normalizedVoucher, orderId: orderCode },
          detail: {
            discountAmount: serverDiscount,
            redemptionStatus,
          },
        });
      }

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
          roomSubtotal,
          serviceFee,
          total: serverTotal,
          commissionRate,
          commissionAmount,
          hostNetAmount,
          voucherCode: order.voucherCode,
          discountAmount: serverDiscount,
          paymentMethod: order.paymentMethod,
          status: order.status,
          expiresAt: order.expiresAt || null,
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
    };

    // Thứ tự khóa cố định: stay:* -> voucher:* (dùng chung lock với orderExpiry & PUT status)
    const result = await withStayAndVoucherLock(canonicalStayId, normalizedVoucher, runBookingCriticalSection);

    if (result.status === 201 && result.order) {
      sendOrderStatusEmail(result.order, 'created', config);
    }

    return res.status(result.status).json(result.body);
  } catch (error) {
    next(error);
  }
});

// PUT /api/orders/:id/status - Cập nhật trạng thái đơn hàng (RBAC + Ownership + State Machine + Atomic Lock)
router.put('/:id/status', requireAuth, async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!['confirmed', 'pending', 'cancelled', 'completed'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Trạng thái đơn hàng không hợp lệ.' });
    }

    await expireStalePendingOrders();
    const config = await getSystemConfig();
    const preOrder = await Order.findById(req.params.id).catch(() => null);
    if (!preOrder) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng.' });
    }

    const result = await withStayAndVoucherLock(preOrder.stayId, preOrder.voucherCode, async () => {
      const currentOrder = await Order.findById(req.params.id).catch(() => null);
      if (!currentOrder) {
        return { status: 404, body: { success: false, message: 'Không tìm thấy đơn hàng.' } };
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
        return { status: 403, body: { success: false, message: 'Bạn không có quyền cập nhật đơn hàng này.' } };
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
        return { status: 403, body: { success: false, message: 'Khách hàng chỉ được phép hủy đơn đặt phòng của mình.' } };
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
        return {
          status: 400,
          body: {
            success: false,
            message: `Không thể chuyển trạng thái đơn từ "${currentOrder.status}" sang "${status}".`,
          },
        };
      }

      // Khách chỉ được tự hủy đơn trước giờ nhận phòng
      if (status === 'cancelled' && !isAdmin && !isStayOwner) {
        const checkinAtMinutes = bookingMinutes(currentOrder.checkin, currentOrder.checkinTime || config.defaultCheckinTime);
        if (Number.isFinite(checkinAtMinutes) && nowVietnamMinutes() >= checkinAtMinutes) {
          logSecurityEvent({
            event: 'ORDER_CANCEL_CUTOFF_BLOCKED',
            severity: 'WARN',
            category: 'ORDER',
            outcome: 'BLOCKED',
            req,
            target: orderTarget,
            detail: { checkin: currentOrder.checkin, checkinTime: currentOrder.checkinTime || config.defaultCheckinTime },
          });
          return {
            status: 400,
            body: {
              success: false,
              message: 'Đã đến hoặc qua giờ nhận phòng, bạn không thể tự hủy đơn. Vui lòng liên hệ chủ nhà.',
            },
          };
        }
      }

      const updates = { status };
      if (status === 'confirmed') {
        if (currentOrder.paymentStatus === 'reported_pending_verification'
          || String(currentOrder.paymentMethod || '').toLowerCase().includes('chuyển khoản')) {
          updates.paymentStatus = 'paid';
        }
      } else if (status === 'completed') {
        if (currentOrder.paymentStatus === 'unpaid' || currentOrder.paymentStatus === 'reported_pending_verification') {
          updates.paymentStatus = 'paid';
        }
      } else if (status === 'cancelled') {
        updates.cancelledAt = new Date();
        updates.cancelledBy = isAdmin ? 'admin' : isStayOwner ? 'owner' : 'guest';
        if (currentOrder.paymentStatus === 'paid') {
          updates.paymentStatus = 'refund_pending';
        } else if (['unpaid', 'reported_pending_verification'].includes(currentOrder.paymentStatus)) {
          updates.paymentStatus = 'not_required';
        }
      }

      const order = await Order.findOneAndUpdate(
        { _id: currentOrder._id, status: currentOrder.status },
        updates,
        { new: true },
      );
      if (!order) {
        return {
          status: 409,
          body: { success: false, message: 'Trạng thái đơn vừa thay đổi bởi thao tác khác. Vui lòng tải lại.' },
        };
      }

      if (status === 'confirmed' || status === 'completed') {
        await markVoucherUsed(order._id);
      } else if (status === 'cancelled') {
        await releaseVoucherForOrder(order._id, req, 'ORDER_CANCELLED');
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

      return {
        status: 200,
        order,
        previousStatus: currentOrder.status,
        body: { success: true, order, message: `Đã cập nhật trạng thái đơn thành: ${status}` },
      };
    });

    if (result.status === 200 && result.order && result.previousStatus !== status && ['confirmed', 'completed', 'cancelled'].includes(status)) {
      sendOrderStatusEmail(result.order, status, config);
    }

    return res.status(result.status).json(result.body);
  } catch (error) {
    next(error);
  }
});

// PUT /api/orders/:id/refund - Đánh dấu đã hoàn tiền cho đơn đã hủy/hết hạn đang chờ hoàn tiền (Chủ nhà / Quản trị viên)
router.put('/:id/refund', requireAuth, requireRole('owner', 'admin'), async (req, res, next) => {
  try {
    await expireStalePendingOrders();
    const currentOrder = await Order.findById(req.params.id).catch(() => null);
    if (!currentOrder) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng.' });
    }

    const orderTarget = { type: 'order', id: currentOrder.orderCode || String(currentOrder._id) };
    const isAdmin = req.user.role === 'admin';
    const isStayOwner = req.user.role === 'owner'
      && String(currentOrder.ownerEmail || '').toLowerCase() === req.user.email;

    if (!isAdmin && !isStayOwner) {
      logSecurityEvent({
        event: 'ORDER_ACCESS_DENIED',
        severity: 'WARN',
        category: 'ORDER',
        outcome: 'BLOCKED',
        req,
        target: orderTarget,
        detail: { action: 'REFUND' },
      });
      return res.status(403).json({ success: false, message: 'Bạn không có quyền xác nhận hoàn tiền cho đơn hàng này.' });
    }

    if (!['cancelled', 'expired'].includes(currentOrder.status) || currentOrder.paymentStatus !== 'refund_pending') {
      return res.status(400).json({
        success: false,
        message: 'Chỉ đơn đã hủy hoặc hết hạn đang ở trạng thái Chờ hoàn tiền mới được đánh dấu Đã hoàn tiền.',
      });
    }

    const order = await Order.findOneAndUpdate(
      { _id: currentOrder._id, paymentStatus: 'refund_pending' },
      {
        paymentStatus: 'refunded',
        refundedAt: new Date(),
        refundedBy: req.user.email,
      },
      { new: true },
    );
    if (!order) {
      return res.status(409).json({ success: false, message: 'Đơn hàng vừa được xử lý hoàn tiền trước đó.' });
    }

    logSecurityEvent({
      event: 'ORDER_REFUND_COMPLETED',
      severity: 'INFO',
      category: 'ORDER',
      outcome: 'SUCCESS',
      req,
      target: orderTarget,
      detail: { amount: order.total, paymentMethod: order.paymentMethod },
    });
        const config = await getSystemConfig();
    sendOrderStatusEmail(order, 'refunded', config);
    
    res.json({ success: true, order, message: `Đã xác nhận hoàn tiền cho đơn ${order.orderCode}.` });
  } catch (error) {
    next(error);
  }
});

// DELETE /api/orders/:id - Không cho phép xóa cứng bản ghi đơn hàng (bảo toàn đối soát & Audit)
router.delete('/:id', requireAuth, requireRole('admin'), async (req, res) => {
  logSecurityEvent({
    event: 'ORDER_HARD_DELETE_BLOCKED',
    severity: 'WARN',
    category: 'ORDER',
    outcome: 'BLOCKED',
    req,
    target: { type: 'order', id: String(req.params.id) },
  });
  return res.status(405).json({
    success: false,
    message: 'Không hỗ trợ xóa cứng đơn hàng để đảm bảo toàn vẹn đối soát và kiểm toán. Vui lòng chuyển trạng thái sang hủy đơn.',
  });
});

module.exports = router;
