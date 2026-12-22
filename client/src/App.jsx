import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from './api.js';
import StayReviews from './reviews/StayReviews.jsx';
import './account.css';

const money = value => `${Number(value || 0).toLocaleString('vi-VN')}đ`;
const formattedDateTime = value => {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date.toLocaleString('vi-VN') : '—';
};
const currentUser = () => {
  try {
    return JSON.parse(localStorage.getItem('odauUser')) || null;
  } catch {
    return null;
  }
};
function useCurrentUser() {
  const [user, setUser] = useState(currentUser);
  useEffect(() => {
    const refresh = () => setUser(currentUser());
    window.addEventListener('storage', refresh);
    window.addEventListener('odau-state', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('odau-state', refresh);
    };
  }, []);
  return user;
}
const readCart = () => {
  try {
    return JSON.parse(localStorage.getItem('odauCart')) || [];
  } catch {
    return [];
  }
};
const MAX_STAY_IMAGES = 5;
const formatVoucherDiscount = voucher => (
  voucher?.discountType === 'fixed'
    ? money(voucher.discountValue)
    : `${Number(voucher?.discountValue || 0)}%`
);
const toDateInputValue = value => {
  if (!value) return '';
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(d);
};
const BANK_CONFIG = {
  bin: import.meta.env.VITE_BANK_BIN || '970407',
  bankName: import.meta.env.VITE_BANK_NAME || 'Techcombank',
  accountNumber: import.meta.env.VITE_BANK_ACCOUNT || '0000000000',
  accountName: import.meta.env.VITE_BANK_ACCOUNT_NAME || 'DI TRON DEMO',
};
const BOOKING_TIMES = Array.from({ length: 96 }, (_, index) =>
  `${String(Math.floor(index / 4)).padStart(2, '0')}:${String((index % 4) * 15).padStart(2, '0')}`);
const ORDER_STATUS_LABELS = {
  pending: 'Chờ xác nhận',
  confirmed: 'Đã xác nhận',
  cancelled: 'Đã hủy',
  completed: 'Đã hoàn thành',
  expired: 'Đã hết hạn giữ chỗ',
};
const PAYMENT_STATUS_LABELS = {
  unpaid: 'Chưa thanh toán',
  reported_pending_verification: 'Chờ đối soát',
  paid: 'Đã thanh toán',
  refund_pending: 'Chờ hoàn tiền',
  refunded: 'Đã hoàn tiền',
  not_required: 'Không yêu cầu thanh toán trước',
};
const ratingLabel = stay => (Number(stay?.rating) > 0 ? Number(stay.rating).toFixed(2).replace(/\.?0+$/, '') : 'Mới');
const resolveMaxGuests = stay => {
  const explicit = Number(stay?.maxGuests);
  if (Number.isFinite(explicit) && explicit > 0) return Math.min(20, Math.floor(explicit));
  const match = String(stay?.detail || '').match(/(\d+)\s*khách/i);
  if (match) {
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed) && parsed > 0) return Math.min(20, Math.floor(parsed));
  }
  return 6;
};
const nowVietnamMinutes = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const get = type => Number(parts.find(p => p.type === type)?.value || 0);
  const hour = get('hour') === 24 ? 0 : get('hour');
  return Date.UTC(get('year'), get('month') - 1, get('day'), hour, get('minute')) / 60000;
};
const localDateKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const bookingMinutes = (date, time) => {
  if (!date || !time) return NaN;
  const [year, month, day] = date.split('-').map(Number);
  const [hours, minutes] = time.split(':').map(Number);
  if (![year, month, day, hours, minutes].every(Number.isFinite)) return NaN;
  return Date.UTC(year, month - 1, day, hours, minutes) / 60000;
};
const stayNights = (arrival, departure) => {
  if (!arrival || !departure) return 0;
  const days = (Date.parse(`${departure}T00:00:00Z`) - Date.parse(`${arrival}T00:00:00Z`)) / 86400000;
  return Number.isInteger(days) && days > 0 ? days : 0;
};
const activeStayOrders = orders => orders.filter(order =>
  !['cancelled', 'Đã hủy'].includes(order.status)
  && (order.checkin || order.arrival)
  && (order.checkout || order.departure));
const isOrderForStay = (order, stay) => {
  const expectedId = String(stay?._id || stay?.stayId || '');
  const orderId = String(order.stayId || '');
  if (expectedId && orderId) return expectedId === orderId;
  if ((order.stayName || order.stay) !== stay?.name) return false;
  const expectedOwner = String(stay?.ownerEmail || '').toLowerCase();
  const orderOwner = String(order.ownerEmail || '').toLowerCase();
  return !expectedOwner || !orderOwner || expectedOwner === orderOwner;
};
const stayOrderDates = (order, defaultCheckinTime = '14:00', defaultCheckoutTime = '11:00') => ({
  checkin: order.checkin || order.arrival,
  checkout: order.checkout || order.departure,
  checkinTime: order.checkinTime || defaultCheckinTime,
  checkoutTime: order.checkoutTime || defaultCheckoutTime,
});
const isCheckinTimeAvailable = (date, time, orders, blockedDates, bufferMinutes = 120, defaultCheckinTime = '14:00', defaultCheckoutTime = '11:00') => {
  if (!date || blockedDates.has(date)) return false;
  const nextDay = new Date(`${date}T00:00:00Z`);
  nextDay.setUTCDate(nextDay.getUTCDate() + 1);
  const earliestCheckout = nextDay.getTime() / 60000;
  const bookings = activeStayOrders(orders).map(o => stayOrderDates(o, defaultCheckinTime, defaultCheckoutTime));
  const checkin = bookingMinutes(date, time);
  return bookings.every(order => {
    const start = bookingMinutes(order.checkin, order.checkinTime);
    const end = bookingMinutes(order.checkout, order.checkoutTime);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return true;
    if (checkin >= start) return checkin >= end + bufferMinutes;
    return start - bufferMinutes >= earliestCheckout;
  });
};
const hasCheckinAvailability = (date, orders, blockedDates, bufferMinutes = 120, defaultCheckinTime = '14:00', defaultCheckoutTime = '11:00') =>
  BOOKING_TIMES.some(time => isCheckinTimeAvailable(date, time, orders, blockedDates, bufferMinutes, defaultCheckinTime, defaultCheckoutTime));
const availableCheckinTimes = (date, orders, blockedDates, bufferMinutes = 120, defaultCheckinTime = '14:00', defaultCheckoutTime = '11:00') =>
  BOOKING_TIMES.filter(time => isCheckinTimeAvailable(date, time, orders, blockedDates, bufferMinutes, defaultCheckinTime, defaultCheckoutTime));
