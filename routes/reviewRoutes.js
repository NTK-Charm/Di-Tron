const express = require('express');
const router = express.Router();
const Order = require('../models/Order');
const Review = require('../models/Review');
const Stay = require('../models/Stay');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const { orderLimiter } = require('../middleware/security');
const { logSecurityEvent } = require('../services/auditLogger');

// Khóa tuần tự theo orderId để chống Race Condition tạo 2 đánh giá trùng cho 1 đơn trong FileDB
const reviewLocks = new Map();
async function withOrderReviewLock(orderId, task) {
  const key = String(orderId);
  const prev = reviewLocks.get(key) || Promise.resolve();
  let release;
  const next = new Promise((resolve) => {
    release = resolve;
  });
  const chain = prev.then(() => next);
  reviewLocks.set(key, chain);

  await prev;
  try {
    return await task();
  } finally {
    release();
    if (reviewLocks.get(key) === chain) {
      reviewLocks.delete(key);
    }
  }
}

async function syncStayRating(stayId) {
  const reviews = await Review.find({ stayId: String(stayId) });
  if (!reviews.length) {
    await Stay.findByIdAndUpdate(stayId, { rating: 0, reviewCount: 0 });
    return { rating: 0, reviewCount: 0 };
  }
  const sum = reviews.reduce((total, item) => total + Number(item.rating || 0), 0);
  const rating = Math.round((sum / reviews.length) * 100) / 100;
  await Stay.findByIdAndUpdate(stayId, { rating, reviewCount: reviews.length });
  return { rating, reviewCount: reviews.length };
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
  return orders.filter((order) =>
    ['completed', 'Đã hoàn thành'].includes(order.status) && matchesStay(order, stay));
}

router.get('/eligibility', requireAuth, async (req, res, next) => {
  try {
    const stay = await Stay.findById(req.query.stayId);
    if (!stay) return res.status(404).json({ success: false, message: 'Không tìm thấy chỗ nghỉ.' });
    const completedOrders = await findCompletedOrders(req.user, stay);
    const existingReviews = await Review.find({ userId: String(req.user._id) });
    const reviewedOrderIds = new Set(existingReviews.map((review) => String(review.orderId)));
    const orders = completedOrders
      .filter((order) => !reviewedOrderIds.has(String(order._id)))
      .map((order) => ({ id: String(order._id), orderCode: order.orderCode || 'Đơn đã hoàn thành' }));
    res.json({
      success: true,
      orders,
      message: orders.length ? '' : 'Bạn cần có đơn đặt phòng đã hoàn thành và chưa được đánh giá tại chỗ nghỉ này.',
    });
  } catch (error) {
    next(error);
  }
});

router.get('/', optionalAuth, async (req, res, next) => {
  try {
    const { stayId } = req.query;
    if (!stayId) return res.status(400).json({ success: false, message: 'Thiếu mã chỗ nghỉ.' });
    const reviews = await Review.find({ stayId: String(stayId) }).sort({ createdAt: -1 });
    res.json({ success: true, reviews: reviews.map((review) => publicReview(review, req.user)) });
  } catch (error) {
    next(error);
  }
});

router.post('/', requireAuth, orderLimiter, async (req, res, next) => {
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
    if (stay.status !== 'active') {
      return res.status(400).json({ success: false, message: 'Chỗ nghỉ này hiện không nhận đánh giá.' });
    }

    const completedOrders = await findCompletedOrders(req.user, stay);
    const order = completedOrders.find((item) => String(item._id) === String(orderId));
    if (!order) {
      logSecurityEvent({
        event: 'REVIEW_ELIGIBILITY_DENIED',
        severity: 'WARN',
        category: 'REVIEW',
        outcome: 'BLOCKED',
        req,
        target: { type: 'stay', id: String(stay._id), orderId: String(orderId) },
        detail: { reason: 'NO_COMPLETED_ORDER' },
      });
      return res.status(403).json({ success: false, message: 'Chỉ khách đã hoàn thành kỳ nghỉ mới có thể gửi đánh giá.' });
    }

    const result = await withOrderReviewLock(order._id, async () => {
      const duplicate = await Review.findOne({ orderId: String(order._id) });
      if (duplicate) {
        return { status: 409, body: { success: false, message: 'Đơn đặt phòng này đã có đánh giá.' } };
      }

      const review = await Review.create({
        stayId: String(stay._id),
        orderId: String(order._id),
        orderCode: order.orderCode || '',
        userId: String(req.user._id),
        userEmail: String(req.user.email).toLowerCase(),
        name: req.user.name,
        city: req.user.city || '',
        avatar: req.user.avatar || '',
        rating: score,
        comment: trimmedComment,
      });

      await syncStayRating(stay._id);

      logSecurityEvent({
        event: 'REVIEW_CREATED',
        severity: 'INFO',
        category: 'REVIEW',
        outcome: 'SUCCESS',
        req,
        target: { type: 'review', id: String(review._id), stayId: String(stay._id) },
        detail: { orderId: String(order._id), rating: score },
      });

      return { status: 201, body: { success: true, review: publicReview(review, req.user) } };
    });

    return res.status(result.status).json(result.body);
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ success: false, message: 'Đơn đặt phòng này đã có đánh giá.' });
    }
    return next(error);
  }
});

router.put('/:id', requireAuth, async (req, res, next) => {
  try {
    const review = await Review.findById(req.params.id);
    if (!review) return res.status(404).json({ success: false, message: 'Không tìm thấy đánh giá.' });
    if (String(review.userId) !== String(req.user._id)) {
      logSecurityEvent({
        event: 'REVIEW_ACCESS_DENIED',
        severity: 'WARN',
        category: 'REVIEW',
        outcome: 'BLOCKED',
        req,
        target: { type: 'review', id: String(review._id) },
        detail: { action: 'UPDATE', reviewOwnerId: String(review.userId) },
      });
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

    await syncStayRating(updated.stayId);

    logSecurityEvent({
      event: 'REVIEW_UPDATED',
      severity: 'INFO',
      category: 'REVIEW',
      outcome: 'SUCCESS',
      req,
      target: { type: 'review', id: String(updated._id), stayId: String(updated.stayId) },
      detail: { rating: score },
    });

    return res.json({ success: true, review: publicReview(updated, req.user) });
  } catch (error) {
    return next(error);
  }
});

router.delete('/:id', requireAuth, async (req, res, next) => {
  try {
    const review = await Review.findById(req.params.id);
    if (!review) return res.status(404).json({ success: false, message: 'Không tìm thấy đánh giá.' });

    const isOwner = String(review.userId) === String(req.user._id);
    const isAdmin = req.user.role === 'admin';
    if (!isOwner && !isAdmin) {
      logSecurityEvent({
        event: 'REVIEW_ACCESS_DENIED',
        severity: 'WARN',
        category: 'REVIEW',
        outcome: 'BLOCKED',
        req,
        target: { type: 'review', id: String(review._id) },
        detail: { action: 'DELETE', reviewOwnerId: String(review.userId) },
      });
      return res.status(403).json({ success: false, message: 'Bạn chỉ có thể xóa đánh giá của chính mình.' });
    }

    await Review.findByIdAndDelete(req.params.id);
    await syncStayRating(review.stayId);

    logSecurityEvent({
      event: 'REVIEW_DELETED',
      severity: isAdmin && !isOwner ? 'WARN' : 'INFO',
      category: 'REVIEW',
      outcome: 'SUCCESS',
      req,
      target: { type: 'review', id: String(review._id), stayId: String(review.stayId) },
      detail: { moderatedByAdmin: isAdmin && !isOwner },
    });

    return res.json({ success: true });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
