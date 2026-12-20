# Hướng dẫn bật MongoDB Atlas (Dual-Database Adapter)

Ứng dụng sử dụng **React 18 / Vite 6**, **Node.js / Express 4** và **Mongoose v8**.
Mặc định backend chạy bằng File Database JSON tại `data/*.json` (không cần cài MongoDB). Khi cấu hình `MONGODB_URI` hợp lệ, toàn bộ 8 model (`User`, `Stay`, `Category`, `Order`, `Review`, `SystemConfig`, `Voucher`, `VoucherRedemption`) tự động chuyển sang MongoDB Atlas.

## 1. Phát triển local (File JSON)

```powershell
npm install
npm run dev
```

Mở `http://localhost:5173`. Vite chuyển tiếp `/api` sang Express ở cổng `3000`.

## 2. Build và chạy production (1 cổng duy nhất)

```powershell
npm run build
npm start
```

Express phục vụ giao diện đã build trong `dist/` và REST API tại `/api` trên cùng địa chỉ `http://localhost:3000`.

## 3. Bật MongoDB Atlas

Sao chép `.env.example` thành `.env` ở thư mục gốc và cấu hình:

```env
MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>/<database>?retryWrites=true&w=majority
JWT_SECRET=<chuoi_ngau_nhien_toi_thieu_32_ky_tu>
```

Khởi động lại backend (`npm start` hoặc `npm run dev`).
- Khi kết nối thành công: `GET /api/status` trả `databaseMode: "MongoDB Atlas"`.
- Nếu chưa cấu hình `MONGODB_URI` hoặc kết nối thất bại lúc khởi động: backend fallback về `File Database (JSON)`.
- **Lưu ý:** Dữ liệu JSON và MongoDB là hai kho riêng biệt, không tự đồng bộ qua lại. Khi mới chuyển sang MongoDB trống, `SystemConfig` mặc định được tự động tạo ở lần đọc đầu tiên (có xử lý race `E11000`); có thể chạy `npm run seed` để nạp dữ liệu mẫu `User`/`Category`/`Stay` và cấu hình voucher ban đầu qua trang `/admin`.

## 4. Tài khoản demo (JSON database)

| Vai trò | Email | Mật khẩu |
|---|---|---|
| Quản trị viên | `admin@ditron.vn` | `adminpassword123` |
| Chủ nhà | `host@ditron.vn` | `hostpassword123` |
| Khách hàng | `guest@ditron.vn` | `guestpassword123` |

## 5. Kiểm thử bảo mật & nghiệp vụ tự động

```powershell
npm run test:security
```

Lệnh này tự chạy server với thư mục `FILE_DB_DIR` và `AUDIT_LOG_PATH` tạm cô lập (`os.tmpdir()`), kiểm tra **21/21** kịch bản bảo mật và nghiệp vụ chuẩn mà không đụng tới dữ liệu thật trong `data/*.json` hoặc MongoDB.

## 6. Lưu ý triển khai

- Bắt buộc đặt `JWT_SECRET` riêng (tối thiểu 16 ký tự, khuyến nghị 32+ ký tự) khi chạy `NODE_ENV=production`.
- Thanh toán VietQR là mô phỏng đối soát thủ công; không dùng cho giao dịch thẻ thật.
- Cấu hình email tự động cần `MAIL_USER` và Gmail App Password 16 ký tự (`MAIL_PASS`) trong `.env`.
- Chi tiết kiến trúc, phân công và lộ trình nâng cấp xem tại [`README.md`](./README.md) và [`PHAN_CONG.md`](./PHAN_CONG.md).