const isStayIntervalAvailable = (checkin, checkinTime, checkout, checkoutTime, orders, blockedDates, bufferMinutes = 120, defaultCheckinTime = '14:00', defaultCheckoutTime = '11:00') => {
  if (!stayNights(checkin, checkout)) return false;
  const nights = stayNights(checkin, checkout);
  for (let offset = 0; offset < nights; offset += 1) {
    const date = new Date(`${checkin}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    if (blockedDates.has(date.toISOString().slice(0, 10))) return false;
  }
  const start = bookingMinutes(checkin, checkinTime);
  const end = bookingMinutes(checkout, checkoutTime);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return false;
  return activeStayOrders(orders).every(order => {
    const dates = stayOrderDates(order, defaultCheckinTime, defaultCheckoutTime);
    const existingStart = bookingMinutes(dates.checkin, dates.checkinTime);
    const existingEnd = bookingMinutes(dates.checkout, dates.checkoutTime);
    if (!Number.isFinite(existingStart) || !Number.isFinite(existingEnd)) return true;
    return start >= existingEnd + bufferMinutes || end + bufferMinutes <= existingStart;
  });
};
const availableCheckoutTimes = (checkin, checkinTime, checkout, orders, blockedDates, bufferMinutes = 120, defaultCheckinTime = '14:00', defaultCheckoutTime = '11:00') =>
  checkout && checkout > checkin
    ? BOOKING_TIMES.filter(time => isStayIntervalAvailable(checkin, checkinTime, checkout, time, orders, blockedDates, bufferMinutes, defaultCheckinTime, defaultCheckoutTime))
    : [];
const readLocalAvailability = item => {
  try {
    const localOrders = JSON.parse(localStorage.getItem('odauOrders')) || [];
    const blocked = JSON.parse(localStorage.getItem('odauOwnerBlockedDates')) || {};
    const key = `${String(item.ownerEmail || '').toLowerCase()}:${item.name}`;
    const localDates = item.ownerEmail
      ? blocked[key]
      : Object.entries(blocked).filter(([entry]) => entry.endsWith(`:${item.name}`))
        .flatMap(([, values]) => Array.isArray(values) ? values : []);
    return {
      localOrders,
      blockedDates: new Set(Array.isArray(item.blockedDates)
        ? item.blockedDates
        : Array.isArray(localDates) ? localDates : []),
    };
  } catch {
    return { localOrders: [], blockedDates: new Set() };
  }
};

function CalendarDateInput({ label, value, min, onChange, isDateDisabled, disabled = false }) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => {
    const selected = value ? new Date(`${value}T00:00:00`) : new Date();
    return new Date(selected.getFullYear(), selected.getMonth(), 1);
  });
  useEffect(() => {
    if (!value) return;
    const selected = new Date(`${value}T00:00:00`);
    setMonth(new Date(selected.getFullYear(), selected.getMonth(), 1));
  }, [value]);
  const monthLabel = new Intl.DateTimeFormat('vi-VN', { month: 'long', year: 'numeric' }).format(month);
  const startOffset = month.getDay();
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  return <div className="calendar-date-field">
    <span className="calendar-date-label">{label}</span>
    <button className="calendar-date-trigger" type="button" disabled={disabled} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(current => !current)}>
      {value || 'Chọn ngày'} <span aria-hidden="true">▦</span>
    </button>
    {open && <div className="availability-calendar" role="dialog" aria-label={`Chọn ${label.toLowerCase()}`}>
      <div className="availability-calendar-heading">
        <button type="button" aria-label="Tháng trước" onClick={() => setMonth(current => new Date(current.getFullYear(), current.getMonth() - 1, 1))}>‹</button>
        <strong>{monthLabel}</strong>
        <button type="button" aria-label="Tháng sau" onClick={() => setMonth(current => new Date(current.getFullYear(), current.getMonth() + 1, 1))}>›</button>
      </div>
      <div className="availability-calendar-grid">
        {['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'].map(day => <span className="availability-weekday" key={day}>{day}</span>)}
        {Array.from({ length: startOffset }, (_, index) => <span className="availability-calendar-blank" key={`blank-${index}`} />)}
        {Array.from({ length: daysInMonth }, (_, index) => {
          const date = new Date(month.getFullYear(), month.getMonth(), index + 1);
          const key = localDateKey(date);
          const unavailable = key < min || isDateDisabled(key);
          return <button className={value === key ? 'selected' : ''} type="button" key={key} disabled={unavailable} aria-label={`${key}${unavailable ? ' không còn trống' : ''}`} onClick={() => { onChange(key); setOpen(false); }}>
            {index + 1}
          </button>;
        })}
      </div>
      <p className="availability-calendar-hint">Ngày bị khóa hoặc đã đặt không thể chọn.</p>
    </div>}
  </div>;
}

function readImageFile(file) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error(`${file.name}: chỉ chấp nhận tệp hình ảnh.`));
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      reject(new Error(`${file.name}: dung lượng ảnh tối đa là 10 MB.`));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Không thể đọc ảnh ${file.name}.`));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error(`Tệp ${file.name} không phải ảnh hợp lệ.`));
      image.onload = () => {
        const maxDimension = 1280;
        const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext('2d');
        if (!context) {
          reject(new Error('Trình duyệt không thể xử lý ảnh này.'));
          return;
        }
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve({
          name: file.name,
          src: canvas.toDataURL('image/webp', 0.78),
        });
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function useLoad(loader, deps = []) {
  const [state, setState] = useState({ data: null, error: '', loading: true });
  useEffect(() => {
    let active = true;
    setState(current => ({ ...current, loading: true, error: '' }));
    loader().then(data => {
      if (active) setState({ data, error: '', loading: false });
    }).catch(error => {
      if (active) setState({ data: null, error: error.message, loading: false });
    });
    return () => { active = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

function Header() {
  const user = useCurrentUser();
  const location = useLocation();
  const isHome = location.pathname === '/';
  const [scrolled, setScrolled] = useState(false);
  const [cartCount, setCartCount] = useState(readCart().length);
  useEffect(() => {
    const refresh = () => {
      setCartCount(readCart().length);
    };
    window.addEventListener('storage', refresh);
    window.addEventListener('odau-state', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('odau-state', refresh);
    };
  }, []);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 36);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [location.pathname]);
  function logout() {
    localStorage.removeItem('odauUser');
    localStorage.removeItem('odauToken');
    localStorage.removeItem('odauSession');
    window.dispatchEvent(new Event('odau-state'));
  }
  const headerClass = `site-header${isHome ? ' is-hero' : ''}${scrolled ? ' is-scrolled' : ''}`;
  return (
    <header className={headerClass}>
      <div className="header-inner">
        <Link className="brand" to="/"><span className="brand-mark">Đ</span> Đi Trốn</Link>
        <nav className="nav-links" aria-label="Điều hướng chính">
          <NavLink to="/search">Khám phá</NavLink>
          <NavLink to="/categories">Danh mục</NavLink>
          {user?.role === 'guest' && <><NavLink to="/orders">Đơn của tôi</NavLink><NavLink to="/vouchers">Voucher</NavLink></>}
          {user?.role === 'owner' && <NavLink to="/owner">Chủ nhà</NavLink>}
          {user?.role === 'admin' && <NavLink to="/admin">Quản trị</NavLink>}
        </nav>
        <div className="header-actions">
          <Link className="header-link-action" to="/cart">Giỏ hàng <span className="header-cart-count">{cartCount}</span></Link>
          {user ? (
            <>
              <Link className="user-link" to="/account">{user.name}</Link>
              <button type="button" className="header-logout" onClick={logout}>Đăng xuất</button>
            </>
          ) : <Link className="btn btn-header-cta" to="/account">Đăng nhập</Link>}
        </div>
      </div>
    </header>
  );
}

function Footer() {
  return <footer className="footer"><div className="container footer-inner">
    <Link className="brand" to="/"><span className="brand-mark">Đ</span> Đi Trốn</Link>
    <nav className="footer-links" aria-label="Liên kết cuối trang">
      <Link to="/search">Khám phá</Link>
      <Link to="/categories">Danh mục</Link>
      <Link to="/vouchers">Voucher</Link>
      <Link to="/account">Tài khoản</Link>
    </nav>
    <p>Tìm một nơi hợp để nghỉ ngơi khắp Việt Nam · Phiên bản 1.0</p>
  </div></footer>;
}

function Page({ title, children, className = '' }) {
  return <main className={`container page ${className}`}>
    {title && <div className="page-heading"><h1>{title}</h1></div>}
    {children}
  </main>;
}

function Notice({ error, children }) {
  return error ? <div className="notice error">{error}</div> : children || null;
}
function HoldCountdown({ expiresAt, label = 'Hạn giữ chỗ', onExpire }) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const expiredFiredRef = useRef('');
  const onExpireRef = useRef(onExpire);

  useEffect(() => {
    onExpireRef.current = onExpire;
  }, [onExpire]);

  const expiresMs = expiresAt ? new Date(expiresAt).getTime() : NaN;
  const remainingMs = Number.isFinite(expiresMs) ? expiresMs - nowMs : NaN;
  const isExpired = Number.isFinite(remainingMs) && remainingMs <= 0;

  useEffect(() => {
    if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) return undefined;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [expiresMs]);

  useEffect(() => {
    if (!isExpired || !expiresAt || !onExpireRef.current) return undefined;
    const key = String(expiresAt);
    if (expiredFiredRef.current === key) return undefined;
    expiredFiredRef.current = key;
    const timer = window.setTimeout(() => onExpireRef.current?.(), 1500);
    return () => window.clearTimeout(timer);
  }, [isExpired, expiresAt]);

  if (!Number.isFinite(expiresMs)) return null;
  const totalSec = Math.max(0, Math.floor(remainingMs / 1000));
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const countdownText = hours > 0
    ? `${hours} giờ ${String(minutes).padStart(2, '0')} phút ${String(seconds).padStart(2, '0')} giây`
    : `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

  return <p className={`order-hold-timer${isExpired ? ' is-expired' : ''}`} role="status">
    {isExpired
      ? `${label}: đã hết hạn lúc ${formattedDateTime(expiresAt)}`
      : `${label}: còn ${countdownText} · hết hạn lúc ${formattedDateTime(expiresAt)}`}
  </p>;
}


function StayCard({ stay, searchQuery = '' }) {
  return <article className="stay-card">
    <Link to={`/stay/${stay._id}${searchQuery ? `?${searchQuery}` : ''}`}>
      <div className="stay-image">
        <img src={stay.image} alt={stay.name} loading="lazy" />
      </div>
      <div className="stay-info">
        <div className="stay-top"><h3 className="stay-title">{stay.name}</h3><span className="rating">★ {ratingLabel(stay)}</span></div>
        <p className="stay-location">{stay.place} · {stay.detail || stay.type}</p>
        <div className="stay-bottom"><span>{stay.type}</span><strong className="stay-price">{money(stay.price)} <small>/ đêm</small></strong></div>
      </div>
    </Link>
  </article>;
}

function StayGrid({ stays, loading, error, searchQuery = '' }) {
  if (loading) return <p className="muted">Đang tải danh sách chỗ nghỉ…</p>;
  if (error) return <Notice error={error} />;
  if (!stays?.length) return <div className="empty-state">Chưa tìm thấy chỗ nghỉ phù hợp. Hãy thử thay đổi bộ lọc.</div>;
  return <div className="stay-grid">{stays.map(stay => <StayCard key={stay._id} stay={stay} searchQuery={searchQuery} />)}</div>;
}

function Home() {
  const { data, loading, error } = useLoad(async () => (await api.getStays()).stays);
  const navigate = useNavigate();
  function search(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const query = new URLSearchParams();
    if (form.get('destination')) query.set('destination', form.get('destination'));
    if (form.get('checkin')) query.set('checkin', form.get('checkin'));
    if (form.get('checkout')) query.set('checkout', form.get('checkout'));
    navigate(`/search?${query}`);
  }
  const stays = Array.isArray(data) ? data : [];
  const spotlight = stays[0] || null;
  const gridStays = stays.slice(1, 7);
  const destinationMap = stays.reduce((acc, stay) => {
    const raw = String(stay.place || '').trim();
    if (!raw) return acc;
    const key = raw.toLocaleLowerCase('vi');
    if (!acc[key]) {
      acc[key] = { label: raw, count: 0 };
    } else if (raw !== raw.toLowerCase() && acc[key].label === acc[key].label.toLowerCase()) {
      acc[key].label = raw;
    }
    acc[key].count += 1;
    return acc;
  }, {});
  const destinations = Object.values(destinationMap)
    .sort((a, b) => b.count - a.count)
    .slice(0, 6)
    .map(item => [item.label, item.count]);

  return <>
    <section className="hero-stage">
      <div className="hero-stage-inner">
        <h1>Tìm nơi chốn để thấy bình yên.</h1>
        <p className="hero-subtitle">Homestay, villa và căn hộ chọn lọc khắp Việt Nam, kiểm tra lịch trống chính xác theo giờ.</p>
        <form className="search-panel" onSubmit={search}>
          <label>Điểm đến<input name="destination" placeholder="Đà Lạt, Hội An, Đà Nẵng..." /></label>
          <label>Nhận phòng<input name="checkin" type="date" /></label>
          <label>Trả phòng<input name="checkout" type="date" /></label>
          <button className="btn" type="submit">Tìm chỗ nghỉ</button>
        </form>
      </div>
    </section>

    <section className="editorial-section">
      <div className="container">
        <div className="section-header-row">
          <h2>Chỗ nghỉ nổi bật</h2>
          <Link className="text-link" to="/search">Xem tất cả</Link>
        </div>
        {loading && <p className="muted">Đang tải danh sách chỗ nghỉ...</p>}
        {error && <Notice error={error} />}
        {!loading && !error && spotlight && (
          <Link className="spotlight-stay" to={`/stay/${spotlight._id}`}>
            <div className="spotlight-media">
              <img src={spotlight.image} alt={spotlight.name} />
            </div>
            <div className="spotlight-body">
              <p className="spotlight-meta">{spotlight.place} · {spotlight.type} · ★ {ratingLabel(spotlight)}</p>
              <h3>{spotlight.name}</h3>
              <p className="spotlight-desc">{spotlight.features || spotlight.detail || `Không gian nghỉ dưỡng yên tĩnh tại ${spotlight.place}.`}</p>
              <div className="spotlight-price">{money(spotlight.price)} <span>/ đêm</span></div>
              <div><span className="btn btn-ink">Xem chỗ nghỉ</span></div>
            </div>
          </Link>
        )}
        {!loading && !error && gridStays.length > 0 && <StayGrid stays={gridStays} loading={false} error="" />}
        {!loading && !error && !stays.length && <div className="empty-state">Chưa có chỗ nghỉ nào được mở đặt.</div>}
      </div>
    </section>

    {destinations.length > 0 && (
      <section className="destinations-band">
        <div className="container">
          <h2>Điểm đến phổ biến</h2>
          <div className="destinations-list">
            {destinations.map(([place, count]) => (
              <Link className="destination-row" key={place} to={`/search?destination=${encodeURIComponent(place)}`}>
                <strong>{place}</strong>
                <span>{count} chỗ nghỉ</span>
              </Link>
            ))}
          </div>
        </div>
      </section>
    )}

    <section className="editorial-section">
      <div className="container">
        <div className="story-split">
          <div className="story-media">
            <img src="/images/editorial-coast.jpg" alt="Sân trong biệt thự ven biển Việt Nam buổi sáng" loading="lazy" />
          </div>
          <div className="story-copy">
            <h2>Đặt phòng rõ ràng, nghỉ ngơi trọn vẹn</h2>
            <p>Mọi lượt đặt trên Đi Trốn đều đồng bộ trực tiếp với lịch chủ nhà và tính giá tại máy chủ để tránh trùng lịch hay sai lệch chi phí.</p>
            <div className="benefit-list">
              <div className="benefit-item">
                <strong>Lịch trống theo từng khung giờ</strong>
                <span>Tự động chừa hai tiếng dọn phòng giữa hai lượt khách và loại trừ ngày chủ nhà đã khóa.</span>
              </div>
              <div className="benefit-item">
                <strong>Giá gốc minh bạch</strong>
                <span>Tổng tiền, phí dịch vụ và mã ưu đãi được xác nhận trực tiếp từ máy chủ trước khi tạo đơn.</span>
              </div>
              <div className="benefit-item">
                <strong>Đánh giá từ kỳ nghỉ thực tế</strong>
                <span>Chỉ khách đã hoàn thành lưu trú mới có thể viết nhận xét và cập nhật điểm trung bình của chỗ nghỉ.</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  </>;
}

function SearchPage() {
  const [params, setParams] = useSearchParams();
  const [filters, setFilters] = useState({
    destination: params.get('destination') || '',
    type: params.get('type') || '',
    checkin: params.get('checkin') || '',
    checkout: params.get('checkout') || '',
    guests: params.get('guests') || '',
    minPrice: params.get('minPrice') || '',
    maxPrice: params.get('maxPrice') || '',
  });
  const [refresh, setRefresh] = useState(0);
  const state = useLoad(async () => (await api.getStays(filters)).stays, [refresh]);
  const staySearchQuery = new URLSearchParams(
    Object.entries({
      checkin: filters.checkin,
      checkout: filters.checkout,
      guests: filters.guests ? `${filters.guests} khách` : '',
    }).filter(([, value]) => value),
  ).toString();
  function update(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const next = Object.fromEntries(form.entries());
    setFilters(next);
    setParams(Object.fromEntries(Object.entries(next).filter(([, value]) => value)));
    setRefresh(value => value + 1);
  }
  return <Page title="Khám phá chỗ nghỉ">
    <form className="filter-panel" onSubmit={update}>
      <label>Điểm đến<input name="destination" value={filters.destination} onChange={event => setFilters({ ...filters, destination: event.target.value })} placeholder="Đà Lạt, Hội An…" /></label>
      <label>Loại hình<select name="type" value={filters.type} onChange={event => setFilters({ ...filters, type: event.target.value })}><option value="">Tất cả</option><option>Homestay</option><option>Villa</option><option>Căn hộ</option><option>Nhà gỗ</option></select></label>
      <label>Nhận phòng<input name="checkin" type="date" value={filters.checkin} onChange={event => setFilters({ ...filters, checkin: event.target.value })} /></label>
      <label>Trả phòng<input name="checkout" type="date" value={filters.checkout} min={filters.checkin || undefined} onChange={event => setFilters({ ...filters, checkout: event.target.value })} /></label>
      <label>Số khách<input name="guests" type="number" min="1" max="20" placeholder="Bất kỳ" value={filters.guests} onChange={event => setFilters({ ...filters, guests: event.target.value })} /></label>
      <label>Giá từ<input name="minPrice" type="number" min="0" placeholder="0" value={filters.minPrice} onChange={event => setFilters({ ...filters, minPrice: event.target.value })} /></label>
      <label>Giá đến<input name="maxPrice" type="number" min="0" placeholder="Không giới hạn" value={filters.maxPrice} onChange={event => setFilters({ ...filters, maxPrice: event.target.value })} /></label>
      <button className="btn" type="submit">Lọc kết quả</button>
    </form>
    <StayGrid stays={state.data} loading={state.loading} error={state.error} searchQuery={staySearchQuery} />
  </Page>;
}

function CategoriesPage() {
  const categories = useLoad(async () => (await api.getCategories()).categories, []);
  const [selected, setSelected] = useState('');
  const stays = useLoad(async () => (await api.getStays(selected ? { type: selected } : {})).stays, [selected]);
  return <Page title="Tìm theo danh mục">
    <Notice error={categories.error} />
    <div className="category-grid">{(categories.data || []).map(category =>
      <button key={category._id} className={`category-tile ${selected === category.name ? 'selected' : ''}`} onClick={() => setSelected(selected === category.name ? '' : category.name)}>
        <span>{category.icon || '⌂'}</span><strong>{category.name}</strong><small>{category.description}</small>
      </button>)}</div>
    <h2 className="subheading">{selected || 'Tất cả chỗ nghỉ'}</h2>
    <StayGrid stays={stays.data} loading={stays.loading} error={stays.error} />
  </Page>;
}

function StayPage() {
  const { id } = useParams();
  const user = useCurrentUser();
  const [stayRefresh, setStayRefresh] = useState(0);
  const state = useLoad(() => api.getStay(id), [id, stayRefresh]);
  const stay = state.data?.stay;
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const [coverImageIndex, setCoverImageIndex] = useState(0);
  const [arrival, setArrival] = useState(() => searchParams.get('arrival') || searchParams.get('checkin') || '');
  const [departure, setDeparture] = useState(() => searchParams.get('departure') || searchParams.get('checkout') || '');
  const [checkinTime, setCheckinTime] = useState(() => searchParams.get('checkinTime') || '14:00');
  const [checkoutTime, setCheckoutTime] = useState(() => searchParams.get('checkoutTime') || '11:00');
  const [guests, setGuests] = useState(() => searchParams.get('guests') || '2 khách');
  const [availabilityMessage, setAvailabilityMessage] = useState('Chọn ngày để kiểm tra phòng trống.');
  const [favorite, setFavorite] = useState(false);
  const ordersState = useLoad(() => api.getStayAvailability(id), [id]);
  useEffect(() => {
    const images = stay?.images || [];
    const index = images.indexOf(stay?.image);
    setCoverImageIndex(index >= 0 ? index : 0);
  }, [stay?._id, stay?.image]);
  useEffect(() => {
    if (!stay) return;
    try {
      const saved = JSON.parse(localStorage.getItem('odauFavorites'));
      setFavorite(Array.isArray(saved) && saved.includes(String(stay._id)));
    } catch {
      setFavorite(false);
    }
  }, [stay?._id]);
  const maxGuests = resolveMaxGuests(stay);
  const isAdminViewer = user?.role === 'admin';
  const isOwnStay = Boolean(user && stay?.ownerEmail && user.email?.toLowerCase() === stay.ownerEmail.toLowerCase() && !isAdminViewer);
  useEffect(() => {
    if (stay && location.hash === '#reviews') {
      document.getElementById('reviews')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [location.hash, stay?._id]);
  useEffect(() => {
    const selectedCount = Number((guests.match(/\d+/) || [])[0]) || 1;
    if (selectedCount > maxGuests) setGuests(`${Math.min(maxGuests, 2)} khách`);
  }, [guests, maxGuests]);
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const localAvailability = readLocalAvailability(stay || {});
  const stayBlockedDates = Array.isArray(ordersState.data?.blockedDates)
    ? new Set(ordersState.data.blockedDates)
    : localAvailability.blockedDates;
  const stayOrders = [
    ...(ordersState.data?.bookedSlots || []),
    ...localAvailability.localOrders.filter(order => isOrderForStay(order, stay)),
  ];
  const checkinOptions = arrival && !ordersState.loading && !ordersState.error
    ? availableCheckinTimes(arrival, stayOrders, stayBlockedDates)
    : [];
  const checkoutOptions = departure && checkinTime && !ordersState.loading && !ordersState.error
    ? availableCheckoutTimes(arrival, checkinTime, departure, stayOrders, stayBlockedDates)
    : [];
  useEffect(() => {
    if (!arrival || ordersState.loading || ordersState.error) return;
    const options = availableCheckinTimes(arrival, stayOrders, stayBlockedDates);
    if (options.length && !options.includes(checkinTime)) {
      setCheckinTime(options.includes('14:00') ? '14:00' : options[0]);
    }
  }, [arrival, checkinTime, ordersState.data, ordersState.error, ordersState.loading, stay?.name]);
  useEffect(() => {
    if (!arrival || !departure || ordersState.loading || ordersState.error) return;
    const options = availableCheckoutTimes(arrival, checkinTime, departure, stayOrders, stayBlockedDates);
    if (options.length && !options.includes(checkoutTime)) {
      setCheckoutTime(options.includes('11:00') ? '11:00' : options[0]);
    }
  }, [arrival, checkinTime, checkoutTime, departure, ordersState.data, ordersState.error, ordersState.loading, stay?.name]);
  function isAvailable(checkin, checkout) {
    if (!checkin || !checkout || checkout <= checkin) {
      return { available: false, message: 'Ngày trả phòng phải sau ngày nhận phòng.' };
    }
    const available = isStayIntervalAvailable(checkin, checkinTime, checkout, checkoutTime, stayOrders, stayBlockedDates);
    return available
      ? { available: true, message: '✓ Còn phòng trong khoảng ngày bạn chọn.' }
      : { available: false, message: 'Khoảng ngày/giờ này không còn trống hoặc chưa đủ 2 tiếng để dọn phòng.' };
  }
  function checkAvailability() {
    if (ordersState.loading) {
      setAvailabilityMessage('Đang kiểm tra lịch phòng…');
      return false;
    }
    if (ordersState.error) {
      setAvailabilityMessage(`Không thể kiểm tra lịch phòng: ${ordersState.error}`);
      return false;
    }
    const result = isAvailable(arrival, departure);
    setAvailabilityMessage(result.message);
    return result.available;
  }
  function toggleFavorite() {
    const favorites = (() => {
      try {
        const saved = JSON.parse(localStorage.getItem('odauFavorites'));
        return Array.isArray(saved) ? saved : [];
      }
      catch { return []; }
    })();
    const next = favorite
      ? favorites.filter(item => item !== String(stay._id))
      : [...new Set([...favorites, String(stay._id)])];
    localStorage.setItem('odauFavorites', JSON.stringify(next));
    setFavorite(!favorite);
  }
  function addToCart(event) {
    event.preventDefault();
    if (!checkAvailability()) return;
    const cart = readCart();
    cart.push({ stayId: stay._id, name: stay.name, image: stay.image, place: stay.place, price: stay.price, ownerEmail: stay.ownerEmail, maxGuests, checkin: arrival, checkout: departure, checkinTime, checkoutTime, guests, rooms: 1 });
    localStorage.setItem('odauCart', JSON.stringify(cart));
    window.dispatchEvent(new Event('odau-state'));
    navigate('/cart');
  }
  function bookNow(event) {
    event.preventDefault();
    if (!checkAvailability()) return;
    const query = new URLSearchParams({
      stayId: stay._id,
      stay: stay.name,
      rate: String(stay.price),
      arrival,
      departure,
      checkinTime,
      checkoutTime,
      guests,
      maxGuests: String(maxGuests),
      image: stay.image || '',
      place: stay.place || '',
      ownerEmail: stay.ownerEmail || '',
    });
    navigate(`/booking/booking.html?${query}`);
  }
  useEffect(() => {
    if (!arrival || !departure || ordersState.loading || ordersState.error || !stay) return;
    setAvailabilityMessage(isAvailable(arrival, departure).message);
  }, [arrival, checkinTime, checkoutTime, departure, ordersState.data, ordersState.error, ordersState.loading, stay?.name]);
  if (state.loading) return <Page><p className="muted">Đang tải chỗ nghỉ…</p></Page>;
  if (state.error) return <Page title="Không tìm thấy chỗ nghỉ"><Notice error={state.error} /></Page>;
  if (!stay) return <Page title="Không tìm thấy chỗ nghỉ"><div className="empty-state">Chỗ nghỉ này hiện không khả dụng. <Link to="/search">Khám phá chỗ nghỉ</Link></div></Page>;
  const legacyGalleries = {
    'Nhà bên rừng thông': [
      'https://images.unsplash.com/photo-1449158743715-0a90ebb6d2d8?auto=format&fit=crop&w=1200&q=85',
      'https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=700&q=85',
      'https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=700&q=85',
      'https://images.unsplash.com/photo-1600607687920-4e2a09cf159d?auto=format&fit=crop&w=1200&q=85',
    ],
    'Căn hộ hướng biển': [
      'https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=1200&q=85',
      'https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=700&q=85',
      'https://images.unsplash.com/photo-1600607687920-4e2a09cf159d?auto=format&fit=crop&w=700&q=85',
    ],
    'Villa nhỏ bên sông': [
      'https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=1200&q=85',
      'https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=700&q=85',
      'https://images.unsplash.com/photo-1600607687920-4e2a09cf159d?auto=format&fit=crop&w=700&q=85',
    ],
  };
  const gallery = Array.isArray(stay.images) && stay.images.length
    ? stay.images
    : legacyGalleries[stay.name] || [stay.image];
  const featuredIndex = gallery[coverImageIndex] ? coverImageIndex : 0;
  const featuredImages = [
    { image: gallery[featuredIndex], index: featuredIndex },
    ...gallery
      .map((image, index) => ({ image, index }))
      .filter(item => item.index !== featuredIndex)
      .slice(0, 3),
  ].filter(item => item.image);
  const amenities = (stay.amenities || []).map(item => ({
    kitchen: '🍳 Bếp',
    wifi: '📶 Wifi',
    parking: '🚗 Chỗ đậu xe',
    pool: '🏊 Hồ bơi',
    bbq: '🔥 Khu BBQ',
  }[item] || item));
  const bookingError = ordersState.error ? `Không thể kiểm tra lịch phòng: ${ordersState.error}` : '';
  return <Page className="stay-detail">
    <div className="stay-page-top">
      <Link className="text-link" to="/search">← Quay lại kết quả tìm kiếm</Link>
      <h1>{stay.name}</h1>
      <p>★ {ratingLabel(stay)} <span>·</span> 📍 {stay.place}{stay.detail ? ` · ${stay.detail}` : ''}</p>
    </div>
    <div className="stay-gallery">
      {featuredImages.map(({ image, index }, position) =>
        <button className={`stay-gallery-image ${position === 0 ? 'selected' : ''}`} key={`${index}-${image}`} type="button" onClick={() => setCoverImageIndex(index)} aria-label={`Đặt ảnh ${index + 1} làm ảnh đại diện`}>
          <img src={image} alt={`${stay.name} - ${position === 0 ? 'ảnh đại diện' : `ảnh ${index + 1}`}`} />
        </button>)}
    </div>
    <div className="detail-layout">
      <section className="stay-detail-content">
        <div className="stay-detail-panel">
          <div className="stay-detail-panel-heading">
            <div><h2>{stay.type || 'Chỗ nghỉ'} · Chủ nhà trên Đi Trốn</h2><p>{[stay.detail || stay.place, stay.badge].filter(Boolean).join(' · ')}</p></div>
          </div>
          <p className="stay-description">{stay.features || `Không gian nghỉ dưỡng thoải mái tại ${stay.place || 'Việt Nam'}, phù hợp cho chuyến đi tiếp theo của bạn.`}</p>
          <div className="notice">✦ Đặt phòng trực tuyến · Xem lịch trống trước khi gửi yêu cầu</div>
        </div>
        <div className="stay-detail-panel">
          <h2>Tiện nghi nổi bật</h2>
          <div className="amenities">{amenities.length ? amenities.map(item => <span key={item}>{item}</span>) : <span>Tiện nghi thoải mái cho kỳ nghỉ của bạn</span>}</div>
        </div>
                  <div className="stay-detail-panel host-panel">
            <h2>Gặp gỡ host của bạn</h2>
            <div className="host-summary-card">
              <span className="host-avatar">
                {(stay.ownerName || stay.ownerEmail || 'Chủ nhà').trim().charAt(0).toUpperCase()}
              </span>
              <div>
                <strong>{stay.ownerName || (stay.ownerEmail ? stay.ownerEmail.split('@')[0] : 'Chủ nhà')}</strong>
                <div className="muted">
                  {[stay.badge || 'Host trên Đi Trốn', stay.place].filter(Boolean).join(' · ')}
                </div>
                {user && stay.ownerEmail
                  ? <div className="muted">Liên hệ: {stay.ownerEmail}</div>
                  : <div className="muted">Đăng nhập để xem thông tin liên hệ chủ nhà.</div>}
              </div>
            </div>
            <p>
              {stay.ownerBio ||
                'Chủ nhà sẽ nhận được yêu cầu đặt phòng và thông tin liên hệ của bạn sau khi xác nhận.'}
            </p>
          </div>
      </section>
      <aside className="booking-card stay-booking-card">
        <div className="stay-booking-price">{money(stay.price)} <small>/ đêm</small></div>
        <div className="stay-booking-summary"><span>★ {ratingLabel(stay)}</span>
          <button className="text-button favorite-button" type="button" onClick={toggleFavorite}>{favorite ? '♥ Đã lưu yêu thích' : '♡ Lưu yêu thích'}</button>
        </div>
        <form onSubmit={bookNow}>
          <div className="form-grid">
            <CalendarDateInput label="Nhận phòng" value={arrival} min={todayKey} disabled={ordersState.loading || Boolean(ordersState.error)}
              isDateDisabled={date => !hasCheckinAvailability(date, stayOrders, stayBlockedDates)}
              onChange={date => {
                setArrival(date);
                if (departure && departure <= date) setDeparture('');
                setAvailabilityMessage('Chọn ngày để kiểm tra phòng trống.');
              }} />
            <CalendarDateInput label="Trả phòng" value={departure} min={arrival ? (() => {
              const next = new Date(`${arrival}T00:00:00Z`);
              next.setUTCDate(next.getUTCDate() + 1);
              return next.toISOString().slice(0, 10);
            })() : todayKey}
              disabled={!arrival || !checkinTime || !checkinOptions.length || ordersState.loading || Boolean(ordersState.error)}
              isDateDisabled={date => !availableCheckoutTimes(arrival, checkinTime, date, stayOrders, stayBlockedDates).length}
              onChange={date => {
                const options = availableCheckoutTimes(arrival, checkinTime, date, stayOrders, stayBlockedDates);
                setDeparture(date);
                setCheckoutTime(options.includes(checkoutTime) ? checkoutTime : options.includes('11:00') ? '11:00' : options[0] || '');
                setAvailabilityMessage('Chọn ngày và giờ để kiểm tra phòng trống.');
              }} />
            <label className="stay-time-field">Giờ nhận phòng<select value={checkinTime} disabled={!arrival || ordersState.loading || Boolean(ordersState.error)}
              onChange={event => { setCheckinTime(event.target.value); setAvailabilityMessage('Chọn ngày và giờ để kiểm tra phòng trống.'); }}>
              {checkinOptions.length ? checkinOptions.map(time => <option key={time}>{time}</option>) : <option value="">{arrival ? 'Hết giờ trống' : 'Chọn ngày'}</option>}
            </select></label>
            <label className="stay-time-field">Giờ trả phòng<select value={checkoutTime} disabled={!departure || !checkoutOptions.length || ordersState.loading || Boolean(ordersState.error)}
              onChange={event => { setCheckoutTime(event.target.value); setAvailabilityMessage('Chọn ngày và giờ để kiểm tra phòng trống.'); }}>
              {checkoutOptions.length ? checkoutOptions.map(time => <option key={time}>{time}</option>) : <option value="">{departure ? 'Hết giờ trống' : 'Chọn ngày'}</option>}
            </select></label>
            <label className="guest-field">Số khách<select value={guests} onChange={event => setGuests(event.target.value)}>
              {Array.from({ length: maxGuests }, (_, index) => `${index + 1} khách`).map(option => <option key={option}>{option}</option>)}
            </select></label>
          </div>
          <p className={`notice stay-availability ${availabilityMessage.startsWith('✓') ? 'success' : ''} ${availabilityMessage.startsWith('Không thể') ? 'error' : ''}`} role="status">{bookingError || (isAdminViewer ? 'Tài khoản quản trị không dùng để đặt phòng. Vui lòng đăng nhập bằng tài khoản khách hàng.' : isOwnStay ? 'Đây là chỗ nghỉ của bạn, không thể tự đặt phòng.' : availabilityMessage)}</p>
          <button className="btn full-width" type="submit" disabled={isAdminViewer || isOwnStay || ordersState.loading || Boolean(ordersState.error)}>Kiểm tra &amp; đặt phòng</button>
          <button className="btn btn-outline full-width stay-cart-button" type="button" onClick={addToCart} disabled={isAdminViewer || isOwnStay || !arrival || !departure || !checkinOptions.length || !checkoutOptions.length || ordersState.loading || Boolean(ordersState.error)}>Thêm vào giỏ đặt phòng</button>
        </form>
        <p className="muted small">Chưa trừ tiền ngay · Bạn sẽ xem lại thông tin ở bước tiếp theo.</p>
      </aside>
    </div>
    <div id="reviews"><StayReviews stay={stay} onChanged={() => setStayRefresh(value => value + 1)} /></div>
  </Page>;
}

function LegacyStayRedirect() {
  const location = useLocation();
  const navigate = useNavigate();
  const state = useLoad(async () => (await api.getStays()).stays, []);
  const legacyName = new URLSearchParams(location.search).get('stay');
  const defaultStay = !legacyName && ['/stay/stay.html', '/stay/index.html'].includes(location.pathname)
    ? 'Nhà bên rừng thông'
    : '';
  const match = state.data?.find(stay =>
    stay.path === location.pathname
    || ((legacyName || defaultStay) && stay.name.toLowerCase() === (legacyName || defaultStay).trim().toLowerCase()));

  useEffect(() => {
    if (match) navigate(`/stay/${match._id}${location.search}`, { replace: true });
  }, [match, navigate, location.search]);

  if (state.loading) return <Page><p className="muted">Đang mở chỗ nghỉ…</p></Page>;
  if (state.error) return <Page title="Không thể mở chỗ nghỉ"><Notice error={state.error} /></Page>;
  if (match) return null;
  return <Navigate to={`/search${location.search}`} replace />;
}

function CartPage() {
  const [items, setItems] = useState(readCart);
  const navigate = useNavigate();
  function update(next) {
    setItems(next);
    localStorage.setItem('odauCart', JSON.stringify(next));
    window.dispatchEvent(new Event('odau-state'));
  }
  return <Page title="Giỏ đặt phòng">
    {!items.length ? <div className="empty-state">Giỏ hàng đang trống. <Link to="/search">Khám phá chỗ nghỉ</Link></div> :
      <div className="cart-layout"><div className="cart-list">{items.map((item, index) =>
        <article className="cart-item" key={`${item.stayId}-${index}`}>
          <img src={item.image} alt="" /><div className="cart-item-body">
            <h2>{item.name}</h2><p>{item.place} · {money(item.price)} / đêm</p>
            <div className="date-row"><label>Nhận phòng<input type="date" value={item.checkin || ''} onChange={event => update(items.map((entry, i) => i === index ? { ...entry, checkin: event.target.value } : entry))} /></label>
              <label>Trả phòng<input type="date" value={item.checkout || ''} onChange={event => update(items.map((entry, i) => i === index ? { ...entry, checkout: event.target.value } : entry))} /></label>
            </div><button className="text-button danger-text" onClick={() => update(items.filter((_, i) => i !== index))}>Xóa khỏi giỏ</button>
          </div>
        </article>)}</div>
        <aside className="booking-card"><h2>Tóm tắt</h2><p>{items.length} chỗ nghỉ đã chọn</p>
          <button className="btn full-width" onClick={() => navigate('/booking')}>Tiếp tục đặt phòng</button></aside>
      </div>}
  </Page>;
}

function BookingPage() {
  const [searchParams] = useSearchParams();
  const directItem = searchParams.get('stay') ? {
    stayId: searchParams.get('stayId') || '',
    maxGuests: Number(searchParams.get('maxGuests')) || 6,
    name: searchParams.get('stay'),
    image: searchParams.get('image') || '',
    place: searchParams.get('place') || '',
    price: Number(searchParams.get('rate')) || 0,
    ownerEmail: searchParams.get('ownerEmail') || '',
    checkin: searchParams.get('arrival') || searchParams.get('checkin') || '',
    checkout: searchParams.get('departure') || searchParams.get('checkout') || '',
    checkinTime: searchParams.get('checkinTime') || '14:00',
    checkoutTime: searchParams.get('checkoutTime') || '11:00',
    guests: searchParams.get('guests') || '2 khách',
    rooms: 1,
  } : null;
  const isDirectBooking = Boolean(directItem);
  const [items, setItems] = useState(() => directItem ? [directItem] : readCart());
  const user = useCurrentUser();
  const [schedules, setSchedules] = useState(() => items.map(item => ({
    checkin: item.checkin || '',
    checkout: item.checkout || '',
    checkinTime: item.checkinTime || '14:00',
    checkoutTime: item.checkoutTime || '11:00',
    guests: item.guests || '2 khách',
  })));
  const [paymentMethod, setPaymentMethod] = useState('Chuyển khoản ngân hàng');
  const [coupon, setCoupon] = useState('');
  const [appliedVoucher, setAppliedVoucher] = useState(null);
  const [couponChecking, setCouponChecking] = useState(false);
  const [couponMessage, setCouponMessage] = useState('Nhập mã ưu đãi từ trang Voucher để hệ thống kiểm tra điều kiện.');
  const couponRequestRef = useRef(0);
  const [invoiceRequested, setInvoiceRequested] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dateMessage, setDateMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingOrders, setPendingOrders] = useState(null);
  const [transferReference, setTransferReference] = useState('');
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [qrError, setQrError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const configState = useLoad(async () => (await api.getConfig()).config, []);
  const stayAvailabilityState = useLoad(async () => Promise.all(items.map(async item => {
    if (!item.stayId) return { stayId: '', blockedDates: undefined, bookedSlots: [], stay: null };
    const [availabilityRes, stayRes] = await Promise.all([
      api.getStayAvailability(item.stayId),
      api.getStay(item.stayId),
    ]);
    return {
      stayId: item.stayId,
      blockedDates: availabilityRes.blockedDates || [],
      bookedSlots: availabilityRes.bookedSlots || [],
      stay: stayRes.stay || null,
    };
  })), [items, refresh]);
  const ordersState = stayAvailabilityState;
  const todayKey = localDateKey(new Date());
  const stayRows = items.map((item, index) => {
    const serverStay = stayAvailabilityState.data?.find(entry => entry.stayId === item.stayId)?.stay;
    const authoritativeItem = serverStay
      ? {
          ...item,
          name: serverStay.name,
          place: serverStay.place,
          image: serverStay.image || item.image,
          price: Number(serverStay.price) || 0,
          ownerEmail: serverStay.ownerEmail || '',
          maxGuests: resolveMaxGuests(serverStay),
        }
      : item;
    const nights = stayNights(schedules[index]?.checkin, schedules[index]?.checkout);
    const subtotal = Number(authoritativeItem.price || 0) * nights * Number(authoritativeItem.rooms || 1);
    return { item: authoritativeItem, index, schedule: schedules[index], nights, subtotal };
  });
  const isAdminViewer = user?.role === 'admin';
  const hasSelfBooking = stayRows.some(({ item }) =>
    user && item.ownerEmail && user.email?.toLowerCase() === item.ownerEmail.toLowerCase() && !isAdminViewer);
  const serviceFeePerNight = configState.data ? Number(configState.data.serviceFeePerNight || 0) : 0;
  const defaultCheckinTime = configState.data?.defaultCheckinTime || '14:00';
  const defaultCheckoutTime = configState.data?.defaultCheckoutTime || '11:00';
  const cleaningBufferMinutes = Number(configState.data?.cleaningBufferMinutes ?? 120);
  const pendingHoldMinutes = Number(configState.data?.pendingHoldMinutes ?? 30);
  const codHoldHours = Number(configState.data?.codHoldHours ?? 24);
  const subtotal = stayRows.reduce((total, row) => total + row.subtotal, 0);
  const serviceFee = stayRows.reduce((total, row) => total + row.nights * serviceFeePerNight, 0);
  const discount = appliedVoucher ? Number(appliedVoucher.discountAmount || 0) : 0;
  const total = Math.max(0, subtotal + serviceFee - discount);
  const bookingOrderId = `OD${Date.now().toString().slice(-7)}`;
  const qrUrl = `https://img.vietqr.io/image/${BANK_CONFIG.bin}-${BANK_CONFIG.accountNumber}-compact2.png?${new URLSearchParams({
    amount: String(total),
    addInfo: `DITRON ${transferReference}`,
    accountName: BANK_CONFIG.accountName,
  })}`;

  function ordersFor(item) {
    const localAvailability = readLocalAvailability(item);
    const sharedStay = stayAvailabilityState.data?.find(stay => stay.stayId === item.stayId);
    return {
      orders: [
        ...(sharedStay?.bookedSlots || []),
        ...localAvailability.localOrders.filter(order => isOrderForStay(order, item)),
      ],
      blockedDates: Array.isArray(sharedStay?.blockedDates)
        ? new Set(sharedStay.blockedDates)
        : localAvailability.blockedDates,
    };
  }

  function clearAppliedCoupon(message = 'Lịch hoặc mã đã thay đổi. Vui lòng bấm Áp dụng lại nếu dùng ưu đãi.') {
    couponRequestRef.current += 1;
    setAppliedVoucher(null);
    setCouponChecking(false);
    setCouponMessage(message);
  }

  function updateSchedule(index, updates) {
    setSchedules(current => current.map((schedule, scheduleIndex) =>
      scheduleIndex === index ? { ...schedule, ...updates } : schedule));
    if (appliedVoucher) clearAppliedCoupon();
    setDateMessage('');
  }

  function validateSchedule(item, schedule) {
    if (!schedule?.checkin || !schedule?.checkout || schedule.checkout <= schedule.checkin) {
      return 'Ngày trả phòng phải sau ngày nhận phòng.';
    }
    if (schedule.checkin < todayKey) return 'Ngày nhận phòng không thể ở quá khứ.';
    if (ordersState.loading) return 'Đang tải lịch đặt phòng, vui lòng thử lại.';
    if (ordersState.error) return `Không thể kiểm tra lịch đặt phòng: ${ordersState.error}`;
    if (stayAvailabilityState.loading) return 'Đang tải lịch khóa phòng, vui lòng thử lại.';
    if (stayAvailabilityState.error) return `Không thể kiểm tra lịch khóa phòng: ${stayAvailabilityState.error}`;

    const { orders, blockedDates } = ordersFor(item);
    return isStayIntervalAvailable(
      schedule.checkin,
      schedule.checkinTime,
      schedule.checkout,
      schedule.checkoutTime,
      orders,
      blockedDates,
      cleaningBufferMinutes,
      defaultCheckinTime,
      defaultCheckoutTime,
    ) ? '' : `Lịch này bị trùng hoặc không đủ ${cleaningBufferMinutes} phút dọn phòng giữa hai lượt khách.`;
  }

  function checkinTimesFor(item, schedule) {
    if (!schedule?.checkin) return [];
    const { orders, blockedDates } = ordersFor(item);
    return availableCheckinTimes(schedule.checkin, orders, blockedDates, cleaningBufferMinutes, defaultCheckinTime, defaultCheckoutTime);
  }

  function availableCheckoutTimesFor(item, schedule) {
    if (!schedule?.checkin || !schedule?.checkout) return [];
    const { orders, blockedDates } = ordersFor(item);
    return availableCheckoutTimes(
      schedule.checkin,
      schedule.checkinTime,
      schedule.checkout,
      orders,
      blockedDates,
      cleaningBufferMinutes,
      defaultCheckinTime,
      defaultCheckoutTime,
    );
  }

  useEffect(() => {
    if (ordersState.loading || ordersState.error || stayAvailabilityState.loading || stayAvailabilityState.error || configState.loading) return;
    schedules.forEach((schedule, index) => {
      const item = items[index];
      if (!item || !schedule?.checkin) return;
      const checkinOptions = checkinTimesFor(item, schedule);
      const checkinTime = checkinOptions.includes(schedule.checkinTime)
        ? schedule.checkinTime
        : checkinOptions.includes(defaultCheckinTime) ? defaultCheckinTime : checkinOptions[0];
      if (checkinTime && checkinTime !== schedule.checkinTime) {
        updateSchedule(index, { checkinTime });
      }
      if (!schedule.checkout) return;
      const checkoutOptions = availableCheckoutTimesFor(item, { ...schedule, checkinTime });
      const checkoutTime = checkoutOptions.includes(schedule.checkoutTime)
        ? schedule.checkoutTime
        : checkoutOptions.includes(defaultCheckoutTime) ? defaultCheckoutTime : checkoutOptions[0];
      if (checkoutTime && checkoutTime !== schedule.checkoutTime) {
        updateSchedule(index, { checkoutTime });
      }
    });
  }, [cleaningBufferMinutes, configState.loading, defaultCheckinTime, defaultCheckoutTime, ordersState.data, ordersState.error, ordersState.loading, schedules, stayAvailabilityState.data, stayAvailabilityState.error, stayAvailabilityState.loading]);

  function checkDateAvailability() {
    if (configState.loading) {
      setDateMessage('Đang tải cấu hình sàn…');
      return false;
    }
    if (configState.error) {
      setDateMessage(`Không thể tải cấu hình sàn: ${configState.error}`);
      return false;
    }
    if (ordersState.loading) {
      setDateMessage('Đang tải lịch đặt phòng…');
      return false;
    }
    if (ordersState.error) {
      setDateMessage(`Không thể tải lịch đặt phòng: ${ordersState.error}`);
      return false;
    }
    if (stayAvailabilityState.loading) {
      setDateMessage('Đang tải lịch khóa phòng…');
      return false;
    }
    if (stayAvailabilityState.error) {
      setDateMessage(`Không thể tải lịch khóa phòng: ${stayAvailabilityState.error}`);
      return false;
    }
    for (const { item, schedule } of stayRows) {
      const issue = validateSchedule(item, schedule);
      if (issue) {
        setDateMessage(`${item.name}: ${issue}`);
        return false;
      }
    }
    setDateMessage(`✓ Lịch còn trống và đảm bảo tối thiểu ${cleaningBufferMinutes} phút dọn dẹp giữa các khách.`);
    return true;
  }

  function buildOrderPayloads(form) {
    return stayRows.map(({ item, index, schedule, nights, subtotal: roomSubtotal }) => {
      // Mỗi đơn áp tối đa 1 voucher -> voucher áp nguyên vẹn cho chỗ nghỉ đầu tiên trong giỏ
      const isVoucherTarget = Boolean(appliedVoucher && index === 0);
      const itemDiscount = isVoucherTarget ? discount : 0;
      return {
        stayName: item.name,
        stayId: item.stayId || undefined,
        guestName: String(form.get('guestName') || '').trim(),
        guestEmail: String(user?.email || form.get('email') || '').trim().toLowerCase(),
        phone: String(form.get('phone') || '').trim(),
        checkin: schedule.checkin,
        checkout: schedule.checkout,
        checkinTime: schedule.checkinTime,
        checkoutTime: schedule.checkoutTime,
        nights,
        rooms: Number(item.rooms || 1),
        guests: schedule.guests,
        total: Math.max(0, roomSubtotal + nights * serviceFeePerNight - itemDiscount),
        paymentMethod,
        note: String(form.get('note') || '').trim(),
        ownerEmail: item.ownerEmail || '',
        voucherCode: isVoucherTarget ? appliedVoucher.code : '',
        discountAmount: itemDiscount,
        invoiceRequested: form.get('invoiceRequested') === 'on',
        invoiceInfo: form.get('invoiceRequested') === 'on' ? {
          companyName: String(form.get('invoiceCompanyName') || '').trim(),
          taxCode: String(form.get('invoiceTaxCode') || '').trim(),
          address: String(form.get('invoiceAddress') || '').trim(),
          email: String(form.get('invoiceEmail') || '').trim().toLowerCase(),
        } : undefined,
      };
    });
  }

  async function createOrders(orderPayloads, paymentNote = '') {
    setError('');
    setNotice('');
    setIsSubmitting(true);
    const created = [];
    const succeededIndices = new Set();
    let firstError = '';
    try {
      for (let i = 0; i < orderPayloads.length; i += 1) {
        try {
          const result = await api.createOrder(orderPayloads[i]);
          created.push(result.order);
          succeededIndices.add(i);
        } catch (itemError) {
          firstError = `${orderPayloads[i].stayName}: ${itemError.message}`;
          break;
        }
      }

      if (!isDirectBooking && succeededIndices.size > 0) {
        const remainingItems = items.filter((_, idx) => !succeededIndices.has(idx));
        const remainingSchedules = schedules.filter((_, idx) => !succeededIndices.has(idx));
        localStorage.setItem('odauCart', JSON.stringify(remainingItems));
        window.dispatchEvent(new Event('odau-state'));
        if (firstError) {
          setItems(remainingItems);
          setSchedules(remainingSchedules);
          clearAppliedCoupon('Đã tách đơn thành công khỏi giỏ. Vui lòng kiểm tra lại ưu đãi cho chỗ nghỉ còn lại.');
        }
      }

      if (firstError) {
        if (created.length > 0) {
          const codes = created.map(o => o?.orderCode).filter(Boolean).join(', ');
          setNotice(`Đã tạo thành công ${created.length} đơn (${codes}).`);
        }
        setError(firstError);
        setPendingOrders(null);
      } else {
        setConfirmation({
          orders: created,
          orderCodes: created.map(order => order?.orderCode).filter(Boolean),
          paymentNote,
        });

        setShowConfirmation(true);
        setPendingOrders(null);
      }
      setRefresh(value => value + 1);
    } finally {
      setIsSubmitting(false);
    }
  }

  function submit(event) {
    event.preventDefault();
    setError('');
    setDateMessage('');
    if (!event.currentTarget.reportValidity()) return;
    if (!checkDateAvailability()) return;
    const form = new FormData(event.currentTarget);
        if (form.get('invoiceRequested') === 'on') {
      const companyName = String(form.get('invoiceCompanyName') || '').trim();
      const taxCode = String(form.get('invoiceTaxCode') || '').trim();
      const address = String(form.get('invoiceAddress') || '').trim();
      const invoiceEmail = String(form.get('invoiceEmail') || '').trim();
      if (!companyName || !taxCode || !address || !invoiceEmail) {
        setError('Vui lòng nhập đầy đủ thông tin xuất hóa đơn VAT.');
        return;
      }
    }
    const orderPayloads = buildOrderPayloads(form);
    if (paymentMethod === 'Chuyển khoản ngân hàng') {
      setTransferReference(bookingOrderId);
      setPendingOrders(orderPayloads);
      setQrError(false);
      return;
    }
    createOrders(orderPayloads);
  }

  async function applyCoupon() {
    const code = coupon.trim().toUpperCase();
    const requestId = couponRequestRef.current + 1;
    couponRequestRef.current = requestId;
    if (!code) {
      setAppliedVoucher(null);
      setCouponMessage('Vui lòng nhập mã giảm giá.');
      return;
    }
    const targetRow = stayRows[0];
    if (!targetRow?.item?.stayId || targetRow.nights < 1) {
      setAppliedVoucher(null);
      setCouponMessage('Vui lòng chọn ngày nhận và trả phòng hợp lệ cho chỗ nghỉ đầu tiên trước khi áp dụng mã.');
      return;
    }
    setCouponChecking(true);
    try {
      const res = await api.validateVoucher({
        code,
        items: [{
          stayId: targetRow.item.stayId,
          nights: targetRow.nights,
          rooms: Number(targetRow.item.rooms || 1),
        }],
      });
      if (couponRequestRef.current !== requestId) return;
      setAppliedVoucher({
        code: res.voucher.code,
        discountAmount: Number(res.discountAmount || 0),
        title: res.voucher.title,
        stayName: targetRow.item.name,
      });
      const multiNote = stayRows.length > 1 ? ` (Áp dụng cho đơn: ${targetRow.item.name})` : '';
      setCouponMessage(`✓ ${res.message}${multiNote}`);
    } catch (err) {
      if (couponRequestRef.current !== requestId) return;
      setAppliedVoucher(null);
      setCouponMessage(err.message || 'Mã chưa đúng hoặc không đủ điều kiện áp dụng.');
    } finally {
      if (couponRequestRef.current === requestId) setCouponChecking(false);
    }
  }

  if (!user) return <Page title="Xác nhận chuyến đi"><div className="notice">Vui lòng đăng nhập để đặt phòng và bảo vệ thông tin giao dịch của bạn. <Link to="/account">Đăng nhập ngay</Link></div></Page>;
  if (!items.length) return <Page title="Đặt phòng"><div className="empty-state">Bạn chưa chọn chỗ nghỉ. <Link to="/search">Tìm chỗ nghỉ</Link></div></Page>;
  return <>
    <Page title="Xác nhận chuyến đi" className="booking-page">
      <p className="section-lead">Bước cuối cùng · Kiểm tra lịch lưu trú, thông tin khách và phương thức thanh toán.</p>
      {isAdminViewer && <div className="notice error">Tài khoản quản trị không dùng để đặt phòng. Vui lòng đăng nhập bằng tài khoản khách hàng riêng.</div>}
      {hasSelfBooking && <div className="notice error">Bạn không thể tự đặt chỗ nghỉ của chính mình. Vui lòng xóa khỏi giỏ hàng hoặc chọn chỗ nghỉ khác.</div>}
      {configState.error && <Notice error={`Không thể tải cấu hình phí/lịch từ máy chủ: ${configState.error}`} />}
      {notice && <div className="notice success">{notice}</div>}
      {error && <Notice error={error} />}
      <div className="booking-checkout-layout">
        <form id="bookingForm" className="form-card booking-form legacy-booking-form" onSubmit={submit}>
          <section className="legacy-booking-section">
            <h2>Thông tin người đặt</h2>
            <div className="form-grid">
              <label>Họ và tên<input name="guestName" autoComplete="name" minLength="2" maxLength="80" placeholder="Nguyễn Minh Anh" required defaultValue={user?.name || ''} /></label>
              <label>Số điện thoại<input name="phone" type="tel" autoComplete="tel" pattern="[0-9+() .-]{8,20}" maxLength="20" placeholder="09xx xxx xxx" required defaultValue={user?.phone || ''} /></label>
              <label className="booking-form-full">Email nhận xác nhận (gắn theo tài khoản)<input name="email" type="email" autoComplete="email" maxLength="150" required value={user?.email || ''} readOnly /></label>
            </div>
          </section>
          {stayRows.map(({ item, index, schedule, nights }) => {
            const timeOptions = checkinTimesFor(item, schedule);
            const checkoutTimeOptions = availableCheckoutTimesFor(item, schedule);
            const checkoutMin = schedule.checkin ? (() => {
              const next = new Date(`${schedule.checkin}T00:00:00Z`);
              next.setUTCDate(next.getUTCDate() + 1);
              return next.toISOString().slice(0, 10);
            })() : todayKey;
            return <section className="legacy-booking-section" key={`${item.stayId || item.name}-${index}`}>
              <h2>{item.name}</h2>
              <p className="muted">{item.place} · {money(item.price)} / đêm{nights ? ` · ${nights} đêm` : ''}</p>
              <div className="form-grid">
                <CalendarDateInput label="Nhận phòng" value={schedule.checkin} min={todayKey}
                  disabled={ordersState.loading || Boolean(ordersState.error) || stayAvailabilityState.loading || Boolean(stayAvailabilityState.error)}
                  isDateDisabled={date => {
                    const { orders, blockedDates } = ordersFor(item);
                    return !hasCheckinAvailability(date, orders, blockedDates);
                  }}
                  onChange={date => updateSchedule(index, {
                    checkin: date,
                    ...(date !== schedule.checkin ? { checkout: '' } : {}),
                  })} />
                <label>Giờ nhận phòng<select value={schedule.checkinTime} disabled={!schedule.checkin || !timeOptions.length || ordersState.loading || Boolean(ordersState.error) || stayAvailabilityState.loading || Boolean(stayAvailabilityState.error)}
                  onChange={event => updateSchedule(index, { checkinTime: event.target.value })}>
                  {timeOptions.length ? timeOptions.map(time => <option key={time} value={time}>{time}</option>) : <option value="">{schedule.checkin ? 'Không còn giờ nhận phòng' : 'Chọn ngày trước'}</option>}
                </select></label>
                <CalendarDateInput label="Trả phòng" value={schedule.checkout} min={checkoutMin}
                  disabled={!schedule.checkin || !timeOptions.length || ordersState.loading || Boolean(ordersState.error) || stayAvailabilityState.loading || Boolean(stayAvailabilityState.error)}
                  isDateDisabled={date => !availableCheckoutTimesFor(item, { ...schedule, checkout: date }).length}
                  onChange={date => {
                    const options = availableCheckoutTimesFor(item, { ...schedule, checkout: date });
                    updateSchedule(index, {
                      checkout: date,
                      checkoutTime: options.includes(schedule.checkoutTime)
                        ? schedule.checkoutTime
                        : options.includes('11:00') ? '11:00' : options[0] || '',
                    });
                  }} />
                <label>Giờ trả phòng<select value={schedule.checkoutTime} disabled={!schedule.checkout || !checkoutTimeOptions.length || ordersState.loading || Boolean(ordersState.error) || stayAvailabilityState.loading || Boolean(stayAvailabilityState.error)}
                  onChange={event => updateSchedule(index, { checkoutTime: event.target.value })}>
                  {checkoutTimeOptions.length ? checkoutTimeOptions.map(time => <option key={time}>{time}</option>) : <option value="">{schedule.checkout ? 'Không còn giờ trả phòng' : 'Chọn ngày trước'}</option>}
                </select></label>
                <label>Số khách<select value={schedule.guests} onChange={event => updateSchedule(index, { guests: event.target.value })}>
                  {Array.from({ length: Math.min(20, Number(item.maxGuests) || 6) }, (_, guestIndex) => `${guestIndex + 1} khách`).map(option => <option key={option}>{option}</option>)}
                </select></label>
                <p className={`notice booking-date-status ${dateMessage.startsWith('✓') ? 'success' : ordersState.error || stayAvailabilityState.error ? 'error' : ''}`} role="status">{dateMessage || (ordersState.loading ? 'Đang tải lịch đặt phòng…' : ordersState.error ? `Không thể kiểm tra lịch đặt phòng: ${ordersState.error}` : stayAvailabilityState.loading ? 'Đang tải lịch khóa phòng…' : stayAvailabilityState.error ? `Không thể kiểm tra lịch khóa phòng: ${stayAvailabilityState.error}` : 'Lịch giữa hai khách cần cách nhau ít nhất 2 tiếng để dọn dẹp.')}</p>
              </div>
            </section>;
          })}
          <section className="legacy-booking-section">
            <h2>Ghi chú &amp; hóa đơn</h2>
            <div className="form-grid">
              <label className="booking-form-full">Ghi chú cho chủ nhà<input name="note" maxLength="300" placeholder="Ví dụ: dự kiến đến lúc 15:00" /></label>
              <label className="booking-checkbox booking-form-full"><input name="invoiceRequested" type="checkbox" checked={invoiceRequested} onChange={event => setInvoiceRequested(event.target.checked)} /> Tôi cần xuất hóa đơn đỏ (VAT)</label>
              {invoiceRequested && <>
                <label>Tên công ty / người mua<input name="invoiceCompanyName" maxLength="150" required /></label>
                <label>Mã số thuế<input name="invoiceTaxCode" maxLength="30" required /></label>
                <label>Địa chỉ xuất hóa đơn<input name="invoiceAddress" maxLength="250" required /></label>
               <label>Email nhận hóa đơn<input name="invoiceEmail" type="email" maxLength="150" defaultValue={user?.email || ''} required /></label>

              </>}
            </div>
          </section>
          <section className="legacy-booking-section">
            <h2>Phương thức thanh toán</h2>
            <label className="payment-choice"><input type="radio" name="paymentMethod" value="Chuyển khoản ngân hàng" checked={paymentMethod === 'Chuyển khoản ngân hàng'} onChange={event => setPaymentMethod(event.target.value)} /> Chuyển khoản ngân hàng</label>
            <label className="payment-choice"><input type="radio" name="paymentMethod" value="Thanh toán khi nhận phòng (COD)" checked={paymentMethod === 'Thanh toán khi nhận phòng (COD)'} onChange={event => setPaymentMethod(event.target.value)} /> Thanh toán khi nhận phòng (COD)</label>
            <label className="payment-choice"><input type="radio" name="paymentMethod" value="Thanh toán sandbox" checked={paymentMethod === 'Thanh toán sandbox'} onChange={event => setPaymentMethod(event.target.value)} /> Thẻ thanh toán sandbox <span>· giao dịch giả lập</span></label>
            <p className="muted small">Chuyển khoản giữ chỗ tối đa {pendingHoldMinutes} phút; COD chờ chủ nhà duyệt tối đa {codHoldHours} giờ (không quá giờ nhận phòng). Thẻ sandbox xác nhận thanh toán ngay.</p>
                        <div className="notice order-policy-note">
              <strong>Chính sách hủy:</strong> Bạn có thể tự hủy đơn trước giờ nhận phòng
              {stayRows[0]?.schedule?.checkin ? ` (${stayRows[0].schedule.checkin} · ${stayRows[0].schedule.checkinTime || defaultCheckinTime})` : ` (mặc định ${defaultCheckinTime})`}.
              Đơn quá hạn giữ chỗ chưa được xác nhận sẽ tự động hết hạn, giải phóng lịch và hoàn lại lượt voucher (nếu có). Nếu đơn đã thanh toán được hủy hợp lệ, hệ thống sẽ chuyển sang trạng thái <strong>Chờ hoàn tiền</strong>.
            </div>

          </section>
          <section className="legacy-booking-section">
            <h2>Mã ưu đãi</h2>
            <div className="coupon-entry"><input aria-label="Mã giảm giá" maxLength="24" placeholder="Nhập mã ưu đãi" value={coupon} onChange={event => { setCoupon(event.target.value); if (appliedVoucher) clearAppliedCoupon('Đã thay đổi mã giảm giá. Bấm Áp dụng để kiểm tra.'); }} /><button type="button" className="btn btn-outline" disabled={couponChecking} onClick={applyCoupon}>{couponChecking ? 'Đang kiểm tra…' : 'Áp dụng'}</button></div>
            <p className={`coupon-message ${appliedVoucher ? 'success-text' : ''}`} role="status">{couponMessage}</p>
          </section>
        </form>
        <aside className="booking-card checkout-summary">
          {items[0]?.image && <img className="checkout-stay-image" src={items[0].image} alt={items[0].name} />}
          <h2>{items.length === 1 ? items[0].name : `${items.length} chỗ nghỉ`}</h2>
          <p className="muted">{stayRows.map(({ schedule }) => schedule.checkin && schedule.checkout ? `${schedule.checkin} ${schedule.checkinTime} → ${schedule.checkout} ${schedule.checkoutTime}` : 'Chọn lịch lưu trú').join(' · ')}</p>
          {stayRows.map(({ item, nights, subtotal: roomSubtotal }, index) => <div className="summary-line" key={`${item.name}-${index}`}><span>{money(item.price)} × {nights} đêm</span><span>{money(roomSubtotal)}</span></div>)}
          <div className="summary-line"><span>Phí dịch vụ ({configState.data ? `${money(serviceFeePerNight)}/đêm` : (configState.error ? 'lỗi tải' : 'đang tải…')})</span><span>{configState.data ? money(serviceFee) : '—'}</span></div>
          {appliedVoucher && <div className="summary-line discount-summary"><span>Mã {appliedVoucher.code}{stayRows.length > 1 && appliedVoucher.stayName ? ` (${appliedVoucher.stayName})` : ''}</span><span>−{money(discount)}</span></div>}
                    {invoiceRequested && <div className="summary-line"><span>Hóa đơn VAT</span><span>Có yêu cầu</span></div>}

          <div className="summary-line total"><span>Tổng cộng</span><strong>{configState.data ? money(total) : '—'}</strong></div>
          <button className="btn full-width" type="submit" form="bookingForm" disabled={isAdminViewer || hasSelfBooking || isSubmitting || ordersState.loading || configState.loading || Boolean(configState.error)}>{isSubmitting ? 'Đang gửi yêu cầu…' : 'Xác nhận đặt phòng'}</button>
          <p className="muted small">Bằng việc đặt chỗ, bạn đồng ý với chính sách lưu trú của chủ nhà (đệm dọn phòng {cleaningBufferMinutes} phút).</p>
        </aside>
      </div>
    </Page>
       {pendingOrders && <div className="booking-modal-backdrop"><section className="booking-confirmation-dialog bank-transfer-dialog" role="dialog" aria-modal="true" aria-labelledby="bankTransferTitle">
      <h2 id="bankTransferTitle">Quét mã để chuyển khoản</h2>
      <p>Vui lòng chuyển đúng số tiền và nội dung bên dưới.</p>
      <p className="order-hold-timer" role="status">
        Giữ chỗ tối đa {pendingHoldMinutes} phút sau khi gửi yêu cầu (không quá giờ nhận phòng).
      </p>
      {!qrError && <img src={qrUrl} alt={`Mã QR chuyển khoản ${BANK_CONFIG.bankName}`} onError={() => setQrError(true)} />}
      {qrError && <p className="notice">Không tải được mã QR. Bạn vẫn có thể chuyển khoản thủ công theo thông tin bên dưới.</p>}
      <div className="bank-transfer-details">
        <p><strong>{BANK_CONFIG.bankName}</strong> · {BANK_CONFIG.accountNumber}</p>
        <p>Chủ tài khoản: {BANK_CONFIG.accountName}</p>
        <p>Số tiền: <strong>{money(total)}</strong></p>
        <p>Nội dung: <strong>DITRON {transferReference}</strong></p>
      </div>
      {pendingOrders[0]?.invoiceRequested && pendingOrders[0]?.invoiceInfo && (
        <div className="order-invoice-box">
          <strong>Thông tin xuất hóa đơn VAT</strong>
          <p>{pendingOrders[0].invoiceInfo.companyName} · MST: {pendingOrders[0].invoiceInfo.taxCode}</p>
          <p>{pendingOrders[0].invoiceInfo.address}</p>
          <p>Email: {pendingOrders[0].invoiceInfo.email}</p>
        </div>
      )}
      <p className="muted small order-policy-note">
        <strong>Chính sách hủy:</strong> Tự hủy trước giờ nhận phòng
        {stayRows[0]?.schedule?.checkin ? ` (${stayRows[0].schedule.checkin} · ${stayRows[0].schedule.checkinTime || defaultCheckinTime})` : ''}.
        Sau khi bấm &ldquo;Tôi đã chuyển khoản&rdquo;, đơn sẽ chờ đối soát thủ công; nếu quá {pendingHoldMinutes} phút chưa xác nhận, đơn tự chuyển sang trạng thái hết hạn giữ chỗ.
      </p>
      {error && <Notice error={error} />}
      <div className="booking-confirmation-actions">
        <button className="btn btn-outline" type="button" disabled={isSubmitting} onClick={() => { setPendingOrders(null); setError(''); }}>Quay lại</button>
        <button className="btn" type="button" disabled={isSubmitting} onClick={() => createOrders(pendingOrders, 'Bạn đã báo chuyển khoản. Đơn đang chờ đối soát thủ công; thao tác này chưa xác nhận tiền đã vào tài khoản.')}>{isSubmitting ? 'Đang gửi…' : 'Tôi đã chuyển khoản'}</button>
      </div>
    </section></div>}
    {showConfirmation && <div className="booking-modal-backdrop"><section className="booking-confirmation-dialog" role="dialog" aria-modal="true" aria-labelledby="confirmationTitle">
      <div className="booking-confirmation-icon" aria-hidden="true">✓</div>
      <h2 id="confirmationTitle">{confirmation?.paymentNote ? 'Đã ghi nhận yêu cầu đặt phòng' : paymentMethod === 'Thanh toán khi nhận phòng (COD)' ? 'Đã gửi yêu cầu đặt phòng!' : 'Đặt phòng thành công!'}</h2>
      {confirmation?.orderCodes.map(code => <p key={code}>Mã đơn <strong>{code}</strong></p>)}
      {(confirmation?.orders || [])
        .filter(order => order?.status === 'pending' && order?.expiresAt)
        .map(order => (
          <HoldCountdown
            key={order._id || order.orderCode}
            expiresAt={order.expiresAt}
            label={`Hạn giữ chỗ (${order.orderCode || 'đơn'})`}
          />
        ))}
      {confirmation?.orders?.some(order => order?.invoiceRequested) && (
        <p className="muted small">Đã lưu kèm yêu cầu xuất hóa đơn VAT trong chi tiết đơn.</p>
      )}
      {confirmation?.paymentNote && <p className="confirmation-payment-note">{confirmation.paymentNote}</p>}
      <p className="muted small">Bạn có thể tự hủy đơn trước giờ nhận phòng trong mục <strong>Đơn của tôi</strong>.</p>
      <div className="booking-confirmation-actions">
        <Link className="btn btn-outline" to="/" onClick={() => setShowConfirmation(false)}>Quay về trang chủ</Link>
        <Link className="btn" to="/orders" onClick={() => setShowConfirmation(false)}>Xem chuyến đi của tôi</Link>
      </div>
    </section></div>}

  </>;
}

const ACCOUNT_AVATAR_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function accountAvatarKey(user) {
  return `od_account_avatar_${encodeURIComponent((user.email || '').trim().toLowerCase())}`;
}

function prepareAccountAvatar(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không thể đọc tệp ảnh đã chọn.'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('Không thể mở tệp ảnh đã chọn.'));
      image.onload = () => {
        const scale = Math.min(1, 400 / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext('2d');
        if (!context) {
          reject(new Error('Trình duyệt không thể xử lý ảnh này.'));
          return;
        }
        try {
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.82));
        } catch {
          reject(new Error('Không thể tối ưu tệp ảnh đã chọn.'));
        }
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function avatarStorageError(error) {
  if (error && (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED' || error.code === 22 || error.code === 1014)) {
    return 'Bộ nhớ trình duyệt đã đầy nên không thể lưu ảnh. Hãy giải phóng dung lượng rồi thử lại.';
  }
  return 'Không thể lưu ảnh đại diện trên thiết bị này. Vui lòng thử lại.';
}

function AccountPage() {
  const user = useCurrentUser();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordNotice, setPasswordNotice] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [hostApplicationRefresh, setHostApplicationRefresh] = useState(0);
  const [hostApplicationError, setHostApplicationError] = useState('');
  const [hostApplicationNotice, setHostApplicationNotice] = useState('');
  const [hostApplicationSaving, setHostApplicationSaving] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteAcknowledged, setDeleteAcknowledged] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [deleteSaving, setDeleteSaving] = useState(false);
  const [savedAvatar, setSavedAvatar] = useState('');
  const [avatarPreview, setAvatarPreview] = useState('');
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [avatarFeedback, setAvatarFeedback] = useState({ text: '', isError: false });
  const [isAvatarBusy, setIsAvatarBusy] = useState(false);
  const [favoriteCount, setFavoriteCount] = useState(null);
  const [favoriteError, setFavoriteError] = useState('');
  const avatarInput = useRef(null);
  const [searchParams] = useSearchParams();
  const [mode, setMode] = useState(() => searchParams.get('tab') === 'register' ? 'register' : 'login');
  const navigate = useNavigate();
  const avatarKey = user?.email ? accountAvatarKey(user) : '';
  const ordersState = useLoad(async () => {
    if (!user?.email || !['guest', 'owner'].includes(user.role)) return [];
    const query = user.role === 'owner' ? { ownerEmail: user.email } : { guestEmail: user.email };
    const result = await api.getOrders(query);
    if (!Array.isArray(result.orders)) throw new Error('Không thể tải số liệu đơn đặt phòng.');
    return result.orders;
  }, [user?.email, user?.role]);
  const vouchersCountState = useLoad(async () => {
    if (user?.role !== 'guest') return null;
    const result = await api.getVouchers();
    return Array.isArray(result.vouchers) ? result.vouchers.length : 0;
  }, [user?.role]);
  const hostApplicationsState = useLoad(async () => {
    if (user?.role !== 'guest') return [];
    const result = await api.getMyHostApplications();
    if (!Array.isArray(result.applications)) throw new Error('Không thể tải trạng thái đơn đăng ký Chủ nhà.');
    return result.applications;
  }, [user?.role, hostApplicationRefresh]);

  useEffect(() => {
    if (!user && mode === 'profile') setMode('login');
  }, [user, mode]);

  useEffect(() => {
    setAvatarPreview('');
    setAvatarFailed(false);
    if (!avatarKey) {
      setSavedAvatar('');
      setAvatarFeedback({ text: '', isError: false });
      return;
    }
    try {
      setSavedAvatar(localStorage.getItem(avatarKey) || '');
      setAvatarFeedback({ text: '', isError: false });
    } catch {
      setSavedAvatar('');
      setAvatarFeedback({ text: 'Không thể đọc ảnh đại diện đã lưu trên thiết bị này.', isError: true });
    }
  }, [avatarKey]);

  useEffect(() => {
    setFavoriteCount(null);
    setFavoriteError('');
    if (user?.role !== 'guest') return;
    try {
      const favorites = JSON.parse(localStorage.getItem('odauFavorites') || '[]');
      if (!Array.isArray(favorites)) throw new Error('Dữ liệu yêu thích không hợp lệ.');
      setFavoriteCount(favorites.length);
    } catch {
      setFavoriteError('Không thể đọc danh sách yêu thích đã lưu trên thiết bị này.');
    }
  }, [user?.email, user?.role]);

  async function handleAvatarChange(event) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    if (!ACCOUNT_AVATAR_TYPES.has(file.type)) {
      setAvatarFeedback({ text: 'Định dạng không hợp lệ. Vui lòng chọn ảnh JPG, PNG hoặc WebP.', isError: true });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setAvatarFeedback({ text: 'Ảnh vượt quá dung lượng tối đa 2MB. Vui lòng chọn ảnh nhỏ hơn.', isError: true });
      return;
    }
    try {
      const preview = await prepareAccountAvatar(file);
      setAvatarPreview(preview);
      setAvatarFailed(false);
      setAvatarFeedback({ text: '', isError: false });
    } catch (avatarError) {
      setAvatarFeedback({ text: avatarError.message, isError: true });
    }
  }

  async function saveAvatar() {
    if (!user?.email || !avatarPreview || isAvatarBusy) return;
    setIsAvatarBusy(true);
    try {
      await new Promise(resolve => window.setTimeout(resolve, 0));
      localStorage.setItem(avatarKey, avatarPreview);
      setSavedAvatar(avatarPreview);
      setAvatarPreview('');
      setAvatarFailed(false);
      setAvatarFeedback({ text: 'Đã cập nhật ảnh đại diện', isError: false });
    } catch (storageError) {
      setAvatarFeedback({ text: avatarStorageError(storageError), isError: true });
    } finally {
      setIsAvatarBusy(false);
    }
  }

  async function removeAvatar() {
    if (!user?.email || !savedAvatar || isAvatarBusy) return;
    if (!window.confirm('Bạn có chắc muốn xóa ảnh đại diện và quay về ảnh mặc định?')) return;
    setIsAvatarBusy(true);
    try {
      await new Promise(resolve => window.setTimeout(resolve, 0));
      localStorage.removeItem(avatarKey);
      setSavedAvatar('');
      setAvatarFailed(false);
      setAvatarFeedback({ text: 'Đã xóa ảnh đại diện', isError: false });
    } catch (storageError) {
      setAvatarFeedback({ text: avatarStorageError(storageError), isError: true });
    } finally {
      setIsAvatarBusy(false);
    }
  }

  async function logoutAllDevices() {
    if (!window.confirm('Thu hồi toàn bộ phiên đăng nhập trên mọi thiết bị?')) return;
    setError('');
    setNotice('');
    try {
      await api.logoutAll();
      localStorage.removeItem('odauToken');
      localStorage.removeItem('odauUser');
      localStorage.removeItem('odauSession');
      window.dispatchEvent(new Event('odau-state'));
      setMode('login');
      setNotice('Đã thu hồi mọi phiên đăng nhập. Vui lòng đăng nhập lại.');
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  function clearAccountSession() {
    localStorage.removeItem('odauToken');
    localStorage.removeItem('odauUser');
    localStorage.removeItem('odauSession');
    window.dispatchEvent(new Event('odau-state'));
  }

  async function changePassword(event) {
    event.preventDefault();
    setPasswordError('');
    setPasswordNotice('');
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const currentPassword = String(form.get('currentPassword') || '');
    const newPassword = String(form.get('newPassword') || '');
    const confirmPassword = String(form.get('confirmPassword') || '');
    if (newPassword !== confirmPassword) {
      setPasswordError('Mật khẩu xác nhận không khớp với mật khẩu mới.');
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      setPasswordError('Mật khẩu mới phải từ 8 đến 128 ký tự.');
      return;
    }

    setPasswordSaving(true);
    try {
      const result = await api.changePassword(currentPassword, newPassword);
      formElement.reset();
      clearAccountSession();
      setMode('login');
      setPasswordNotice(`${result.message} Bạn đã được đăng xuất và cần đăng nhập lại.`);
      setNotice(`${result.message} Bạn đã được đăng xuất và cần đăng nhập lại.`);
      navigate('/account', { replace: true });
    } catch (requestError) {
      setPasswordError(requestError.message);
    } finally {
      setPasswordSaving(false);
    }
  }

  async function submitHostApplication(event) {
    event.preventDefault();
    setHostApplicationError('');
    setHostApplicationNotice('');
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setHostApplicationSaving(true);
    try {
      const result = await api.createHostApplication({
        propertyName: String(form.get('propertyName') || '').trim(),
        description: String(form.get('description') || '').trim(),
        contactPhone: String(form.get('contactPhone') || '').trim(),
        area: String(form.get('area') || '').trim(),
      });
      formElement.reset();
      setHostApplicationNotice(result.message);
      setHostApplicationRefresh(value => value + 1);
    } catch (requestError) {
      setHostApplicationError(requestError.message);
    } finally {
      setHostApplicationSaving(false);
    }
  }

  async function anonymizeAccount(event) {
    event.preventDefault();
    setDeleteError('');
    if (!deleteAcknowledged) {
      setDeleteError('Vui lòng xác nhận bạn đã hiểu hệ quả trước khi tiếp tục.');
      return;
    }
    if (!deletePassword) {
      setDeleteError('Vui lòng nhập mật khẩu hiện tại để xác nhận.');
      return;
    }
    setDeleteSaving(true);
    try {
      const result = await api.anonymizeAccount(deletePassword);
      clearAccountSession();
      setShowDeleteDialog(false);
      setDeletePassword('');
      setDeleteAcknowledged(false);
      setMode('login');
      setNotice(result.message);
      navigate('/account', { replace: true });
    } catch (requestError) {
      setDeleteError(requestError.message);
    } finally {
      setDeleteSaving(false);
    }
  }

  async function submit(event) {
    event.preventDefault(); setError(''); setNotice('');
    if (mode === 'register' && !consentAccepted) {
      setError('Bạn cần tích chọn đồng ý với Điều khoản và Chính sách bảo vệ dữ liệu cá nhân trước khi đăng ký.');
      return;
    }
    const form = new FormData(event.currentTarget);
    try {
      let result;
      if (mode === 'profile') {
        result = await api.updateProfile({ name: form.get('name'), phone: form.get('phone') });
        localStorage.setItem('odauUser', JSON.stringify(result.user));
        window.dispatchEvent(new Event('odau-state'));
        setNotice('Đã cập nhật hồ sơ.');
      } else {
        const payload = {
          email: form.get('email'), password: form.get('password'),
        };
        result = mode === 'register'
          ? await api.register({
            ...payload,
            name: form.get('name'),
            phone: form.get('phone'),
            consentAccepted,
          })
          : await api.login(payload);
        localStorage.setItem('odauToken', result.token);
        localStorage.setItem('odauUser', JSON.stringify(result.user));
        localStorage.setItem('odauSession', result.user.email);
        window.dispatchEvent(new Event('odau-state'));
        setPasswordNotice('');
        navigate('/');
      }
    } catch (requestError) { setError(requestError.message); }
  }
  if (user && mode !== 'profile') {
    const roleLabels = { guest: 'Khách hàng', admin: 'Quản trị viên', owner: 'Chủ nhà' };
    const roleLabel = roleLabels[user.role] || 'Tài khoản khác';
    const name = user.name || '';
    const initials = name.trim().charAt(0).toLocaleUpperCase('vi') || '?';
    const displayAvatar = avatarPreview || savedAvatar;
    const ordersCount = ['guest', 'owner'].includes(user.role) && !ordersState.loading && !ordersState.error
      ? String(ordersState.data?.length ?? 0)
      : '—';
    const createdDate = user.createdAt ? new Date(user.createdAt) : null;
    const createdLabel = createdDate && Number.isFinite(createdDate.getTime())
      ? createdDate.toLocaleDateString('vi-VN')
      : '';
    const latestHostApplication = hostApplicationsState.data?.[0] || null;
    return <Page title="Tài khoản của bạn" className="account-page">
      <Notice error={error}>{notice && <div className="notice success">{notice}</div>}</Notice>
      <div className="account-dashboard">
        <section className="account-panel account-profile-card" aria-label="Hồ sơ và ảnh đại diện">
          <div className="account-avatar-wrap">
            <div className="account-avatar" role="img" aria-label={`Ảnh đại diện của ${name || user.email}`}>
              {displayAvatar && !avatarFailed
                ? <img src={displayAvatar} alt="" onError={() => setAvatarFailed(true)} />
                : <span>{initials}</span>}
            </div>
            <button className="account-camera-button" type="button" title="Cập nhật ảnh đại diện" aria-label="Cập nhật ảnh đại diện" disabled={isAvatarBusy} onClick={() => avatarInput.current?.click()}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 4h-4l-2 3H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2-3Z" /><circle cx="12" cy="13" r="3" /></svg>
            </button>
          </div>
          <div className="account-avatar-actions">
            {!avatarPreview && <button className="btn btn-outline" type="button" disabled={isAvatarBusy} onClick={() => avatarInput.current?.click()}>{isAvatarBusy ? 'Đang lưu...' : 'Cập nhật ảnh đại diện'}</button>}
            {avatarPreview && <>
              <button className="btn" type="button" disabled={isAvatarBusy} onClick={saveAvatar}>{isAvatarBusy ? 'Đang lưu...' : 'Lưu ảnh'}</button>
              <button className="btn btn-outline" type="button" disabled={isAvatarBusy} onClick={() => { setAvatarPreview(''); setAvatarFailed(false); setAvatarFeedback({ text: '', isError: false }); if (avatarInput.current) avatarInput.current.value = ''; }}>Hủy</button>
            </>}
            {savedAvatar && !avatarPreview && <button className="btn btn-outline account-remove-avatar" type="button" disabled={isAvatarBusy} onClick={removeAvatar}>{isAvatarBusy ? 'Đang lưu...' : 'Xóa ảnh'}</button>}
          </div>
          <input ref={avatarInput} className="account-avatar-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={handleAvatarChange} />
          <p className="account-avatar-hint">JPG, PNG, WebP · tối đa 2MB</p>
          {avatarFeedback.text && <p className={`account-avatar-feedback${avatarFeedback.isError ? ' error' : ' success'}`} role="status" aria-live="polite">{avatarFeedback.text}</p>}
          <div className="account-identity">
            <h2>{name || 'Chưa cập nhật'}</h2>
            <p>{user.email}</p>
            <span className="account-role-label">{roleLabel}</span>
          </div>
        </section>
        <div className="account-main-column">
          <section className="account-panel">
            <h2>Tổng quan tài khoản</h2>
            <div className="account-stats">
              <div className="account-stat"><span>Đơn đặt phòng</span><strong>{ordersCount}</strong></div>
              <div className="account-stat"><span>Voucher</span><strong>{user.role === 'guest' && vouchersCountState.data !== null ? vouchersCountState.data : '—'}</strong></div>
              <div className="account-stat"><span>Yêu thích</span><strong>{user.role === 'guest' && favoriteCount !== null ? favoriteCount : '—'}</strong></div>
            </div>
            {ordersState.error && <Notice error={ordersState.error} />}
            {favoriteError && <Notice error={favoriteError} />}
          </section>
          <section className="account-panel">
            <h2>Thông tin cá nhân</h2>
            <dl className="account-details">
              <div><dt>Họ và tên</dt><dd>{name || 'Chưa cập nhật'}</dd></div>
              <div><dt>Email</dt><dd>{user.email || 'Chưa cập nhật'}</dd></div>
              {user.phone && <div><dt>Số điện thoại</dt><dd>{user.phone}</dd></div>}
              {createdLabel && <div><dt>Ngày tạo tài khoản</dt><dd>{createdLabel}</dd></div>}
              <div><dt>Vai trò</dt><dd>{roleLabel}</dd></div>
            </dl>
            <nav className="account-quick-actions" aria-label="Thao tác nhanh">
              <button className="btn" type="button" onClick={() => setMode('profile')}>Cập nhật hồ sơ</button>
              <Link className="btn btn-outline" to="/orders">Đơn đặt phòng</Link>
              {user.role === 'guest' && <Link className="btn btn-outline" to="/vouchers">Voucher</Link>}
              <button className="btn btn-outline danger-text" type="button" onClick={logoutAllDevices}>Đăng xuất mọi thiết bị</button>
            </nav>
          </section>
          {user.role === 'guest' && <section className="account-panel">
            <h2>Đăng ký trở thành Chủ nhà</h2>
            <p className="muted small">Gửi thông tin chỗ nghỉ để quản trị viên xem xét. Hồ sơ chỉ được dùng cho việc liên hệ và xét duyệt đăng ký.</p>
            {hostApplicationsState.loading && <p className="muted">Đang tải trạng thái đơn…</p>}
            {hostApplicationsState.error && <Notice error={hostApplicationsState.error} />}
            {latestHostApplication?.status === 'pending' && <div className="host-application-status status-pending">
              <strong>Đang chờ duyệt</strong>
              <span>Đơn gần nhất gửi ngày {formattedDateTime(latestHostApplication.createdAt)}. Bạn không thể gửi đơn mới khi đơn này đang được xử lý.</span>
            </div>}
            {latestHostApplication?.status === 'rejected' && <div className="host-application-status status-rejected">
              <strong>Bị từ chối</strong>
              <span>Lý do từ quản trị viên: {latestHostApplication.reason || 'Quản trị viên chưa cung cấp lý do.'}</span>
              <span>Bạn có thể cập nhật thông tin bên dưới và nộp lại.</span>
            </div>}
            {latestHostApplication?.status === 'approved' && <div className="notice success">
              Yêu cầu của bạn đã được duyệt làm Chủ nhà. Nếu phiên đăng nhập vẫn hiển thị vai trò cũ, vui lòng đăng xuất rồi đăng nhập lại.
            </div>}
            {hostApplicationNotice && <div className="notice success">{hostApplicationNotice}</div>}
            {hostApplicationError && <Notice error={hostApplicationError} />}
            {latestHostApplication?.status !== 'pending' && latestHostApplication?.status !== 'approved' && <form className="account-setting-form" onSubmit={submitHostApplication}>
              <label>Tên chỗ nghỉ<input name="propertyName" minLength="2" maxLength="120" required /></label>
              <label>Mô tả chỗ nghỉ<textarea name="description" minLength="20" maxLength="2000" rows="4" required /></label>
              <label>Số điện thoại liên hệ<input name="contactPhone" type="tel" minLength="8" maxLength="20" required /></label>
              <label>Khu vực<input name="area" minLength="2" maxLength="120" required /></label>
              <button className="btn" type="submit" disabled={hostApplicationSaving || hostApplicationsState.loading}>
                {hostApplicationSaving ? 'Đang gửi…' : 'Gửi đăng ký Chủ nhà'}
              </button>
            </form>}
          </section>}
          {user.role === 'owner' && <section className="account-panel">
            <h2>Trạng thái Chủ nhà</h2>
            <div className="notice success">Tài khoản của bạn đã được duyệt làm Chủ nhà. Nếu phiên đăng nhập cũ chưa cập nhật quyền, hãy đăng xuất và đăng nhập lại.</div>
          </section>}
          <section className="account-panel">
            <h2>Đổi mật khẩu</h2>
            <p className="muted small">Sau khi đổi mật khẩu, phiên đăng nhập hiện tại và các thiết bị khác sẽ bị thu hồi.</p>
            {passwordNotice && <div className="notice success" role="status">{passwordNotice}</div>}
            <form className="account-setting-form" onSubmit={changePassword}>
              <label>Mật khẩu hiện tại<input name="currentPassword" type="password" autoComplete="current-password" required /></label>
              <label>Mật khẩu mới<input name="newPassword" type="password" minLength="8" maxLength="128" autoComplete="new-password" required /></label>
              <label>Xác nhận mật khẩu mới<input name="confirmPassword" type="password" minLength="8" maxLength="128" autoComplete="new-password" required /></label>
              <button className="btn" type="submit" disabled={passwordSaving}>{passwordSaving ? 'Đang cập nhật…' : 'Đổi mật khẩu'}</button>
            </form>
            {passwordError && <Notice error={passwordError} />}
          </section>
          <section className="account-panel account-danger-zone">
            <h2>Vùng nguy hiểm</h2>
            <p>Ẩn danh sẽ xóa thông tin cá nhân khỏi tài khoản và ngừng cho phép đăng nhập. Các đơn đặt phòng vẫn được giữ nguyên để đối soát.</p>
            <button className="btn btn-outline danger-text" type="button" onClick={() => { setDeleteError(''); setShowDeleteDialog(true); }}>Yêu cầu ẩn danh tài khoản</button>
          </section>
        </div>
      </div>
      {showDeleteDialog && <div className="booking-modal-backdrop" onClick={() => !deleteSaving && setShowDeleteDialog(false)}>
        <section className="booking-confirmation-dialog account-delete-dialog" role="dialog" aria-modal="true" aria-labelledby="accountDeleteTitle" onClick={event => event.stopPropagation()}>
          <h2 id="accountDeleteTitle">Xác nhận ẩn danh tài khoản</h2>
          <p>Thông tin cá nhân của bạn sẽ được ẩn danh và tài khoản sẽ không thể đăng nhập nữa. Các đơn đặt phòng vẫn được giữ nguyên để đối soát.</p>
          <form className="account-setting-form" onSubmit={anonymizeAccount}>
            <label>Mật khẩu hiện tại<input type="password" autoComplete="current-password" value={deletePassword} onChange={event => setDeletePassword(event.target.value)} required /></label>
            <label className="consent-checkbox"><input type="checkbox" checked={deleteAcknowledged} onChange={event => setDeleteAcknowledged(event.target.checked)} /> Tôi hiểu và đồng ý với hệ quả ẩn danh tài khoản.</label>
            {deleteError && <Notice error={deleteError} />}
            <div className="account-dialog-actions">
              <button className="btn btn-outline" type="button" disabled={deleteSaving} onClick={() => setShowDeleteDialog(false)}>Hủy</button>
              <button className="btn danger-button" type="submit" disabled={deleteSaving}>{deleteSaving ? 'Đang xử lý…' : 'Xác nhận ẩn danh'}</button>
            </div>
          </form>
        </section>
      </div>}
    </Page>;
  }
  return <Page title={mode === 'register' ? 'Tạo tài khoản' : mode === 'profile' ? 'Cập nhật hồ sơ' : 'Đăng nhập'} className={mode === 'profile' ? 'account-page account-edit-page' : ''}>
    <form className={`form-card account-card${mode === 'profile' ? ' account-edit-card' : ''}`} onSubmit={submit}>
      <Notice error={error}>
        {notice && <div className="notice success">{notice}</div>}
        {passwordNotice && <div className="notice success" role="status">{passwordNotice}</div>}
      </Notice>
      {(mode === 'register' || mode === 'profile') && <label>Họ và tên<input name="name" required defaultValue={user?.name || ''} /></label>}
      {mode !== 'profile' && <><label>Email<input name="email" type="email" required /></label><label>Mật khẩu<input name="password" type="password" minLength={mode === 'register' ? 8 : undefined} placeholder={mode === 'register' ? 'Tối thiểu 8 ký tự' : ''} required /></label></>}
      {(mode === 'register' || mode === 'profile') && <label>Số điện thoại<input name="phone" defaultValue={user?.phone || ''} /></label>}
      {mode === 'register' && <div className="consent-block">
        <label className="consent-checkbox"><input name="consentAccepted" type="checkbox" checked={consentAccepted} aria-describedby="consentPolicySummary" onChange={event => { setConsentAccepted(event.target.checked); if (event.target.checked) setError(''); }} /> Tôi đồng ý với Điều khoản và Chính sách bảo vệ dữ liệu cá nhân.</label>
        <p className="muted small">Mục đích thu thập: tạo và bảo vệ tài khoản, xử lý đặt phòng, liên hệ hỗ trợ.</p>
        <details id="consentPolicySummary" className="consent-policy-summary">
          <summary>Xem tóm tắt Chính sách bảo vệ dữ liệu cá nhân</summary>
          <p>Đi Trốn thu thập họ tên, email và thông tin liên hệ để tạo tài khoản, xác thực đăng nhập, xử lý đặt phòng và hỗ trợ khách hàng; chỉ lưu trữ và sử dụng cho các mục đích này theo chính sách áp dụng.</p>
        </details>
      </div>}
      {mode === 'register' && <p className="muted small">Tài khoản mới mặc định là Khách hàng. Muốn đăng chỗ nghỉ, liên hệ Quản trị viên để cấp quyền Chủ nhà.</p>}
      <button className="btn full-width" type="submit">{mode === 'register' ? 'Đăng ký' : mode === 'profile' ? 'Lưu thay đổi' : 'Đăng nhập'}</button>
      <p className="form-switch">{mode === 'login' ? 'Chưa có tài khoản?' : 'Đã có tài khoản?'} <button type="button" className="text-button" onClick={() => { setError(''); setMode(mode === 'register' ? 'login' : 'register'); }}> {mode === 'login' ? 'Đăng ký ngay' : 'Đăng nhập'}</button></p>
      {mode === 'profile' && <button className="text-button" type="button" onClick={() => setMode('login')}>Quay lại</button>}
    </form>
  </Page>;
}

function OrdersPage() {
  const user = useCurrentUser();
  const [refresh, setRefresh] = useState(0);
  const [filter, setFilter] = useState('all');
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const state = useLoad(async () => user?.email ? (await api.getOrders({ guestEmail: user.email })).orders : [], [user?.email, refresh]);
  const staysState = useLoad(async () => (await api.getStays()).stays, []);
  const configState = useLoad(async () => (await api.getConfig()).config, []);
  const defaultCheckinTime = configState.data?.defaultCheckinTime || '14:00';
  const defaultCheckoutTime = configState.data?.defaultCheckoutTime || '11:00';
  const todayKey = localDateKey(new Date());
  const orders = state.data || [];
  const activeSelectedOrder = selectedOrder
    ? (orders.find(item => item._id === selectedOrder._id) || selectedOrder)
    : null;
  const statusLabels = ORDER_STATUS_LABELS;
  const filters = [
    { id: 'all', label: 'Tất cả' },
    { id: 'upcoming', label: 'Sắp tới' },
    { id: 'history', label: 'Lịch sử' },
    { id: 'cancelled', label: 'Đã hủy' },
    { id: 'expired', label: 'Hết hạn' },
  ];
  useEffect(() => {
    setCopiedCode(false);
    if (!activeSelectedOrder) return undefined;
    const onKeyDown = event => {
      if (event.key === 'Escape') setSelectedOrder(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeSelectedOrder?._id]);
  const visibleOrders = orders.filter(order => {
    const cancelled = ['cancelled', 'Đã hủy'].includes(order.status);
    const completed = ['completed', 'Đã hoàn thành'].includes(order.status);
    const expired = order.status === 'expired';
    const checkout = order.checkout || order.departure || '';
    if (filter === 'cancelled') return cancelled;
    if (filter === 'expired') return expired;
    if (filter === 'history') return completed || (!cancelled && !expired && checkout && checkout < todayKey);
    if (filter === 'upcoming') return !cancelled && !completed && !expired && (!checkout || checkout >= todayKey);
    return true;
  });
  const orderStayDetails = order => {
    const snapshot = order.staySnapshot || {};
    const currentStay = (staysState.data || []).find(stay =>
      (snapshot.stayId && String(stay._id) === String(snapshot.stayId))
      || (String(stay.name) === String(order.stayName || snapshot.name)
        && (!order.ownerEmail || String(stay.ownerEmail || '').toLowerCase() === String(order.ownerEmail).toLowerCase())));
    return { ...(currentStay || {}), ...snapshot, name: snapshot.name || order.stayName };
  };
  async function cancelOrder(order) {
    const label = order.orderCode || order.stayName || order._id;
    const refundNote = order.paymentStatus === 'paid' ? '\nĐơn đã thanh toán sẽ chuyển sang trạng thái Chờ hoàn tiền.' : '';
    if (!window.confirm(`Bạn có chắc muốn hủy đơn ${label}?${refundNote}`)) return;
    try { await api.updateOrder(order._id, 'cancelled'); setRefresh(value => value + 1); }
    catch (error) { window.alert(error.message); }
  }
  async function copyOrderCode(code) {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      window.alert(`Mã đơn của bạn: ${code}`);
    }
  }
  return <Page title="Đơn đặt phòng">
    {!user && <div className="notice">Đăng nhập để xem đơn đặt phòng của bạn. <Link to="/account">Đăng nhập</Link></div>}
    {state.error && <Notice error={state.error} />}
    {!state.loading && user && orders.length > 0 && <div className="orders-toolbar">
      <p className="muted">Theo dõi hạn giữ chỗ, chính sách hủy trước giờ nhận phòng, hoàn tiền và hóa đơn VAT.</p>
      <div className="order-filters" role="tablist" aria-label="Lọc đơn đặt phòng">
        {filters.map(option => <button key={option.id} type="button" role="tab" aria-selected={filter === option.id}
          className={filter === option.id ? 'active' : ''} onClick={() => setFilter(option.id)}>{option.label}</button>)}
      </div>
    </div>}
    {state.loading && user && <p className="muted">Đang tải đơn đặt phòng…</p>}
    {!state.loading && user && !orders.length && <div className="empty-state">Bạn chưa có đơn đặt phòng nào. <Link to="/search">Tìm chỗ nghỉ</Link></div>}
    {!state.loading && user && orders.length > 0 && !visibleOrders.length && <div className="empty-state">Không có đơn trong mục này.</div>}
    <div className="order-list">{visibleOrders.map(order => {
      const stay = orderStayDetails(order);
      const stayId = stay.stayId || stay._id || order.stayId;
      const cancelled = ['cancelled', 'Đã hủy'].includes(order.status);
      const completed = ['completed', 'Đã hoàn thành'].includes(order.status);
      const expired = order.status === 'expired';
      const orderCheckinTime = order.checkinTime || defaultCheckinTime;
      const checkinAt = bookingMinutes(order.checkin || order.arrival || '', orderCheckinTime);
      const isPastCheckin = !cancelled && !completed && !expired && Number.isFinite(checkinAt) && nowVietnamMinutes() >= checkinAt;
      const canCancel = !cancelled && !completed && !expired && !isPastCheckin;
      const statusLabel = statusLabels[order.status] || order.status;
      const payStatusLabel = PAYMENT_STATUS_LABELS[order.paymentStatus] || '';
      return <article className="order-card customer-order-card" key={order._id}>
        {stay.image ? <img className="order-stay-image" src={stay.image} alt={stay.name || order.stayName} /> : <div className="order-stay-image order-stay-placeholder">Đi Trốn</div>}
        <div className="order-card-main">
          <p className="order-code">{order.orderCode || order._id}{order.invoiceRequested ? ' · Có yêu cầu VAT' : ''}</p>
          <h2>{order.stayName}</h2>
          <p>Đặt lúc {formattedDateTime(order.createdAt)}</p>
          <p>{stay.place || 'Địa điểm chưa lưu'} · {order.checkin || order.arrival} → {order.checkout || order.departure} · {order.nights || 1} đêm</p>
          <p>{order.guests || 'Số khách chưa lưu'} · {order.rooms || 1} phòng</p>
          {order.status === 'pending' && order.expiresAt && (
            <HoldCountdown
              expiresAt={order.expiresAt}
              onExpire={() => setRefresh(value => value + 1)}
            />
          )}
          {isPastCheckin && (
            <p className="muted small">Đã đến/qua giờ nhận phòng ({orderCheckinTime}) — liên hệ chủ nhà nếu cần hỗ trợ hủy.</p>
          )}
        </div>
        <div className="order-meta">
          <strong>{money(order.total)}</strong>
          <span className={`status status-${order.status}`}>{statusLabel}</span>
          {payStatusLabel && <small className={`pay-status pay-status-${order.paymentStatus}`}>{payStatusLabel}</small>}
          <div className="order-actions">
            <button className="text-button" type="button" onClick={() => setSelectedOrder(order)}>Chi tiết</button>
            {completed && stayId && <Link className="text-button" to={`/stay/${stayId}#reviews`}>Đánh giá</Link>}
            {canCancel && <button className="text-button danger-text" type="button" onClick={() => cancelOrder(order)}>Hủy đơn</button>}
          </div>
        </div>
      </article>;
    })}</div>
    {activeSelectedOrder && (() => {
      const stay = orderStayDetails(activeSelectedOrder);
      const stayId = stay.stayId || stay._id || activeSelectedOrder.stayId;
      const orderCode = activeSelectedOrder.orderCode || activeSelectedOrder._id;
      const hostContact = [stay.ownerName, activeSelectedOrder.ownerEmail || stay.ownerEmail].filter(Boolean).join(' · ');
      const paymentStatus = PAYMENT_STATUS_LABELS[activeSelectedOrder.paymentStatus] || activeSelectedOrder.paymentStatus || 'Chưa cập nhật';
      const orderCheckinTime = activeSelectedOrder.checkinTime || defaultCheckinTime;
      const orderCheckoutTime = activeSelectedOrder.checkoutTime || defaultCheckoutTime;
      const orderCheckinAt = bookingMinutes(activeSelectedOrder.checkin || activeSelectedOrder.arrival || '', orderCheckinTime);
      const isSelectedClosed = ['cancelled', 'Đã hủy', 'completed', 'Đã hoàn thành', 'expired'].includes(activeSelectedOrder.status);
      const isSelectedPastCheckin = !isSelectedClosed && Number.isFinite(orderCheckinAt) && nowVietnamMinutes() >= orderCheckinAt;
      return <div className="booking-modal-backdrop" onClick={event => {
        if (event.target === event.currentTarget) setSelectedOrder(null);
      }}>
        <section className="booking-confirmation-dialog order-detail-dialog" role="dialog" aria-modal="true" aria-labelledby="orderDetailTitle">
          <button className="order-detail-close" type="button" aria-label="Đóng chi tiết đơn" onClick={() => setSelectedOrder(null)}>×</button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <p className="order-code" style={{ margin: 0 }}>{orderCode}</p>
            <button className="text-button" type="button" onClick={() => copyOrderCode(orderCode)}>
              {copiedCode ? '✓ Đã sao chép' : 'Sao chép mã'}
            </button>
          </div>
          <h2 id="orderDetailTitle">{stay.name}</h2>
          {activeSelectedOrder.status === 'pending' && activeSelectedOrder.expiresAt && (
            <HoldCountdown expiresAt={activeSelectedOrder.expiresAt} />
          )}
          {activeSelectedOrder.paymentStatus === 'refund_pending' && (
            <div className="notice order-policy-note">Đơn đang ở trạng thái <strong>Chờ hoàn tiền</strong>. Chủ nhà hoặc quản trị viên sẽ xác nhận sau khi hoàn tất chuyển khoản lại.</div>
          )}
          {stay.image && <img className="order-detail-image" src={stay.image} alt={stay.name} />}
          <div className="order-detail-grid">
            <div><span>Trạng thái đơn</span><strong><span className={`status status-${activeSelectedOrder.status}`}>{statusLabels[activeSelectedOrder.status] || activeSelectedOrder.status}</span></strong></div>
            <div><span>Trạng thái thanh toán</span><strong><span className={`pay-status pay-status-${activeSelectedOrder.paymentStatus || 'unpaid'}`}>{paymentStatus}</span></strong></div>
            <div><span>Địa điểm</span><strong>{stay.place || 'Chưa lưu'}</strong></div>
            <div><span>Loại chỗ nghỉ</span><strong>{stay.type || 'Chưa lưu'}</strong></div>
            <div><span>Ngày đặt</span><strong>{formattedDateTime(activeSelectedOrder.createdAt)}</strong></div>
            <div><span>Phương thức thanh toán</span><strong>{activeSelectedOrder.paymentMethod || 'Chưa cập nhật'}</strong></div>
            <div><span>Nhận phòng</span><strong>{activeSelectedOrder.checkin || activeSelectedOrder.arrival} · {orderCheckinTime}</strong></div>
            <div><span>Trả phòng</span><strong>{activeSelectedOrder.checkout || activeSelectedOrder.departure} · {orderCheckoutTime}</strong></div>
            <div><span>Khách / phòng</span><strong>{activeSelectedOrder.guests || '—'} · {activeSelectedOrder.rooms || 1} phòng</strong></div>
            <div><span>Giá mỗi đêm</span><strong>{stay.price ? `${money(stay.price)} / đêm` : 'Chưa lưu'}</strong></div>
            {activeSelectedOrder.roomSubtotal != null && <div><span>Tiền phòng</span><strong>{money(activeSelectedOrder.roomSubtotal)}</strong></div>}
            {activeSelectedOrder.serviceFee != null && <div><span>Phí dịch vụ</span><strong>{money(activeSelectedOrder.serviceFee)}</strong></div>}
            {activeSelectedOrder.voucherCode && <div><span>Voucher đã dùng</span><strong>{activeSelectedOrder.voucherCode} · giảm {money(activeSelectedOrder.discountAmount)}</strong></div>}
            <div><span>Tổng thanh toán</span><strong>{money(activeSelectedOrder.total)}</strong></div>
            {activeSelectedOrder.status === 'pending' && activeSelectedOrder.expiresAt && (
              <div><span>Hạn giữ chỗ</span><strong>{formattedDateTime(activeSelectedOrder.expiresAt)}</strong></div>
            )}
            {activeSelectedOrder.status === 'expired' && (activeSelectedOrder.expiredAt || activeSelectedOrder.expiresAt) && (
              <div><span>Thời điểm hết hạn</span><strong>{formattedDateTime(activeSelectedOrder.expiredAt || activeSelectedOrder.expiresAt)}</strong></div>
            )}
            {activeSelectedOrder.cancelledAt && (
              <div><span>Thời điểm hủy</span><strong>{formattedDateTime(activeSelectedOrder.cancelledAt)}</strong></div>
            )}
            {activeSelectedOrder.paymentStatus === 'refunded' && activeSelectedOrder.refundedAt && (
              <div><span>Thời điểm hoàn tiền</span><strong>{formattedDateTime(activeSelectedOrder.refundedAt)}</strong></div>
            )}
            <div><span>Người đặt</span><strong>{activeSelectedOrder.guestName} · {activeSelectedOrder.guestEmail}</strong></div>
            {activeSelectedOrder.phone && <div><span>Số điện thoại</span><strong>{activeSelectedOrder.phone}</strong></div>}
            {hostContact && <div><span>Liên hệ chủ nhà</span><strong>{hostContact}</strong></div>}
            <div className="order-detail-full">
              <span>Chính sách hủy</span>
              <strong>
                {isSelectedPastCheckin
                  ? `Đã đến hoặc qua giờ nhận phòng (${activeSelectedOrder.checkin || activeSelectedOrder.arrival} · ${orderCheckinTime}), bạn không thể tự hủy đơn. Vui lòng liên hệ chủ nhà.`
                  : `Khách được tự hủy trước giờ nhận phòng (${activeSelectedOrder.checkin || activeSelectedOrder.arrival} · ${orderCheckinTime}). Đơn quá hạn giữ chỗ chưa được xác nhận sẽ tự động chuyển sang hết hạn.`}
              </strong>
            </div>
            <div className="order-detail-full">
              <span>Hóa đơn VAT</span>
              {activeSelectedOrder.invoiceRequested && activeSelectedOrder.invoiceInfo ? (
                <div className="order-invoice-box">
                  <p>Đơn vị / người mua: <strong>{activeSelectedOrder.invoiceInfo.companyName}</strong></p>
                  <p>Mã số thuế: <strong>{activeSelectedOrder.invoiceInfo.taxCode}</strong></p>
                  <p>Địa chỉ: <strong>{activeSelectedOrder.invoiceInfo.address}</strong></p>
                  <p>Email nhận hóa đơn: <strong>{activeSelectedOrder.invoiceInfo.email}</strong></p>
                </div>
              ) : (
                <strong>Không yêu cầu</strong>
              )}
            </div>
            {activeSelectedOrder.note && <div className="order-detail-full"><span>Ghi chú</span><strong>{activeSelectedOrder.note}</strong></div>}
            {stay.features && <div className="order-detail-full"><span>Tiện nghi / mô tả</span><strong>{stay.features}</strong></div>}
          </div>
          <div className="booking-confirmation-actions">
            {stayId && <Link className="btn btn-outline" to={`/stay/${stayId}`} onClick={() => setSelectedOrder(null)}>Xem chỗ nghỉ</Link>}
            <button className="btn" type="button" onClick={() => setSelectedOrder(null)}>Đóng</button>
          </div>
        </section>
      </div>;
    })()}
  </Page>;
}

  

