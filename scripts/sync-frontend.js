const fs = require('fs');
const path = require('path');

// 1. Cập nhật booking/booking.html
const bookingPath = path.join(__dirname, '../booking/booking.html');
if (fs.existsSync(bookingPath)) {
  let content = fs.readFileSync(bookingPath, 'utf8');
  if (!content.includes('OD_API.createOrder')) {
    content = content.replace(
      "OD.set('odauOrders', orders);",
      `OD.set('odauOrders', orders);
      if (window.OD_API && typeof window.OD_API.createOrder === 'function') {
        window.OD_API.createOrder({
          stayName: order.stay,
          guestName: order.guest,
          guestEmail: order.email,
          phone: order.phone,
          checkin: order.arrival,
          checkout: order.departure,
          nights: order.nights,
          rooms: order.rooms,
          guests: order.guests,
          total: order.total,
          paymentMethod: order.payment,
          note: order.note,
          ownerEmail: order.ownerEmail
        }).catch(err => console.log('[MongoDB] Lỗi lưu đơn hàng:', err.message));
      }`
    );
    fs.writeFileSync(bookingPath, content, 'utf8');
    console.log('✅ Đã tích hợp MongoDB cho booking/booking.html');
  }
}

// 2. Cập nhật cart/cart.html
const cartPath = path.join(__dirname, '../cart/cart.html');
if (fs.existsSync(cartPath)) {
  let content = fs.readFileSync(cartPath, 'utf8');
  if (!content.includes('ODLayout.notifyStateChange')) {
    content = content.replace(
      "set('odauCart', []);",
      `set('odauCart', []);
      if (window.ODLayout) window.ODLayout.notifyStateChange();
      if (window.OD_API && typeof window.OD_API.createOrder === 'function') {
        createdOrders.forEach(ord => {
          window.OD_API.createOrder({
            stayName: ord.stay,
            guestName: ord.guest,
            guestEmail: ord.email,
            phone: ord.phone,
            checkin: ord.arrival,
            checkout: ord.departure,
            nights: nightsFor(ord),
            rooms: ord.quantity,
            guests: ord.guests,
            total: ord.total,
            paymentMethod: ord.payment,
            note: ord.note,
            ownerEmail: ord.ownerEmail
          }).catch(err => console.log('[MongoDB] Lỗi lưu đơn từ giỏ:', err.message));
        });
      }`
    );
    fs.writeFileSync(cartPath, content, 'utf8');
    console.log('✅ Đã tích hợp MongoDB cho cart/cart.html');
  }
}

// 3. Cập nhật categories/categories.html
const categoriesPath = path.join(__dirname, '../categories/categories.html');
if (fs.existsSync(categoriesPath)) {
  let content = fs.readFileSync(categoriesPath, 'utf8');
  if (!content.includes('ODLayout.notifyStateChange')) {
    content = content.replace(
      "updateCartBadge();",
      `updateCartBadge();
      if (window.ODLayout) window.ODLayout.notifyStateChange();`
    );
    fs.writeFileSync(categoriesPath, content, 'utf8');
    console.log('✅ Đã cập nhật live notification cho categories/categories.html');
  }
}

console.log('🎉 Hoàn tất tích hợp frontend API & Layout notifications!');
