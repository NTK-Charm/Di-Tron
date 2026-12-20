import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import './reviews.css';

const readCurrentUser = () => {
  try {
    return JSON.parse(localStorage.getItem('odauUser')) || null;
  } catch {
    return null;
  }
};

const relativeTime = value => {
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return '';
  const days = Math.max(0, Math.floor((Date.now() - timestamp) / 86400000));
  if (days === 0) return 'Vừa xong';
  if (days === 1) return '1 ngày trước';
  if (days < 7) return `${days} ngày trước`;
  if (days < 30) return `${Math.floor(days / 7)} tuần trước`;
  if (days < 365) return `${Math.floor(days / 30)} tháng trước`;
  return `${Math.floor(days / 365)} năm trước`;
};

function Stars({ value, label }) {
  return <span className="review-stars" aria-label={label || `${value} trên 5 sao`}>
    {[1, 2, 3, 4, 5].map(star =>
      <span className={star <= value ? 'is-filled' : ''} key={star}>★</span>)}
  </span>;
}

function ReviewCard({ review, expanded, onToggle, onEdit, onDelete }) {
  const commentRef = useRef(null);
  const [canExpand, setCanExpand] = useState(false);
  const initial = (review.name || 'K').trim().charAt(0).toUpperCase();
  useEffect(() => {
    if (expanded) return undefined;
    const measureOverflow = () => {
      const element = commentRef.current;
      setCanExpand(Boolean(element && element.scrollHeight > element.clientHeight + 1));
    };
    measureOverflow();
    window.addEventListener('resize', measureOverflow);
    return () => window.removeEventListener('resize', measureOverflow);
  }, [expanded, review.comment]);

  return <article className="review-card">
    <div className="review-author">
      {review.avatar
        ? <img className="review-avatar" src={review.avatar} alt="" />
        : <span className="review-avatar review-avatar-fallback" aria-hidden="true">{initial}</span>}
      <div className="review-author-info">
        <strong>{review.name || 'Khách hàng'}</strong>
        {review.city && <span>{review.city}</span>}
      </div>
    </div>
    <div className="review-meta"><Stars value={review.rating} /> <span aria-hidden="true">·</span> <time dateTime={review.createdAt}>{relativeTime(review.createdAt)}</time></div>
    <p ref={commentRef} className={`review-comment ${expanded ? 'review-comment-expanded' : ''}`}>{review.comment}</p>
    {canExpand && <button className="review-more" type="button" onClick={onToggle}>{expanded ? 'Thu gọn' : 'Hiển thị thêm'}</button>}
    {review.isMine && <div className="review-actions">
      <button className="review-more" type="button" onClick={onEdit}>Sửa</button>
      <button className="review-more" type="button" onClick={onDelete}>Xóa</button>
    </div>}
  </article>;
}