function VouchersPage() {
  const user = useCurrentUser();
  const vouchersState = useLoad(async () => (await api.getVouchers()).vouchers || [], []);
  const vouchers = vouchersState.data || [];
  return <Page title="Voucher hiện có">
    <p className="section-lead">Các mã ưu đãi đang hoạt động và được kiểm tra trực tiếp trên máy chủ.</p>
    {!user && <div className="notice">Đăng nhập để áp dụng ưu đãi khi đặt phòng. <Link to="/account">Đăng nhập</Link></div>}
    {vouchersState.error && <Notice error={vouchersState.error} />}
    {vouchersState.loading && <p className="muted">Đang tải danh sách voucher…</p>}
    {!vouchersState.loading && !vouchers.length && <div className="empty-state">Hiện chưa có mã ưu đãi nào đang mở.</div>}
    <div className="voucher-grid">
      {vouchers.map(voucher => <article className="voucher-card" key={voucher._id || voucher.code}>
        <div className="voucher-card-heading"><span>ƯU ĐÃI ĐẶT PHÒNG</span><strong>{formatVoucherDiscount(voucher)}</strong></div>
        <h2>{voucher.title}</h2>
        <p>{voucher.description || 'Áp dụng trực tiếp trên tiền phòng, không tính cho phí dịch vụ.'}</p>
        <ul className="voucher-meta-list">
          {voucher.maxDiscountAmount > 0 && <li>Giảm tối đa: <strong>{money(voucher.maxDiscountAmount)}</strong></li>}
          {voucher.minOrderValue > 0 && <li>Đơn tối thiểu: <strong>{money(voucher.minOrderValue)}</strong></li>}
          <li>Loại hình: <strong>{voucher.applicableTypes?.length ? voucher.applicableTypes.join(', ') : 'Tất cả'}</strong></li>
          <li>Hiệu lực: <strong>{toDateInputValue(voucher.validFrom)} → {toDateInputValue(voucher.validTo)}</strong></li>
          <li>Lượt/tài khoản: <strong>{voucher.usageLimitPerUser}</strong>{voucher.remainingTotal !== null && <> · Còn lại: <strong>{voucher.remainingTotal}</strong></>}</li>
        </ul>
        <div className="voucher-code"><span>Mã voucher</span><code>{voucher.code}</code></div>
        <Link className="btn full-width" to="/search">Tìm chỗ nghỉ để sử dụng</Link>
      </article>)}
    </div>
  </Page>;
}

