const DEFAULT_CLEANING_BUFFER_MINUTES = 120;
const INACTIVE_ORDER_STATUSES = ['cancelled', 'Đã hủy', 'expired'];

const todayVietnamKey = (now = new Date()) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
}).format(now);

function nowVietnamMinutes(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const get = (type) => Number(parts.find((p) => p.type === type)?.value || 0);
  const hour = get('hour') === 24 ? 0 : get('hour');
  return Date.UTC(get('year'), get('month') - 1, get('day'), hour, get('minute')) / 60000;
}

const bookingMinutes = (date, time) => {
  const [year, month, day] = String(date || '').split('-').map(Number);
  const [hours, minutes] = String(time || '').split(':').map(Number);
  if (![year, month, day, hours, minutes].every(Number.isFinite)) return NaN;
  return Date.UTC(year, month - 1, day, hours, minutes) / 60000;
};

const validDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

const validTime = (value) => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

const stayNights = (checkin, checkout) => {
  const days = (Date.parse(`${checkout}T00:00:00Z`) - Date.parse(`${checkin}T00:00:00Z`)) / 86400000;
  return Number.isInteger(days) && days > 0 ? days : 0;
};

const dateRangeKeys = (checkin, nights) => {
  const keys = [];
  for (let offset = 0; offset < nights; offset += 1) {
    const d = new Date(`${checkin}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + offset);
    keys.push(d.toISOString().slice(0, 10));
  }
  return keys;
};

function resolveMaxGuests(stay) {
  const explicit = Number(stay?.maxGuests);
  if (Number.isFinite(explicit) && explicit > 0) return Math.min(20, Math.floor(explicit));
  const match = String(stay?.detail || '').match(/(\d+)\s*khách/i);
  if (match) {
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed) && parsed > 0) return Math.min(20, Math.floor(parsed));
  }
  return 6;
}

function parseGuestCount(raw) {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && raw > 0 ? raw : 0;
  }
  if (typeof raw !== 'string') return 0;
  const text = raw.trim();
  if (!text) return 0;
  if (/người\s*lớn|trẻ\s*em/i.test(text)) {
    const nums = text.match(/\d+/g);
    return nums ? nums.reduce((sum, n) => sum + Number(n), 0) : 0;
  }
  const match = text.match(/(\d+)/);
  return match ? Number(match[1]) : 0;
}

function orderBelongsToStay(order, stay) {
  const stayId = String(stay?._id || '');
  const orderStayId = String(order?.stayId || order?.staySnapshot?.stayId || '');
  if (stayId && orderStayId) return stayId === orderStayId;
  if ((order?.stayName || order?.stay) !== stay?.name) return false;
  const stayOwner = String(stay?.ownerEmail || '').trim().toLowerCase();
  const orderOwner = String(order?.ownerEmail || '').trim().toLowerCase();
  return !stayOwner || !orderOwner || stayOwner === orderOwner;
}

function findBlockedDateConflict(stay, checkin, nights) {
  const blockedSet = new Set(Array.isArray(stay?.blockedDates) ? stay.blockedDates : []);
  return dateRangeKeys(checkin, nights).find((dateKey) => blockedSet.has(dateKey)) || null;
}

function hasCleaningBufferConflict({
  stay,
  orders,
  checkin,
  checkout,
  checkinTime,
  checkoutTime,
  cleaningBufferMinutes = DEFAULT_CLEANING_BUFFER_MINUTES,
  defaultCheckinTime = '14:00',
  defaultCheckoutTime = '11:00',
}) {
  const bufferMinutes = Number.isFinite(Number(cleaningBufferMinutes))
    ? Math.max(0, Number(cleaningBufferMinutes))
    : DEFAULT_CLEANING_BUFFER_MINUTES;
  const requestedStart = bookingMinutes(checkin, checkinTime || defaultCheckinTime);
  const requestedEnd = bookingMinutes(checkout, checkoutTime || defaultCheckoutTime);
  if (!Number.isFinite(requestedStart) || !Number.isFinite(requestedEnd)) return true;

  return !orders
    .filter((existing) => orderBelongsToStay(existing, stay)
      && !INACTIVE_ORDER_STATUSES.includes(existing.status))
    .every((existing) => {
      const existingCheckin = existing.checkin || existing.arrival;
      const existingCheckout = existing.checkout || existing.departure;
      if (!existingCheckin || !existingCheckout) return true;
      const existingStart = bookingMinutes(existingCheckin, existing.checkinTime || defaultCheckinTime);
      const existingEnd = bookingMinutes(existingCheckout, existing.checkoutTime || defaultCheckoutTime);
      if (!Number.isFinite(existingStart) || !Number.isFinite(existingEnd)) return true;
      return requestedStart >= existingEnd + bufferMinutes
        || requestedEnd + bufferMinutes <= existingStart;
    });
}

module.exports = {
  CLEANING_BUFFER_MINUTES: DEFAULT_CLEANING_BUFFER_MINUTES,
  INACTIVE_ORDER_STATUSES,
  todayVietnamKey,
  nowVietnamMinutes,
  bookingMinutes,
  validDate,
  validTime,
  stayNights,
  dateRangeKeys,
  resolveMaxGuests,
  parseGuestCount,
  orderBelongsToStay,
  findBlockedDateConflict,
  hasCleaningBufferConflict,
};
