const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

const DATA_DIR = process.env.FILE_DB_DIR
  ? path.resolve(process.env.FILE_DB_DIR)
  : path.join(__dirname, '../data');

// Đảm bảo thư mục data/ tồn tại
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// Hàm đọc file an toàn
function readJSON(filename, defaultData = []) {
  const filePath = path.join(DATA_DIR, filename);
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, JSON.stringify(defaultData, null, 2), 'utf8');
    return defaultData;
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw);
  } catch (e) {
    return defaultData;
  }
}

// Hàm ghi file an toàn
function writeJSON(filename, data) {
  const filePath = path.join(DATA_DIR, filename);
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

// Khởi tạo dữ liệu mẫu nếu chưa có
function initDefaultData() {
  const usersPath = path.join(DATA_DIR, 'users.json');
  if (!fs.existsSync(usersPath)) {
    const salt = bcrypt.genSaltSync(10);
    const defaultUsers = [
      {
        _id: 'user_admin_01',
        name: 'Quản trị hệ thống',
        email: 'admin@ditron.vn',
        password: bcrypt.hashSync('adminpassword123', salt),
        phone: '0901234567',
        role: 'admin',
        createdAt: new Date().toISOString(),
      },
      {
        _id: 'user_host_01',
        name: 'Chủ nhà Hoàng Nam',
        email: 'host@ditron.vn',
        password: bcrypt.hashSync('hostpassword123', salt),
        phone: '0987654321',
        role: 'owner',
        createdAt: new Date().toISOString(),
      },
      {
        _id: 'user_guest_01',
        name: 'Nguyễn Minh Anh',
        email: 'guest@ditron.vn',
        password: bcrypt.hashSync('guestpassword123', salt),
        phone: '0912345678',
        role: 'guest',
        createdAt: new Date().toISOString(),
      },
    ];
    writeJSON('users.json', defaultUsers);
  }

  const staysPath = path.join(DATA_DIR, 'stays.json');
  if (!fs.existsSync(staysPath)) {
    const defaultStays = [
      {
        _id: 'stay_01',
        name: 'Nhà bên rừng thông',
        type: 'Homestay',
        place: 'Đà Lạt',
        detail: '4 khách · 2 phòng ngủ',
        amenities: ['kitchen', 'wifi', 'parking'],
        rating: 4.96,
        price: 1250000,
        image: 'https://images.unsplash.com/photo-1449158743715-0a90ebb6d2d8?auto=format&fit=crop&w=1000&q=85',
        path: '/stay/da-lat-nha-ben-rung/nha-ben-rung.html',
        badge: 'Được yêu thích',
        features: 'Wifi · Bếp · Ban công',
        ownerEmail: 'host@ditron.vn',
        status: 'active',
        createdAt: new Date().toISOString(),
      },
      {
        _id: 'stay_02',
        name: 'Villa nhỏ bên sông',
        type: 'Villa',
        place: 'Hội An',
        detail: '6 khách · 3 phòng ngủ',
        amenities: ['pool', 'kitchen', 'wifi', 'bbq'],
        rating: 4.91,
        price: 2100000,
        image: 'https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=1000&q=85',
        path: '/stay/hoi-an-villa-ben-song/villa-ben-song.html',
        badge: 'Siêu host',
        features: 'Hồ bơi · Sân vườn · Bếp',
        ownerEmail: 'host@ditron.vn',
        status: 'active',
        createdAt: new Date().toISOString(),
      },
      {
        _id: 'stay_03',
        name: 'Căn hộ hướng biển',
        type: 'Căn hộ',
        place: 'Đà Nẵng',
        detail: '2 khách · Studio',
        amenities: ['pool', 'kitchen', 'wifi'],
        rating: 4.88,
        price: 890000,
        image: 'https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=1000&q=85',
        path: '/stay/da-nang-can-ho-bien/can-ho-huong-bien.html',
        badge: 'Giá tốt',
        features: 'View biển · Hồ bơi · Bếp',
        ownerEmail: 'admin@ditron.vn',
        status: 'active',
        createdAt: new Date().toISOString(),
      },
      {
        _id: 'stay_04',
        name: 'Bungalow mây ngàn',
        type: 'Homestay',
        place: 'Sa Pa',
        detail: '3 khách · 1 phòng ngủ',
        amenities: ['wifi', 'bbq'],
        rating: 4.95,
        price: 1450000,
        image: 'https://images.unsplash.com/photo-1542314831-068cd1dbfeeb?auto=format&fit=crop&w=1000&q=85',
        path: '',
        badge: 'Mới',
        features: 'Săn mây · Lò sưởi · Ban công',
        ownerEmail: 'host@ditron.vn',
        status: 'active',
        createdAt: new Date().toISOString(),
      },
      {
        _id: 'stay_05',
        name: 'Nhà gỗ bên đồi',
        type: 'Homestay',
        place: 'Ninh Bình',
        detail: '4 khách · 2 phòng ngủ',
        amenities: ['wifi', 'kitchen', 'parking'],
        rating: 4.89,
        price: 950000,
        image: 'https://images.unsplash.com/photo-1510798831971-661eb04b3739?auto=format&fit=crop&w=1000&q=85',
        path: '',
        badge: 'Được yêu thích',
        features: 'Xe đạp free · Bếp · Sân vườn',
        ownerEmail: 'admin@ditron.vn',
        status: 'active',
        createdAt: new Date().toISOString(),
      },
      {
        _id: 'stay_06',
        name: 'Penthouse Bãi Sau',
        type: 'Căn hộ',
        place: 'Vũng Tàu',
        detail: '8 khách · 4 phòng ngủ',
        amenities: ['pool', 'kitchen', 'wifi', 'bbq'],
        rating: 4.93,
        price: 2800000,
        image: 'https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?auto=format&fit=crop&w=1000&q=85',
        path: '',
        badge: 'Siêu host',
        features: 'View biển 360 · Bồn tắm · BBQ',
        ownerEmail: 'host@ditron.vn',
        status: 'active',
        createdAt: new Date().toISOString(),
      },
    ];
    writeJSON('stays.json', defaultStays);
  }

  const categoriesPath = path.join(DATA_DIR, 'categories.json');
  if (!fs.existsSync(categoriesPath)) {
    const defaultCategories = [
      { _id: 'cat_01', name: 'Homestay', icon: '🌲', description: 'Trải nghiệm ấm cúng, gần gũi thiên nhiên' },
      { _id: 'cat_02', name: 'Villa', icon: '🏮', description: 'Không gian riêng tư có hồ bơi' },
      { _id: 'cat_03', name: 'Căn hộ', icon: '🌊', description: 'Tiện nghi hiện đại, view biển hoặc trung tâm' },
      { _id: 'cat_04', name: 'Nhà gỗ', icon: '⛰️', description: 'Nhà gỗ mộc mạc bên sườn đồi' },
      { _id: 'cat_05', name: 'Nghỉ dưỡng', icon: '☀️', description: 'Khu lưu trú thư giãn cao cấp' },
    ];
    writeJSON('categories.json', defaultCategories);
  }

  const ordersPath = path.join(DATA_DIR, 'orders.json');
  if (!fs.existsSync(ordersPath)) {
    writeJSON('orders.json', []);
  }

  const systemConfigsPath = path.join(DATA_DIR, 'systemConfigs.json');
  if (!fs.existsSync(systemConfigsPath)) {
    writeJSON('systemConfigs.json', [
      {
        _id: 'config_default',
        key: 'default',
        serviceFeePerNight: 50000,
        platformCommissionRate: 0.1,
        defaultCheckinTime: '14:00',
        defaultCheckoutTime: '11:00',
        cleaningBufferMinutes: 120,
        pendingHoldMinutes: 30,
        codHoldHours: 24,
        amenitiesCatalog: [
          { code: 'wifi', label: 'Wifi tốc độ cao', icon: '📶' },
          { code: 'kitchen', label: 'Bếp nấu ăn', icon: '🍳' },
          { code: 'pool', label: 'Hồ bơi', icon: '🏊' },
          { code: 'parking', label: 'Chỗ đậu xe', icon: '🅿️' },
          { code: 'bbq', label: 'Tiệc nướng BBQ', icon: '🔥' },
        ],
        updatedBy: 'system',
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      },
    ]);
  }

  const vouchersPath = path.join(DATA_DIR, 'vouchers.json');
  if (!fs.existsSync(vouchersPath)) {
    writeJSON('vouchers.json', [
      {
        _id: 'voucher_chill10',
        code: 'CHILL10',
        title: 'Giảm 10% giá phòng',
        description: 'Giảm tối đa 500.000đ trên tiền phòng, không áp dụng cho phí dịch vụ.',
        discountType: 'percent',
        discountValue: 10,
        maxDiscountAmount: 500000,
        minOrderValue: 0,
        applicableTypes: [],
        validFrom: '2026-01-01T00:00:00+07:00',
        validTo: '2027-12-31T23:59:59+07:00',
        usageLimitTotal: null,
        usageLimitPerUser: 1,
        isActive: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]);
  }

  const voucherRedemptionsPath = path.join(DATA_DIR, 'voucherRedemptions.json');
  if (!fs.existsSync(voucherRedemptionsPath)) {
    writeJSON('voucherRedemptions.json', []);
  }
}

// Khởi chạy dữ liệu mẫu
initDefaultData();

// Helper kiểm tra điều kiện truy vấn giống MongoDB
function matchesCriteria(item, criteria) {
  if (!criteria || Object.keys(criteria).length === 0) return true;

  for (const [key, val] of Object.entries(criteria)) {
    if (key === '$or' && Array.isArray(val)) {
      const orMatched = val.some((subCrit) => matchesCriteria(item, subCrit));
      if (!orMatched) return false;
      continue;
    }

    const itemVal = item[key];

    if (val && typeof val === 'object' && !Array.isArray(val)) {
      // Xử lý $regex an toàn (tránh crash nếu biểu thức không hợp lệ)
      if (val.$regex) {
        try {
          const regex = new RegExp(val.$regex, val.$options || 'i');
          if (!regex.test(String(itemVal || ''))) return false;
        } catch {
          return false;
        }
        continue;
      }
      // Xử lý $gte / $lte
      if (val.$gte !== undefined && Number(itemVal) < Number(val.$gte)) return false;
      if (val.$lte !== undefined && Number(itemVal) > Number(val.$lte)) return false;
      // Xử lý $all cho mảng
      if (val.$all && Array.isArray(val.$all)) {
        const arr = Array.isArray(itemVal) ? itemVal : [];
        if (!val.$all.every((v) => arr.includes(v))) return false;
        continue;
      }
    } else if (key === '_id') {
      if (String(itemVal) !== String(val)) return false;
    } else {
      // So sánh bằng thông thường
      if (itemVal !== val) return false;
    }
  }

  return true;
}

// Query thenable hỗ trợ .sort(), .select()
class FileQuery {
  constructor(dataPromise) {
    this.promise = Promise.resolve(dataPromise);
  }

  sort(sortCriteria) {
    this.promise = this.promise.then((items) => {
      if (!sortCriteria || !Array.isArray(items)) return items;
      return [...items].sort((a, b) => {
        for (const [field, dir] of Object.entries(sortCriteria)) {
          const valA = a[field] ?? '';
          const valB = b[field] ?? '';
          if (valA < valB) return dir > 0 ? -1 : 1;
          if (valA > valB) return dir > 0 ? 1 : -1;
        }
        return 0;
      });
    });
    return this;
  }

  select(fields) {
    this.promise = this.promise.then((items) => {
      if (!fields || !Array.isArray(items)) return items;
      const excludeFields = fields
        .split(' ')
        .filter((f) => f.startsWith('-'))
        .map((f) => f.slice(1));
      if (!excludeFields.length) return items;
      return items.map((item) => {
        const copy = { ...item };
        delete copy.matchPassword;
        delete copy.save;
        excludeFields.forEach((f) => delete copy[f]);
        return copy;
      });
    });
    return this;
  }

  then(onFulfilled, onRejected) {
    return this.promise.then(onFulfilled, onRejected);
  }

  catch(onRejected) {
    return this.promise.catch(onRejected);
  }
}

// Tạo Collection Engine cho từng bảng dữ liệu
function createCollection(filename, isUser = false, uniqueFields = [], conditionalUnique = []) {
  const getItems = () => readJSON(filename);
  const saveItems = (items) => writeJSON(filename, items);

  const assertUnique = (items, doc, excludeIndex = -1) => {
    const constraints = [
      ...uniqueFields.map((field) => ({ fields: [field] })),
      ...conditionalUnique.filter((constraint) => constraint.when(doc)),
    ];
    for (const constraint of constraints) {
      const conflict = items.some((item, idx) => {
        if (idx === excludeIndex || (constraint.when && !constraint.when(item))) return false;
        return constraint.fields.every((field) => (
          doc[field] !== undefined
          && doc[field] !== null
          && doc[field] !== ''
          && item[field] !== undefined
          && String(item[field]) === String(doc[field])
        ));
      });
      if (conflict) {
        const err = new Error(`Trùng giá trị khóa duy nhất "${constraint.fields.join(', ')}".`);
        err.code = 11000;
        throw err;
      }
    }
  };

  const wrapUser = (u) => {
    if (!u) return null;
    return {
      isLocked: false,
      tokenVersion: 0,
      ...u,
      matchPassword: async (pwd) => await bcrypt.compare(pwd, u.password),
      save: async function () {
        const all = getItems();
        const idx = all.findIndex((x) => x._id === this._id || x.email === this.email);
        const plain = { ...this };
        delete plain.matchPassword;
        delete plain.save;
        if (idx >= 0) all[idx] = plain;
        saveItems(all);
        return this;
      },
    };
  };

  return {
    find(criteria = {}) {
      const items = getItems().filter((item) => matchesCriteria(item, criteria));
      const processed = isUser ? items.map(wrapUser) : items;
      return new FileQuery(processed);
    },

    async findOne(criteria = {}) {
      const items = getItems();
      const found = items.find((item) => matchesCriteria(item, criteria));
      return isUser ? wrapUser(found) : found || null;
    },

    async findById(id) {
      const items = getItems();
      const found = items.find((item) => String(item._id) === String(id));
      return isUser ? wrapUser(found) : found || null;
    },

    async create(data) {
      const items = getItems();
      const _id = `${filename.replace('.json', '')}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      let finalData = { _id, ...data, createdAt: data.createdAt || new Date().toISOString() };

      if (isUser) {
        finalData.isLocked = Boolean(data.isLocked);
        finalData.tokenVersion = Number(data.tokenVersion || 0);
        if (data.password) {
          const salt = bcrypt.genSaltSync(10);
          finalData.password = bcrypt.hashSync(data.password, salt);
        }
      }

      assertUnique(items, finalData);
      items.unshift(finalData);
      saveItems(items);
      return isUser ? wrapUser(finalData) : finalData;
    },

    async findByIdAndUpdate(id, updates, options = {}) {
      const items = getItems();
      const index = items.findIndex((item) => String(item._id) === String(id));
      if (index < 0) return null;

      const nextDoc = { ...items[index], ...updates };
      assertUnique(items, nextDoc, index);
      items[index] = nextDoc;
      saveItems(items);
      return isUser ? wrapUser(items[index]) : items[index];
    },

    async findOneAndUpdate(criteria = {}, updates = {}, options = {}) {
      const items = getItems();
      const index = items.findIndex((item) => matchesCriteria(item, criteria));
      if (index < 0) return null;

      const nextDoc = { ...items[index], ...updates };
      assertUnique(items, nextDoc, index);
      items[index] = nextDoc;
      saveItems(items);
      return isUser ? wrapUser(items[index]) : items[index];
    },

    async findByIdAndDelete(id) {
      const items = getItems();
      const index = items.findIndex((item) => String(item._id) === String(id));
      if (index < 0) return null;

      const [removed] = items.splice(index, 1);
      saveItems(items);
      return removed;
    },

    async deleteMany(criteria = {}) {
      const items = getItems();
      const remaining = items.filter((item) => !matchesCriteria(item, criteria));
      saveItems(remaining);
      return { deletedCount: items.length - remaining.length };
    },
  };
}

module.exports = {
  users: createCollection('users.json', true, ['email']),
  stays: createCollection('stays.json', false),
  orders: createCollection('orders.json', false, ['orderCode']),
  categories: createCollection('categories.json', false, ['name']),
  reviews: createCollection('reviews.json', false, ['orderId']),
  systemConfigs: createCollection('systemConfigs.json', false, ['key']),
  vouchers: createCollection('vouchers.json', false, ['code']),
  voucherRedemptions: createCollection('voucherRedemptions.json', false, ['orderId']),
  hostApplications: createCollection('hostApplications.json', false, [], [
    { fields: ['userId'], when: (application) => application.status === 'pending' },
  ]),
};
