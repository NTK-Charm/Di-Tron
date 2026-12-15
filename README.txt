Đi Trốn — MERN HOMESTAY MARKETPLACE

TECH STACK
- Frontend: React, Vite, React Router
- Backend: Node.js, Express REST API
- Database: JSON file database mặc định; MongoDB/Mongoose tùy chọn

CHẠY LOCAL
1. Cài Node.js LTS.
2. Tại thư mục dự án, cài dependencies:
   npm install
3. Khởi chạy API và React frontend:
   npm run dev
4. Mở địa chỉ Vite hiển thị trong terminal (mặc định http://localhost:5173).

Vite tự proxy các request /api tới Express tại http://localhost:3000.
Dữ liệu demo được lưu trong data/*.json. Tài khoản mẫu:
- Quản trị viên: admin@ditron.vn / adminpassword123
- Chủ nhà: host@ditron.vn / hostpassword123
- Khách hàng: guest@ditron.vn / guestpassword123

BUILD & CHẠY PRODUCTION
   npm run build
   npm start

Express phục vụ bản React đã build trong dist/ và REST API tại /api.
Các màn hình chính: trang chủ, tìm kiếm, danh mục, chi tiết chỗ nghỉ,
giỏ hàng, đặt phòng, tài khoản, đơn đặt phòng, cổng chủ nhà và quản trị.

MONGODB SAU NÀY
Để chuyển sang MongoDB, tạo file .env ở thư mục gốc rồi đặt:
   MONGODB_URI=<MongoDB connection string>

Khi URI hợp lệ và MongoDB kết nối thành công, backend dùng MongoDB qua
Mongoose. Nếu không cấu hình URI, ứng dụng tiếp tục dùng JSON database.
Hai chế độ lưu trữ không tự đồng bộ dữ liệu với nhau.

LƯU Ý
- Chế độ JSON chỉ dành cho phát triển/demo trên một máy; không phù hợp
  triển khai nhiều instance hay lưu dữ liệu production.
- Thanh toán chỉ là mô phỏng; không nhập dữ liệu thẻ thật.
- Các API hiện là demo, chưa triển khai đầy đủ xác thực/phân quyền máy chủ,
  chống đặt trùng nguyên tử hay bảo vệ dữ liệu production.
