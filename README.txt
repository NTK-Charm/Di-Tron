Đi Trốn — WEBSITE ĐẶT PHÒNG HOMESTAY & LƯU TRÚ (MARKETPLACE)

Xem bản hướng dẫn đầy đủ, dễ đọc hơn tại: README.md
Xem hướng dẫn bật MongoDB Atlas tại: README_MONGODB.md
Xem bảng phân công nhóm tại: PHAN_CONG.md
Xem đặc tả chuẩn & tiến độ công việc tại: specs/001-standard-business-flows/

TECH STACK
- Frontend: React 18, Vite 6, React Router DOM v7
- Backend: Node.js, Express 4 REST API, Nodemailer
- Bảo mật & Log: JWT (kèm tokenVersion), bcryptjs, helmet, cors whitelist,
  express-rate-limit (3 mức), Audit Log 2 lớp JSONL (logs/security-audit.log)
- Database: Dual-DB Adapter — JSON file database mặc định (data/*.json);
  MongoDB Atlas/Mongoose tùy chọn qua biến MONGODB_URI

CHẠY LOCAL
1. Cài Node.js LTS (khuyến nghị Node 18+).
2. Cài dependencies:
   npm install
3. Chạy cả API và React frontend:
   npm run dev
4. Mở http://localhost:5173 (Vite tự proxy /api tới Express cổng 3000).

Tài khoản mẫu (chế độ File JSON):
- Quản trị viên: admin@ditron.vn / adminpassword123
- Chủ nhà:       host@ditron.vn / hostpassword123
- Khách hàng:    guest@ditron.vn / guestpassword123

BUILD, CHẠY PRODUCTION & KIỂM THỬ
- Build & chạy cùng 1 cổng (http://localhost:3000):
   npm run build
   npm start
- Chạy bộ kiểm thử bảo mật & nghiệp vụ tự động (21/21 PASS, dữ liệu tạm cô lập):
   npm run test:security

NGHIỆP VỤ CHÍNH ĐÃ TRIỂN KHAI
- Cấu hình sàn động (SystemConfig: /api/config, /api/admin/config)
- Voucher động (Voucher + VoucherRedemption: /api/vouchers, /api/vouchers/validate,
  /api/admin/vouchers, chặn mã > 50%, khóa withVoucherLock, giữ/hoàn lượt)
- Đặt phòng an toàn: lọc lịch trống & sức chứa ngay ở GET /api/stays,
  khóa withStayLock -> withVoucherLock, ảnh chụp hoa hồng bất biến trên
  netRoomRevenue (không tính hoa hồng lên phí dịch vụ)
- Hold TTL 2 mức: Chuyển khoản 30 phút, COD min(24 giờ, giờ nhận phòng);
  tự hết hạn (expired), nhả phòng và hoàn lượt voucher
- Hoàn tiền refund_pending -> refunded, đánh giá đồng bộ điểm sao,
  cấm xóa cứng Order / Stay còn đơn active / Category đang dùng / Voucher đã dùng

LƯU Ý
- Chế độ JSON và khóa trong bộ nhớ chỉ phù hợp demo một máy chủ.
- Thanh toán VietQR là mô phỏng đối soát thủ công; không nhập thẻ thật.
- Cấu hình JWT_SECRET ngẫu nhiên >= 16 ký tự và MAIL_USER/MAIL_PASS trong .env khi triển khai.
