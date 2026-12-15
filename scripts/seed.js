require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/User');
const Stay = require('../models/Stay');
const Category = require('../models/Category');

const seedData = async () => {
  const uri = process.env.MONGODB_URI;

  if (!uri || uri.includes('<username>') || uri.includes('<password>')) {
    console.error('❌ Vui lòng cập nhật MONGODB_URI thật trong file .env trước khi chạy seed data.');
    process.exit(1);
  }

  try {
    await mongoose.connect(uri);
    console.log('✅ Đã kết nối MongoDB Atlas thành công!');

    // Xóa dữ liệu cũ
    console.log('🧹 Đang làm sạch dữ liệu cũ...');
    await User.deleteMany({});
    await Stay.deleteMany({});
    await Category.deleteMany({});

    // Tạo Users mẫu
    console.log('👤 Đang tạo tài khoản mẫu...');
    await User.create([
      {
        name: 'Quản trị hệ thống',
        email: 'admin@ditron.vn',
        password: 'adminpassword123',
        phone: '0901234567',
        role: 'admin',
      },
      {
        name: 'Chủ nhà Hoàng Nam',
        email: 'host@ditron.vn',
        password: 'hostpassword123',
        phone: '0987654321',
        role: 'owner',
      },
      {
        name: 'Nguyễn Minh Anh',
        email: 'guest@ditron.vn',
        password: 'guestpassword123',
        phone: '0912345678',
        role: 'guest',
      },
    ]);

    // Tạo Danh mục mẫu
    console.log('📂 Đang tạo danh mục mẫu...');
    await Category.create([
      { name: 'Homestay', icon: '🌲', description: 'Trải nghiệm ấm cúng, gần gũi thiên nhiên' },
      { name: 'Villa', icon: '🏮', description: 'Không gian riêng tư, có hồ bơi cho gia đình' },
      { name: 'Căn hộ', icon: '🌊', description: 'Tiện nghi hiện đại, view biển hoặc trung tâm' },
      { name: 'Nhà gỗ', icon: '⛰️', description: 'Nhà gỗ mộc mạc bên sườn đồi, săn mây' },
      { name: 'Nghỉ dưỡng', icon: '☀️', description: 'Khu lưu trú thư giãn cao cấp' },
    ]);

    // Tạo Danh sách chỗ nghỉ mẫu
    console.log('🏡 Đang tạo dữ liệu chỗ nghỉ mẫu...');
    await Stay.create([
      {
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
      },
      {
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
      },
      {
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
      },
      {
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
      },
      {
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
      },
      {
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
      },
    ]);

    console.log('\n🎉 Đã nạp thành công dữ liệu mẫu vào MongoDB Atlas:');
    console.log('- 3 tài khoản (admin@ditron.vn, host@ditron.vn, guest@ditron.vn)');
    console.log('- 5 danh mục chỗ ở');
    console.log('- 6 homestay/villa/căn hộ\n');

    process.exit(0);
  } catch (error) {
    console.error('❌ Lỗi khi seed dữ liệu:', error);
    process.exit(1);
  }
};

seedData();
