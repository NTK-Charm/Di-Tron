/**
 * Đi Trốn - Shared Site Layout (Reusable Header & Footer Web Components)
 * Tái sử dụng Header và Footer trên toàn bộ website
 */

(function () {
  // Tính toán đường dẫn tương đối về thư mục gốc của project
  function getProjectRoot() {
    const path = window.location.pathname.replace(/\\/g, '/');
    if (path.includes('/stay/') && path.split('/stay/')[1]?.includes('/')) {
      return '../../';
    }
    if (
      path.includes('/account/') ||
      path.includes('/admin/') ||
      path.includes('/booking/') ||
      path.includes('/categories/') ||
      path.includes('/cart/') ||
      path.includes('/orders/') ||
      path.includes('/owner/') ||
      path.includes('/search/') ||
      path.includes('/stay/')
    ) {
      return '../';
    }
    return './';
  }
  // Lấy giỏ hàng từ localStorage
  function getCartItemCount() {
    try {
      const raw = localStorage.getItem('odauCart');
      if (!raw) return 0;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.reduce((sum, item) => sum + (Number(item.rooms) || 1), 0);
      }
      return 0;
    } catch (e) {
      return 0;
    }
  }
  // Lấy thông tin user hiện tại
  function getCurrentUser() {
    try {
      if (window.OD && typeof window.OD.currentUser === 'function') {
        const user = window.OD.currentUser();
        if (user) return user;
      }
      const sessionEmail = localStorage.getItem('odauSession')?.replace(/^"|"$/g, '');
      if (!sessionEmail) return null;
      const rawUsers = localStorage.getItem('odauUsers');
      if (!rawUsers) return { email: sessionEmail, name: sessionEmail.split('@')[0] };
      const users = JSON.parse(rawUsers);
      return users.find((u) => u.email === sessionEmail) || { email: sessionEmail, name: sessionEmail.split('@')[0] };
    } catch (e) {
      return null;
    }
  }

  // Inject CSS cho Web Component
  function injectLayoutStyles() {
    if (document.getElementById('site-layout-styles')) return;
    const style = document.createElement('style');
    style.id = 'site-layout-styles';
    style.textContent = `
      site-header, site-footer {
        display: block;
      }
      site-header {
        position: sticky;
        top: 0;
        z-index: 50;
      }
      .nav-links a.active {
        color: var(--color-primary, #0f766e) !important;
        font-weight: 700;
      }
        .nav-badge {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        background: var(--color-primary, #0f766e);
        color: #fff;
        font-size: 11px;
        font-weight: 800;
        min-width: 19px;
        height: 19px;
        padding: 0 5px;
        border-radius: 999px;
        margin-left: 4px;
        line-height: 1;
      }
      .user-dropdown-btn {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        background: var(--color-surface, #fff);
        border: 1px solid var(--color-border, #e5e7eb);
        border-radius: var(--radius, 14px);
        padding: 6px 14px;
        font-size: 14px;
        font-weight: 600;
        color: var(--color-text, #111827);
        cursor: pointer;
        transition: all 0.2s;
      }
      .user-dropdown-btn:hover {
        background: var(--color-soft, #f0fdfa);
        border-color: var(--color-primary, #0f766e);
      }
      .user-avatar-circle {
        width: 28px;
        height: 28px;
        border-radius: 50%;
        background: var(--color-primary, #0f766e);
        color: #fff;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 13px;
        font-weight: 800;
      }
      .site-header-actions {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
      }
    `;
    document.head.appendChild(style);
  }

  // Web Component: <site-header>
  class SiteHeaderComponent extends HTMLElement {
    connectedCallback() {
      injectLayoutStyles();
      this.render();

      this._handleStateChange = () => this.render();
      window.addEventListener('storage', this._handleStateChange);
      window.addEventListener('odau:state-change', this._handleStateChange);
      window.addEventListener('odau:cart-change', this._handleStateChange);
      window.addEventListener('odau:session-change', this._handleStateChange);
    }

    disconnectedCallback() {
      window.removeEventListener('storage', this._handleStateChange);
      window.removeEventListener('odau:state-change', this._handleStateChange);
      window.removeEventListener('odau:cart-change', this._handleStateChange);
      window.removeEventListener('odau:session-change', this._handleStateChange);
    }

    render() {
      const root = getProjectRoot();
      const currentPath = window.location.pathname.replace(/\\/g, '/');
      const cartCount = getCartItemCount();
      const currentUser = getCurrentUser();

      // Xác định mode (standard / owner / admin)
      let mode = this.getAttribute('mode');
      if (!mode) {
        if (currentPath.includes('/owner/')) mode = 'owner';
        else if (currentPath.includes('/admin/')) mode = 'admin';
        else mode = 'standard';
      }

      let subLabel = '';
      let navLinksHtml = '';
      let actionsHtml = '';

      if (mode === 'admin') {
        subLabel = `<span style="font-size:12px;color:var(--color-muted);font-weight:500;letter-spacing:0">/ Quản trị demo</span>`;
        navLinksHtml = `
          <a class="${currentPath.includes('/admin/') ? 'active' : ''}" href="${root}admin/admin.html">Tổng quan</a>
          <a class="${currentPath.includes('/orders/') ? 'active' : ''}" href="${root}orders/orders.html">Đơn hàng</a>
          <a href="${root}search/search.html">Xem website</a>
        `;
        actionsHtml = `
          <a class="btn btn-outline" href="${root}index.html">Thoát quản trị</a>
        `;
      } else if (mode === 'owner') {
        subLabel = `<span style="font-size:12px;color:var(--color-muted);font-weight:500;letter-spacing:0">/ Kênh chủ nhà</span>`;
        navLinksHtml = `
          <a class="${currentPath.includes('/owner/') ? 'active' : ''}" href="${root}owner/owner.html">Tổng quan</a>
          <a class="${currentPath.includes('/orders/') ? 'active' : ''}" href="${root}orders/orders.html">Đơn đặt phòng</a>
          <a href="${root}search/search.html">Xem marketplace</a>
        `;
        actionsHtml = `
          <a class="btn btn-outline" href="${root}account/account.html">Tài khoản</a>
          <a class="btn btn-outline" href="${root}index.html">Về trang chủ</a>
        `;
      } else {
        // Mode Standard
        navLinksHtml = `
          <a class="${currentPath.includes('/categories/') ? 'active' : ''}" href="${root}categories/categories.html">Danh mục</a>
          <a class="${currentPath.includes('/search/') ? 'active' : ''}" href="${root}search/search.html">Khám phá</a>
          <a class="${currentPath.includes('/orders/') ? 'active' : ''}" href="${root}orders/orders.html">Chuyến đi</a>
          <a class="${currentPath.includes('/owner/') ? 'active' : ''}" href="${root}owner/owner.html">Chủ nhà</a>
        `;
        let userArea = '';
        if (currentUser) {
          const initial = (currentUser.name || currentUser.email || 'U').charAt(0).toUpperCase();
          const displayName = (currentUser.name || currentUser.email || '').split(' ')[0];
          userArea = `
            <a class="user-dropdown-btn" href="${root}account/account.html" title="Hồ sơ tài khoản">
              <span class="user-avatar-circle">${initial}</span>
              <span>${displayName}</span>
            </a>
            <button class="btn btn-outline" type="button" id="siteLayoutLogoutBtn" title="Đăng xuất">Đăng xuất</button>
          `;
        } else {
          userArea = `
            <a class="btn btn-outline" href="${root}account/account.html">Đăng nhập</a>
            <a class="btn" href="${root}account/account.html?tab=register">Đăng ký</a>
          `;
        }

        actionsHtml = userArea;
      }

      this.innerHTML = `
        <header class="site-header">
          <div class="header-inner">
            <a class="brand" href="${root}index.html">
              <span class="brand-mark">⌂</span> Đi Trốn ${subLabel}
            </a>
            <nav class="nav-links">
              ${navLinksHtml}
            </nav>
            <div class="header-actions site-header-actions">
              ${actionsHtml}
            </div>
          </div>
        </header>
      `;

      // Gắn sự kiện nút đăng xuất
      const logoutBtn = this.querySelector('#siteLayoutLogoutBtn');
      if (logoutBtn) {
        logoutBtn.addEventListener('click', (e) => {
          e.preventDefault();
          if (window.OD && typeof window.OD.logout === 'function') {
            window.OD.logout();
          } else {
            localStorage.removeItem('odauSession');
          }
          window.dispatchEvent(new Event('odau:session-change'));
          window.dispatchEvent(new Event('odau:state-change'));
          window.location.reload();
        });
      }
    }
  }

  // Web Component: <site-footer>
  class SiteFooterComponent extends HTMLElement {
    connectedCallback() {
      injectLayoutStyles();
      this.render();
    }

    render() {
      const root = getProjectRoot();
      this.innerHTML = `
        <footer class="site-footer">
          <div class="container footer-inner">
            <a class="brand" href="${root}index.html">
              <span class="brand-mark">⌂</span> Đi Trốn
            </a>
            <span>© 2025 Đi Trốn · Tìm một nơi để thuộc về.</span>
            <div class="footer-links">
              <a href="${root}index.html">Trang chủ</a>
              <a href="${root}categories/categories.html">Danh mục</a>
              <a href="${root}search/search.html">Khám phá</a>
              <a href="${root}orders/orders.html">Đơn đặt phòng</a>
              <a href="${root}account/account.html">Tài khoản</a>
              <a href="${root}owner/owner.html">Kênh chủ nhà</a>
              <a href="${root}admin/admin.html">Quản trị</a>
            </div>
          </div>
        </footer>
      `;
    }
  }

  // Đăng ký Custom Elements
  if (!customElements.get('site-header')) {
    customElements.define('site-header', SiteHeaderComponent);
  }
  if (!customElements.get('site-footer')) {
    customElements.define('site-footer', SiteFooterComponent);
  }

  // Cung cấp helper toàn cục để phát event cập nhật Header/Footer khi tài khoản thay đổi
  window.ODLayout = {
    notifyStateChange() {
      window.dispatchEvent(new Event('odau:state-change'));
      window.dispatchEvent(new Event('odau:cart-change'));
      window.dispatchEvent(new Event('odau:session-change'));
    }
  };
})();