export default function StayReviews({ stay, onChanged }) {
  const [user, setUser] = useState(readCurrentUser);
  const [reviews, setReviews] = useState([]);
  const [eligibleOrders, setEligibleOrders] = useState([]);
  const [eligibilityMessage, setEligibilityMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [eligibilityLoading, setEligibilityLoading] = useState(false);
  const [error, setError] = useState('');
  const [formMessage, setFormMessage] = useState('');
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [editingReview, setEditingReview] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [filterRating, setFilterRating] = useState('all');
  const [sortBy, setSortBy] = useState('newest');
  const [expandedReviews, setExpandedReviews] = useState({});
  const formRef = useRef(null);

  useEffect(() => {
    const refreshUser = () => setUser(readCurrentUser());
    window.addEventListener('storage', refreshUser);
    window.addEventListener('odau-state', refreshUser);
    return () => {
      window.removeEventListener('storage', refreshUser);
      window.removeEventListener('odau-state', refreshUser);
    };
  }, []);

  const loadReviews = useCallback(async () => {
    if (!stay?._id) return;
    setLoading(true);
    setError('');
    try {
      const result = await api.getReviews(stay._id);
      setReviews(result.reviews || []);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [stay?._id]);

  const loadEligibility = useCallback(async () => {
    if (!user || !stay?._id) {
      setEligibleOrders([]);
      setEligibilityMessage('');
      return;
    }
    setEligibilityLoading(true);
    setEligibilityMessage('');
    try {
      const result = await api.getReviewEligibility(stay._id);
      setEligibleOrders(result.orders || []);
      setEligibilityMessage(result.message || '');
      setSelectedOrderId(current => result.orders?.some(order => order.id === current)
        ? current : result.orders?.[0]?.id || '');
    } catch (requestError) {
      setEligibilityMessage(requestError.message);
    } finally {
      setEligibilityLoading(false);
    }
  }, [stay?._id, user]);

  useEffect(() => { loadReviews(); }, [loadReviews]);
  useEffect(() => { loadEligibility(); }, [loadEligibility]);

  const average = reviews.length
    ? (reviews.reduce((total, review) => total + Number(review.rating || 0), 0) / reviews.length).toFixed(2)
    : '';
  const sortedReviews = useMemo(() => [...reviews].sort((first, second) =>
    new Date(second.createdAt) - new Date(first.createdAt)), [reviews]);
  const filteredReviews = useMemo(() => {
    const filtered = sortedReviews.filter(review =>
      filterRating === 'all' || Number(review.rating) === Number(filterRating));
    if (sortBy === 'highest') return filtered.sort((first, second) => second.rating - first.rating);
    if (sortBy === 'lowest') return filtered.sort((first, second) => first.rating - second.rating);
    return filtered;
  }, [filterRating, sortBy, sortedReviews]);

  function resetForm() {
    setRating(0);
    setComment('');
    setEditingReview(null);
    setFieldErrors({});
    setFormMessage('');
  }

  function beginEdit(review) {
    setEditingReview(review);
    setRating(Number(review.rating));
    setComment(review.comment);
    setFieldErrors({});
    setFormMessage('');
    setShowAll(false);
    window.setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 0);
  }

  async function submitReview(event) {
    event.preventDefault();
    const trimmedComment = comment.trim();
    const errors = {};
    if (!Number.isInteger(Number(rating)) || rating < 1 || rating > 5) {
      errors.rating = 'Vui lòng chọn từ 1 đến 5 sao.';
    }
    if (trimmedComment.length < 10) errors.comment = 'Nội dung cần có ít nhất 10 ký tự.';
    else if (trimmedComment.length > 1000) errors.comment = 'Nội dung không được vượt quá 1000 ký tự.';
    if (!editingReview && !selectedOrderId) errors.order = 'Bạn cần một đơn đặt phòng đã hoàn thành để gửi đánh giá.';
    setFieldErrors(errors);
    setFormMessage('');
    if (Object.keys(errors).length) return;

    setSaving(true);
    try {
      if (editingReview) {
        await api.updateReview(editingReview._id, { rating: Number(rating), comment: trimmedComment });
      } else {
        await api.createReview({
          stayId: stay._id,
          orderId: selectedOrderId,
          rating: Number(rating),
          comment: trimmedComment,
        });
      }
      resetForm();
      await Promise.all([loadReviews(), loadEligibility()]);
      onChanged?.();
    } catch (requestError) {
      setFormMessage(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  async function deleteReview(review) {
    if (!window.confirm('Bạn có chắc muốn xóa đánh giá này không?')) return;
    setError('');
    try {
      await api.deleteReview(review._id);
      if (editingReview?._id === review._id) resetForm();
      await Promise.all([loadReviews(), loadEligibility()]);
      onChanged?.();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  return <section className="stay-reviews" aria-labelledby="stay-reviews-title">
    <div className="reviews-divider" />
    {reviews.length
      ? <h2 id="stay-reviews-title" className="reviews-heading">★ {average} <span>·</span> {reviews.length} đánh giá</h2>
      : <h2 id="stay-reviews-title" className="reviews-heading">Đánh giá của khách hàng</h2>}
    {loading && <p className="reviews-status" role="status">Đang tải đánh giá…</p>}
    {error && <p className="reviews-error" role="alert">{error}</p>}
    {!loading && !reviews.length && <p className="reviews-status">Chưa có đánh giá nào.</p>}
    {!loading && reviews.length > 0 && <div className="reviews-grid">
      {sortedReviews.slice(0, 6).map(review =>
        <ReviewCard key={review._id} review={review}
          expanded={Boolean(expandedReviews[review._id])}
          onToggle={() => setExpandedReviews(current => ({ ...current, [review._id]: !current[review._id] }))}
          onEdit={() => beginEdit(review)}
          onDelete={() => deleteReview(review)} />)}
    </div>}
    {!loading && reviews.length > 6 && <button className="btn btn-outline reviews-all-button" type="button" onClick={() => setShowAll(true)}>
      Hiển thị tất cả {reviews.length} đánh giá
    </button>}

    <div className="review-form-area" ref={formRef}>
      {!user
        ? <p className="reviews-login-prompt">Đăng nhập để chia sẻ trải nghiệm của bạn. <Link to="/account">Đăng nhập</Link></p>
        : <>
          <h3>{editingReview ? 'Chỉnh sửa đánh giá' : 'Chia sẻ trải nghiệm của bạn'}</h3>
          {eligibilityLoading && <p className="reviews-status">Đang kiểm tra đơn đặt phòng…</p>}
          {!eligibilityLoading && !editingReview && !eligibleOrders.length && <p className="reviews-status">{eligibilityMessage || 'Bạn cần hoàn thành kỳ nghỉ tại đây trước khi gửi đánh giá.'}</p>}
          {(!eligibilityLoading && (editingReview || eligibleOrders.length > 0)) && <form className="review-form" onSubmit={submitReview} noValidate>
            {!editingReview && eligibleOrders.length > 1 && <label className="review-order-field">Chọn đơn đã hoàn thành
              <select value={selectedOrderId} onChange={event => setSelectedOrderId(event.target.value)}>
                {eligibleOrders.map(order => <option key={order.id} value={order.id}>{order.orderCode}</option>)}
              </select>
            </label>}
            {!editingReview && fieldErrors.order && <p className="review-field-error">{fieldErrors.order}</p>}
            <fieldset className="review-rating-field">
              <legend>Điểm đánh giá</legend>
              <div className="review-rating-picker" role="group" aria-label="Chọn số sao">
                {[1, 2, 3, 4, 5].map(value =>
                  <button key={value} type="button" className={value <= rating ? 'is-selected' : ''}
                    aria-label={`${value} sao`} aria-pressed={rating === value}
                    onClick={() => { setRating(value); setFieldErrors(current => ({ ...current, rating: '' })); }}>★</button>)}
              </div>
            </fieldset>
            {fieldErrors.rating && <p className="review-field-error">{fieldErrors.rating}</p>}
            <label className="review-comment-field">Bình luận
              <textarea value={comment} maxLength="1000" rows="4" placeholder="Kể về trải nghiệm của bạn…"
                onChange={event => { setComment(event.target.value); setFieldErrors(current => ({ ...current, comment: '' })); }} />
            </label>
            <div className="review-form-footer">
              <span className={fieldErrors.comment ? 'review-field-error' : 'reviews-status'}>{fieldErrors.comment || `${comment.length}/1000 ký tự`}</span>
              <div>
                {editingReview && <button className="btn btn-outline" type="button" onClick={resetForm}>Hủy</button>}
                <button className="btn" type="submit" disabled={saving}>{saving ? 'Đang lưu…' : editingReview ? 'Lưu đánh giá' : 'Gửi đánh giá'}</button>
              </div>
            </div>
            {formMessage && <p className="reviews-error" role="alert">{formMessage}</p>}
          </form>}
        </>}
    </div>

    {showAll && <div className="reviews-modal-backdrop" role="presentation" onMouseDown={event => {
      if (event.target === event.currentTarget) setShowAll(false);
    }}>
      <section className="reviews-modal" role="dialog" aria-modal="true" aria-labelledby="reviews-modal-title">
        <div className="reviews-modal-heading">
          <h2 id="reviews-modal-title">{reviews.length} đánh giá</h2>
          <button type="button" className="reviews-modal-close" aria-label="Đóng" onClick={() => setShowAll(false)}>×</button>
        </div>
        <div className="reviews-toolbar">
          <label>Lọc theo sao<select value={filterRating} onChange={event => setFilterRating(event.target.value)}>
            <option value="all">Tất cả</option>
            {[5, 4, 3, 2, 1].map(value => <option key={value} value={value}>{value}★</option>)}
          </select></label>
          <label>Sắp xếp<select value={sortBy} onChange={event => setSortBy(event.target.value)}>
            <option value="newest">Mới nhất</option><option value="highest">Điểm cao nhất</option><option value="lowest">Điểm thấp nhất</option>
          </select></label>
        </div>
        {filteredReviews.length
          ? <div className="reviews-modal-list">{filteredReviews.map(review =>
            <ReviewCard key={review._id} review={review}
              expanded={Boolean(expandedReviews[review._id])}
              onToggle={() => setExpandedReviews(current => ({ ...current, [review._id]: !current[review._id] }))}
              onEdit={() => beginEdit(review)}
              onDelete={() => deleteReview(review)} />)}</div>
          : <p className="reviews-status">Không có đánh giá phù hợp với bộ lọc.</p>}
      </section>
    </div>}
  </section>;
}
