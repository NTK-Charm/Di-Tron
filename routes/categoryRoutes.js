const express = require('express');
const router = express.Router();
const Category = require('../models/Category');
const Stay = require('../models/Stay');
const { requireAuth, requireRole } = require('../middleware/auth');
const { logSecurityEvent } = require('../services/auditLogger');

// GET /api/categories - Lấy tất cả danh mục chỗ ở
router.get('/', async (req, res, next) => {
  try {
    const categories = await Category.find().sort({ createdAt: 1 });
    res.json({ success: true, count: categories.length, categories });
  } catch (error) {
    next(error);
  }
});

// POST /api/categories - Thêm danh mục mới (Chỉ Quản trị viên)
router.post('/', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const { name, icon, description } = req.body;
    if (typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ success: false, message: 'Tên danh mục không được để trống.' });
    }

    const cleanName = name.trim().slice(0, 80);
    const existing = await Category.findOne({ name: cleanName });
    if (existing) {
      return res.status(400).json({ success: false, message: 'Danh mục này đã tồn tại.' });
    }

    const category = await Category.create({
      name: cleanName,
      icon: typeof icon === 'string' && icon.trim() ? icon.trim().slice(0, 16) : '🏠',
      description: typeof description === 'string' ? description.trim().slice(0, 300) : '',
    });

    logSecurityEvent({
      event: 'CATEGORY_CREATED',
      severity: 'INFO',
      category: 'CATEGORY',
      outcome: 'SUCCESS',
      req,
      target: { type: 'category', id: String(category._id), name: category.name },
    });

    res.status(201).json({ success: true, category, message: 'Thêm danh mục thành công!' });
  } catch (error) {
    next(error);
  }
});

// DELETE /api/categories/:id - Xóa danh mục (Chỉ Quản trị viên, chặn nếu còn chỗ nghỉ đang dùng)
router.delete('/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const category = await Category.findById(req.params.id);
    if (!category) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy danh mục để xóa.' });
    }

    const staysUsingCategory = await Stay.find({ type: category.name });
    if (staysUsingCategory.length > 0) {
      logSecurityEvent({
        event: 'CATEGORY_DELETE_BLOCKED_IN_USE',
        severity: 'WARN',
        category: 'CATEGORY',
        outcome: 'BLOCKED',
        req,
        target: { type: 'category', id: String(category._id), name: category.name },
        detail: { staysCount: staysUsingCategory.length },
      });
      return res.status(409).json({
        success: false,
        message: `Không thể xóa danh mục "${category.name}" vì đang có ${staysUsingCategory.length} chỗ nghỉ sử dụng.`,
      });
    }

    await Category.findByIdAndDelete(req.params.id);

    logSecurityEvent({
      event: 'CATEGORY_DELETED',
      severity: 'WARN',
      category: 'CATEGORY',
      outcome: 'SUCCESS',
      req,
      target: { type: 'category', id: String(category._id), name: category.name },
    });

    res.json({ success: true, message: 'Đã xóa danh mục thành công.' });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
