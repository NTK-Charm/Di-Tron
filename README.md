# Đi Trốn — Website Đặt Phòng Homestay & Lưu Trú (Marketplace)

Website thương mại điện tử kết nối 4 nhóm tác nhân: **Khách vãng lai**, **Khách hàng (`guest`)**, **Chủ chỗ nghỉ (`owner`)** và **Quản trị viên (`admin`, tách quyền SoD)**. Hỗ trợ lưu trữ kép tự động chuyển đổi giữa **MongoDB Atlas (Mongoose)** và **File Database JSON (`data/*.json`)**.

---

## 1. Công nghệ sử dụng

- **Frontend:** React 18, Vite 6, React Router DOM v7, CSS thuần (`client/src/styles.css`, `account.css`, `reviews.css`).
- **Backend:** Node.js, Express 4, Morgan, Nodemailer (`services/mailService.js`).
- **Bảo mật & Kiểm toán:** `bcryptjs`, `jsonwebtoken` (kèm `tokenVersion` thu hồi phiên), `helmet`, `cors` whitelist, `express-rate-limit` (3 mức), lọc đầu vào (`middleware/security.js` chỉ áp trên `/api`), Audit Log 2 lớp JSONL (`services/auditLogger.js`).
- **Database (Dual-DB Adapter):** 8 model đã chạy (`User`, `Stay`, `Category`, `Order`, `Review`, `SystemConfig`, `Voucher`, `VoucherRedemption`); model thứ 9 (`HostApplication`) đang ở nhánh phân công của nhóm.

---

## 2. Chạy ứng dụng

### Yêu cầu
- Node.js LTS (khuyến nghị Node 18+).

### Chạy phát triển (local)
```powershell
npm install
npm run dev
```
- Giao diện Vite: `http://localhost:5173` (tự proxy `/api` sang Express cổng `3000`).
- API Express: `http://localhost:3000/api/status`.

### Build và chạy bản đóng gói (production)
```powershell
npm run build
npm start
```
Express phục vụ cả bản React build trong `dist/` lẫn REST API tại `/api` trên cùng một cổng `http://localhost:3000` (hoặc `PORT` trong `.env`).

### Tài khoản demo (chế độ File JSON)
| Vai trò | Email | Mật khẩu |
|---|---|---|
| Quản trị viên | `admin@ditron.vn` | `adminpassword123` |
| Chủ nhà | `host@ditron.vn` | `hostpassword123` |
| Khách hàng | `guest@ditron.vn` | `guestpassword123` |

*(Cấu hình mẫu nằm trong `.env.example`: `PORT`, `NODE_ENV`, `MONGODB_URI`, `JWT_SECRET`, `ALLOWED_ORIGINS`, `MAIL_USER`, `MAIL_PASS`, `MAIL_FROM_NAME`, `VITE_BANK_*`. Xem hướng dẫn MongoDB tại [`README_MONGODB.md`](./README_MONGODB.md).)*

---

## 3. Tính năng & Nghiệp vụ đã hoàn thiện

- **Tìm kiếm & lịch trống đồng bộ:** `GET /api/stays` lọc theo điểm đến, loại hình, giá, tiện nghi, số khách và khoảng ngày/giờ trống. `GET /api/stays/:id/availability` chỉ trả `blockedDates` và `bookedSlots` (không lộ PII). Kiểm tra khoảng đệm dọn phòng theo cấu hình sàn (mặc định 120 phút).
- **Cấu hình sàn động (`SystemConfig`):** `/api/config` (công khai) và `PUT /api/admin/config` (chỉ `admin`) quản lý phí dịch vụ/đêm, % hoa hồng sàn, giờ nhận/trả mặc định, khoảng đệm dọn phòng, thời gian giữ chỗ chuyển khoản (`pendingHoldMinutes = 30`), thời gian chờ duyệt COD (`codHoldHours = 24`) và danh sách tiện nghi `amenitiesCatalog` (qua API). Giao diện **Cấu hình sàn động** trên `/admin` cho phép chỉnh các tham số vận hành số/giờ.
- **Voucher động (`Voucher` + `VoucherRedemption`):** `/api/vouchers`, `POST /api/vouchers/validate` (tính lại phía server) và CRUD `/api/admin/vouchers` (chặn giảm `> 50%`, cấm xóa cứng mã đã có lượt dùng). Khóa `withVoucherLock` chống race condition vượt quota cuối cùng; giữ/dùng/hoàn lượt (`reserved → used | released`). File DB seed sẵn mã `CHILL10` (10%, trần 500.000đ, hạn `2026-01-01 → 2027-12-31` `+07:00`).
- **Đặt phòng, Hold TTL & Hoàn tiền:**
  - Bắt buộc đăng nhập; chặn `admin` đặt phòng (`403`, SoD); chặn chủ nhà tự đặt phòng mình; kiểm tra `maxGuests` & số phòng.
  - Thứ tự khóa cố định `withStayLock → withVoucherLock` chống đặt trùng & deadlock; toàn bộ tiền tính phía máy chủ.
  - **Ảnh chụp hoa hồng bất biến:** tính trên tiền phòng sau giảm giá (`netRoomRevenue = max(0, roomSubtotal - discountAmount)`), không đánh hoa hồng chồng lên phí dịch vụ; lưu `roomSubtotal`, `serviceFee`, `commissionRate`, `commissionAmount`, `hostNetAmount` ngay trên `Order`.
  - **Hold TTL 2 mức:** không vượt quá thời điểm nhận phòng (`checkinUtcMs`). Đơn chuyển khoản `pending` hết hạn sau tối đa 30 phút (`pendingHoldMinutes`), đơn COD `pending` hết hạn sau tối đa 24 giờ (`codHoldHours`). Hàm `expireStalePendingOrders()` tự chạy lazy khi đọc lịch/đơn/voucher và định kỳ mỗi 60 giây với khóa nguyên tử: chuyển `expired`, `paymentStatus: 'not_required'`, mở lại lịch phòng và hoàn lượt voucher (`reserved → released`).
  - Khách chỉ tự hủy trước giờ nhận phòng; đơn `paid` khi hủy chuyển `refund_pending` → chủ nhà/admin xác nhận `refunded` (`PUT /api/orders/:id/refund`, hỗ trợ cả đơn `expired` ở trạng thái `refund_pending`). Cấm xóa cứng đơn hàng (`admin` nhận `405`, vai trò khác nhận `403`), phòng còn đơn hoạt động (`409`), danh mục đang dùng (`409`).
