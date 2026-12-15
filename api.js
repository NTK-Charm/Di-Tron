/**
 * Đi Trốn - Frontend API Client kết nối MongoDB qua Node.js Express REST API
 */

(function () {
  const API_BASE = '/api';

  async function request(endpoint, options = {}) {
    const config = {
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
      ...options,
    };

    const token = localStorage.getItem('odauToken');
    if (token) {
      config.headers['Authorization'] = `Bearer ${token}`;
    }

    try {
      const response = await fetch(`${API_BASE}${endpoint}`, config);
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message || 'Lỗi xử lý yêu cầu từ máy chủ');
      }
      return data;
    } catch (err) {
      console.warn(`[API] ${endpoint} gặp lỗi:`, err.message);
      throw err;
    }
  }

  window.OD_API = {
    // --- AUTH ---
    async register(userData) {
      const res = await request('/auth/register', {
        method: 'POST',
        body: JSON.stringify(userData),
      });
      if (res.token) localStorage.setItem('odauToken', res.token);
      return res;
    },

    async login(email, password) {
      const res = await request('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      if (res.token) localStorage.setItem('odauToken', res.token);
      return res;
    },

    async getCurrentUser(email) {
      return await request(`/auth/me?email=${encodeURIComponent(email)}`);
    },

    async updateProfile(profileData) {
      return await request('/auth/profile', {
        method: 'PUT',
        body: JSON.stringify(profileData),
      });
    },

    async getUsers() {
      return await request('/auth/users');
    },

    // --- STAYS / CHỖ NGHỈ ---
    async getStays(params = {}) {
      const query = new URLSearchParams();
      Object.entries(params).forEach(([key, val]) => {
        if (val !== undefined && val !== null && val !== '') query.append(key, val);
      });
      const qStr = query.toString() ? `?${query.toString()}` : '';
      return await request(`/stays${qStr}`);
    },

    async getStay(id) {
      return await request(`/stays/${id}`);
    },

    async createStay(stayData) {
      return await request('/stays', {
        method: 'POST',
        body: JSON.stringify(stayData),
      });
    },

    async updateStay(id, stayData) {
      return await request(`/stays/${id}`, {
        method: 'PUT',
        body: JSON.stringify(stayData),
      });
    },

    async deleteStay(id) {
      return await request(`/stays/${id}`, {
        method: 'DELETE',
      });
    },

    // --- ORDERS / ĐẶT PHÒNG ---
    async getOrders(params = {}) {
      const query = new URLSearchParams();
      if (params.guestEmail) query.append('guestEmail', params.guestEmail);
      if (params.ownerEmail) query.append('ownerEmail', params.ownerEmail);
      const qStr = query.toString() ? `?${query.toString()}` : '';
      return await request(`/orders${qStr}`);
    },

    async createOrder(orderData) {
      return await request('/orders', {
        method: 'POST',
        body: JSON.stringify(orderData),
      });
    },

    async updateOrderStatus(id, status) {
      return await request(`/orders/${id}/status`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
    },

    async deleteOrder(id) {
      return await request(`/orders/${id}`, {
        method: 'DELETE',
      });
    },

    // --- CATEGORIES ---
    async getCategories() {
      return await request('/categories');
    },

    async createCategory(catData) {
      return await request('/categories', {
        method: 'POST',
        body: JSON.stringify(catData),
      });
    },

    async deleteCategory(id) {
      return await request(`/categories/${id}`, {
        method: 'DELETE',
      });
    },
  };
})();
