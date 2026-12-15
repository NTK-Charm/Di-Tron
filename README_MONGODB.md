# Chạy ứng dụng MERN

Ứng dụng gồm React/Vite frontend, Node.js/Express API, và Mongoose cho MongoDB.
Mặc định backend sử dụng file database JSON tại `data/*.json` để chạy demo
không cần máy chủ MongoDB.

## Phát triển local

```bash
npm install
npm run dev
```

Mở `http://localhost:5173`. Vite chuyển tiếp `/api` sang Express ở cổng 3000.

## Build và chạy production

```bash
npm run build
npm start
```

Express phục vụ frontend đã build trong `dist/` và API tại `/api`.

## Bật MongoDB khi sẵn sàng

Tạo file `.env` ở thư mục gốc từ `.env.example`, sau đó cấu hình:

```env
MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>/<database>?retryWrites=true&w=majority
```

Khởi động lại backend. Khi kết nối MongoDB thành công, Mongoose sẽ dùng MongoDB;
nếu không có URI hoặc kết nối không thành công, ứng dụng vẫn chạy với JSON files.
JSON và MongoDB là hai kho dữ liệu riêng biệt, không tự di chuyển/sao chép dữ liệu.

## Tài khoản demo (JSON database)

| Vai trò | Email | Mật khẩu |
|---|---|---|
| Quản trị viên | `admin@ditron.vn` | `adminpassword123` |
| Chủ nhà | `host@ditron.vn` | `hostpassword123` |
| Khách hàng | `guest@ditron.vn` | `guestpassword123` |

Đây là ứng dụng demo: chưa dùng cho thanh toán thật hoặc lưu dữ liệu cá nhân
production. Hãy cấu hình `JWT_SECRET` riêng và rà soát xác thực/phân quyền
trước khi triển khai công khai.