function OwnerPage() {
  const user = useCurrentUser();
  const canAccessOwner = Boolean(user && ['owner', 'admin'].includes(user.role));
  const ownerEmail = user?.email || '';
  const [refresh, setRefresh] = useState(0);
  const staysState = useLoad(
    async () => canAccessOwner ? (await api.getStays({ ownerEmail, includeHidden: 'true' })).stays : [],
    [canAccessOwner, ownerEmail, refresh],
  );
  const ordersState = useLoad(
    async () => canAccessOwner ? (await api.getOrders({ ownerEmail })).orders : [],
    [canAccessOwner, ownerEmail, refresh],
  );
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState('properties');
  const [editingStay, setEditingStay] = useState(null);
  const [stayImages, setStayImages] = useState([]);
  const [mainImageIndex, setMainImageIndex] = useState(0);
  const [imageError, setImageError] = useState('');
  const [imageBusy, setImageBusy] = useState(false);
  const [selectedStay, setSelectedStay] = useState('');
  const [calendarDate, setCalendarDate] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [savingBlockedDate, setSavingBlockedDate] = useState(false);
  const stays = staysState.data || [];
  const orders = ordersState.data || [];
  const ownerOrders = orders.filter(order => !ownerEmail || !order.ownerEmail || order.ownerEmail.toLowerCase() === ownerEmail.toLowerCase());
  const pendingOrders = ownerOrders.filter(order => ['pending', 'Chờ xác nhận'].includes(order.status));
  const confirmedOrders = ownerOrders.filter(order => ['confirmed', 'Đã xác nhận'].includes(order.status));
  const grossRevenue = ownerOrders
    .filter(order => !['cancelled', 'Đã hủy', 'expired'].includes(order.status))
    .reduce((total, order) => total + Number(order.total || 0), 0);
  const selectedProperty = stays.find(stay => String(stay._id) === String(selectedStay)) || stays[0];
  const dateKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const blockedKey = stay => `${ownerEmail}:${stay.name}`;
  const blockedDates = (() => {
    let legacyDates = {};
    try { legacyDates = JSON.parse(localStorage.getItem('odauOwnerBlockedDates')) || {}; }
    catch { legacyDates = {}; }
    return Object.fromEntries(stays.map(stay => {
      const key = blockedKey(stay);
      return [key, Array.isArray(stay.blockedDates) ? stay.blockedDates : legacyDates[key] || []];
    }));
  })();
  const monthStartOffset = new Date(calendarDate.getFullYear(), calendarDate.getMonth(), 1).getDay();
  const daysInMonth = new Date(calendarDate.getFullYear(), calendarDate.getMonth() + 1, 0).getDate();

  useEffect(() => {
    if (stays.length && !stays.some(stay => String(stay._id) === String(selectedStay))) {
      setSelectedStay(String(stays[0]._id));
    }
  }, [stays, selectedStay]);

  useEffect(() => {
    if (staysState.loading || staysState.error || !staysState.data) return undefined;
    let active = true;
    async function migrateLegacyBlockedDates() {
      const legacyDates = JSON.parse(localStorage.getItem('odauOwnerBlockedDates') || '{}');
      let migrated = false;
      for (const stay of staysState.data) {
        if (Array.isArray(stay.blockedDates)) continue;
        const dates = legacyDates[blockedKey(stay)];
        if (!Array.isArray(dates) || !dates.length) continue;
        await api.updateStay(stay._id, { blockedDates: dates });
        migrated = true;
      }
      if (active && migrated) setRefresh(value => value + 1);
    }
    migrateLegacyBlockedDates().catch(requestError => {
      if (active) setError(`Không thể đồng bộ lịch khóa cũ: ${requestError.message}`);
    });
    return () => { active = false; };
  }, [ownerEmail, staysState.data, staysState.error, staysState.loading]);

  async function addStay(event) {
    event.preventDefault();
    setError('');
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const singleBeds = Number(form.get('singleBeds') || 0);
    const doubleBeds = Number(form.get('doubleBeds') || 0);
    const maxGuests = Number(form.get('maxGuests') || 2);
    const amenities = form.getAll('amenities');
    try {
      const payload = {
        name: String(form.get('name') || '').trim(),
        type: String(form.get('type') || 'Homestay'),
        place: String(form.get('place') || '').trim(),
        price: Number(form.get('price')),
        maxGuests,
        singleBeds,
        doubleBeds,
        beds: singleBeds + doubleBeds,
        detail: `${maxGuests} khách · ${singleBeds} giường đơn · ${doubleBeds} giường đôi`,
        amenities,
        image: stayImages[mainImageIndex]?.src || 'https://images.unsplash.com/photo-1542314831-068cd1dbfeeb?auto=format&fit=crop&w=1000&q=85',
        images: stayImages.map(image => image.src),
        features: String(form.get('features') || '').trim() || amenities.join(' · '),
        ownerEmail,
      };
      if (editingStay?._id) {
        await api.updateStay(editingStay._id, payload);
      } else {
        await api.createStay(payload);
      }
      formElement.reset();
      setEditingStay(null);
      setStayImages([]);
      setMainImageIndex(0);
      setImageError('');
      setRefresh(value => value + 1);
    } catch (requestError) { setError(requestError.message); }
  }
  function openStayEditor(stay = null) {
    const images = stay
      ? (Array.isArray(stay.images) && stay.images.length ? stay.images : [stay.image]).filter(Boolean).slice(0, MAX_STAY_IMAGES).map((src, index) => ({ src, name: `Ảnh ${index + 1}` }))
      : [];
    const coverIndex = stay ? Math.max(0, images.findIndex(image => image.src === stay.image)) : 0;
    setEditingStay(stay || {});
    setStayImages(images);
    setMainImageIndex(coverIndex);
    setImageError('');
  }
  async function addImageFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const remaining = MAX_STAY_IMAGES - stayImages.length;
    if (remaining <= 0) {
      setImageError(`Chỉ được tải tối đa ${MAX_STAY_IMAGES} ảnh cho mỗi chỗ nghỉ.`);
      return;
    }
    setImageError('');
    setImageBusy(true);
    try {
      const chosenFiles = files.slice(0, remaining);
      const processed = await Promise.all(chosenFiles.map(readImageFile));
      const currentSize = stayImages.reduce((total, image) => total + image.src.length, 0);
      const processedSize = processed.reduce((total, image) => total + image.src.length, 0);
      if (currentSize + processedSize > 12 * 1024 * 1024) {
        setImageError('Tổng dung lượng ảnh sau khi tối ưu không được vượt quá 12 MB.');
        return;
      }
      setStayImages(current => [...current, ...processed].slice(0, MAX_STAY_IMAGES));
      if (files.length > remaining) setImageError(`Đã chọn tối đa ${MAX_STAY_IMAGES} ảnh; các ảnh vượt giới hạn không được thêm.`);
    } catch (requestError) {
      setImageError(requestError.message);
    } finally {
      setImageBusy(false);
    }
  }
  function removeStayImage(index) {
    setStayImages(current => current.filter((_, imageIndex) => imageIndex !== index));
    setMainImageIndex(current => current === index ? 0 : current > index ? current - 1 : current);
  }
  async function markRefunded(order) {
    const label = order.orderCode || order._id;
    if (!window.confirm(`Xác nhận đã hoàn tiền xong cho đơn ${label}?`)) return;
    setError('');
    try { await api.markOrderRefunded(order._id); setRefresh(value => value + 1); }
    catch (requestError) { setError(requestError.message); }
  }
  async function changeStatus(order, status) {
    const label = order.orderCode || order._id;
    if (status === 'cancelled') {
      const refundNote = order.paymentStatus === 'paid' ? '\nĐơn đã thanh toán sẽ chuyển sang Chờ hoàn tiền.' : '';
      if (!window.confirm(`Hủy/từ chối đơn ${label}?${refundNote}`)) return;
    } else if (status === 'completed') {
      if (!window.confirm(`Xác nhận khách đã hoàn thành kỳ nghỉ cho đơn ${label}? Sau bước này khách có thể viết đánh giá.`)) return;
    }
    setError('');
    try { await api.updateOrder(order._id, status); setRefresh(value => value + 1); }
    catch (requestError) { setError(requestError.message); }
  }

  async function toggleStay(stay) {
    try {
      await api.updateStay(stay._id, { status: stay.status === 'hidden' ? 'active' : 'hidden' });
      setRefresh(value => value + 1);
    } catch (requestError) { setError(requestError.message); }
  }

  async function deleteStay(stay) {
    if (!window.confirm(`Xóa chỗ nghỉ "${stay.name}"?`)) return;
    try {
      await api.deleteStay(stay._id);
      setRefresh(value => value + 1);
    } catch (requestError) { setError(requestError.message); }
  }

  async function toggleBlockedDate(day) {
    if (!selectedProperty || savingBlockedDate) return;
    const date = dateKey(new Date(calendarDate.getFullYear(), calendarDate.getMonth(), day));
    const bookingExists = ownerOrders.some(order => {
      if ((order.stayName || order.stay) !== selectedProperty.name || ['cancelled', 'Đã hủy', 'expired'].includes(order.status)) return false;
      return date >= (order.checkin || order.arrival || '') && date < (order.checkout || order.departure || '');
    });
    if (bookingExists) return;
    const key = blockedKey(selectedProperty);
    const current = Array.isArray(selectedProperty.blockedDates)
      ? selectedProperty.blockedDates
      : blockedDates[key] || [];
    const next = current.includes(date) ? current.filter(value => value !== date) : [...current, date];
    setSavingBlockedDate(true);
    setError('');
    try {
      await api.updateStay(selectedProperty._id, { blockedDates: next });
      localStorage.setItem('odauOwnerBlockedDates', JSON.stringify({ ...blockedDates, [key]: next }));
      setRefresh(value => value + 1);
    } catch (requestError) {
      setError(`Không thể lưu lịch phòng: ${requestError.message}`);
    } finally {
      setSavingBlockedDate(false);
    }
  }

  function calendarBooking(day) {
    if (!selectedProperty) return null;
    const date = dateKey(new Date(calendarDate.getFullYear(), calendarDate.getMonth(), day));
    return ownerOrders.find(order =>
      (order.stayName || order.stay) === selectedProperty.name
      && !['cancelled', 'Đã hủy', 'expired'].includes(order.status)
      && date >= (order.checkin || order.arrival || '')
      && date < (order.checkout || order.departure || ''));
  }

  if (!user || !['owner', 'admin'].includes(user.role)) return <Page title="Cổng chủ nhà"><div className="notice">Vui lòng đăng nhập bằng tài khoản chủ nhà để tiếp tục. <Link to="/account">Đăng nhập</Link></div></Page>;
  const tabNames = [
    { id: 'properties', label: 'Chỗ nghỉ' },
    { id: 'calendar', label: 'Lịch phòng' },
    { id: 'reservations', label: 'Đặt phòng', count: pendingOrders.length },
    { id: 'earnings', label: 'Doanh thu' },
  ];

  return <Page title="Quản lý chỗ nghỉ" className="owner-page">
    <p className="section-lead owner-intro">Quản lý danh sách, lịch phòng và yêu cầu đặt phòng tại một nơi.</p>
    <div className="notice">Lịch khóa ngày được lưu trên máy chủ và hiển thị trên mọi thiết bị.</div>
    <div className="stats-grid owner-stats">
      <div className="stat-card"><span>Chỗ nghỉ của tôi</span><strong>{stays.length}</strong><small>Đang quản lý</small></div>
      <div className="stat-card"><span>Đơn chờ xác nhận</span><strong>{pendingOrders.length}</strong><small>Cần xem xét</small></div>
      <div className="stat-card"><span>Đơn đã xác nhận</span><strong>{confirmedOrders.length}</strong><small>Trong danh sách đặt phòng</small></div>
      <div className="stat-card"><span>Doanh thu đã đặt</span><strong>{money(grossRevenue)}</strong><small>Ước tính, chưa trừ hoa hồng</small></div>
    </div>
    <div className="owner-tabs" role="tablist" aria-label="Khu vực chủ nhà">
      {tabNames.map(tab => <button
        key={tab.id}
        id={`owner-tab-${tab.id}`}
        type="button"
        role="tab"
        aria-selected={activeTab === tab.id}
        aria-controls={`owner-panel-${tab.id}`}
        className={activeTab === tab.id ? 'active' : ''}
        onClick={() => setActiveTab(tab.id)}
      >{tab.label}{tab.count > 0 && <span className="owner-tab-count">{tab.count}</span>}</button>)}
    </div>
    <Notice error={error} />

    {activeTab === 'properties' && <section id="owner-panel-properties" className="owner-panel" role="tabpanel" aria-labelledby="owner-tab-properties">
      <div className="owner-toolbar">
        <div><h2>Danh sách chỗ nghỉ</h2><p>Thêm, cập nhật hoặc ẩn chỗ nghỉ của bạn.</p></div>
        <button className="btn" type="button" onClick={() => openStayEditor()}>＋ Thêm chỗ nghỉ</button>
      </div>
      {staysState.loading ? <p className="muted">Đang tải chỗ nghỉ…</p> : staysState.error ? <Notice error={staysState.error} /> :
        <div className="owner-table-wrap"><table className="owner-table"><thead><tr>
          <th>Hình ảnh</th><th>Tên</th><th>Loại</th><th>Địa điểm</th><th>Giá/đêm</th><th>Trạng thái</th><th>Thao tác</th>
        </tr></thead><tbody>
          {stays.map(stay => <tr key={stay._id}>
            <td><img className="owner-property-image" src={stay.image} alt="" />{stay.images?.length > 1 && <small>{stay.images.length} ảnh</small>}</td>
            <td><strong>{stay.name}</strong><small>{stay.detail}</small></td>
            <td>{stay.type}</td><td>{stay.place}</td><td>{money(stay.price)}</td>
            <td><span className={`status ${stay.status === 'hidden' ? 'status-hidden' : ''}`}>{stay.status === 'hidden' ? 'Đang ẩn' : 'Đang hiển thị'}</span></td>
            <td><div className="owner-row-actions">
              <button className="text-button" type="button" onClick={() => openStayEditor(stay)}>Sửa</button>
              <button className="text-button" type="button" onClick={() => toggleStay(stay)}>{stay.status === 'hidden' ? 'Hiện' : 'Ẩn'}</button>
              <button className="text-button danger-text" type="button" onClick={() => deleteStay(stay)}>Xóa</button>
            </div></td>
          </tr>)}
          {!stays.length && <tr><td colSpan="7" className="owner-empty-cell">Chưa có chỗ nghỉ nào. Thêm chỗ nghỉ để bắt đầu.</td></tr>}
        </tbody></table></div>}
    </section>}

    {activeTab === 'calendar' && <section id="owner-panel-calendar" className="owner-panel" role="tabpanel" aria-labelledby="owner-tab-calendar">
      <div className="owner-toolbar">
        <div><h2>Lịch phòng</h2><p>Chọn chỗ nghỉ rồi nhấn ngày để khóa hoặc mở ngày trong lịch demo.</p></div>
        <label className="owner-select-label">Chỗ nghỉ
          <select value={selectedProperty?._id || ''} onChange={event => setSelectedStay(event.target.value)} disabled={!stays.length}>
            {stays.map(stay => <option key={stay._id} value={stay._id}>{stay.name}</option>)}
          </select>
        </label>
      </div>
      <div className="owner-calendar-card">
        <div className="owner-calendar-toolbar">
          <button type="button" aria-label="Tháng trước" onClick={() => setCalendarDate(new Date(calendarDate.getFullYear(), calendarDate.getMonth() - 1, 1))}>‹</button>
          <strong>{new Intl.DateTimeFormat('vi-VN', { month: 'long', year: 'numeric' }).format(calendarDate)}</strong>
          <button type="button" aria-label="Tháng sau" onClick={() => setCalendarDate(new Date(calendarDate.getFullYear(), calendarDate.getMonth() + 1, 1))}>›</button>
        </div>
        <div className="owner-calendar-grid">
          {['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'].map(day => <div className="owner-calendar-weekday" key={day}>{day}</div>)}
          {Array.from({ length: monthStartOffset }, (_, index) => <div key={`blank-${index}`} />)}
          {Array.from({ length: daysInMonth }, (_, index) => {
            const day = index + 1;
            const date = dateKey(new Date(calendarDate.getFullYear(), calendarDate.getMonth(), day));
            const booking = calendarBooking(day);
            const isBlocked = Boolean(selectedProperty && blockedDates[blockedKey(selectedProperty)]?.includes(date));
            return booking ? <div className="owner-calendar-day booked" key={date} title={`Đã đặt: ${booking.guestName || booking.guest || 'Khách'}`}>
              <strong>{day}</strong><span>Đã đặt</span>
            </div> : <button className={`owner-calendar-day ${isBlocked ? 'blocked' : ''}`} key={date} type="button" disabled={!selectedProperty || savingBlockedDate} onClick={() => toggleBlockedDate(day)}>
              <strong>{day}</strong><span>{isBlocked ? 'Đã khóa' : 'Còn trống'}</span>
            </button>;
          })}
        </div>
        <div className="owner-calendar-legend"><span><i className="legend-available" />Còn trống</span><span><i className="legend-blocked" />Đã khóa</span><span><i className="legend-booked" />Có đơn đặt phòng</span></div>
      </div>
    </section>}

    {activeTab === 'reservations' && <section id="owner-panel-reservations" className="owner-panel" role="tabpanel" aria-labelledby="owner-tab-reservations">
      <div className="owner-toolbar"><div><h2>Yêu cầu đặt phòng</h2><p>Xem thông tin khách và xác nhận hoặc từ chối yêu cầu.</p></div></div>
      {ordersState.loading ? <p className="muted">Đang tải đơn đặt phòng…</p> : ordersState.error ? <Notice error={ordersState.error} /> :
        <div className="owner-table-wrap"><table className="owner-table"><thead><tr>
          <th>Mã đơn</th><th>Khách</th><th>Chỗ nghỉ</th><th>Lưu trú</th><th>Tổng tiền</th><th>Trạng thái</th><th>Thanh toán</th><th>Thao tác</th>
        </tr></thead><tbody>
          {ownerOrders.map(order => <tr key={order._id}>
            <td><strong>{order.orderCode || order._id}</strong></td>
            <td>{order.guestName || order.guest}<small>{order.guestEmail || order.email}</small>{order.phone && <small>{order.phone}</small>}</td>
            <td>{order.stayName || order.stay}</td>
            <td>{order.checkin || order.arrival} → {order.checkout || order.departure}<small>{order.nights || 1} đêm</small></td>
            <td><strong>{money(order.total)}</strong><small>Thực nhận: {money(Number(order.total || 0) * 0.9)}</small></td>
            <td><span className={`status status-${order.status}`}>{ORDER_STATUS_LABELS[order.status] || order.status}</span></td>
            <td>{order.paymentMethod || order.payment || '—'}<small className="muted">{PAYMENT_STATUS_LABELS[order.paymentStatus] || ''}</small></td>
            <td>{['pending', 'Chờ xác nhận'].includes(order.status) ? <div className="owner-row-actions">
              <button className="text-button" type="button" onClick={() => changeStatus(order, 'confirmed')}>Xác nhận</button>
              <button className="text-button danger-text" type="button" onClick={() => changeStatus(order, 'cancelled')}>Từ chối</button>
            </div> : order.status === 'confirmed' ? <div className="owner-row-actions">
              <button className="text-button" type="button" onClick={() => changeStatus(order, 'completed')}>Hoàn thành</button>
              <button className="text-button danger-text" type="button" onClick={() => changeStatus(order, 'cancelled')}>Hủy đơn</button>
            </div> :['cancelled', 'expired'].includes(order.status) && order.paymentStatus === 'refund_pending'
 ? <div className="owner-row-actions">
              <button className="text-button" type="button" onClick={() => markRefunded(order)}>Đã hoàn tiền</button>
            </div> : '—'}</td>
          </tr>)}
          {!ownerOrders.length && <tr><td colSpan="8" className="owner-empty-cell">Chưa có đơn đặt phòng nào.</td></tr>}
        </tbody></table></div>}
    </section>}

    {activeTab === 'earnings' && <section id="owner-panel-earnings" className="owner-panel" role="tabpanel" aria-labelledby="owner-tab-earnings">
      <div className="owner-toolbar"><div><h2>Tổng quan doanh thu</h2><p>Ước tính từ các đơn chưa bị hủy trong dữ liệu demo.</p></div></div>
      <div className="owner-earnings-card">
        <div><span>Tổng giá trị đơn không bị hủy</span><strong>{money(grossRevenue)}</strong></div>
        <div><span>Hoa hồng sàn (mô phỏng 10%)</span><strong>{money(Math.round(grossRevenue * 0.1))}</strong></div>
        <div className="earnings-net"><span>Ước tính sau hoa hồng</span><strong>{money(grossRevenue - Math.round(grossRevenue * 0.1))}</strong></div>
        <p>Đây không phải báo cáo kế toán; số liệu chỉ được tính từ các đơn đặt phòng demo.</p>
      </div>
    </section>}

    {editingStay && <div className="owner-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setEditingStay(null); }}>
      <form className="owner-property-form" onSubmit={addStay}>
        <div className="owner-modal-heading"><div><h2>{editingStay._id ? 'Sửa chỗ nghỉ' : 'Thêm chỗ nghỉ mới'}</h2><p>Thông tin này sẽ hiển thị trong danh sách chỗ nghỉ.</p></div>
          <button type="button" className="text-button" aria-label="Đóng" onClick={() => setEditingStay(null)}>✕</button></div>
        <div className="owner-form-grid">
          <label>Tên chỗ nghỉ<input name="name" required defaultValue={editingStay.name || ''} /></label>
          <label>Loại chỗ nghỉ<select name="type" defaultValue={editingStay.type || 'Homestay'}><option>Homestay</option><option>Villa</option><option>Căn hộ</option><option>Nhà gỗ</option><option>Nghỉ dưỡng</option></select></label>
          <label>Địa điểm<input name="place" required defaultValue={editingStay.place || ''} /></label>
          <label>Giá mỗi đêm (VNĐ)<input name="price" type="number" min="1000" required defaultValue={editingStay.price || 1000000} /></label>
          <label>Số khách tối đa<input name="maxGuests" type="number" min="1" required defaultValue={editingStay.maxGuests || 2} /></label>
          <label>Giường đơn<input name="singleBeds" type="number" min="0" defaultValue={editingStay.singleBeds ?? 1} /></label>
          <label>Giường đôi<input name="doubleBeds" type="number" min="0" defaultValue={editingStay.doubleBeds ?? 0} /></label>
          <div className="owner-form-full owner-image-uploader">
            <div className="owner-image-heading"><div><strong>Ảnh chỗ nghỉ</strong><small>Tối đa 5 ảnh, mỗi ảnh 10 MB. Ảnh tự thu nhỏ tối đa 1280 px trước khi lưu.</small></div><span>{stayImages.length}/{MAX_STAY_IMAGES}</span></div>
            <label className="owner-image-picker">
              <span>{imageBusy ? 'Đang xử lý ảnh…' : '＋ Chọn ảnh từ thiết bị'}</span>
              <small>Ảnh sẽ được tối ưu kích thước trước khi lưu.</small>
              <input type="file" accept="image/*" multiple disabled={imageBusy || stayImages.length >= MAX_STAY_IMAGES} onChange={event => { addImageFiles(event.target.files); event.target.value = ''; }} />
            </label>
            {imageError && <p className="owner-image-error" role="alert">{imageError}</p>}
            {stayImages.length > 0 && <div className="owner-image-gallery">{stayImages.map((image, index) =>
              <div className={`owner-image-item ${mainImageIndex === index ? 'is-main' : ''}`} key={`${image.name}-${index}`}>
                <img src={image.src} alt={`Ảnh chỗ nghỉ ${index + 1}`} />
                <label className="owner-main-image"><input type="radio" name="mainImage" checked={mainImageIndex === index} onChange={() => setMainImageIndex(index)} />{mainImageIndex === index ? 'Ảnh đại diện' : 'Chọn làm đại diện'}</label>
                <button type="button" className="owner-remove-image" onClick={() => removeStayImage(index)} aria-label={`Xóa ảnh ${index + 1}`}>×</button>
              </div>)}</div>}
            {!stayImages.length && <p className="owner-image-empty">Chưa có ảnh. Chọn ít nhất một ảnh để đặt ảnh đại diện cho chỗ nghỉ.</p>}
          </div>
          <label className="owner-form-full">Mô tả tiện ích<input name="features" defaultValue={editingStay.features || ''} placeholder="Wifi · Bếp · Ban công" /></label>
          <fieldset className="owner-form-full owner-amenities"><legend>Tiện nghi</legend>
            {[['wifi', 'Wifi'], ['kitchen', 'Bếp'], ['parking', 'Đỗ xe'], ['pool', 'Hồ bơi'], ['bbq', 'BBQ']].map(([value, label]) =>
              <label key={value}><input type="checkbox" name="amenities" value={value} defaultChecked={(editingStay.amenities || []).includes(value)} />{label}</label>)}
          </fieldset>
        </div>
        <div className="owner-modal-actions"><button className="btn btn-outline" type="button" onClick={() => setEditingStay(null)}>Hủy</button><button className="btn" type="submit" disabled={imageBusy}>{editingStay._id ? 'Lưu thay đổi' : 'Thêm chỗ nghỉ'}</button></div>
      </form>
    </div>}
  </Page>;
}

