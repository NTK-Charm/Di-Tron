(function() {
  const storage = {
    get(key, fallback) {
      try {
        const value = localStorage.getItem(key);
        return value === null ? fallback : JSON.parse(value);
      } catch (error) {
        return fallback;
      }
    },
    set(key, value) {
      localStorage.setItem(key, JSON.stringify(value));
    }
  };

  async function hashPassword(password, salt = null) {
    if (!window.crypto || !window.crypto.subtle || !window.crypto.getRandomValues) {
      throw new Error('Trình duyệt hiện tại không hỗ trợ bảo vệ mật khẩu trong bản demo.');
    }
    const saltBytes = salt ? Uint8Array.from(salt.match(/.{2}/g), byte => parseInt(byte, 16)) : window.crypto.getRandomValues(new Uint8Array(16));
    const keyMaterial = await window.crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
    const derived = await window.crypto.subtle.deriveBits({ name: 'PBKDF2', salt: saltBytes, iterations: 120000, hash: 'SHA-256' }, keyMaterial, 256);
    const hash = Array.from(new Uint8Array(derived), byte => byte.toString(16).padStart(2, '0')).join('');
    const saltHex = Array.from(saltBytes, byte => byte.toString(16).padStart(2, '0')).join('');
    return { salt: saltHex, hash };
  }

  window.OD = {
    get: storage.get,
    set: storage.set,

    async register({
      name,
      email,
      password,
      phone = '',
      role = 'guest'
    }) {
      const normalizedEmail = email.trim().toLowerCase();

      // Thử gọi MongoDB Backend API trước
      if (window.OD_API && typeof window.OD_API.register === 'function') {
        try {
          const apiRes = await window.OD_API.register({ name, email: normalizedEmail, password, phone, role });
          if (apiRes.success && apiRes.user) {
            storage.set('odauSession', normalizedEmail);
            const users = storage.get('odauUsers', []);
            const idx = users.findIndex(u => u.email === normalizedEmail);
            if (idx >= 0) users[idx] = apiRes.user;
            else users.push(apiRes.user);
            storage.set('odauUsers', users);
            if (window.ODLayout) window.ODLayout.notifyStateChange();
            return apiRes.user;
          }
        } catch (apiErr) {
          console.warn('[OD] Gọi MongoDB API thất bại, chuyển về fallback local:', apiErr.message);
          // Nếu backend trả về lỗi trùng email thì ném lỗi
          if (apiErr.message && apiErr.message.includes('đã được đăng ký')) {
            throw apiErr;
          }
        }
      }

      // Fallback local storage
      const users = storage.get('odauUsers', []);
      if (users.some(user => user.email === normalizedEmail)) {
        throw new Error('Email này đã được đăng ký. Hãy đăng nhập hoặc dùng email khác.');
      }
      const credentials = await hashPassword(password);
      const user = {
        name: name.trim(),
        email: normalizedEmail,
        phone: phone.trim(),
        role: role === 'owner' ? 'owner' : (role === 'admin' ? 'admin' : 'guest'),
        passwordHash: credentials.hash,
        passwordSalt: credentials.salt,
        created: new Date().toISOString()
      };
      users.push(user);
      storage.set('odauUsers', users);
      storage.set('odauSession', normalizedEmail);
      if (window.ODLayout) window.ODLayout.notifyStateChange();
      return user;
    },

    async login(email, password) {
      const normalizedEmail = email.trim().toLowerCase();

      // Thử gọi MongoDB Backend API trước
      if (window.OD_API && typeof window.OD_API.login === 'function') {
        try {
          const apiRes = await window.OD_API.login(normalizedEmail, password);
          if (apiRes.success && apiRes.user) {
            storage.set('odauSession', normalizedEmail);
            const users = storage.get('odauUsers', []);
            const idx = users.findIndex(u => u.email === normalizedEmail);
            if (idx >= 0) users[idx] = apiRes.user;
            else users.push(apiRes.user);
            storage.set('odauUsers', users);
            if (window.ODLayout) window.ODLayout.notifyStateChange();
            return apiRes.user;
          }
        } catch (apiErr) {
          console.warn('[OD] Gọi MongoDB API thất bại, chuyển về fallback local:', apiErr.message);
          if (apiErr.message && apiErr.message.includes('không chính xác')) {
            throw apiErr;
          }
        }
      }

      // Fallback local storage
      const user = storage.get('odauUsers', []).find(entry => entry.email === normalizedEmail);
      const credentials = user && user.passwordSalt ? await hashPassword(password, user.passwordSalt) : null;
      if (!user || !credentials || user.passwordHash !== credentials.hash) {
        throw new Error('Email hoặc mật khẩu chưa chính xác.');
      }
      storage.set('odauSession', normalizedEmail);
      if (window.ODLayout) window.ODLayout.notifyStateChange();
      return user;
    },

    currentUser() {
      const email = storage.get('odauSession', null);
      if (!email) return null;
      return storage.get('odauUsers', []).find(user => user.email === email) || { email, name: email.split('@')[0] };
    },

    updateUser(updates) {
      const email = storage.get('odauSession', null);
      const users = storage.get('odauUsers', []);
      const index = users.findIndex(user => user.email === email);
      if (index < 0) throw new Error('Vui lòng đăng nhập để cập nhật hồ sơ.');
      users[index] = {
        ...users[index],
        ...updates
      };
      storage.set('odauUsers', users);

      // Đồng bộ API nếu có
      if (window.OD_API && typeof window.OD_API.updateProfile === 'function') {
        window.OD_API.updateProfile({ email, ...updates }).catch(() => {});
      }

      if (window.ODLayout) window.ODLayout.notifyStateChange();
      return users[index];
    },

    logout() {
      localStorage.removeItem('odauSession');
      localStorage.removeItem('odauToken');
      if (window.ODLayout) window.ODLayout.notifyStateChange();
    },

    addToCart(item) {
      const cart = storage.get('odauCart', []);
      cart.push(item);
      storage.set('odauCart', cart);
      if (window.ODLayout) window.ODLayout.notifyStateChange();
      return cart;
    },

    getStayBlockedDates(stayName, ownerEmail = '') {
      const properties = storage.get('odauAdminStays', []);
      const property = properties.find(item => item.name === stayName
        && (!ownerEmail || String(item.ownerEmail || '').trim().toLowerCase() === ownerEmail.trim().toLowerCase()));
      const resolvedOwnerEmail = String(ownerEmail || property?.ownerEmail || '').trim().toLowerCase();
      const blockedDates = storage.get('odauOwnerBlockedDates', {});
      if (resolvedOwnerEmail) {
        const dates = blockedDates[`${resolvedOwnerEmail}:${stayName}`];
        return Array.isArray(dates) ? dates : [];
      }
      return Object.entries(blockedDates)
        .filter(([key]) => key.endsWith(`:${stayName}`))
        .flatMap(([, dates]) => Array.isArray(dates) ? dates : []);
    },

    getStayUnavailableDates(stayName, ownerEmail = '') {
      const dates = new Set(this.getStayBlockedDates(stayName, ownerEmail));
      storage.get('odauOrders', [])
        .filter(order => (order.stay || order.stayName) === stayName && !['Đã hủy', 'cancelled'].includes(order.status))
        .forEach(order => {
          const arrival = order.arrival || order.checkin;
          const departure = order.departure || order.checkout;
          if (!arrival || !departure || departure < arrival) return;
          const current = new Date(`${arrival}T00:00:00Z`);
          const last = new Date(`${departure}T00:00:00Z`);
          while (current < last) {
            dates.add(current.toISOString().slice(0, 10));
            current.setUTCDate(current.getUTCDate() + 1);
          }
        });
      return [...dates];
    },

    isStayDateBlocked(stayName, date, ownerEmail = '') {
      return this.getStayBlockedDates(stayName, ownerEmail).includes(date);
    },

    isStayDateUnavailable(stayName, date, ownerEmail = '') {
      return this.getStayUnavailableDates(stayName, ownerEmail).includes(date);
    },

    isStayDateRangeAvailable(stayName, arrival, departure, ownerEmail = '') {
      if (!arrival || !departure || departure <= arrival) return false;
      const unavailableDates = new Set(this.getStayUnavailableDates(stayName, ownerEmail));
      const current = new Date(`${arrival}T00:00:00Z`);
      const last = new Date(`${departure}T00:00:00Z`);
      while (current < last) {
        if (unavailableDates.has(current.toISOString().slice(0, 10))) return false;
        current.setUTCDate(current.getUTCDate() + 1);
      }
      return true;
    },

    getStayDepartureMax(stayName, arrival, ownerEmail = '') {
      if (!arrival) return '';
      const nextBlockedDate = this.getStayUnavailableDates(stayName, ownerEmail)
        .filter(date => date >= arrival)
        .sort()[0];
      if (!nextBlockedDate) return '';
      return nextBlockedDate;
    },

    attachStayDatePickers(arrivalInput, departureInput, stayName, ownerEmail = '', isArrivalDateAvailable = () => true) {
      if (!arrivalInput || !departureInput) return;
      const api = this;

      if (!document.querySelector('#odStayDatePickerStyles')) {
        const style = document.createElement('style');
        style.id = 'odStayDatePickerStyles';
        style.textContent = `
          .od-date-picker { position: relative; }
          .od-date-picker input { cursor: pointer; }
          .od-date-calendar { position: absolute; z-index: 20; top: calc(100% + 6px); left: 0; width: min(320px, 90vw); padding: 14px; border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-surface); box-shadow: 0 12px 30px rgba(0,0,0,.16); }
          .od-date-calendar[hidden] { display: none; }
          .od-date-calendar-header { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 12px; }
          .od-date-calendar-header button { border: 1px solid var(--color-border); border-radius: 6px; background: var(--color-surface); color: var(--color-text); width: 32px; height: 32px; }
          .od-date-calendar-header select { min-width: 0; height: 34px; border: 1px solid var(--color-border); border-radius: 6px; background: var(--color-surface); color: var(--color-text); padding: 0 5px; }
          .od-date-calendar-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; }
          .od-date-calendar-grid span { text-align: center; color: var(--color-muted); font-size: 11px; font-weight: 700; padding: 5px 0; }
          .od-date-calendar-grid button { min-width: 0; aspect-ratio: 1; border: 0; border-radius: 6px; background: transparent; color: var(--color-text); }
          .od-date-calendar-grid button:not(:disabled):hover { background: var(--color-soft); }
          .od-date-calendar-grid button:disabled { color: var(--color-muted); opacity: .35; text-decoration: line-through; }
          .od-date-calendar-grid button.selected { background: var(--color-primary); color: var(--color-primary-contrast); }
        `;
        document.head.append(style);
      }

      let unavailableDates = new Set(api.getStayUnavailableDates(stayName, ownerEmail));
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
      const pickers = [];

      const formatDate = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      const dateFromKey = key => {
        const [year, month, day] = key.split('-').map(Number);
        return new Date(year, month - 1, day);
      };

      [arrivalInput, departureInput].forEach((input, index) => {
        const wrapper = document.createElement('div');
        wrapper.className = 'od-date-picker';
        input.parentNode.insertBefore(wrapper, input);
        wrapper.append(input);
        input.type = 'text';
        input.readOnly = true;
        input.inputMode = 'none';
        input.placeholder = 'Chọn ngày';
        input.setAttribute('aria-haspopup', 'dialog');

        const calendar = document.createElement('div');
        calendar.className = 'od-date-calendar';
        calendar.hidden = true;
        calendar.setAttribute('role', 'dialog');
        calendar.setAttribute('aria-label', index === 0 ? 'Chọn ngày nhận phòng' : 'Chọn ngày trả phòng');
        wrapper.append(calendar);

        const picker = { input, wrapper, calendar, month: new Date(today.getFullYear(), today.getMonth(), 1), index };
        pickers.push(picker);

        function render() {
          const year = picker.month.getFullYear();
          const month = picker.month.getMonth();
          const monthName = new Intl.DateTimeFormat('vi-VN', { month: 'long' }).format(picker.month);
          const weekdays = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
          const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7;
          const days = new Date(year, month + 1, 0).getDate();
          const minimum = index === 0 ? todayKey : arrivalInput.value || todayKey;
          const latestDeparture = index === 1 && arrivalInput.value
            ? api.getStayDepartureMax(stayName, arrivalInput.value, ownerEmail)
            : '';
          const cells = weekdays.map(day => `<span>${day}</span>`);
          for (let blank = 0; blank < firstWeekday; blank += 1) cells.push('<span></span>');
          for (let day = 1; day <= days; day += 1) {
            const date = formatDate(new Date(year, month, day));
            const invalidOrder = index === 1 && date <= arrivalInput.value;
            const invalidRange = index === 1 && latestDeparture && date > latestDeparture;
            const disabled = date < minimum
              || (index === 0 && unavailableDates.has(date))
              || (index === 0 && !isArrivalDateAvailable(date))
              || invalidOrder
              || invalidRange;
            const selected = input.value === date ? ' selected' : '';
            cells.push(`<button type="button" data-date="${date}" class="${selected.trim()}" ${disabled ? 'disabled' : ''} aria-label="${date}">${day}</button>`);
          }

          const monthOptions = Array.from({ length: 12 }, (_, monthIndex) => {
            const label = new Intl.DateTimeFormat('vi-VN', { month: 'long' }).format(new Date(year, monthIndex, 1));
            return `<option value="${monthIndex}" ${monthIndex === month ? 'selected' : ''}>${label}</option>`;
          }).join('');
          const yearOptions = Array.from({ length: 11 }, (_, offset) => {
            const optionYear = today.getFullYear() + offset;
            return `<option value="${optionYear}" ${optionYear === year ? 'selected' : ''}>${optionYear}</option>`;
          }).join('');
          calendar.innerHTML = `<div class="od-date-calendar-header"><button type="button" data-month="-1" aria-label="Tháng trước">‹</button><select data-select-month aria-label="Chọn tháng">${monthOptions}</select><select data-select-year aria-label="Chọn năm">${yearOptions}</select><button type="button" data-month="1" aria-label="Tháng sau">›</button></div><div class="od-date-calendar-grid">${cells.join('')}</div>`;
          const previousButton = calendar.querySelector('[data-month="-1"]');
          if (year < today.getFullYear() || (year === today.getFullYear() && month <= today.getMonth())) {
            previousButton.disabled = true;
          }
        }
        picker.render = render;

        input.addEventListener('click', () => {
          pickers.forEach(item => { item.calendar.hidden = item !== picker; });
          const selectedDate = input.value ? dateFromKey(input.value) : today;
          picker.month = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);
          render();
        });
        input.addEventListener('keydown', event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            input.click();
          }
        });
        calendar.addEventListener('click', event => {
          const monthButton = event.target.closest('button[data-month]');
          if (monthButton) {
            picker.month.setMonth(picker.month.getMonth() + Number(monthButton.dataset.month));
            render();
            return;
          }
          const dateButton = event.target.closest('button[data-date]');
          if (!dateButton || dateButton.disabled) return;
          input.value = dateButton.dataset.date;
          calendar.hidden = true;
          input.dispatchEvent(new Event('change', { bubbles: true }));
          if (index === 0) {
            const selectedDate = dateFromKey(input.value);
            pickers[1].month = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);
            pickers[1].input.click();
          }
        });
        calendar.addEventListener('change', event => {
          if (!event.target.matches('[data-select-month], [data-select-year]')) return;
          const selectedMonth = Number(calendar.querySelector('[data-select-month]').value);
          const selectedYear = Number(calendar.querySelector('[data-select-year]').value);
          picker.month = new Date(selectedYear, selectedMonth, 1);
          render();
        });
        input.addEventListener('change', () => pickers.forEach(item => {
          if (!item.calendar.hidden) {
            item.month = new Date(today.getFullYear(), today.getMonth(), 1);
            render();
          }
        }));
      });

      document.addEventListener('click', event => {
        if (!pickers.some(picker => picker.wrapper.contains(event.target))) {
          pickers.forEach(picker => { picker.calendar.hidden = true; });
        }
      });
      window.addEventListener('storage', event => {
        if (event.key !== 'odauOrders' && event.key !== 'odauOwnerBlockedDates') return;
        unavailableDates = new Set(api.getStayUnavailableDates(stayName, ownerEmail));
        pickers.forEach(picker => {
          if (!picker.calendar.hidden) picker.render();
        });
      });
    },

    escape(value) {
      return String(value ?? '').replace(/[&<>"']/g, character => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      })[character]);
    }
  };
})();
