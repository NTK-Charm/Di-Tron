const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const TEST_PORT = 3911;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ditron-sec-test-'));
const tempDataDir = path.join(tempRoot, 'data');
const tempAuditPath = path.join(tempRoot, 'logs', 'security-audit.log');

let serverProc = null;
const results = [];

function futureDate(daysAhead) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysAhead);
  return d.toISOString().slice(0, 10);
}

async function apiFetch(endpoint, { method = 'GET', token = null, body = undefined } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, headers: res.headers, data, raw: text };
}

async function waitForServer(timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/api/status`);
      if (res.ok) return;
    } catch {
      // Đợi server lắng nghe
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Server kiểm thử không phản hồi trong thời gian chờ.');
}

async function runCase(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`✅ PASS | ${name}`);
  } catch (err) {
    results.push({ name, ok: false, error: err.message });
    console.error(`❌ FAIL | ${name}\n   ↳ ${err.message}`);
  }
}

async function main() {
  console.log(`\n🔐 Khởi chạy server kiểm thử bảo mật tại ${BASE_URL}`);
  console.log(`📁 Dữ liệu tạm cô lập: ${tempRoot}\n`);

  serverProc = spawn(process.execPath, [path.join(__dirname, '../server.js')], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      NODE_ENV: 'development',
      MONGODB_URI: '',
      JWT_SECRET: 'ditron_security_test_secret_key_2026',
      FILE_DB_DIR: tempDataDir,
      AUDIT_LOG_PATH: tempAuditPath,
      RATE_LIMIT_AUTH_MAX: '10',
      RATE_LIMIT_API_MAX: '300',
      RATE_LIMIT_ORDER_MAX: '50',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderrLog = '';
  serverProc.stderr.on('data', (chunk) => {
    stderrLog += chunk.toString();
  });

  await waitForServer();

  // Đăng nhập 3 tài khoản mẫu (admin, owner, guest)
  const adminLogin = await apiFetch('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@ditron.vn', password: 'adminpassword123' },
  });
  assert.strictEqual(adminLogin.status, 200, `Admin login thất bại: ${adminLogin.raw}`);
  const adminToken = adminLogin.data.token;

  const ownerLogin = await apiFetch('/api/auth/login', {
    method: 'POST',
    body: { email: 'host@ditron.vn', password: 'hostpassword123' },
  });
  assert.strictEqual(ownerLogin.status, 200, `Owner login thất bại: ${ownerLogin.raw}`);
  const ownerToken = ownerLogin.data.token;

  const guestLogin = await apiFetch('/api/auth/login', {
    method: 'POST',
    body: { email: 'guest@ditron.vn', password: 'guestpassword123' },
  });
  assert.strictEqual(guestLogin.status, 200, `Guest login thất bại: ${guestLogin.raw}`);
  const guestToken = guestLogin.data.token;

  const issuedTokens = [adminToken, ownerToken, guestToken];
  let hackerUser = null;
  let hackerToken = '';
  let createdOrderId = '';

  // 1. Security HTTP Headers
  await runCase('1. HTTP Security Headers (Helmet, no-store, X-Request-Id, ẩn X-Powered-By)', async () => {
    const res = await apiFetch('/api/status');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.headers.get('x-powered-by'), null, 'Vẫn lộ header X-Powered-By');
    assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff');
    assert.strictEqual(res.headers.get('cache-control'), 'no-store');
    assert.ok(res.headers.get('x-request-id'), 'Thiếu header X-Request-Id');
  });

  // 2. Chặn leo thang quyền admin khi đăng ký
  await runCase('2. Chặn tự đăng ký role="admin" (Privilege Escalation)', async () => {
    const res = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Attacker Demo',
        email: 'attacker@ditron.test',
        password: 'TestPass123!',
        role: 'admin',
      },
    });
    assert.strictEqual(res.status, 201, `Kỳ vọng 201, nhận ${res.status}: ${res.raw}`);
    assert.strictEqual(res.data.user.role, 'guest', 'Role admin không bị chặn!');
    hackerUser = res.data.user;
    hackerToken = res.data.token;
    issuedTokens.push(hackerToken);
  });

  // 3. Chặn truy cập không có token (401)
  await runCase('3. Chặn gọi API nhạy cảm không có JWT token (401)', async () => {
    const endpoints = [
      ['/api/auth/users', 'GET'],
      ['/api/auth/me', 'GET'],
      ['/api/orders', 'GET'],
      ['/api/orders', 'POST'],
      ['/api/stays/stay_01', 'DELETE'],
      ['/api/admin/audit-logs', 'GET'],
    ];
    for (const [ep, method] of endpoints) {
      const res = await apiFetch(ep, { method, body: method === 'POST' ? {} : undefined });
      assert.strictEqual(res.status, 401, `${method} ${ep} phải trả 401 nhưng nhận ${res.status}`);
    }
  });

  // 4. Phân quyền RBAC & Ownership (403)
  await runCase('4. Phân quyền RBAC & Ownership check (403)', async () => {
    const r1 = await apiFetch('/api/auth/users', { token: guestToken });
    assert.strictEqual(r1.status, 403, `Guest gọi /users phải 403, nhận ${r1.status}`);

    const r2 = await apiFetch('/api/categories', {
      method: 'POST',
      token: guestToken,
      body: { name: 'HackCat' },
    });
    assert.strictEqual(r2.status, 403, `Guest tạo danh mục phải 403, nhận ${r2.status}`);

    const r3 = await apiFetch('/api/stays/stay_01', { method: 'DELETE', token: guestToken });
    assert.strictEqual(r3.status, 403, `Guest xóa phòng phải 403, nhận ${r3.status}`);

    // stay_03 thuộc admin@ditron.vn -> host@ditron.vn không được xóa
    const r4 = await apiFetch('/api/stays/stay_03', { method: 'DELETE', token: ownerToken });
    assert.strictEqual(r4.status, 403, `Owner xóa phòng của người khác phải 403, nhận ${r4.status}`);
  });

  // 5. Chống IDOR trên hồ sơ & danh sách đơn
  await runCase('5. Chống IDOR khi cập nhật hồ sơ & xem đơn người khác', async () => {
    const r1 = await apiFetch('/api/auth/profile', {
      method: 'PUT',
      token: hackerToken,
      body: { email: 'admin@ditron.vn', name: 'Bi Doi Ten' },
    });
    assert.strictEqual(r1.status, 200);
    assert.strictEqual(r1.data.user.email, 'attacker@ditron.test');

    const adminMe = await apiFetch('/api/auth/me', { token: adminToken });
    assert.strictEqual(adminMe.data.user.name, 'Quản trị hệ thống', 'Tên admin bị sửa bởi IDOR!');
  });

  // 6. Endpoint lịch trống công khai không lộ PII
  await runCase('6. GET /api/stays/:id/availability không rò rỉ PII khách hàng', async () => {
    const res = await apiFetch('/api/stays/stay_01/availability');
    assert.strictEqual(res.status, 200);
    assert.ok(Array.isArray(res.data.blockedDates));
    assert.ok(Array.isArray(res.data.bookedSlots));
    assert.ok(!res.raw.includes('guestEmail') && !res.raw.includes('phone') && !res.raw.includes('guestName'));
  });

  // 7. Chống Regex Injection, NoSQL Injection, Prototype Pollution & Mass Assignment
  await runCase('7. Chống Regex Injection, NoSQL/Proto Pollution & Mass Assignment', async () => {
    const regexRes = await apiFetch('/api/stays?q=[unclosed(');
    assert.strictEqual(regexRes.status, 200, `Regex injection làm lỗi server: ${regexRes.status}`);

    const massRes = await apiFetch('/api/stays/stay_01', {
      method: 'PUT',
      token: ownerToken,
      body: {
        $set: { price: 1 },
        __proto__: { polluted: true },
        ownerEmail: 'attacker@ditron.test',
        rating: 1,
        badge: 'Siêu host bảo mật',
      },
    });
    assert.strictEqual(massRes.status, 200, `PUT stay thất bại: ${massRes.raw}`);
    assert.strictEqual(massRes.data.stay.ownerEmail, 'host@ditron.vn', 'ownerEmail bị ghi đè!');
    assert.strictEqual(massRes.data.stay.rating, 4.96, 'rating bị ghi đè!');
    assert.strictEqual(({}).polluted, undefined, 'Prototype bị ô nhiễm!');
  });

  // 8. Chặn SVG XSS trong ảnh chỗ nghỉ
  await runCase('8. Chặn tải ảnh SVG chứa XSS qua API', async () => {
    const res = await apiFetch('/api/stays', {
      method: 'POST',
      token: ownerToken,
      body: {
        name: 'XSS Stay',
        place: 'Đà Lạt',
        price: 500000,
        image: 'data:image/svg+xml;base64,PHN2Zy8+',
      },
    });
    assert.strictEqual(res.status, 400, `SVG XSS phải bị chặn 400, nhận ${res.status}`);
  });

  // 9. Server tự tính giá & loại bỏ mã CHILL100 (chỉ giữ CHILL10)
  await runCase('9. Chống sửa giá từ client & bỏ CHILL100 (chỉ nhận CHILL10)', async () => {
    const checkin = futureDate(10);
    const checkout = futureDate(12); // 2 đêm, stay_01 giá 1,250,000đ/đêm

    const badVoucher = await apiFetch('/api/orders', {
      method: 'POST',
      token: guestToken,
      body: {
        stayId: 'stay_01',
        guestName: 'Minh Anh',
        phone: '0912345678',
        checkin,
        checkout,
        voucherCode: 'CHILL100',
        total: 1,
      },
    });
    assert.strictEqual(badVoucher.status, 400, `Mã CHILL100 phải bị từ chối 400, nhận ${badVoucher.status}`);

    const tamperedOrder = await apiFetch('/api/orders', {
      method: 'POST',
      token: guestToken,
      body: {
        stayId: 'stay_01',
        guestName: 'Minh Anh',
        phone: '0912345678',
        checkin,
        checkout,
        voucherCode: 'CHILL10',
        discountAmount: 9999999,
        total: 1,
        paymentMethod: 'Thanh toán khi nhận phòng (COD)',
      },
    });
    assert.strictEqual(tamperedOrder.status, 201, `Tạo đơn hợp lệ thất bại: ${tamperedOrder.raw}`);
    // 2 * 1,250,000 = 2,500,000; giảm 10% = 250,000; phí dịch vụ 2 * 50,000 = 100,000 -> 2,350,000
    assert.strictEqual(tamperedOrder.data.order.discountAmount, 250000);
    assert.strictEqual(tamperedOrder.data.order.total, 2350000);
    assert.strictEqual(tamperedOrder.data.order.guestEmail, 'guest@ditron.vn');
    assert.ok(/^OD-\d{8}-[A-F0-9]{8}$/.test(tamperedOrder.data.order.orderCode), 'Mã đơn chưa đủ độ ngẫu nhiên');
    createdOrderId = tamperedOrder.data.order._id;
  });

  // 10. Chặn Email Injection (gửi nhiều địa chỉ cách nhau bằng dấu phẩy)
  await runCase('10. Chặn Email Injection chứa nhiều địa chỉ', async () => {
    const res = await apiFetch('/api/orders', {
      method: 'POST',
      token: guestToken,
      body: {
        stayId: 'stay_02',
        guestName: 'Spammer',
        guestEmail: 'guest@ditron.vn, victim@evil.com',
        phone: '0912345678',
        checkin: futureDate(20),
        checkout: futureDate(21),
      },
    });
    assert.strictEqual(res.status, 400, `Email injection phải bị chặn 400, nhận ${res.status}`);
  });

  // 11. Chống Race Condition (Double Booking đồng thời)
  await runCase('11. Chống Race Condition — 2 request đặt trùng phòng cùng lúc', async () => {
    const payload = {
      stayId: 'stay_02',
      guestName: 'Khách A',
      phone: '0912345678',
      checkin: futureDate(30),
      checkout: futureDate(32),
      paymentMethod: 'Thanh toán khi nhận phòng (COD)',
    };
    const [rA, rB] = await Promise.all([
      apiFetch('/api/orders', { method: 'POST', token: guestToken, body: payload }),
      apiFetch('/api/orders', { method: 'POST', token: hackerToken, body: payload }),
    ]);
    const statuses = [rA.status, rB.status].sort((a, b) => a - b);
    assert.deepStrictEqual(statuses, [201, 409], `Kỳ vọng [201, 409], nhận ${JSON.stringify(statuses)}`);
  });

  // 12. State Machine chặn đảo trạng thái spam email & chặn khách tự duyệt đơn
  await runCase('12. Order State Machine & phân quyền trạng thái đơn', async () => {
    const cancelRes = await apiFetch(`/api/orders/${createdOrderId}/status`, {
      method: 'PUT',
      token: guestToken,
      body: { status: 'cancelled' },
    });
    assert.strictEqual(cancelRes.status, 200);

    const reopenRes = await apiFetch(`/api/orders/${createdOrderId}/status`, {
      method: 'PUT',
      token: adminToken,
      body: { status: 'confirmed' },
    });
    assert.strictEqual(reopenRes.status, 400, `Đơn đã hủy không được chuyển lại confirmed, nhận ${reopenRes.status}`);
  });

  // 13. Bảo mật Đánh giá chỗ nghỉ (/api/reviews từ PR #5)
  await runCase('13. Bảo mật Đánh giá: chống đánh giá khống, race condition & IDOR', async () => {
    // Chưa hoàn thành đơn -> bị chặn 403
    const denied = await apiFetch('/api/reviews', {
      method: 'POST',
      token: guestToken,
      body: { stayId: 'stay_01', orderId: createdOrderId, rating: 5, comment: 'Cố gắng đánh giá khi đơn đã hủy' },
    });
    assert.strictEqual(denied.status, 403, `Đơn chưa hoàn thành phải bị chặn 403, nhận ${denied.status}`);

    // Tạo đơn hợp lệ -> chủ nhà đánh dấu completed -> bắn 2 request tạo review song song
    const freshOrder = await apiFetch('/api/orders', {
      method: 'POST',
      token: guestToken,
      body: {
        stayId: 'stay_01',
        guestName: 'Minh Anh',
        phone: '0912345678',
        checkin: futureDate(40),
        checkout: futureDate(42),
        paymentMethod: 'Thanh toán khi nhận phòng (COD)',
      },
    });
    assert.strictEqual(freshOrder.status, 201, `Tạo đơn review thất bại: ${freshOrder.raw}`);

    const completeRes = await apiFetch(`/api/orders/${freshOrder.data.order._id}/status`, {
      method: 'PUT',
      token: ownerToken,
      body: { status: 'completed' },
    });
    assert.strictEqual(completeRes.status, 200);

    const reviewPayload = {
      stayId: 'stay_01',
      orderId: freshOrder.data.order._id,
      rating: 5,
      comment: 'Phòng sạch đẹp, chủ nhà thân thiện và hỗ trợ rất nhiệt tình.',
    };
    const [revA, revB] = await Promise.all([
      apiFetch('/api/reviews', { method: 'POST', token: guestToken, body: reviewPayload }),
      apiFetch('/api/reviews', { method: 'POST', token: guestToken, body: reviewPayload }),
    ]);
    const revStatuses = [revA.status, revB.status].sort((a, b) => a - b);
    assert.deepStrictEqual(revStatuses, [201, 409], `Chống trùng review race condition: nhận ${JSON.stringify(revStatuses)}`);
    const reviewId = (revA.status === 201 ? revA.data.review : revB.data.review)._id;

    // Người khác không được sửa/xóa đánh giá
    const stealEdit = await apiFetch(`/api/reviews/${reviewId}`, {
      method: 'PUT',
      token: hackerToken,
      body: { rating: 1, comment: 'Tấn công sửa đánh giá của người khác' },
    });
    assert.strictEqual(stealEdit.status, 403);

    const stealDelete = await apiFetch(`/api/reviews/${reviewId}`, {
      method: 'DELETE',
      token: hackerToken,
    });
    assert.strictEqual(stealDelete.status, 403);

    // Chủ đánh giá sửa được, Admin kiểm duyệt xóa được
    const ownerEdit = await apiFetch(`/api/reviews/${reviewId}`, {
      method: 'PUT',
      token: guestToken,
      body: { rating: 4, comment: 'Cập nhật lại trải nghiệm sau kỳ nghỉ rất dễ chịu.' },
    });
    assert.strictEqual(ownerEdit.status, 200);

    const adminDelete = await apiFetch(`/api/reviews/${reviewId}`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert.strictEqual(adminDelete.status, 200);
  });

  // 14. Ứng cứu sự cố: Admin khóa tài khoản + User đăng xuất mọi thiết bị
  await runCase('14. Ứng cứu sự cố: Khóa tài khoản & Thu hồi phiên tức thì (kể cả /api/reviews)', async () => {
    const lockRes = await apiFetch(`/api/auth/users/${hackerUser._id}/lock`, {
      method: 'PUT',
      token: adminToken,
      body: { isLocked: true, reason: 'Phát hiện hành vi bất thường' },
    });
    assert.strictEqual(lockRes.status, 200);

    const useOldToken = await apiFetch('/api/auth/me', { token: hackerToken });
    assert.strictEqual(useOldToken.status, 403, `Token của tài khoản bị khóa phải 403, nhận ${useOldToken.status}`);

    const lockedReviewEligibility = await apiFetch('/api/reviews/eligibility?stayId=stay_01', { token: hackerToken });
    assert.strictEqual(lockedReviewEligibility.status, 403, `Tài khoản bị khóa không được dùng /api/reviews, nhận ${lockedReviewEligibility.status}`);

    const logoutAllRes = await apiFetch('/api/auth/logout-all', {
      method: 'POST',
      token: guestToken,
    });
    assert.strictEqual(logoutAllRes.status, 200);

    const revokedGuest = await apiFetch('/api/auth/me', { token: guestToken });
    assert.strictEqual(revokedGuest.status, 401, `Token sau logout-all phải 401, nhận ${revokedGuest.status}`);

    // GET /api/reviews công khai vẫn xem được kể cả khi gửi kèm token đã bị thu hồi
    const publicRevWithStaleToken = await apiFetch('/api/reviews?stayId=stay_01', { token: guestToken });
    assert.strictEqual(publicRevWithStaleToken.status, 200);
  });

  // 15. Chống Brute-Force (429) + Xác minh Audit Log đầy đủ & không lộ bí mật
  await runCase('15. Rate Limit Brute-Force (429) & Kiểm tra toàn vẹn Audit Log', async () => {
    let hit429 = false;
    for (let i = 0; i < 12; i += 1) {
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: { email: 'admin@ditron.vn', password: 'wrongpassword' },
      });
      if (res.status === 429) {
        hit429 = true;
        break;
      }
    }
    assert.ok(hit429, 'Không kích hoạt Rate Limit 429 sau nhiều lần đăng nhập sai!');

    const logsRes = await apiFetch('/api/admin/audit-logs?limit=300', { token: adminToken });
    assert.strictEqual(logsRes.status, 200);
    const events = new Set(logsRes.data.logs.map((entry) => entry.event));

    const expectedEvents = [
      'SYSTEM_STARTED',
      'AUTH_LOGIN_SUCCESS',
      'AUTH_LOGIN_FAILED',
      'AUTH_REGISTER_ROLE_DOWNGRADED',
      'AUTH_MISSING_TOKEN',
      'AUTH_FORBIDDEN',
      'AUTH_PROFILE_IDOR_IGNORED',
      'INPUT_SANITIZED_SUSPICIOUS_KEYS',
      'STAY_MASS_ASSIGNMENT_STRIPPED',
      'ORDER_INVALID_VOUCHER_BLOCKED',
      'ORDER_PRICE_TAMPER_DETECTED',
      'ORDER_INVALID_EMAIL_BLOCKED',
      'ORDER_CONFLICT_BLOCKED',
      'ORDER_INVALID_TRANSITION_BLOCKED',
      'REVIEW_ELIGIBILITY_DENIED',
      'REVIEW_CREATED',
      'REVIEW_ACCESS_DENIED',
      'REVIEW_UPDATED',
      'REVIEW_DELETED',
      'ADMIN_USER_LOCKED',
      'AUTH_LOGOUT_ALL',
      'RATE_LIMIT_TRIGGERED',
      'HTTP_ACTIVITY',
    ];
    const missing = expectedEvents.filter((ev) => !events.has(ev));
    assert.strictEqual(missing.length, 0, `Thiếu sự kiện trong Audit Log: ${missing.join(', ')}`);

    // Kiểm tra file log thô không lộ mật khẩu hay JWT token
    const rawLog = fs.readFileSync(tempAuditPath, 'utf8');
    const secrets = ['adminpassword123', 'hostpassword123', 'guestpassword123', 'TestPass123!', ...issuedTokens];
    for (const secret of secrets) {
      assert.ok(!rawLog.includes(secret), 'PHÁT HIỆN RÒ RỈ BÍ MẬT TRONG FILE AUDIT LOG!');
    }
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\n====================================================`);
  console.log(`📊 KẾT QUẢ KIỂM THỬ BẢO MẬT: ${results.length - failed.length}/${results.length} PASS`);
  console.log(`====================================================\n`);

  if (failed.length > 0) {
    if (stderrLog) console.error('Server stderr:\n', stderrLog);
    process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error('❌ Lỗi khi chạy bộ kiểm thử bảo mật:', err);
    process.exitCode = 1;
  })
  .finally(() => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill();
    }
    try {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    } catch {
      // Bỏ qua lỗi dọn thư mục tạm trên Windows nếu file lock chậm nhả
    }
  });
