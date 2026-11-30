const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');

// Danh sách các file HTML
const htmlFiles = [
  'index.html',
  'account/account.html',
  'admin/admin.html',
  'booking/booking.html',
  'cart/cart.html',
  'categories/categories.html',
  'orders/orders.html',
  'owner/owner.html',
  'search/search.html',
  'stay/da-lat-nha-ben-rung/nha-ben-rung.html',
  'stay/da-nang-can-ho-bien/can-ho-huong-bien.html',
  'stay/hoi-an-villa-ben-song/villa-ben-song.html',
];

htmlFiles.forEach((relPath) => {
  const filePath = path.join(projectRoot, relPath);
  if (!fs.existsSync(filePath)) {
    console.warn(`File không tồn tại: ${relPath}`);
    return;
  }

  let content = fs.readFileSync(filePath, 'utf8');

  // Tính đường dẫn tương đối từ file về root
  const depth = relPath.split('/').length - 1;
  const prefix = depth === 0 ? './' : depth === 1 ? '../' : '../../';

  // 1. Đảm bảo có api.js và components/site-layout.js trong <head>
  const scriptsToInject = `
  <script src="${prefix}api.js"></script>
  <script src="${prefix}site.js"></script>
  <script src="${prefix}components/site-layout.js"></script>
</head>`;

  // Kiểm tra xem đã có site-layout.js chưa
  if (!content.includes('site-layout.js')) {
    // Xóa các thẻ script site.js cũ nếu có trong head để tránh trùng lặp
    content = content.replace(/<script\s+src="[^"]*site\.js"><\/script>/gi, '');
    content = content.replace(/<\/head>/i, scriptsToInject);
  }

  // 2. Thay thế <header class="site-header">...</header> bằng <site-header></site-header>
  const headerRegex = /<header\s+class="site-header">[\s\S]*?<\/header>/i;
  if (headerRegex.test(content)) {
    let modeAttr = '';
    if (relPath.includes('owner/')) modeAttr = ' mode="owner"';
    else if (relPath.includes('admin/')) modeAttr = ' mode="admin"';
    content = content.replace(headerRegex, `<site-header${modeAttr}></site-header>`);
  }

  // 3. Thay thế <footer class="site-footer">...</footer> bằng <site-footer></site-footer>
  const footerRegex = /<footer\s+class="site-footer">[\s\S]*?<\/footer>/i;
  if (footerRegex.test(content)) {
    content = content.replace(footerRegex, `<site-footer></site-footer>`);
  }

  fs.writeFileSync(filePath, content, 'utf8');
  console.log(`Đã cập nhật layout cho: ${relPath}`);
});

console.log('Hoàn tất tái sử dụng Header và Footer cho toàn bộ 12 trang HTML!');
