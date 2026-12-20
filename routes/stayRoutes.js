const express = require('express');
const router = express.Router();
const Stay = require('../models/Stay');
const Order = require('../models/Order');
const { requireAuth, optionalAuth, requireRole } = require('../middleware/auth');
const { escapeRegex, isSafeImageSource, isValidSingleEmail } = require('../middleware/security');
const { logSecurityEvent } = require('../services/auditLogger');

const ALLOWED_STAY_UPDATE_FIELDS = [
  'name',
  'type',
  'place',
  'detail',
  'maxGuests',
  'beds',
  'singleBeds',
  'doubleBeds',
  'amenities',
  'price',
  'image',
  'images',
  'badge',
  'features',
  'status',
  'blockedDates',
];

function validateStayImages(images, coverImage) {
  if (coverImage !== undefined && coverImage !== '') {
    if (!isSafeImageSource(coverImage) || coverImage.length > 6 * 1024 * 1024) {
      return 'Ảnh đại diện phải là URL http(s) hoặc ảnh JPEG/PNG/WebP hợp lệ (tối đa 6 MB).';
    }
  }

  if (images === undefined) return null;
  if (!Array.isArray(images) || images.length > 5) {
    return 'Mỗi chỗ nghỉ chỉ được có tối đa 5 ảnh.';
  }
  if (images.some((image) => !isSafeImageSource(image) || image.length > 6 * 1024 * 1024)) {
    return 'Ảnh không hợp lệ (chỉ chấp nhận URL http(s) hoặc JPEG/PNG/WebP) hoặc dung lượng quá lớn.';
  }
  if (images.reduce((total, image) => total + image.length, 0) > 12 * 1024 * 1024) {
    return 'Tổng dung lượng ảnh không được vượt quá 12 MB.';
  }
  if (images.length && coverImage && !images.includes(coverImage)) {
    return 'Ảnh đại diện phải nằm trong danh sách ảnh của chỗ nghỉ.';
  }
  return null;
}

function canManageStay(user, stay) {
  if (!user || !stay) return false;
  if (user.role === 'admin') return true;
  return user.role === 'owner' && String(stay.ownerEmail || '').toLowerCase() === user.email;
}

function orderBelongsToStay(order, stay) {
  const stayId = String(stay._id || '');
  const orderStayId = String(order.stayId || '');
  if (stayId && orderStayId) return stayId === orderStayId;
  if ((order.stayName || order.stay) !== stay.name) return false;
  const stayOwner = String(stay.ownerEmail || '').trim().toLowerCase();
  const orderOwner = String(order.ownerEmail || '').trim().toLowerCase();
  return !stayOwner || !orderOwner || stayOwner === orderOwner;
}

// GET /api/stays - Lấy danh sách chỗ ở có bộ lọc
router.get('/', optionalAuth, async (req, res, next) => {
  try {
    const { destination, place, type, minPrice, maxPrice, amenities, ownerEmail, q, includeHidden } = req.query;
    const filter = {};

    const normalizedOwnerEmail = typeof ownerEmail === 'string' ? ownerEmail.trim().toLowerCase() : '';
    const canSeeHidden = includeHidden === 'true'
      && req.user
      && (req.user.role === 'admin'
        || (req.user.role === 'owner' && normalizedOwnerEmail && normalizedOwnerEmail === req.user.email));

    if (!canSeeHidden) {
      filter.status = 'active';
    }

    if (normalizedOwnerEmail) {
      filter.ownerEmail = normalizedOwnerEmail;
    }

    const targetPlace = typeof (destination || place) === 'string' ? (destination || place).trim() : '';
    if (targetPlace) {
      filter.place = { $regex: escapeRegex(targetPlace.slice(0, 100)), $options: 'i' };
    }

    if (typeof type === 'string' && type.trim() && type !== 'Tất cả') {
      filter.type = type.trim();
    }

    if (minPrice !== undefined && minPrice !== '' || maxPrice !== undefined && maxPrice !== '') {
      filter.price = {};
      if (minPrice !== undefined && minPrice !== '') {
        const min = Number(minPrice);
        if (!Number.isFinite(min) || min < 0) {
          return res.status(400).json({ success: false, message: 'Giá tối thiểu không hợp lệ.' });
        }
        filter.price.$gte = min;
      }
      if (maxPrice !== undefined && maxPrice !== '') {
        const max = Number(maxPrice);
        if (!Number.isFinite(max) || max < 0) {
          return res.status(400).json({ success: false, message: 'Giá tối đa không hợp lệ.' });
        }
        filter.price.$lte = max;
      }
    }

    if (typeof amenities === 'string' && amenities.trim()) {
      const list = amenities.split(',').map((a) => a.trim()).filter(Boolean).slice(0, 10);
      if (list.length) filter.amenities = { $all: list };
    }

    if (typeof q === 'string' && q.trim()) {
      const safePattern = escapeRegex(q.trim().slice(0, 100));
      filter.$or = [
        { name: { $regex: safePattern, $options: 'i' } },
        { place: { $regex: safePattern, $options: 'i' } },
        { features: { $regex: safePattern, $options: 'i' } },
      ];
    }

    const stays = await Stay.find(filter).sort({ rating: -1, createdAt: -1 });
    res.json({ success: true, count: stays.length, stays });
  } catch (error) {
    next(error);
  }
});

