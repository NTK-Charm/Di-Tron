const API_BASE = '/api';

function clearClientSession() {
  localStorage.removeItem('odauToken');
  localStorage.removeItem('odauUser');
  localStorage.removeItem('odauSession');
  window.dispatchEvent(new Event('odau-state'));
}

export async function request(endpoint, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...options.headers };
  const token = localStorage.getItem('odauToken');
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`${API_BASE}${endpoint}`, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const invalidCurrentPassword = data.message === 'Mật khẩu hiện tại không chính xác.';
    if (response.status === 401 && token && !endpoint.startsWith('/auth/login') && !invalidCurrentPassword) {
      clearClientSession();
    }
    throw new Error(data.message || 'Không thể xử lý yêu cầu. Vui lòng thử lại.');
  }
  return data;
}

export const api = {
  getStays: (params = {}) => {
    const query = new URLSearchParams(
      Object.entries(params).filter(([, value]) => value !== '' && value != null),
    );
    return request(`/stays${query.size ? `?${query}` : ''}`, { cache: 'no-store' });
  },
  getStay: id => request(`/stays/${encodeURIComponent(id)}`, { cache: 'no-store' }),
  getStayAvailability: id => request(`/stays/${encodeURIComponent(id)}/availability`, { cache: 'no-store' }),
  createStay: stay => request('/stays', { method: 'POST', body: JSON.stringify(stay) }),
  updateStay: (id, updates) =>
    request(`/stays/${id}`, { method: 'PUT', body: JSON.stringify(updates) }),
  deleteStay: id => request(`/stays/${id}`, { method: 'DELETE' }),
  getCategories: () => request('/categories'),
  createCategory: category =>
    request('/categories', { method: 'POST', body: JSON.stringify(category) }),
  deleteCategory: id => request(`/categories/${id}`, { method: 'DELETE' }),
  getOrders: (params = {}) => {
    const query = new URLSearchParams(
      Object.entries(params).filter(([, value]) => value !== '' && value != null),
    );
    return request(`/orders${query.size ? `?${query}` : ''}`, { cache: 'no-store' });
  },
  getReviews: stayId => request(`/reviews?stayId=${encodeURIComponent(stayId)}`, { cache: 'no-store' }),
  getReviewEligibility: stayId =>
    request(`/reviews/eligibility?stayId=${encodeURIComponent(stayId)}`, { cache: 'no-store' }),
  createReview: review => request('/reviews', { method: 'POST', body: JSON.stringify(review) }),
  updateReview: (id, updates) =>
    request(`/reviews/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(updates) }),
  deleteReview: id => request(`/reviews/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  createOrder: order => request('/orders', { method: 'POST', body: JSON.stringify(order) }),
  updateOrder: (id, status) =>
    request(`/orders/${id}/status`, { method: 'PUT', body: JSON.stringify({ status }) }),
  markOrderRefunded: id =>
    request(`/orders/${encodeURIComponent(id)}/refund`, { method: 'PUT' }),
  deleteOrder: id => request(`/orders/${id}`, { method: 'DELETE' }),
  login: credentials => request('/auth/login', {
    method: 'POST',
    body: JSON.stringify(credentials),
  }),
  register: user => request('/auth/register', {
    method: 'POST',
    body: JSON.stringify(user),
  }),
  changePassword: (currentPassword, newPassword) => request('/auth/password', {
    method: 'PUT',
    body: JSON.stringify({ currentPassword, newPassword }),
  }),
  anonymizeAccount: currentPassword => request('/auth/account/delete', {
    method: 'POST',
    body: JSON.stringify({ currentPassword }),
  }),
  getMyHostApplications: () => request('/host-applications/me', { cache: 'no-store' }),
  getHostApplications: status => {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    return request(`/host-applications${query}`, { cache: 'no-store' });
  },
  createHostApplication: application => request('/host-applications', {
    method: 'POST',
    body: JSON.stringify(application),
  }),
  approveHostApplication: id => request(`/host-applications/${encodeURIComponent(id)}/approve`, {
    method: 'POST',
  }),
  rejectHostApplication: (id, reason) => request(`/host-applications/${encodeURIComponent(id)}/reject`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  }),
  updateProfile: profile => request('/auth/profile', {
    method: 'PUT',
    body: JSON.stringify(profile),
  }),
  logoutAll: () => request('/auth/logout-all', { method: 'POST' }),
  getUsers: () => request('/auth/users', { cache: 'no-store' }),
  createUser: user => request('/auth/users', {
    method: 'POST',
    body: JSON.stringify(user),
  }),
  toggleUserLock: (id, isLocked, reason = '') => request(`/auth/users/${encodeURIComponent(id)}/lock`, {
    method: 'PUT',
    body: JSON.stringify({ isLocked, reason }),
  }),
  updateUserRole: (id, role) => request(`/auth/users/${encodeURIComponent(id)}/role`, {
    method: 'PUT',
    body: JSON.stringify({ role }),
  }),
  getAuditLogs: (params = {}) => {
    const query = new URLSearchParams(
      Object.entries(params).filter(([, value]) => value !== '' && value != null),
    );
    return request(`/admin/audit-logs${query.size ? `?${query}` : ''}`, { cache: 'no-store' });
  },
  getConfig: () => request('/config', { cache: 'no-store' }),
  updateAdminConfig: updates => request('/admin/config', {
    method: 'PUT',
    body: JSON.stringify(updates),
  }),
  getVouchers: () => request('/vouchers', { cache: 'no-store' }),
  validateVoucher: payload => request('/vouchers/validate', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  getAdminVouchers: () => request('/admin/vouchers', { cache: 'no-store' }),
  createAdminVoucher: voucher => request('/admin/vouchers', {
    method: 'POST',
    body: JSON.stringify(voucher),
  }),
  updateAdminVoucher: (id, voucher) => request(`/admin/vouchers/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(voucher),
  }),
  toggleAdminVoucher: (id, isActive) => request(`/admin/vouchers/${encodeURIComponent(id)}/toggle`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive }),
  }),
  deleteAdminVoucher: id => request(`/admin/vouchers/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  }),
  exportAuditLogs: async () => {
    const headers = {};
    const token = localStorage.getItem('odauToken');
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(`${API_BASE}/admin/audit-logs/export`, { headers, cache: 'no-store' });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.message || 'Không thể xuất nhật ký bảo mật.');
    }
    return response.text();
  },
};
