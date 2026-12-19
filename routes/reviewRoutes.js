const express = require('express');
const jwt = require('jsonwebtoken');
const router = express.Router();
const Order = require('../models/Order');
const Review = require('../models/Review');
const Stay = require('../models/Stay');
const User = require('../models/User');

const JWT_SECRET = process.env.JWT_SECRET || 'ditron_secret_key_2025';

function authenticate(required = true) {
  return async (req, res, next) => {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!token) {
      if (required) return res.status(401).json({ success: false, message: 'Vui lòng đăng nhập để tiếp tục.' });
      return next();
    }
    try {
      const payload = jwt.verify(token, JWT_SECRET);
      const user = await User.findById(payload.id);
      if (!user) return res.status(401).json({ success: false, message: 'Phiên đăng nhập không hợp lệ.' });
      req.reviewUser = user;
      return next();
    } catch {
      return res.status(401).json({ success: false, message: 'Phiên đăng nhập không hợp lệ.' });
    }
  };
}

function publicReview(review, user) {
  return {
    _id: String(review._id),
    name: review.name,
    city: review.city || '',
    avatar: review.avatar || '',
    rating: Number(review.rating),
    comment: review.comment,
    createdAt: review.createdAt,
    isMine: Boolean(user && String(review.userId) === String(user._id)),
  };
}

function matchesStay(order, stay) {
  const stayId = String(stay._id || '');
  const orderStayId = String(order.stayId || order.staySnapshot?.stayId || '');
  if (stayId && orderStayId) return stayId === orderStayId;

  const orderName = order.stayName || order.stay;
  if (!orderName || orderName !== stay.name) return false;
  const stayOwner = String(stay.ownerEmail || '').toLowerCase();
  const orderOwner = String(order.ownerEmail || '').toLowerCase();
  return !stayOwner || !orderOwner || stayOwner === orderOwner;
}

// Đơn hoàn thành là điều kiện Airbnb-style để xác nhận khách đã lưu trú; Order.status đã hỗ trợ completed.
async function findCompletedOrders(user, stay) {
  const orders = await Order.find({ guestEmail: String(user.email).toLowerCase() });
  return orders.filter(order =>
    ['completed', 'Đã hoàn thành'].includes(order.status) && matchesStay(order, stay));
}

router.get('/eligibility', authenticate(), async (req, res) => {
  try {
    const stay = await Stay.findById(req.query.stayId);
    if (!stay) return res.status(404).json({ success: false, message: 'Không tìm thấy chỗ nghỉ.' });
    const completedOrders = await findCompletedOrders(req.reviewUser, stay);
    const existingReviews = await Review.find({ userId: String(req.reviewUser._id) });
    const reviewedOrderIds = new Set(existingReviews.map(review => String(review.orderId)));
    const orders = completedOrders
      .filter(order => !reviewedOrderIds.has(String(order._id)))
      .map(order => ({ id: String(order._id), orderCode: order.orderCode || 'Đơn đã hoàn thành' }));
    res.json({
      success: true,
      orders,
      message: orders.length ? '' : 'Bạn cần có đơn đặt phòng đã hoàn thành và chưa được đánh giá tại chỗ nghỉ này.',
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

router.get('/', authenticate(false), async (req, res) => {
  try {
    const { stayId } = req.query;
    if (!stayId) return res.status(400).json({ success: false, message: 'Thiếu mã chỗ nghỉ.' });
    const reviews = await Review.find({ stayId: String(stayId) }).sort({ createdAt: -1 });
    res.json({ success: true, reviews: reviews.map(review => publicReview(review, req.reviewUser)) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/', authenticate(), async (req, res) => {
  try {
    const { stayId, orderId, rating, comment } = req.body;
    const trimmedComment = typeof comment === 'string' ? comment.trim() : '';
    const score = Number(rating);
    if (!Number.isInteger(score) || score < 1 || score > 5) {
      return res.status(400).json({ success: false, message: 'Vui lòng chọn từ 1 đến 5 sao.' });
    }
    if (trimmedComment.length < 10 || trimmedComment.length > 1000) {
      return res.status(400).json({ success: false, message: 'Bình luận phải có từ 10 đến 1000 ký tự sau khi bỏ khoảng trắng thừa.' });
    }
    if (!stayId || !orderId) {
      return res.status(400).json({ success: false, message: 'Cần có chỗ nghỉ và đơn đặt phòng đã hoàn thành.' });
    }
    const stay = await Stay.findById(stayId);
    if (!stay) return res.status(404).json({ success: false, message: 'Không tìm thấy chỗ nghỉ.' });
    const completedOrders = await findCompletedOrders(req.reviewUser, stay);
    const order = completedOrders.find(item => String(item._id) === String(orderId));
    if (!order) return res.status(403).json({ success: false, message: 'Chỉ khách đã hoàn thành kỳ nghỉ mới có thể gửi đánh giá.' });
    const duplicate = await Review.findOne({ orderId: String(order._id) });
    if (duplicate) return res.status(409).json({ success: false, message: 'Đơn đặt phòng này đã có đánh giá.' });

    const review = await Review.create({
      stayId: String(stay._id),
      orderId: String(order._id),
      orderCode: order.orderCode || '',
      userId: String(req.reviewUser._id),
      userEmail: String(req.reviewUser.email).toLowerCase(),
      name: req.reviewUser.name,
      city: req.reviewUser.city || '',
      avatar: req.reviewUser.avatar || '',
      rating: score,
      comment: trimmedComment,
    });
    res.status(201).json({ success: true, review: publicReview(review, req.reviewUser) });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ success: false, message: 'Đơn đặt phòng này đã có đánh giá.' });
    res.status(500).json({ success: false, message: error.message });
  }
});

router.put('/:id', authenticate(), async (req, res) => {
  try {
    const review = await Review.findById(req.params.id);
    if (!review) return res.status(404).json({ success: false, message: 'Không tìm thấy đánh giá.' });
    if (String(review.userId) !== String(req.reviewUser._id)) {
      return res.status(403).json({ success: false, message: 'Bạn chỉ có thể sửa đánh giá của chính mình.' });
    }
    const score = Number(req.body.rating);
    const trimmedComment = typeof req.body.comment === 'string' ? req.body.comment.trim() : '';
    if (!Number.isInteger(score) || score < 1 || score > 5) {
      return res.status(400).json({ success: false, message: 'Vui lòng chọn từ 1 đến 5 sao.' });
    }
    if (trimmedComment.length < 10 || trimmedComment.length > 1000) {
      return res.status(400).json({ success: false, message: 'Bình luận phải có từ 10 đến 1000 ký tự sau khi bỏ khoảng trắng thừa.' });
    }
    const updated = await Review.findByIdAndUpdate(req.params.id, {
      rating: score,
      comment: trimmedComment,
      updatedAt: new Date(),
    }, { new: true, runValidators: true });
    res.json({ success: true, review: publicReview(updated, req.reviewUser) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

router.delete('/:id', authenticate(), async (req, res) => {
  try {
    const review = await Review.findById(req.params.id);
    if (!review) return res.status(404).json({ success: false, message: 'Không tìm thấy đánh giá.' });
    if (String(review.userId) !== String(req.reviewUser._id)) {
      return res.status(403).json({ success: false, message: 'Bạn chỉ có thể xóa đánh giá của chính mình.' });
    }
    await Review.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
