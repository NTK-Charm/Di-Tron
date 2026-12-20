const SystemConfig = require('../models/SystemConfig');
const { validTime } = require('./bookingUtils');

const DEFAULT_AMENITIES = [
  { code: 'wifi', label: 'Wifi tốc độ cao', icon: '📶' },
  { code: 'kitchen', label: 'Bếp nấu ăn', icon: '🍳' },
  { code: 'pool', label: 'Hồ bơi', icon: '🏊' },
  { code: 'parking', label: 'Chỗ đậu xe', icon: '🅿️' },
  { code: 'bbq', label: 'Tiệc nướng BBQ', icon: '🔥' },
];

const DEFAULT_SYSTEM_CONFIG = {
  key: 'default',
  serviceFeePerNight: 50000,
  platformCommissionRate: 0.1,
  defaultCheckinTime: '14:00',
  defaultCheckoutTime: '11:00',
  cleaningBufferMinutes: 120,
  pendingHoldMinutes: 30,
  codHoldHours: 24,
  amenitiesCatalog: DEFAULT_AMENITIES,
};

const ALLOWED_CONFIG_FIELDS = [
  'serviceFeePerNight',
  'platformCommissionRate',
  'defaultCheckinTime',
  'defaultCheckoutTime',
  'cleaningBufferMinutes',
  'pendingHoldMinutes',
  'codHoldHours',
  'amenitiesCatalog',
];

function normalizeConfigDoc(doc) {
  const plain = doc && typeof doc.toObject === 'function' ? doc.toObject() : (doc || {});
  const amenities = Array.isArray(plain.amenitiesCatalog) && plain.amenitiesCatalog.length
    ? plain.amenitiesCatalog.map((item) => ({
      code: String(item.code || '').trim().toLowerCase(),
      label: String(item.label || '').trim(),
      icon: String(item.icon || '✨').trim(),
    }))
    : DEFAULT_AMENITIES;

  return {
    _id: plain._id ? String(plain._id) : 'config_default',
    key: 'default',
    serviceFeePerNight: Number.isFinite(Number(plain.serviceFeePerNight))
      ? Number(plain.serviceFeePerNight)
      : DEFAULT_SYSTEM_CONFIG.serviceFeePerNight,
    platformCommissionRate: Number.isFinite(Number(plain.platformCommissionRate))
      ? Number(plain.platformCommissionRate)
      : DEFAULT_SYSTEM_CONFIG.platformCommissionRate,
    defaultCheckinTime: validTime(plain.defaultCheckinTime)
      ? plain.defaultCheckinTime
      : DEFAULT_SYSTEM_CONFIG.defaultCheckinTime,
    defaultCheckoutTime: validTime(plain.defaultCheckoutTime)
      ? plain.defaultCheckoutTime
      : DEFAULT_SYSTEM_CONFIG.defaultCheckoutTime,
    cleaningBufferMinutes: Number.isFinite(Number(plain.cleaningBufferMinutes))
      ? Number(plain.cleaningBufferMinutes)
      : DEFAULT_SYSTEM_CONFIG.cleaningBufferMinutes,
    pendingHoldMinutes: Number.isFinite(Number(plain.pendingHoldMinutes))
      ? Number(plain.pendingHoldMinutes)
      : DEFAULT_SYSTEM_CONFIG.pendingHoldMinutes,
    codHoldHours: Number.isFinite(Number(plain.codHoldHours))
      ? Number(plain.codHoldHours)
      : DEFAULT_SYSTEM_CONFIG.codHoldHours,
    amenitiesCatalog: amenities,
    updatedBy: plain.updatedBy || 'system',
    updatedAt: plain.updatedAt || null,
  };
}

function toPublicConfig(cfg) {
  const normalized = normalizeConfigDoc(cfg);
  return {
    serviceFeePerNight: normalized.serviceFeePerNight,
    platformCommissionRate: normalized.platformCommissionRate,
    defaultCheckinTime: normalized.defaultCheckinTime,
    defaultCheckoutTime: normalized.defaultCheckoutTime,
    cleaningBufferMinutes: normalized.cleaningBufferMinutes,
    pendingHoldMinutes: normalized.pendingHoldMinutes,
    codHoldHours: normalized.codHoldHours,
    amenitiesCatalog: normalized.amenitiesCatalog,
    updatedAt: normalized.updatedAt,
  };
}

async function ensureConfigDocument() {
  let doc = await SystemConfig.findOne({ key: 'default' });
  if (!doc) {
    try {
      doc = await SystemConfig.create({
        ...DEFAULT_SYSTEM_CONFIG,
        updatedBy: 'system',
        updatedAt: new Date(),
      });
    } catch (err) {
      if (err?.code === 11000) {
        doc = await SystemConfig.findOne({ key: 'default' });
      } else {
        throw err;
      }
    }
  }
  return doc;
}

