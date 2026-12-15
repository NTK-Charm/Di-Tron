const express = require('express');
const router = express.Router();
const Stay = require('../models/Stay');

function validateStayImages(images, coverImage) {
  if (images === undefined) return null;
  if (!Array.isArray(images) || images.length > 5) {
    return 'Mỗi chỗ nghỉ chỉ được có tối đa 5 ảnh.';
  }
  if (images.some(image => typeof image !== 'string' || image.length > 6 * 1024 * 1024)) {
    return 'Ảnh không hợp lệ hoặc có dung lượng quá lớn.';
  }
  if (images.reduce((total, image) => total + image.length, 0) > 12 * 1024 * 1024) {
    return 'Tổng dung lượng ảnh không được vượt quá 12 MB.';
  }
  if (images.length && coverImage && !images.includes(coverImage)) {
    return 'Ảnh đại diện phải nằm trong danh sách ảnh của chỗ nghỉ.';
  }
  return null;
}

// GET /api/stays - Lấy danh sách chỗ ở có bộ lọc
router.get('/', async (req, res) => {
  try {
    const { destination, place, type, minPrice, maxPrice, amenities, ownerEmail, q, includeHidden } = req.query;
    const filter = {};

    // Chỉ hiển thị chỗ ở active trừ khi có cờ includeHidden
    if (!includeHidden) {
      filter.status = 'active';
    }

    if (ownerEmail) {
      filter.ownerEmail = ownerEmail.trim().toLowerCase();
    }

    const targetPlace = destination || place;
    if (targetPlace) {
      filter.place = { $regex: targetPlace.trim(), $options: 'i' };
    }

    if (type && type !== 'Tất cả') {
      filter.type = type;
    }

    if (minPrice || maxPrice) {
      filter.price = {};
      if (minPrice) filter.price.$gte = Number(minPrice);
      if (maxPrice) filter.price.$lte = Number(maxPrice);
    }

    if (amenities) {
      const list = amenities.split(',').map((a) => a.trim());
      filter.amenities = { $all: list };
    }

    if (q) {
      filter.$or = [
        { name: { $regex: q.trim(), $options: 'i' } },
        { place: { $regex: q.trim(), $options: 'i' } },
        { features: { $regex: q.trim(), $options: 'i' } },
      ];
    }

    const stays = await Stay.find(filter).sort({ rating: -1, createdAt: -1 });
    res.json({ success: true, count: stays.length, stays });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// GET /api/stays/:id - Xem chi tiết một chỗ nghỉ
router.get('/:id', async (req, res) => {
  try {
    const stay = await Stay.findById(req.params.id);
    if (!stay) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy chỗ nghỉ.' });
    }
    res.json({ success: true, stay });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/stays - Thêm chỗ nghỉ mới (Chủ nhà / Quản trị)
router.post('/', async (req, res) => {
  try {
    const { name, type, place, detail, maxGuests, beds, singleBeds, doubleBeds, amenities, price, image, images, path, badge, features, ownerEmail } = req.body;

    if (!name || !place || !price) {
      return res.status(400).json({ success: false, message: 'Vui lòng điền đủ tên chỗ ở, địa điểm và giá tiền.' });
    }
    const imageError = validateStayImages(images, image);
    if (imageError) {
      return res.status(400).json({ success: false, message: imageError });
    }

    const stay = await Stay.create({
      name: name.trim(),
      type: type || 'Homestay',
      place: place.trim(),
      detail: detail || `${Number(maxGuests) || 2} khách · ${Number(singleBeds) || 0} giường đơn · ${Number(doubleBeds) || Number(beds) || 0} giường đôi`,
      maxGuests: Number(maxGuests) || undefined,
      beds: Number(beds) || (Number(singleBeds) || 0) + (Number(doubleBeds) || 0) || undefined,
      singleBeds: Number(singleBeds) || 0,
      doubleBeds: Number(doubleBeds) || 0,
      amenities: Array.isArray(amenities) ? amenities : ['wifi'],
      price: Number(price),
      image: image || 'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1000&q=85',
      ...(images !== undefined && { images }),
      path: path || '',
      badge: badge || 'Mới',
      features: features || 'Wifi · Bếp · Ban công',
      ownerEmail: ownerEmail ? ownerEmail.trim().toLowerCase() : 'admin@ditron.vn',
      status: 'active',
    });

    res.status(201).json({ success: true, stay, message: 'Thêm chỗ nghỉ mới thành công!' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// PUT /api/stays/:id - Cập nhật thông tin chỗ nghỉ
router.put('/:id', async (req, res) => {
  try {
    if (req.body.blockedDates !== undefined
      && (!Array.isArray(req.body.blockedDates)
        || req.body.blockedDates.some(date => typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)))) {
      return res.status(400).json({ success: false, message: 'Danh sách ngày khóa không hợp lệ.' });
    }
    const imageError = validateStayImages(req.body.images, req.body.image);
    if (imageError) {
      return res.status(400).json({ success: false, message: imageError });
    }
    const stay = await Stay.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true,
    });
    if (!stay) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy chỗ nghỉ để cập nhật.' });
    }
    res.json({ success: true, stay, message: 'Cập nhật chỗ nghỉ thành công!' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// DELETE /api/stays/:id - Xóa chỗ nghỉ
router.delete('/:id', async (req, res) => {
  try {
    const stay = await Stay.findByIdAndDelete(req.params.id);
    if (!stay) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy chỗ nghỉ để xóa.' });
    }
    res.json({ success: true, message: 'Đã xóa chỗ nghỉ thành công.' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
