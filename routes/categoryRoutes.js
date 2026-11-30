const express = require('express');
const router = express.Router();
const Category = require('../models/Category');

// GET /api/categories - Lấy tất cả danh mục chỗ ở
router.get('/', async (req, res) => {
  try {
    const categories = await Category.find().sort({ createdAt: 1 });
    res.json({ success: true, count: categories.length, categories });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/categories - Thêm danh mục mới
router.post('/', async (req, res) => {
  try {
    const { name, icon, description } = req.body;
    if (!name) {
      return res.status(400).json({ success: false, message: 'Tên danh mục không được để trống.' });
    }

    const existing = await Category.findOne({ name: name.trim() });
    if (existing) {
      return res.status(400).json({ success: false, message: 'Danh mục này đã tồn tại.' });
    }

    const category = await Category.create({
      name: name.trim(),
      icon: icon || '🏠',
      description: description || '',
    });

    res.status(201).json({ success: true, category, message: 'Thêm danh mục thành công!' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// DELETE /api/categories/:id - Xóa danh mục
router.delete('/:id', async (req, res) => {
  try {
    const category = await Category.findByIdAndDelete(req.params.id);
    if (!category) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy danh mục để xóa.' });
    }
    res.json({ success: true, message: 'Đã xóa danh mục thành công.' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