async function getSystemConfig() {
  const doc = await ensureConfigDocument();
  return normalizeConfigDoc(doc);
}

function validateConfigUpdates(body = {}) {
  const updates = {};
  const errors = [];

  if (body.serviceFeePerNight !== undefined) {
    const val = Number(body.serviceFeePerNight);
    if (!Number.isInteger(val) || val < 0 || val > 500000) {
      errors.push('Phí dịch vụ mỗi đêm phải là số nguyên từ 0 đến 500.000đ.');
    } else {
      updates.serviceFeePerNight = val;
    }
  }

  if (body.platformCommissionRate !== undefined) {
    const val = Number(body.platformCommissionRate);
    if (!Number.isFinite(val) || val < 0 || val > 0.5) {
      errors.push('Tỷ lệ hoa hồng sàn phải nằm trong khoảng 0 đến 0.5 (0%–50%).');
    } else {
      updates.platformCommissionRate = Math.round(val * 10000) / 10000;
    }
  }

  if (body.defaultCheckinTime !== undefined) {
    if (!validTime(body.defaultCheckinTime)) {
      errors.push('Giờ nhận phòng mặc định không hợp lệ (định dạng HH:MM).');
    } else {
      updates.defaultCheckinTime = body.defaultCheckinTime;
    }
  }

  if (body.defaultCheckoutTime !== undefined) {
    if (!validTime(body.defaultCheckoutTime)) {
      errors.push('Giờ trả phòng mặc định không hợp lệ (định dạng HH:MM).');
    } else {
      updates.defaultCheckoutTime = body.defaultCheckoutTime;
    }
  }

  if (body.cleaningBufferMinutes !== undefined) {
    const val = Number(body.cleaningBufferMinutes);
    if (!Number.isInteger(val) || val < 0 || val > 720) {
      errors.push('Khoảng đệm dọn phòng phải là số nguyên từ 0 đến 720 phút.');
    } else {
      updates.cleaningBufferMinutes = val;
    }
  }

  if (body.pendingHoldMinutes !== undefined) {
    const val = Number(body.pendingHoldMinutes);
    if (!Number.isInteger(val) || val < 5 || val > 1440) {
      errors.push('Thời gian giữ chỗ chuyển khoản phải là số nguyên từ 5 đến 1440 phút.');
    } else {
      updates.pendingHoldMinutes = val;
    }
  }

  if (body.codHoldHours !== undefined) {
    const val = Number(body.codHoldHours);
    if (!Number.isInteger(val) || val < 1 || val > 168) {
      errors.push('Thời gian chờ duyệt COD phải là số nguyên từ 1 đến 168 giờ.');
    } else {
      updates.codHoldHours = val;
    }
  }

  if (body.amenitiesCatalog !== undefined) {
    if (!Array.isArray(body.amenitiesCatalog) || body.amenitiesCatalog.length < 1 || body.amenitiesCatalog.length > 30) {
      errors.push('Danh sách tiện nghi phải có từ 1 đến 30 mục.');
    } else {
      const cleaned = [];
      const seenCodes = new Set();
      for (const item of body.amenitiesCatalog) {
        const code = String(item?.code || '').trim().toLowerCase();
        const label = String(item?.label || '').trim();
        const icon = String(item?.icon || '✨').trim().slice(0, 12);
        if (!/^[a-z0-9_-]{2,32}$/.test(code) || !label || label.length > 60 || seenCodes.has(code)) {
          errors.push('Mỗi tiện nghi cần có mã hợp lệ duy nhất (a-z, 0-9, _/-) và nhãn 1–60 ký tự.');
          break;
        }
        seenCodes.add(code);
        cleaned.push({ code, label, icon });
      }
      if (!errors.length) {
        updates.amenitiesCatalog = cleaned;
      }
    }
  }

  return { updates, errors };
}

async function updateSystemConfig(updates, updatedBy = 'admin') {
  const existingDoc = await ensureConfigDocument();
  const before = normalizeConfigDoc(existingDoc);
  const safeUpdates = {};
  for (const field of ALLOWED_CONFIG_FIELDS) {
    if (updates[field] !== undefined) safeUpdates[field] = updates[field];
  }
  safeUpdates.updatedBy = updatedBy;
  safeUpdates.updatedAt = new Date();

  const updatedDoc = await SystemConfig.findByIdAndUpdate(existingDoc._id, safeUpdates, { new: true });
  return {
    before: toPublicConfig(before),
    after: toPublicConfig(updatedDoc),
    updatedFields: Object.keys(safeUpdates).filter((f) => !['updatedBy', 'updatedAt'].includes(f)),
  };
}

module.exports = {
  DEFAULT_SYSTEM_CONFIG,
  DEFAULT_AMENITIES,
  getSystemConfig,
  toPublicConfig,
  validateConfigUpdates,
  updateSystemConfig,
};