function emptyVoucherForm() {
  const today = toDateInputValue(new Date());
  const nextMonth = toDateInputValue(new Date(Date.now() + 30 * 86400000));
  return {
    code: '',
    title: '',
    description: '',
    discountType: 'percent',
    discountValue: '10',
    maxDiscountAmount: '',
    minOrderValue: '0',
    applicableTypes: [],
    validFrom: today,
    validTo: nextMonth,
    usageLimitTotal: '',
    usageLimitPerUser: '1',
  };
}

function AdminPage() {
  const user = useCurrentUser();
  const isAdmin = user?.role === 'admin';
  const [activeTab, setActiveTab] = useState('overview');
  const [applicationStatus, setApplicationStatus] = useState('');
  const [rejectingApplicationId, setRejectingApplicationId] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [reviewingApplicationId, setReviewingApplicationId] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [auditRefresh, setAuditRefresh] = useState(0);
  const [logSeverity, setLogSeverity] = useState('ALL');
  const [logQuery, setLogQuery] = useState('');
  const [debouncedLogQuery, setDebouncedLogQuery] = useState('');
  const [configForm, setConfigForm] = useState(null);
  const [configSaving, setConfigSaving] = useState(false);
  const [voucherForm, setVoucherForm] = useState(emptyVoucherForm);
  const [editingVoucherId, setEditingVoucherId] = useState('');
  const [editingVoucherHasRedemptions, setEditingVoucherHasRedemptions] = useState(false);
  const [voucherSaving, setVoucherSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedLogQuery(logQuery.trim()), 300);
    return () => clearTimeout(timer);
  }, [logQuery]);
  const stays = useLoad(async () => isAdmin ? (await api.getStays({ includeHidden: 'true' })).stays : [], [isAdmin, refresh]);
  const categories = useLoad(async () => isAdmin ? (await api.getCategories()).categories : [], [isAdmin, refresh]);
  const users = useLoad(async () => isAdmin ? (await api.getUsers()).users : [], [isAdmin, refresh]);
  const orders = useLoad(async () => isAdmin ? (await api.getOrders()).orders : [], [isAdmin, refresh]);
  const configState = useLoad(async () => isAdmin ? (await api.getConfig()).config : null, [isAdmin, refresh]);
  const adminVouchers = useLoad(async () => isAdmin ? (await api.getAdminVouchers()).vouchers : [], [isAdmin, refresh]);
  const hostApplications = useLoad(async () => isAdmin
    ? (await api.getHostApplications(applicationStatus)).applications
    : [], [isAdmin, applicationStatus, refresh]);
  const auditLogs = useLoad(
    async () => isAdmin
      ? (await api.getAuditLogs({ severity: logSeverity, q: debouncedLogQuery, limit: 80 })).logs
      : [],
    [isAdmin, logSeverity, debouncedLogQuery, refresh, auditRefresh],
  );
  useEffect(() => {
    if (!configState.data) return;
    setConfigForm({
      serviceFeePerNight: String(configState.data.serviceFeePerNight ?? 50000),
      platformCommissionPercent: String(Math.round(Number(configState.data.platformCommissionRate ?? 0.1) * 10000) / 100),
      defaultCheckinTime: configState.data.defaultCheckinTime || '14:00',
      defaultCheckoutTime: configState.data.defaultCheckoutTime || '11:00',
      cleaningBufferMinutes: String(configState.data.cleaningBufferMinutes ?? 120),
      pendingHoldMinutes: String(configState.data.pendingHoldMinutes ?? 30),
      codHoldHours: String(configState.data.codHoldHours ?? 24),
    });
  }, [configState.data]);
  async function saveConfig(event) {
    event.preventDefault();
    if (!configForm) return;
    setError(''); setNotice(''); setConfigSaving(true);
    try {
      const res = await api.updateAdminConfig({
        serviceFeePerNight: Number(configForm.serviceFeePerNight),
        platformCommissionRate: Number(configForm.platformCommissionPercent) / 100,
        defaultCheckinTime: configForm.defaultCheckinTime,
        defaultCheckoutTime: configForm.defaultCheckoutTime,
        cleaningBufferMinutes: Number(configForm.cleaningBufferMinutes),
        pendingHoldMinutes: Number(configForm.pendingHoldMinutes),
        codHoldHours: Number(configForm.codHoldHours),
      });
      setNotice(res.message);
      setRefresh(value => value + 1);
    } catch (e) {
      setError(e.message);
    } finally {
      setConfigSaving(false);
    }
  }
  function toggleVoucherApplicableType(typeName) {
    setVoucherForm(current => {
      const exists = current.applicableTypes.includes(typeName);
      return {
        ...current,
        applicableTypes: exists
          ? current.applicableTypes.filter(t => t !== typeName)
          : [...current.applicableTypes, typeName],
      };
    });
  }
  function startEditVoucher(voucher) {
    setEditingVoucherId(voucher._id);
    setEditingVoucherHasRedemptions(Boolean(voucher.hasRedemptions));
    setVoucherForm({
      code: voucher.code,
      title: voucher.title || '',
      description: voucher.description || '',
      discountType: voucher.discountType || 'percent',
      discountValue: String(voucher.discountValue ?? ''),
      maxDiscountAmount: voucher.maxDiscountAmount !== null && voucher.maxDiscountAmount !== undefined ? String(voucher.maxDiscountAmount) : '',
      minOrderValue: String(voucher.minOrderValue ?? 0),
      applicableTypes: Array.isArray(voucher.applicableTypes) ? voucher.applicableTypes : [],
      validFrom: toDateInputValue(voucher.validFrom),
      validTo: toDateInputValue(voucher.validTo),
      usageLimitTotal: voucher.usageLimitTotal !== null && voucher.usageLimitTotal !== undefined ? String(voucher.usageLimitTotal) : '',
      usageLimitPerUser: String(voucher.usageLimitPerUser ?? 1),
    });
  }
  function resetVoucherForm() {
    setEditingVoucherId('');
    setEditingVoucherHasRedemptions(false);
    setVoucherForm(emptyVoucherForm());
  }
  async function saveVoucher(event) {
    event.preventDefault();
    setError(''); setNotice(''); setVoucherSaving(true);
    try {
      const payload = {
        code: voucherForm.code.trim().toUpperCase(),
        title: voucherForm.title.trim(),
        description: voucherForm.description.trim(),
        discountType: voucherForm.discountType,
        discountValue: Number(voucherForm.discountValue),
        maxDiscountAmount: voucherForm.maxDiscountAmount === '' ? null : Number(voucherForm.maxDiscountAmount),
        minOrderValue: Number(voucherForm.minOrderValue || 0),
        applicableTypes: voucherForm.applicableTypes,
        validFrom: `${voucherForm.validFrom}T00:00:00+07:00`,
        validTo: `${voucherForm.validTo}T23:59:59+07:00`,
        usageLimitTotal: voucherForm.usageLimitTotal === '' ? null : Number(voucherForm.usageLimitTotal),
        usageLimitPerUser: Number(voucherForm.usageLimitPerUser || 1),
      };
      const res = editingVoucherId
        ? await api.updateAdminVoucher(editingVoucherId, payload)
        : await api.createAdminVoucher(payload);
      setNotice(res.message);
      resetVoucherForm();
      setRefresh(value => value + 1);
    } catch (e) {
      setError(e.message);
    } finally {
      setVoucherSaving(false);
    }
  }
  async function toggleVoucher(voucher) {
    setError(''); setNotice('');
    try {
      const res = await api.toggleAdminVoucher(voucher._id, !voucher.isActive);
      setNotice(res.message);
      setRefresh(value => value + 1);
    } catch (e) {
      setError(e.message);
    }
  }
  async function removeVoucher(voucher) {
    if (!window.confirm(`Xóa mã voucher ${voucher.code}?`)) return;
    setError(''); setNotice('');
    try {
      const res = await api.deleteAdminVoucher(voucher._id);
      setNotice(res.message);
      if (editingVoucherId === voucher._id) resetVoucherForm();
      setRefresh(value => value + 1);
    } catch (e) {
      setError(e.message);
    }
  }
  async function removeStay(id) {
    if (!window.confirm('Xóa chỗ nghỉ này?')) return;
    setError(''); setNotice('');
    try { await api.deleteStay(id); setRefresh(value => value + 1); } catch (e) { setError(e.message); }
  }
  async function removeCategory(id) {
    setError(''); setNotice('');
    try { await api.deleteCategory(id); setRefresh(value => value + 1); } catch (e) { setError(e.message); }
  }
  async function addCategory(event) {
    event.preventDefault(); setError(''); setNotice('');
    const form = new FormData(event.currentTarget);
    try { await api.createCategory({ name: form.get('name'), icon: form.get('icon') }); event.currentTarget.reset(); setRefresh(value => value + 1); }
    catch (e) { setError(e.message); }
  }
  async function createAccount(event) {
    event.preventDefault(); setError(''); setNotice('');
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const res = await api.createUser({
        name: String(form.get('name') || '').trim(),
        email: String(form.get('email') || '').trim(),
        phone: String(form.get('phone') || '').trim(),
        password: String(form.get('password') || ''),
        role: String(form.get('role') || 'guest'),
      });
      formElement.reset();
      setNotice(res.message);
      setRefresh(value => value + 1);
    } catch (e) {
      setError(e.message);
    }
  }
  async function toggleRole(targetUser) {
    const nextRole = targetUser.role === 'owner' ? 'guest' : 'owner';
    const label = nextRole === 'owner' ? `cấp quyền Chủ nhà cho ${targetUser.email}` : `hạ ${targetUser.email} về Khách hàng`;
    if (!window.confirm(`Bạn có chắc muốn ${label}?`)) return;
    setError(''); setNotice('');
    try {
      const res = await api.updateUserRole(targetUser._id, nextRole);
      setNotice(res.message);
      setRefresh(value => value + 1);
    } catch (e) {
      setError(e.message);
    }
  }
  async function toggleLock(targetUser) {
    const nextLocked = !targetUser.isLocked;
    const actionLabel = nextLocked ? `khóa tài khoản ${targetUser.email} và thu hồi mọi phiên đăng nhập` : `mở khóa tài khoản ${targetUser.email}`;
    if (!window.confirm(`Bạn có chắc muốn ${actionLabel}?`)) return;
    setError(''); setNotice('');
    try {
      const res = await api.toggleUserLock(targetUser._id, nextLocked, nextLocked ? 'Khóa từ bảng quản trị' : 'Mở khóa từ bảng quản trị');
      setNotice(res.message);
      setRefresh(value => value + 1);
    } catch (e) {
      setError(e.message);
    }
  }
  async function approveHostApplication(application) {
    const sender = (users.data || []).find(account => String(account._id) === String(application.userId));
    if (!window.confirm(`Duyệt đơn của ${sender?.name || sender?.email || 'người dùng này'} và cấp quyền Chủ nhà? Người dùng cần đăng nhập lại.`)) return;
    setError(''); setNotice(''); setReviewingApplicationId(application._id);
    try {
      const result = await api.approveHostApplication(application._id);
      setNotice(result.message);
      setRefresh(value => value + 1);
    } catch (e) {
      setError(e.message);
    } finally {
      setReviewingApplicationId('');
    }
  }
  async function rejectHostApplication(event, application) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const reason = String(form.get('reason') || '').trim();
    if (!reason) {
      setError('Vui lòng nhập lý do từ chối đơn.');
      return;
    }
    setError(''); setNotice(''); setReviewingApplicationId(application._id);
    try {
      const result = await api.rejectHostApplication(application._id, reason);
      setNotice(result.message);
      setRejectingApplicationId('');
      setRejectionReason('');
      setRefresh(value => value + 1);
    } catch (e) {
      setError(e.message);
    } finally {
      setReviewingApplicationId('');
    }
  }
  async function exportLogs() {
    setError(''); setNotice('');
    try {
      const text = await api.exportAuditLogs();
      const blob = new Blob([text], { type: 'application/x-ndjson;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `di-tron-security-audit-${localDateKey(new Date())}.jsonl`;
      link.click();
      URL.revokeObjectURL(url);
      setNotice('Đã xuất file nhật ký bảo mật (.jsonl).');
      setAuditRefresh(value => value + 1);
    } catch (e) {
      setError(e.message);
    }
  }
  if (!isAdmin) return <Page title="Quản trị"><div className="notice">Khu vực dành cho quản trị viên. <Link to="/account">Đăng nhập</Link></div></Page>;
  return <Page title="Bảng điều khiển quản trị">
    <Notice error={error}>{notice && <div className="notice success">{notice}</div>}</Notice>
    <nav className="owner-tabs" role="tablist" aria-label="Khu vực quản trị">
      <button type="button" role="tab" aria-selected={activeTab === 'overview'} className={activeTab === 'overview' ? 'active' : ''} onClick={() => setActiveTab('overview')}>Tổng quan</button>
      <button type="button" role="tab" aria-selected={activeTab === 'applications'} className={activeTab === 'applications' ? 'active' : ''} onClick={() => setActiveTab('applications')}>
        Duyệt yêu cầu Chủ nhà
        {hostApplications.data?.filter(application => application.status === 'pending').length > 0 && <span className="owner-tab-count">{hostApplications.data.filter(application => application.status === 'pending').length}</span>}
      </button>
    </nav>
    {activeTab === 'applications' ? <section className="management-section host-application-admin">
      <div className="owner-toolbar">
        <div><h2>Duyệt yêu cầu Chủ nhà</h2><p>Xem nội dung đăng ký và xử lý các đơn đang chờ.</p></div>
        <select aria-label="Lọc trạng thái đơn đăng ký Chủ nhà" value={applicationStatus} onChange={event => setApplicationStatus(event.target.value)}>
          <option value="">Tất cả</option>
          <option value="pending">Chờ duyệt</option>
          <option value="approved">Đã duyệt</option>
          <option value="rejected">Từ chối</option>
        </select>
      </div>
      {hostApplications.loading && <p className="muted">Đang tải danh sách đơn…</p>}
      {hostApplications.error && <Notice error={hostApplications.error} />}
      <div className="host-application-list">
        {(hostApplications.data || []).map(application => {
          const sender = (users.data || []).find(account => String(account._id) === String(application.userId));
          const statusLabels = { pending: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Từ chối' };
          return <article className="host-application-card" key={application._id}>
            <div className="host-application-card-heading">
              <div><h3>{application.propertyName}</h3><p>{sender?.name || 'Người dùng'} · {sender?.email || application.userId}</p></div>
              <span className={`host-application-badge host-application-${application.status}`}>{statusLabels[application.status] || application.status}</span>
            </div>
            <dl className="host-application-details">
              <div><dt>Ngày gửi</dt><dd>{formattedDateTime(application.createdAt)}</dd></div>
              <div><dt>Số điện thoại</dt><dd>{application.contactPhone}</dd></div>
              <div><dt>Khu vực</dt><dd>{application.area}</dd></div>
              <div className="host-application-description"><dt>Nội dung đăng ký</dt><dd>{application.description}</dd></div>
              {application.status === 'rejected' && <div className="host-application-description"><dt>Lý do từ chối</dt><dd>{application.reason || 'Không có lý do được lưu.'}</dd></div>}
            </dl>
            {application.status === 'pending' && <div className="host-application-actions">
              <button type="button" className="btn" disabled={reviewingApplicationId === application._id} onClick={() => approveHostApplication(application)}>
                {reviewingApplicationId === application._id ? 'Đang xử lý…' : 'Duyệt'}
              </button>
              {rejectingApplicationId === application._id
                ? <form className="host-rejection-form" onSubmit={event => rejectHostApplication(event, application)}>
                  <label>Lý do từ chối (bắt buộc)<textarea name="reason" rows="3" maxLength="500" required value={rejectionReason} onChange={event => setRejectionReason(event.target.value)} /></label>
                  <div className="owner-row-actions">
                    <button type="submit" className="btn danger-button" disabled={reviewingApplicationId === application._id || !rejectionReason.trim()}>{reviewingApplicationId === application._id ? 'Đang xử lý…' : 'Gửi từ chối'}</button>
                    <button type="button" className="btn btn-outline" disabled={reviewingApplicationId === application._id} onClick={() => { setRejectingApplicationId(''); setRejectionReason(''); }}>Hủy</button>
                  </div>
                </form>
                : <button type="button" className="btn btn-outline danger-text" disabled={reviewingApplicationId === application._id} onClick={() => { setRejectingApplicationId(application._id); setRejectionReason(''); }}>Từ chối</button>}
            </div>}
          </article>;
        })}
        {!hostApplications.loading && !(hostApplications.data || []).length && <p className="muted">Không có đơn đăng ký ở trạng thái này.</p>}
      </div>
    </section> : <>
    <div className="stats-grid"><div className="stat-card"><strong>{stays.data?.length || 0}</strong><span>Chỗ nghỉ</span></div><div className="stat-card"><strong>{orders.data?.length || 0}</strong><span>Đơn đặt</span></div><div className="stat-card"><strong>{users.data?.length || 0}</strong><span>Tài khoản</span></div><div className="stat-card"><strong>{categories.data?.length || 0}</strong><span>Danh mục</span></div></div>
    <section className="management-section"><h2>Chỗ nghỉ</h2><div className="admin-list">{(stays.data || []).map(stay => <div className="admin-row" key={stay._id}><span>{stay.name} · {stay.place} · {money(stay.price)}</span><button className="text-button danger-text" onClick={() => removeStay(stay._id)}>Xóa</button></div>)}</div></section>
    <section className="management-section"><h2>Danh mục</h2><form className="inline-form" onSubmit={addCategory}><input name="icon" placeholder="Biểu tượng" /><input name="name" required placeholder="Tên danh mục" /><button className="btn">Thêm</button></form>
      <div className="admin-list">{(categories.data || []).map(category => <div className="admin-row" key={category._id}><span>{category.icon} {category.name}</span><button className="text-button danger-text" onClick={() => removeCategory(category._id)}>Xóa</button></div>)}</div>
    </section>
    <section className="management-section">
      <h2>Cấu hình sàn động (SystemConfig)</h2>
      <p className="muted small">Đổi cấu hình chỉ áp dụng cho đơn đặt mới. Hoa hồng và phí của đơn cũ luôn giữ nguyên theo ảnh chụp bất biến.</p>
      {configForm ? <form className="form-card admin-config-form" onSubmit={saveConfig}>
        <div className="form-grid">
          <label>Phí dịch vụ / đêm (đ)<input type="number" min="0" max="500000" step="1" required value={configForm.serviceFeePerNight} onChange={e => setConfigForm(c => ({ ...c, serviceFeePerNight: e.target.value }))} /></label>
          <label>Hoa hồng sàn (%)<input type="number" min="0" max="50" step="0.01" required value={configForm.platformCommissionPercent} onChange={e => setConfigForm(c => ({ ...c, platformCommissionPercent: e.target.value }))} /></label>
          <label>Giờ nhận mặc định<input type="time" required value={configForm.defaultCheckinTime} onChange={e => setConfigForm(c => ({ ...c, defaultCheckinTime: e.target.value }))} /></label>
          <label>Giờ trả mặc định<input type="time" required value={configForm.defaultCheckoutTime} onChange={e => setConfigForm(c => ({ ...c, defaultCheckoutTime: e.target.value }))} /></label>
          <label>Đệm dọn phòng (phút)<input type="number" min="0" max="720" required value={configForm.cleaningBufferMinutes} onChange={e => setConfigForm(c => ({ ...c, cleaningBufferMinutes: e.target.value }))} /></label>
          <label>Giữ chỗ chuyển khoản (phút)<input type="number" min="5" max="1440" required value={configForm.pendingHoldMinutes} onChange={e => setConfigForm(c => ({ ...c, pendingHoldMinutes: e.target.value }))} /></label>
          <label>Chờ duyệt COD (giờ)<input type="number" min="1" max="168" required value={configForm.codHoldHours} onChange={e => setConfigForm(c => ({ ...c, codHoldHours: e.target.value }))} /></label>
        </div>
        <div style={{ marginTop: 12 }}>
          <button className="btn" type="submit" disabled={configSaving}>{configSaving ? 'Đang lưu…' : 'Lưu cấu hình sàn'}</button>
        </div>
      </form> : <p className="muted">Đang tải cấu hình sàn…</p>}
    </section>
    <section className="management-section">
      <h2>Quản lý Voucher ({adminVouchers.data?.length || 0})</h2>
      <form className="form-card admin-config-form" style={{ marginBottom: 14 }} onSubmit={saveVoucher}>
        <div className="form-grid">
          <label>Mã voucher (4–24 ký tự)<input required maxLength="24" disabled={editingVoucherHasRedemptions} title={editingVoucherHasRedemptions ? 'Không thể đổi mã của voucher đã có lịch sử sử dụng.' : ''} placeholder="VD: SUMMER15" value={voucherForm.code} onChange={e => setVoucherForm(v => ({ ...v, code: e.target.value.toUpperCase() }))} /></label>
          <label>Tiêu đề<input required maxLength="120" placeholder="Giảm 15% đặt phòng" value={voucherForm.title} onChange={e => setVoucherForm(v => ({ ...v, title: e.target.value }))} /></label>
          <label>Loại giảm<select value={voucherForm.discountType} onChange={e => setVoucherForm(v => ({ ...v, discountType: e.target.value }))}>
            <option value="percent">Theo phần trăm (tối đa 50%)</option>
            <option value="fixed">Số tiền cố định (đ)</option>
          </select></label>
          <label>Giá trị giảm<input type="number" min="1" max={voucherForm.discountType === 'percent' ? 50 : 100000000} required value={voucherForm.discountValue} onChange={e => setVoucherForm(v => ({ ...v, discountValue: e.target.value }))} /></label>
          <label>Giảm tối đa (đ, trống = không trần)<input type="number" min="1" value={voucherForm.maxDiscountAmount} onChange={e => setVoucherForm(v => ({ ...v, maxDiscountAmount: e.target.value }))} /></label>
          <label>Đơn tối thiểu (đ)<input type="number" min="0" value={voucherForm.minOrderValue} onChange={e => setVoucherForm(v => ({ ...v, minOrderValue: e.target.value }))} /></label>
          <label>Hiệu lực từ<input type="date" required value={voucherForm.validFrom} onChange={e => setVoucherForm(v => ({ ...v, validFrom: e.target.value }))} /></label>
          <label>Hiệu lực đến<input type="date" required value={voucherForm.validTo} onChange={e => setVoucherForm(v => ({ ...v, validTo: e.target.value }))} /></label>
          <label>Tổng lượt (trống = không giới hạn)<input type="number" min="1" value={voucherForm.usageLimitTotal} onChange={e => setVoucherForm(v => ({ ...v, usageLimitTotal: e.target.value }))} /></label>
          <label>Lượt / tài khoản<input type="number" min="1" max="100" required value={voucherForm.usageLimitPerUser} onChange={e => setVoucherForm(v => ({ ...v, usageLimitPerUser: e.target.value }))} /></label>
          <label className="booking-form-full">Mô tả<input maxLength="300" placeholder="Điều kiện áp dụng hiển thị cho khách" value={voucherForm.description} onChange={e => setVoucherForm(v => ({ ...v, description: e.target.value }))} /></label>
        </div>
        {(categories.data || []).length > 0 && <div className="voucher-type-checks">
          <span className="muted small">Áp dụng cho loại hình (bỏ trống = tất cả):</span>
          {(categories.data || []).map(cat => <label key={cat._id} className="booking-checkbox">
            <input type="checkbox" checked={voucherForm.applicableTypes.includes(cat.name)} onChange={() => toggleVoucherApplicableType(cat.name)} /> {cat.name}
          </label>)}
        </div>}
        <div className="owner-row-actions" style={{ marginTop: 12 }}>
          <button className="btn" type="submit" disabled={voucherSaving}>{voucherSaving ? 'Đang lưu…' : (editingVoucherId ? 'Cập nhật voucher' : 'Tạo voucher')}</button>
          {editingVoucherId && <button className="btn btn-outline" type="button" onClick={resetVoucherForm}>Hủy sửa</button>}
        </div>
      </form>
      <div className="admin-list">{(adminVouchers.data || []).map(voucher => <div className="admin-row" key={voucher._id}>
        <span>
          <strong>{voucher.code}</strong> · {formatVoucherDiscount(voucher)} · {voucher.title}
          <span className={voucher.isActive ? 'user-active-badge' : 'user-locked-badge'}>{voucher.isActive ? 'Hoạt động' : 'Tạm ngưng'}</span>
          <div><small className="muted">
            Đã dùng: {voucher.usedCount} · Đang giữ: {voucher.reservedCount} / {voucher.usageLimitTotal ?? '∞'} · Trần: {voucher.maxDiscountAmount ? money(voucher.maxDiscountAmount) : 'Không'} · Đơn tối thiểu: {money(voucher.minOrderValue)} · Hạn: {toDateInputValue(voucher.validFrom)} → {toDateInputValue(voucher.validTo)}
          </small></div>
        </span>
        <div className="owner-row-actions">
          <button type="button" className="text-button" onClick={() => startEditVoucher(voucher)}>Sửa</button>
          <button type="button" className="text-button" onClick={() => toggleVoucher(voucher)}>{voucher.isActive ? 'Tắt' : 'Bật'}</button>
          <button type="button" className="text-button danger-text" onClick={() => removeVoucher(voucher)}>Xóa</button>
        </div>
      </div>)}</div>
    </section>
    <section className="management-section">
      <h2>Quản lý tài khoản &amp; Cô lập sự cố ({users.data?.length || 0})</h2>
      <form className="inline-form" style={{ marginBottom: 12 }} onSubmit={createAccount}>
        <input name="name" minLength="2" maxLength="80" required placeholder="Họ tên" />
        <input name="email" type="email" required placeholder="Email" />
        <input name="phone" maxLength="20" placeholder="Số điện thoại" />
        <input name="password" type="password" minLength="8" maxLength="128" required placeholder="Mật khẩu tạm (≥8 ký tự)" />
        <select name="role" aria-label="Vai trò tài khoản" defaultValue="owner">
          <option value="owner">Chủ nhà</option>
          <option value="guest">Khách hàng</option>
        </select>
        <button className="btn" type="submit">Tạo tài khoản</button>
      </form>
      <div className="admin-list">{(users.data || []).map(account => <div className="admin-row" key={account._id}>
        <span>
          <strong>{account.name}</strong> · {account.email} ({account.role})
          <span className={account.isLocked ? 'user-locked-badge' : 'user-active-badge'}>{account.isLocked ? 'Đã khóa' : 'Hoạt động'}</span>
        </span>
        {String(account._id) !== String(user._id) ? (
          <div className="owner-row-actions">
            {account.role !== 'admin' && <button type="button" className="text-button" onClick={() => toggleRole(account)}>
              {account.role === 'owner' ? 'Hạ về Khách' : 'Cấp Chủ nhà'}
            </button>}
            <button type="button" className={`text-button ${account.isLocked ? '' : 'danger-text'}`} onClick={() => toggleLock(account)}>
              {account.isLocked ? 'Mở khóa' : 'Khóa tài khoản'}
            </button>
          </div>
        ) : <span className="muted small">Đang đăng nhập</span>}
      </div>)}</div>
    </section>
    <section className="management-section">
      <h2>Nhật ký bảo mật &amp; Hoạt động (Audit Log)</h2>
      <div className="audit-toolbar">
        <select aria-label="Lọc mức độ log" value={logSeverity} onChange={event => setLogSeverity(event.target.value)}>
          <option value="ALL">Tất cả mức độ</option>
          <option value="INFO">INFO</option>
          <option value="WARN">WARN</option>
          <option value="CRITICAL">CRITICAL</option>
        </select>
        <input aria-label="Tìm trong nhật ký" placeholder="Tìm theo sự kiện, email, IP, đường dẫn…" value={logQuery} onChange={event => setLogQuery(event.target.value)} />
        <button type="button" className="btn btn-outline" onClick={() => setAuditRefresh(value => value + 1)}>Làm mới</button>
        <button type="button" className="btn" onClick={exportLogs}>Xuất log (.jsonl)</button>
      </div>
      {auditLogs.error && <Notice error={auditLogs.error} />}
      <div className="audit-table-wrap"><table className="audit-table"><thead><tr>
        <th>Thời gian</th><th>Mức độ</th><th>Sự kiện</th><th>Tác nhân</th><th>IP</th><th>Chi tiết</th>
      </tr></thead><tbody>
        {(auditLogs.data || []).map(entry => <tr key={entry.id}>
          <td>{formattedDateTime(entry.timestamp)}</td>
          <td><span className={`sev-badge sev-${String(entry.severity || 'info').toLowerCase()}`}>{entry.severity}</span></td>
          <td><code>{entry.event}</code><div><small className="muted">{entry.category} · {entry.outcome}</small></div></td>
          <td>{entry.actor?.email || 'anonymous'}<div><small className="muted">{entry.actor?.role || 'anonymous'}</small></div></td>
          <td><code>{entry.ip}</code></td>
          <td><code>{entry.method ? `${entry.method} ${entry.path}` : ''}{entry.target ? ` · target=${JSON.stringify(entry.target)}` : ''}{entry.detail && Object.keys(entry.detail).length ? ` · ${JSON.stringify(entry.detail)}` : ''}</code></td>
        </tr>)}
        {!auditLogs.loading && !(auditLogs.data || []).length && <tr><td colSpan="6" className="owner-empty-cell">Chưa có bản ghi nhật ký phù hợp.</td></tr>}
      </tbody></table></div>
    </section>
    </>}
  </Page>;
}

function NotFound() {
  return <Page title="Không tìm thấy trang"><div className="empty-state">Đường dẫn này không tồn tại. <Link to="/">Về trang chủ</Link></div></Page>;
}

export default function App() {
  return <><Header /><Routes>
    <Route path="/" element={<Home />} />
    <Route path="/index.html" element={<Home />} />
    <Route path="/search" element={<SearchPage />} />
    <Route path="/search/search.html" element={<SearchPage />} />
    <Route path="/categories" element={<CategoriesPage />} />
    <Route path="/categories/categories.html" element={<CategoriesPage />} />
    <Route path="/stay" element={<SearchPage />} />
    <Route path="/stay/stay.html" element={<LegacyStayRedirect />} />
    <Route path="/stay/index.html" element={<LegacyStayRedirect />} />
    <Route path="/stay/booked-room.html" element={<Navigate to="/orders" replace />} />
    <Route path="/stay/:group/:page" element={<LegacyStayRedirect />} />
    <Route path="/stay/:id" element={<StayPage />} />
    <Route path="/cart" element={<CartPage />} />
    <Route path="/cart/cart.html" element={<CartPage />} />
    <Route path="/booking" element={<BookingPage />} />
    <Route path="/booking/booking.html" element={<BookingPage />} />
    <Route path="/account" element={<AccountPage />} />
    <Route path="/account/account.html" element={<AccountPage />} />
    <Route path="/orders" element={<OrdersPage />} />
    <Route path="/orders/orders.html" element={<OrdersPage />} />
    <Route path="/vouchers" element={<VouchersPage />} />
    <Route path="/owner" element={<OwnerPage />} />
    <Route path="/owner/owner.html" element={<OwnerPage />} />
    <Route path="/admin" element={<AdminPage />} />
    <Route path="/admin/admin.html" element={<AdminPage />} />
    <Route path="/stay/booked-room" element={<Navigate to="/orders" replace />} />
    <Route path="*" element={<NotFound />} />
  </Routes><Footer /></>;
}