- **Đánh giá hậu lưu trú & Tài khoản:** Chỉ khách có đơn `completed` được đánh giá (1 đánh giá/đơn, tự đồng bộ `Stay.rating` & `Stay.reviewCount`); trang tài khoản cá nhân, ảnh đại diện, đăng xuất mọi thiết bị (`logout-all`), admin tạo tài khoản `guest`/`owner`, cấp/hạ quyền và khóa tài khoản thu hồi JWT tức thì.
- **Email tự động & Audit Log 2 lớp:** Nodemailer gửi mail trạng thái đơn (chống Header Injection). `logs/security-audit.log` ghi JSONL append-only, tự che `[REDACTED]` mật khẩu/token/ảnh Base64, lọc và xuất `.jsonl` ngay trên `/admin`.

---

## 4. Kiểm thử tự động

```powershell
npm run build
npm run test:security
```
Bộ kiểm thử `scripts/security-test.js` chạy trên thư mục dữ liệu tạm cô lập (`os.tmpdir()`), không làm bẩn `data/*.json`. Hiện đạt **21/21 PASS**, bao phủ HTTP security headers, RBAC/SoD, IDOR, XSS/NoSQL/Mass Assignment, tính giá server, race condition đặt trùng phòng & voucher `[201, 409]`, bất biến hoa hồng khi đổi `SystemConfig`, Hold TTL 2 mức, khóa tài khoản/thu hồi phiên, rate limit `429`, cách ly `/bb-mcp` khỏi `sanitizeInput` và xác minh Audit Log không rò rỉ bí mật.

---

## 5. Cấu trúc dự án & Tài liệu nhóm

```text
client/            Frontend React + Vite (App.jsx, api.js, styles.css, reviews/, public/images/)
models/            8 Dual-DB models (User, Stay, Category, Order, Review, SystemConfig, Voucher, VoucherRedemption)
routes/            auth, stay, category, order, review, config, voucher
services/          fileDB, bookingUtils, configService, voucherService, orderExpiry, mailService, auditLogger
middleware/        auth.js (JWT + RBAC + tokenVersion), security.js (sanitize, rate limit, activity log)
scripts/           security-test.js (21 kịch bản tự động), seed.js
specs/             Đặc tả chuẩn 9 thực thể, 7 luồng nghiệp vụ (spec.md) & checklist (tasks.md)
PHAN_CONG.md       Bảng phân công 4 thành viên & thứ tự merge nhánh
```

Các đầu việc còn lại theo [`specs/001-standard-business-flows/tasks.md`](./specs/001-standard-business-flows/tasks.md):
- **Khương (`T004`, `T014b`):** Dropdown `Loại hình` động trên `SearchPage`/`CategoriesPage`; `OwnerPage` hiển thị trực tiếp `order.commissionAmount` & `order.hostNetAmount`.
- **Lê Minh Khang (`T015a`, `T015b`):** Đếm ngược hạn giữ chỗ trên `OrdersPage` / dialog VietQR; mẫu email `expired` và `refunded`.
- **Lưu Thi Trung (`T016`–`T018`):** Duyệt Chủ nhà (`HostApplication`), đổi mật khẩu, đồng ý & ẩn danh dữ liệu cá nhân theo Luật 91/2025/QH15.

---

## 6. Giới hạn bản đồ án v1

- Chế độ File JSON và khóa bộ nhớ trong tiến trình (`withStayLock`, `withVoucherLock`) phù hợp chạy demo trên một máy chủ; khi chạy nhiều instance cần MongoDB Transaction hoặc Redis Lock.
- Thanh toán VietQR là mô phỏng đối soát thủ công (chưa gắn webhook ngân hàng/VNPay/MoMo); không nhập thẻ thật.
- Ảnh chỗ nghỉ lưu dạng Base64 cục bộ trong JSON/DB (chưa tách lên Cloudinary/S3).
- Chưa tích hợp xác thực hai lớp (2FA/OTP) và xác minh email thật qua liên kết.
