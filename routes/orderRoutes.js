const express = require('express');
const router = express.Router();
const Order = require('../models/Order');
const Stay = require('../models/Stay');
const { sendOrderStatusEmail } = require('../services/mailService');

// Helper sinh mã đơn hàng ngẫu nhiên: OD-YYYYMMDD-XXXX
const generateOrderCode = () => {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
  return `OD-${dateStr}-${randomSuffix}`;
};

const bookingMinutes = (date, time) => {
  const [year, month, day] = date.split('-').map(Number);
  const [hours, minutes] = time.split(':').map(Number);
  return Date.UTC(year, month - 1, day, hours, minutes) / 60000;
};

// GET /api/orders - Lấy danh sách đơn đặt phòng
router.get('/', async (req, res) => {
  try {
    const { guestEmail, ownerEmail } = req.query;
    const filter = {};

    if (guestEmail) {
      filter.guestEmail = guestEmail.trim().toLowerCase();
    }
    if (ownerEmail) {
      filter.ownerEmail = ownerEmail.trim().toLowerCase();
    }

    const orders = await Order.find(filter).sort({ createdAt: -1 });
    res.json({ success: true, count: orders.length, orders });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/orders - Tạo đơn đặt phòng mới
router.post('/', async (req, res) => {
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
      nights,
      rooms,
      guests,
      total,
      paymentMethod,
      note,
      invoiceRequested,
      invoiceInfo,
      ownerEmail,
      voucherCode,
      discountAmount,
    } = req.body;

    if (!stayName || !guestName || !guestEmail || !phone || !checkin || !checkout || total === undefined) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng cung cấp đầy đủ thông tin đặt phòng (chỗ ở, người đặt, ngày nhận/trả phòng, tổng tiền).',
      });
    }

    const arrivalTime = checkinTime || '14:00';
    const departureTime = checkoutTime || '11:00';
    const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value)
      && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
    const validTime = value => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
    if (!validDate(checkin) || !validDate(checkout) || checkout <= checkin
      || !validTime(arrivalTime) || !validTime(departureTime)) {
      return res.status(400).json({ success: false, message: 'Ngày hoặc giờ nhận/trả phòng không hợp lệ.' });
    }

    if (invoiceRequested && (!invoiceInfo?.companyName?.trim()
      || !invoiceInfo?.taxCode?.trim()
      || !invoiceInfo?.address?.trim()
      || !invoiceInfo?.email?.trim())) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập đầy đủ thông tin xuất hóa đơn VAT.' });
    }

    const requestedStart = bookingMinutes(checkin, arrivalTime);
    const requestedEnd = bookingMinutes(checkout, departureTime);
    const belongsToRequestedStay = existing => {
      const requestedStayId = String(stayId || '');
      const existingStayId = String(existing.stayId || '');
      if (requestedStayId && existingStayId) return requestedStayId === existingStayId;
      if ((existing.stayName || existing.stay) !== stayName) return false;
      const requestedOwner = String(ownerEmail || '').trim().toLowerCase();
      const existingOwner = String(existing.ownerEmail || '').trim().toLowerCase();
      return !requestedOwner || !existingOwner || requestedOwner === existingOwner;
    };
    const existingOrders = await Order.find({});
    const hasCleaningGap = existingOrders
      .filter(existing => belongsToRequestedStay(existing)
        && !['cancelled', 'Đã hủy'].includes(existing.status))
      .every(existing => {
        const existingCheckin = existing.checkin || existing.arrival;
        const existingCheckout = existing.checkout || existing.departure;
        if (!existingCheckin || !existingCheckout) return true;
        const existingStart = bookingMinutes(existingCheckin, existing.checkinTime || '14:00');
        const existingEnd = bookingMinutes(existingCheckout, existing.checkoutTime || '11:00');
        if (!Number.isFinite(existingStart) || !Number.isFinite(existingEnd)) return true;
        return requestedStart >= existingEnd + 120 || requestedEnd + 120 <= existingStart;
      });
    if (!hasCleaningGap) {
      return res.status(409).json({
        success: false,
        message: 'Lịch đặt phòng cần cách lịch khách trước/sau ít nhất 2 tiếng để dọn dẹp.',
      });
    }

    const stayCriteria = { name: stayName.trim() };
    if (ownerEmail) stayCriteria.ownerEmail = ownerEmail.trim().toLowerCase();
    const bookedStay = await Stay.findOne(stayCriteria);
    const staySnapshot = bookedStay ? {
      stayId: String(bookedStay._id),
      name: bookedStay.name,
      type: bookedStay.type,
      place: bookedStay.place,
      detail: bookedStay.detail,
      image: bookedStay.image,
      features: bookedStay.features,
      price: Number(bookedStay.price) || 0,
    } : undefined;

    const orderCode = generateOrderCode();

    const isBankTransfer = String(paymentMethod || '').toLowerCase().includes('chuyển khoản');
    const order = await Order.create({
      orderCode,
      stayName: stayName.trim(),
      stayId: stayId || null,
      staySnapshot,
      guestName: guestName.trim(),
      guestEmail: guestEmail.trim().toLowerCase(),
      phone: phone.trim(),
      checkin,
      checkout,
      checkinTime: arrivalTime,
      checkoutTime: departureTime,
      nights: Number(nights) || 1,
      rooms: Number(rooms) || 1,
      guests: guests || '2 khách',
      total: Number(total),
      voucherCode: voucherCode ? String(voucherCode).trim().toUpperCase() : '',
      discountAmount: Math.max(0, Number(discountAmount) || 0),
      paymentMethod: paymentMethod || 'sandbox',
      paymentStatus: isBankTransfer
        ? 'reported_pending_verification'
        : 'not_required',
      status: isBankTransfer ? 'pending' : 'confirmed',
      note: note ? note.trim() : '',
      invoiceRequested: Boolean(invoiceRequested),
      invoiceInfo: invoiceRequested ? {
        companyName: invoiceInfo.companyName.trim(),
        taxCode: invoiceInfo.taxCode.trim(),
        address: invoiceInfo.address.trim(),
        email: invoiceInfo.email.trim().toLowerCase(),
      } : undefined,
      ownerEmail: ownerEmail ? ownerEmail.trim().toLowerCase() : '',
    });

    // Gửi email sau khi đặt phòng (chạy nền để không làm chậm API)
    sendOrderStatusEmail(order, 'created');

    res.status(201).json({
      success: true,
      order,
      message: `Đặt phòng thành công! Mã đơn hàng: ${orderCode}`,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// PUT /api/orders/:id/status - Cập nhật trạng thái đơn hàng (xác nhận, hoàn thành, hủy)
router.put('/:id/status', async (req, res) => {
  try {
    const { status } = req.body;
    if (!['confirmed', 'pending', 'cancelled', 'completed'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Trạng thái đơn hàng không hợp lệ.' });
    }

    const currentOrder = await Order.findById(req.params.id);
    if (!currentOrder) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng.' });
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

    // Chỉ gửi mail khi trạng thái thực sự thay đổi và thuộc 3 mốc cần báo
    if (currentOrder.status !== status && ['confirmed', 'completed', 'cancelled'].includes(status)) {
      sendOrderStatusEmail(order, status);
    }

    res.json({ success: true, order, message: `Đã cập nhật trạng thái đơn thành: ${status}` });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// DELETE /api/orders/:id - Xóa đơn hàng
router.delete('/:id', async (req, res) => {
  try {
    const order = await Order.findByIdAndDelete(req.params.id);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng để xóa.' });
    }
    res.json({ success: true, message: 'Đã xóa đơn hàng thành công.' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