// GET /api/stays/:id/availability - Lịch bận & ngày khóa công khai (KHÔNG trả PII khách hàng)
router.get('/:id/availability', optionalAuth, async (req, res, next) => {
  try {
    const stay = await Stay.findById(req.params.id);
    if (!stay || (stay.status !== 'active' && !canManageStay(req.user, stay))) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy chỗ nghỉ.' });
    }

    const allOrders = await Order.find({});
    const bookedSlots = allOrders
      .filter((order) => orderBelongsToStay(order, stay) && !['cancelled', 'Đã hủy'].includes(order.status))
      .map((order) => ({
        checkin: order.checkin || order.arrival,
        checkout: order.checkout || order.departure,
        checkinTime: order.checkinTime || '14:00',
        checkoutTime: order.checkoutTime || '11:00',
      }))
      .filter((slot) => slot.checkin && slot.checkout);

    res.json({
      success: true,
      stayId: String(stay._id),
      blockedDates: Array.isArray(stay.blockedDates) ? stay.blockedDates : [],
      bookedSlots,
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/stays/:id - Xem chi tiết một chỗ nghỉ
router.get('/:id', optionalAuth, async (req, res, next) => {
  try {
    const stay = await Stay.findById(req.params.id);
    if (!stay || (stay.status !== 'active' && !canManageStay(req.user, stay))) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy chỗ nghỉ.' });
    }
    res.json({ success: true, stay });
  } catch (error) {
    next(error);
  }
});

// POST /api/stays - Thêm chỗ nghỉ mới (Chủ nhà / Quản trị viên)
router.post('/', requireAuth, requireRole('owner', 'admin'), async (req, res, next) => {
  try {
    const {
      name, type, place, detail, maxGuests, beds, singleBeds, doubleBeds,
      amenities, price, image, images, badge, features, ownerEmail,
    } = req.body;

    if (typeof name !== 'string' || !name.trim() || typeof place !== 'string' || !place.trim() || price === undefined) {
      return res.status(400).json({ success: false, message: 'Vui lòng điền đủ tên chỗ ở, địa điểm và giá tiền.' });
    }

    const numericPrice = Number(price);
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      return res.status(400).json({ success: false, message: 'Giá phòng mỗi đêm phải là số dương hợp lệ.' });
    }

    const coverImage = image || 'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1000&q=85';
    const imageError = validateStayImages(images, coverImage);
    if (imageError) {
      return res.status(400).json({ success: false, message: imageError });
    }

    const assignedOwnerEmail = req.user.role === 'admin' && typeof ownerEmail === 'string' && isValidSingleEmail(ownerEmail)
      ? ownerEmail.trim().toLowerCase()
      : req.user.email;

    const stay = await Stay.create({
      name: name.trim().slice(0, 120),
      type: typeof type === 'string' && type.trim() ? type.trim().slice(0, 60) : 'Homestay',
      place: place.trim().slice(0, 120),
      detail: typeof detail === 'string' && detail.trim()
        ? detail.trim().slice(0, 200)
        : `${Number(maxGuests) || 2} khách · ${Number(singleBeds) || 0} giường đơn · ${Number(doubleBeds) || Number(beds) || 0} giường đôi`,
      maxGuests: Number(maxGuests) > 0 ? Math.min(20, Math.floor(Number(maxGuests))) : undefined,
      beds: Number(beds) > 0 ? Math.floor(Number(beds)) : ((Number(singleBeds) || 0) + (Number(doubleBeds) || 0) || undefined),
      singleBeds: Math.max(0, Math.floor(Number(singleBeds) || 0)),
      doubleBeds: Math.max(0, Math.floor(Number(doubleBeds) || 0)),
      amenities: Array.isArray(amenities) ? amenities.filter((a) => typeof a === 'string').slice(0, 20) : ['wifi'],
      price: Math.round(numericPrice),
      image: coverImage,
      ...(images !== undefined && { images }),
      path: '',
      badge: typeof badge === 'string' ? badge.trim().slice(0, 40) : 'Mới',
      features: typeof features === 'string' && features.trim() ? features.trim().slice(0, 300) : 'Wifi · Bếp · Ban công',
      ownerEmail: assignedOwnerEmail,
      status: 'active',
    });

    logSecurityEvent({
      event: 'STAY_CREATED',
      severity: 'INFO',
      category: 'STAY',
      outcome: 'SUCCESS',
      req,
      target: { type: 'stay', id: String(stay._id), name: stay.name },
      detail: { place: stay.place, price: stay.price, ownerEmail: stay.ownerEmail },
    });

    res.status(201).json({ success: true, stay, message: 'Thêm chỗ nghỉ mới thành công!' });
  } catch (error) {
    next(error);
  }
});

// PUT /api/stays/:id - Cập nhật thông tin chỗ nghỉ (Chỉ chủ sở hữu hoặc Admin, lọc whitelist chống Mass Assignment)
router.put('/:id', requireAuth, requireRole('owner', 'admin'), async (req, res, next) => {
  try {
    const existing = await Stay.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy chỗ nghỉ để cập nhật.' });
    }

    if (!canManageStay(req.user, existing)) {
      logSecurityEvent({
        event: 'STAY_ACCESS_DENIED',
        severity: 'WARN',
        category: 'STAY',
        outcome: 'BLOCKED',
        req,
        target: { type: 'stay', id: String(existing._id), name: existing.name },
        detail: { action: 'UPDATE', stayOwner: existing.ownerEmail },
      });
      return res.status(403).json({ success: false, message: 'Bạn không có quyền chỉnh sửa chỗ nghỉ này.' });
    }

    const updates = {};
    const strippedFields = [];
    for (const [key, val] of Object.entries(req.body || {})) {
      if (ALLOWED_STAY_UPDATE_FIELDS.includes(key)) {
        updates[key] = val;
      } else {
        strippedFields.push(key);
      }
    }

    if (strippedFields.length > 0) {
      logSecurityEvent({
        event: 'STAY_MASS_ASSIGNMENT_STRIPPED',
        severity: 'WARN',
        category: 'SECURITY',
        outcome: 'BLOCKED',
        req,
        target: { type: 'stay', id: String(existing._id), name: existing.name },
        detail: { strippedFields },
      });
    }

    if (updates.price !== undefined) {
      const numericPrice = Number(updates.price);
      if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
        return res.status(400).json({ success: false, message: 'Giá phòng mỗi đêm phải là số dương hợp lệ.' });
      }
      updates.price = Math.round(numericPrice);
    }

    if (updates.status !== undefined && !['active', 'hidden', 'draft'].includes(updates.status)) {
      return res.status(400).json({ success: false, message: 'Trạng thái chỗ nghỉ không hợp lệ.' });
    }

    if (updates.blockedDates !== undefined
      && (!Array.isArray(updates.blockedDates)
        || updates.blockedDates.some((date) => typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)))) {
      return res.status(400).json({ success: false, message: 'Danh sách ngày khóa không hợp lệ.' });
    }

    const imageError = validateStayImages(updates.images, updates.image);
    if (imageError) {
      return res.status(400).json({ success: false, message: imageError });
    }

    const stay = await Stay.findByIdAndUpdate(req.params.id, updates, {
      new: true,
      runValidators: true,
    });

    const updatedFields = Object.keys(updates);
    const isBlockedDatesOnly = updatedFields.length === 1 && updatedFields[0] === 'blockedDates';
    logSecurityEvent({
      event: isBlockedDatesOnly ? 'STAY_BLOCKED_DATES_UPDATED' : 'STAY_UPDATED',
      severity: 'INFO',
      category: 'STAY',
      outcome: 'SUCCESS',
      req,
      target: { type: 'stay', id: String(stay._id), name: stay.name },
      detail: {
        updatedFields,
        ...(isBlockedDatesOnly ? { blockedCount: stay.blockedDates?.length || 0 } : {}),
      },
    });

    res.json({ success: true, stay, message: 'Cập nhật chỗ nghỉ thành công!' });
  } catch (error) {
    next(error);
  }
});

