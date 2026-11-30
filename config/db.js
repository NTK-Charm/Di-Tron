const mongoose = require('mongoose');

let isConnected = false;

const connectDB = async () => {
  const uri = process.env.MONGODB_URI;

  if (!uri || uri.includes('<username>') || uri.includes('<password>')) {
    console.warn('\n================================================================');
    console.warn('⚠️  CẢNH BÁO MONGODB ATLAS:');
    console.warn('Bạn chưa cấu hình chuỗi kết nối MongoDB Atlas trong file .env!');
    console.warn('Vui lòng mở file .env và thay thế MONGODB_URI bằng chuỗi kết nối thật của bạn:');
    console.warn('Ví dụ: mongodb+srv://admin:matkhau@cluster0.abc.mongodb.net/odau_homestay?retryWrites=true&w=majority');
    console.warn('================================================================\n');
    return false;
  }

  try {
    const conn = await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 5000, // Timeout sau 5s nếu không kết nối được
    });
    isConnected = true;
    console.log(`\n✅ Kết nối MongoDB Atlas thành công: ${conn.connection.host}`);
    console.log(`Database name: ${conn.connection.name}\n`);
    return true;
  } catch (error) {
    console.error('\n❌ Kết nối MongoDB Atlas thất bại:');
    console.error(error.message);
    console.warn('Kiểm tra lại tài khoản, mật khẩu (Network Access / IP whitelist trong MongoDB Atlas: cho phép 0.0.0.0/0).\n');
    return false;
  }
};

const getDBStatus = () => isConnected;

module.exports = { connectDB, getDBStatus };