// DELETE /api/stays/:id - Xóa chỗ nghỉ (Chỉ chủ sở hữu hoặc Admin)
router.delete('/:id', requireAuth, requireRole('owner', 'admin'), async (req, res, next) => {
  try {
    const existing = await Stay.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy chỗ nghỉ để xóa.' });
    }

    if (!canManageStay(req.user, existing)) {
      logSecurityEvent({
        event: 'STAY_ACCESS_DENIED',
        severity: 'WARN',
        category: 'STAY',
        outcome: 'BLOCKED',
        req,
        target: { type: 'stay', id: String(existing._id), name: existing.name },
        detail: { action: 'DELETE', stayOwner: existing.ownerEmail },
      });
      return res.status(403).json({ success: false, message: 'Bạn không có quyền xóa chỗ nghỉ này.' });
    }

    await Stay.findByIdAndDelete(req.params.id);

    logSecurityEvent({
      event: 'STAY_DELETED',
      severity: 'WARN',
      category: 'STAY',
      outcome: 'SUCCESS',
      req,
      target: { type: 'stay', id: String(existing._id), name: existing.name },
      detail: { ownerEmail: existing.ownerEmail, place: existing.place },
    });

    res.json({ success: true, message: 'Đã xóa chỗ nghỉ thành công.' });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
