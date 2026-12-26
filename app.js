(function () {
  'use strict';

  const THEME_KEY = 'taskflow365_theme';
  let bannerDismissed = false;
  let currentView = 'dashboard';
  let taskViewMode = 'list';
  let sortState = { key: 'id', dir: 'desc' };
  let selectedTaskIds = new Set();

  const STATUS_LABELS = {
    todo: 'Late',
    in_progress: 'In process',
    review: 'On hold',
    done: 'Done'
  };
  const PRIORITY_LABELS = {
    low: 'Thấp',
    medium: 'Trung bình',
    high: 'Cao',
    urgent: 'Khẩn cấp'
  };
  const PRIORITY_WEIGHT = { urgent: 4, high: 3, medium: 2, low: 1 };

  // Helper: date math (local YYYY-MM-DD)
  function toYMD(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  function addDays(base, days) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
    d.setDate(d.getDate() + days);
    return toYMD(d);
  }
  function parseYMD(str) {
    if (!str) return null;
    const [y, m, d] = str.split('-').map(Number);
    if (!y || !m || !d) return null;
    return new Date(y, m - 1, d);
  }
  function formatDateVN(str) {
    const d = parseYMD(str);
    if (!d) return '—';
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  }
  function daysDiffFromToday(str) {
    const target = parseYMD(str);
    if (!target) return 9999;
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((target - today) / 86400000);
  }
  function currentMonthKey() {
    const n = new Date();
    return `${String(n.getMonth() + 1).padStart(2, '0')}/${n.getFullYear()}`;
  }
  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  // Ảnh đại diện (nếu có) hoặc chữ viết tắt trên nền màu
  function avatarHTML(member, size = 26) {
    const photo = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(member.avatar || '') ? `<img src="${member.avatar}" alt="" />` : esc(initials(member.name));
    return `<span class="avatar" title="${esc(member.name)}" style="width:${size}px;height:${size}px;font-size:${Math.max(9, Math.round(size * 0.4))}px;background:${esc(member.color)}">${photo}</span>`;
  }
  function initials(name) {
    const parts = String(name || '?').trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  let state = emptyState();

  function showToast(msg, type = 'info') {
    const stack = document.getElementById('toast-stack');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s';
      setTimeout(() => el.remove(), 260);
    }, 3200);
  }

  // Deadline classification
  function getDeadlineStatus(task, soonDays) {
    if (task.status === 'done') return 'done';
    if (!task.dueDate) return 'nodue';
    const diff = daysDiffFromToday(task.dueDate);
    if (diff < 0) return 'overdue';
    if (diff <= soonDays) return 'soon';
    return 'ontrack';
  }

  // Trạng thái hiển thị: việc In process quá hạn thì tự nằm ở Late. Không ghi vào dữ liệu,
  // nên gia hạn là việc trở về trạng thái cũ. Done và On hold giữ nguyên.
  function shownStatus(task) {
    return task.status === 'in_progress' && getDeadlineStatus(task, 0) === 'overdue' ? 'todo' : task.status;
  }
  function statusToast(task, text) {
    if (task.status === 'in_progress' && shownStatus(task) === 'todo') showToast(`${task.id} đang quá hạn nên nằm ở Late. Gia hạn để đưa về In process.`, 'info');
    else showToast(text, 'success');
  }

  function deadlineBadgeHTML(task, soonDays) {
    const ds = getDeadlineStatus(task, soonDays);
    if (ds === 'done') return `<span class="badge badge-success">Done${task.completedDate ? ` ${formatDateVN(task.completedDate)}` : ''}</span>`;
    if (ds === 'nodue') return `<span class="badge badge-neutral">Chưa có hạn</span>`;
    const diff = daysDiffFromToday(task.dueDate);
    if (ds === 'overdue') return `<span class="badge badge-danger">Quá hạn ${Math.abs(diff)} ngày</span>`;
    if (ds === 'soon') return `<span class="badge badge-warning">${diff === 0 ? 'Hôm nay' : `Còn ${diff} ngày`}</span>`;
    return `<span class="badge badge-neutral">Còn ${diff} ngày</span>`;
  }

  function priorityBadgeHTML(p) {
    const cls = p === 'urgent' ? 'badge-danger' : p === 'high' ? 'badge-warning' : p === 'medium' ? 'badge-info' : 'badge-neutral';
    return `<span class="badge ${cls}">${PRIORITY_LABELS[p] || p}</span>`;
  }

  function getMember(id) {
    return state.members.find(m => m.id === id) || { id: id || '', name: 'Chưa gán', email: '', role: '', color: '#64748b' };
  }

  // Một việc có thể có nhiều người phụ trách ngang nhau: assigneeIds là 'mã,mã'.
  // assigneeId luôn là người đầu danh sách, để trang phiên bản cũ còn mở vẫn đọc và sửa được
  const assigneesOf = (t) => (t.assigneeIds || '').split(',').filter(id => state.members.some(m => m.id === id));
  const isAssigned = (t, id) => id === '' ? !assigneesOf(t).length : assigneesOf(t).includes(id);
  const assigneeNames = (t) => assigneesOf(t).map(id => getMember(id).name).join(', ') || getMember('').name;
  function setAssignees(t, ids) {
    t.assigneeIds = ids.join(',');
    t.assigneeId = ids[0] || '';
  }
  function assigneesHTML(t, size = 26) {
    const people = assigneesOf(t).map(getMember);
    if (!people.length) people.push(getMember(''));
    const label = people.length > 2 ? `${people[0].name} +${people.length - 1}` : assigneeNames(t);
    return `<div class="assignee-cell" title="${esc(assigneeNames(t))}"><span class="avatar-stack">${people.map(m => avatarHTML(m, size)).join('')}</span><span class="assignee-names">${esc(label)}</span></div>`;
  }

  // Đổi trạng thái ngoài form: bấm Done thì ghi luôn ngày hoàn thành là hôm nay
  function setStatus(task, status) {
    if (status === 'done') {
      if (task.status !== 'done') task.completedDate = toYMD(new Date());
      task.progress = 100;
    } else {
      if (task.completedDate) task.completedDate = '';
      if (task.progress === 100) task.progress = 80;
    }
    task.status = status;
  }

  // Người đã nghỉ: không còn trong thống kê, danh sách giao việc và email; việc cũ vẫn giữ tên
  const activeMembers = () => state.members.filter(m => !m.inactive);
  const retiredMembers = () => state.members.filter(m => m.inactive);

  // Populate dropdowns
  function populateSelects() {
    const memberOpts = activeMembers().map(m => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('');
    const retiredOpts = retiredMembers().map(m => `<option value="${esc(m.id)}">${esc(m.name)} (đã nghỉ)</option>`).join('');

    const setKeepVal = (id, html) => {
      const el = document.getElementById(id);
      if (!el) return;
      const prev = el.value;
      el.innerHTML = html;
      if ([...el.options].some(o => o.value === prev)) el.value = prev;
    };

    setKeepVal('dash-assignee-filter', `<option value="all">Tất cả thành viên</option>${memberOpts}`);
    setKeepVal('task-assignee-filter', `<option value="all">Mọi người</option>${memberOpts}<option value="">Chưa gán</option>${retiredOpts}`);
    setKeepVal('email-target', `<option value="all">Toàn bộ nhóm</option>` + activeMembers().map(m => `<option value="${esc(m.id)}">${esc(m.name)} (${esc(m.email)})</option>`).join(''));
  }

  // ---------------- HIỂN THỊ NHƯ APP TRÊN ĐIỆN THOẠI ----------------
  // iPhone không phải lúc nào cũng theo CSS overscroll-behavior và thẻ viewport, nên chặn thêm bằng thao tác chạm
  if (navigator.maxTouchPoints > 0) {
    const appMode = document.documentElement.classList.contains('app-mode');
    let start = null;
    let blocked = false;
    // Còn phần nào cuộn tiếp được theo hướng kéo không: khung cuộn bên trong trước, rồi tới cả trang.
    // Khung nổi (form, menu) thì dừng ở đó, để trang phía sau không trôi theo
    const canScroll = (el, dy) => {
      for (; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
        const css = getComputedStyle(el);
        const room = dy > 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1;
        if (/auto|scroll/.test(css.overflowY) && room) return true;
        if (css.position === 'fixed') return false;
      }
      const page = document.scrollingElement;
      return dy > 0 ? page.scrollTop > 0 : page.scrollTop + window.innerHeight < page.scrollHeight - 1;
    };
    document.addEventListener('touchstart', (e) => {
      start = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
      blocked = false;
    }, { passive: true });
    document.addEventListener('touchmove', (e) => {
      if (e.touches.length > 1) {
        if (appMode && e.cancelable) e.preventDefault();
        return;
      }
      if (start) {
        const dx = e.touches[0].clientX - start.x, dy = e.touches[0].clientY - start.y;
        if (!dx && !dy) return;
        start = null;
        blocked = Math.abs(dy) > Math.abs(dx) && !e.target.closest('input[type="range"]') && !canScroll(e.target, dy);
      }
      if (blocked && e.cancelable) e.preventDefault();
    }, { passive: false });
    // Sự kiện riêng của Safari khi thu phóng bằng hai ngón
    if (appMode) ['gesturestart', 'gesturechange'].forEach(type => document.addEventListener(type, (e) => e.preventDefault(), { passive: false }));
  }

  // Theme
  // Màu thanh trạng thái của điện thoại theo màu thanh đầu trang
  function paintStatusBar() {
    document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue('--bg-elevated').trim();
  }
  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark') document.documentElement.classList.add('dark');
    document.getElementById('theme-toggle').textContent = document.documentElement.classList.contains('dark') ? '☀' : '☾';
    paintStatusBar();
  }
  document.getElementById('theme-toggle').addEventListener('click', () => {
    const isDark = document.documentElement.classList.toggle('dark');
    localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
    document.getElementById('theme-toggle').textContent = isDark ? '☀' : '☾';
    paintStatusBar();
  });

  // Navigation
  const MORE_VIEWS = ['team', 'email', 'sync']; // các phần nằm trong tab Tiện ích khác
  const isPhone = () => window.matchMedia('(max-width: 640px)').matches;
  function switchView(view) {
    currentView = view;
    document.querySelectorAll('.nav-tab, #more-menu button').forEach(btn => btn.classList.toggle('active', btn.dataset.view === view));
    document.getElementById('nav-more').classList.toggle('active', MORE_VIEWS.includes(view));
    document.querySelectorAll('.view').forEach(sec => sec.classList.toggle('active', sec.id === `view-${view}`));
    document.body.dataset.view = view;
    renderAll();
    if (isPhone()) window.scrollTo(0, 0);
  }
  document.querySelectorAll('.nav-tab[data-view]').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  // Menu Tiện ích khác: rê chuột vào thì mở, trên điện thoại hoặc bàn phím thì bấm để mở
  const moreBtn = document.getElementById('nav-more');
  const moreMenu = document.getElementById('more-menu');
  let moreCloseTimer = 0;
  let moreByHover = false;
  function toggleMoreMenu(open, byHover = false) {
    clearTimeout(moreCloseTimer);
    moreByHover = open && byHover;
    moreMenu.hidden = !open;
    moreBtn.setAttribute('aria-expanded', String(open));
    if (!open) return;
    const tab = moreBtn.getBoundingClientRect();
    // Trên điện thoại thanh tab nằm ở đáy màn hình nên menu mở lên phía trên
    const below = tab.bottom + 6 + moreMenu.offsetHeight <= window.innerHeight;
    moreMenu.style.top = `${below ? tab.bottom + 6 : tab.top - 6 - moreMenu.offsetHeight}px`;
    moreMenu.style.left = `${Math.max(8, Math.min(tab.left, document.documentElement.clientWidth - moreMenu.offsetWidth - 8))}px`;
  }
  [moreBtn, moreMenu].forEach(el => {
    el.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'mouse') return;
      clearTimeout(moreCloseTimer);
      if (moreMenu.hidden) toggleMoreMenu(true, true);
    });
    el.addEventListener('pointerleave', (e) => {
      // Chờ một chút để kịp đưa chuột từ tab xuống menu
      if (e.pointerType === 'mouse') moreCloseTimer = setTimeout(() => toggleMoreMenu(false), 250);
    });
  });
  // Chuột vừa rê vào đã mở menu, nên cú bấm ngay sau đó giữ menu mở chứ không đóng lại
  moreBtn.addEventListener('click', () => toggleMoreMenu(moreMenu.hidden || moreByHover));
  moreMenu.addEventListener('click', (e) => {
    const item = e.target.closest('[data-view]');
    if (!item) return;
    toggleMoreMenu(false);
    switchView(item.dataset.view);
  });
  moreBtn.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown') return;
    e.preventDefault();
    toggleMoreMenu(true);
    moreMenu.querySelector('button').focus();
  });
  moreMenu.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...moreMenu.querySelectorAll('button')];
    const step = e.key === 'ArrowDown' ? 1 : -1;
    items[(items.indexOf(document.activeElement) + step + items.length) % items.length].focus();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || moreMenu.hidden) return;
    if (moreMenu.contains(document.activeElement)) moreBtn.focus();
    toggleMoreMenu(false);
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('#nav-more, #more-menu')) toggleMoreMenu(false); });
  document.querySelector('.nav-tabs').addEventListener('scroll', () => toggleMoreMenu(false));
  window.addEventListener('resize', () => toggleMoreMenu(false));

  // Modals
  function openModal(id) { document.getElementById(id).classList.add('open'); }
  function closeModal(id) { document.getElementById(id).classList.remove('open'); }
  document.querySelectorAll('[data-close]').forEach(btn => {
    btn.addEventListener('click', () => closeModal(btn.dataset.close));
  });
  document.querySelectorAll('.modal-backdrop').forEach(bd => {
    // Chỉ đóng khi cả nhấn và thả chuột đều ở nền: kéo bôi đen chữ rồi thả ra ngoài khung thì giữ nguyên
    let pressed = false;
    bd.addEventListener('mousedown', (e) => { pressed = e.target === bd; });
    bd.addEventListener('mouseup', (e) => { if (e.target !== bd) pressed = false; });
    bd.addEventListener('click', (e) => { if (pressed && e.target === bd) bd.classList.remove('open'); });
  });

  // Banner & Alerts
  function updateAlertsAndBanner() {
    const soonDays = Number(state.emailConfig.soonDays || 7);
    const overdue = state.tasks.filter(t => getDeadlineStatus(t, soonDays) === 'overdue').length;
    const soon = state.tasks.filter(t => getDeadlineStatus(t, soonDays) === 'soon').length;

    const mk = currentMonthKey();
    const sentThisMonth = (state.reminderHistory || []).some(h => h.month === mk);
    const banner = document.getElementById('monthly-banner');
    if (!bannerDismissed && !sentThisMonth && (overdue > 0 || soon > 0)) {
      document.getElementById('banner-text').textContent =
        `Có ${overdue} việc quá hạn và ${soon} việc gần đến hạn (${soonDays} ngày tới) chưa được gửi email nhắc.`;
      banner.style.display = 'flex';
    } else {
      banner.style.display = 'none';
    }
  }
  document.getElementById('banner-open-email').addEventListener('click', () => switchView('email'));
  document.getElementById('banner-dismiss').addEventListener('click', () => {
    bannerDismissed = true;
    document.getElementById('monthly-banner').style.display = 'none';
  });

  // ---------------- RENDER DASHBOARD ----------------
  // Giai đoạn: tính theo hạn hoàn thành, việc không có hạn thì theo ngày bắt đầu.
  // Việc không có cả hai ngày chỉ hiện khi xem tất cả.
  function inPeriod(task, period) {
    if (period === 'all') return true;
    const date = task.dueDate || task.startDate || '';
    const today = toYMD(new Date());
    if (date.slice(0, 4) !== today.slice(0, 4)) return false;
    const month = Number(date.slice(5, 7)), thisMonth = Number(today.slice(5, 7));
    if (period === 'month') return month === thisMonth;
    if (period === 'quarter') return Math.ceil(month / 3) === Math.ceil(thisMonth / 3);
    return true;
  }

  function renderDashboard() {
    const assigneeFilter = document.getElementById('dash-assignee-filter').value;
    const soonDays = Number(document.getElementById('dash-soon-days').value || 7);

    const filtered = state.tasks.filter(t => {
      if (assigneeFilter !== 'all' && !isAssigned(t, assigneeFilter)) return false;
      return true;
    });

    const total = filtered.length;
    const done = filtered.filter(t => t.status === 'done').length;
    const inProg = filtered.filter(t => shownStatus(t) === 'in_progress').length;
    const late = filtered.filter(t => shownStatus(t) === 'todo').length;
    const soon = filtered.filter(t => getDeadlineStatus(t, soonDays) === 'soon').length;
    const pct = total ? Math.round((done / total) * 100) : 0;

    document.getElementById('kpi-grid').innerHTML = `
      <button class="kpi-card" data-kpi="all">
        <div class="kpi-label">Tổng công việc</div>
        <div class="kpi-value">${total}</div>
        <div class="kpi-meta"><span class="badge badge-success">${pct}% hoàn thành</span> ${done}/${total} việc</div>
      </button>
      <button class="kpi-card" data-kpi="in_progress">
        <div class="kpi-label">Đang thực hiện</div>
        <div class="kpi-value" style="color:var(--primary);">${inProg}</div>
        <div class="kpi-meta">Theo sát tiến độ</div>
      </button>
      <button class="kpi-card warning" data-kpi="soon">
        <div class="kpi-label">Sắp đến hạn (${soonDays} ngày)</div>
        <div class="kpi-value">${soon}</div>
        <div class="kpi-meta">Cần nhắc nhở sớm</div>
      </button>
      <button class="kpi-card danger" data-kpi="todo">
        <div class="kpi-label">Đang quá hạn</div>
        <div class="kpi-value">${late}</div>
        <div class="kpi-meta">Ưu tiên xử lý sớm</div>
      </button>
    `;
    // Mở tab Công việc với đúng nhóm việc vừa bấm
    const openTasks = (status, deadline) => {
      document.getElementById('task-search').value = '';
      document.getElementById('task-assignee-filter').value = assigneeFilter;
      document.getElementById('task-status-filter').value = status;
      document.getElementById('task-deadline-filter').value = deadline;
      document.getElementById('task-period-filter').value = 'all';
      switchView('tasks');
    };
    document.querySelectorAll('.kpi-card').forEach(card => {
      card.addEventListener('click', () => {
        const k = card.dataset.kpi;
        if (k === 'soon') openTasks('all', 'soon');
        else openTasks(k, 'all');
      });
    });

    // Status Donut SVG
    const statusSeries = [
      { key: 'done', label: 'Done', color: 'var(--success)', count: filtered.filter(t => t.status === 'done').length },
      { key: 'in_progress', label: 'In process', color: 'var(--primary)', count: filtered.filter(t => shownStatus(t) === 'in_progress').length },
      { key: 'review', label: 'On hold', color: 'var(--warning)', count: filtered.filter(t => t.status === 'review').length },
      { key: 'todo', label: 'Late', color: 'var(--danger)', count: filtered.filter(t => shownStatus(t) === 'todo').length }
    ];
    const r = 62;
    const point = (share) => `${80 + r * Math.sin(share * 2 * Math.PI)} ${80 - r * Math.cos(share * 2 * Math.PI)}`;
    let from = 0;
    const segments = total > 0 ? statusSeries.map(s => {
      if (s.count === 0) return '';
      const start = from;
      from += s.count / total;
      // Một trạng thái chiếm 100% thì cung không được khép kín hẳn, nếu không trình duyệt sẽ không vẽ
      const end = Math.min(from, start + 0.9999);
      return `<path class="donut-seg" data-status="${s.key}" d="M ${point(start)} A ${r} ${r} 0 ${end - start > 0.5 ? 1 : 0} 1 ${point(end)}" fill="none" stroke="${s.color}" stroke-width="32"/>`;
    }).join('') : `<circle cx="80" cy="80" r="${r}" fill="none" stroke="var(--bg-subtle)" stroke-width="32"/>`;

    document.getElementById('status-donut').innerHTML = `
      <div class="donut-layout">
        <svg width="160" height="160" viewBox="0 0 160 160" role="img" aria-label="Biểu đồ tròn phân bổ trạng thái">
          ${segments}
          <text x="80" y="75" text-anchor="middle" fill="var(--text)" font-size="24" font-weight="700" class="tabular" id="donut-pct">${pct}%</text>
          <text x="80" y="96" text-anchor="middle" fill="var(--text-muted)" font-size="12" id="donut-label">Hoàn thành</text>
        </svg>
        <div class="donut-stats">
          ${statusSeries.map(s => `
            <button type="button" class="donut-stat-row" data-status="${s.key}" title="Xem việc ${s.label}">
              <span class="legend-item"><i class="legend-swatch" style="background:${s.color}"></i>${s.label}</span>
              <strong class="tabular">${s.count}</strong>
            </button>
          `).join('')}
        </div>
      </div>
    `;

    // Rê chuột vào một phần biểu đồ hoặc dòng chú thích: cả hai cùng sáng, ở giữa hiện tỷ lệ của phần đó
    const donut = document.querySelector('#status-donut .donut-layout');
    const highlight = (key) => {
      const s = total > 0 && statusSeries.find(x => x.key === key);
      donut.classList.toggle('hovering', Boolean(s));
      donut.querySelectorAll('[data-status]').forEach(el => el.classList.toggle('on', Boolean(s) && el.dataset.status === key));
      document.getElementById('donut-pct').textContent = `${s ? Math.round((s.count / total) * 100) : pct}%`;
      document.getElementById('donut-label').textContent = s ? s.label : 'Hoàn thành';
    };
    donut.addEventListener('mouseover', (e) => highlight(e.target.closest('[data-status]')?.dataset.status));
    donut.addEventListener('mouseleave', () => highlight());
    donut.addEventListener('click', (e) => {
      const part = e.target.closest('[data-status]');
      if (part) openTasks(part.dataset.status, 'all');
    });

    // Member workload chart. Riêng biểu đồ này xếp u7 ngay trên u6; các danh sách khác giữ thứ tự gốc
    const chartMembers = activeMembers();
    const period = document.getElementById('member-period').value;
    const yIdx = chartMembers.findIndex(m => m.id === 'u7');
    const hIdx = chartMembers.findIndex(m => m.id === 'u6');
    if (hIdx >= 0 && yIdx > hIdx) chartMembers.splice(hIdx, 0, ...chartMembers.splice(yIdx, 1));
    const memberRows = chartMembers.map(m => {
      const list = filtered.filter(t => isAssigned(t, m.id) && inPeriod(t, period));
      return {
        member: m,
        total: list.length,
        done: list.filter(t => t.status === 'done').length,
        over: list.filter(t => getDeadlineStatus(t, soonDays) === 'overdue').length,
        soon: list.filter(t => getDeadlineStatus(t, soonDays) === 'soon').length,
        on: list.filter(t => getDeadlineStatus(t, soonDays) === 'ontrack').length
      };
    });
    const maxMem = Math.max(1, ...memberRows.map(r => r.total));
    document.getElementById('member-chart').innerHTML = memberRows.map(r => {
      const scale = (n) => (n / maxMem) * 100;
      return `
        <div class="chart-row" data-member="${esc(r.member.id)}" title="${esc(r.member.name)}: ${r.total} việc (${r.over} quá hạn)">
          <div class="chart-name">
            ${avatarHTML(r.member, 22)}
            <span>${esc(r.member.name)}</span>
          </div>
          <div class="stacked-track">
            <div class="stacked-seg" style="width:${scale(r.done)}%;background:var(--success)"></div>
            <div class="stacked-seg" style="width:${scale(r.on)}%;background:var(--primary)"></div>
            <div class="stacked-seg" style="width:${scale(r.soon)}%;background:var(--warning)"></div>
            <div class="stacked-seg" style="width:${scale(r.over)}%;background:var(--danger)"></div>
          </div>
          <div class="tabular" style="text-align:right;font-size:12px;font-weight:600;color:${r.over ? 'var(--danger)' : 'var(--text-secondary)'};">${r.total}${r.over ? ` (${r.over}!)` : ''}</div>
        </div>
      `;
    }).join('');
    document.getElementById('member-note').textContent = period === 'all' ? '' : 'Tính theo hạn hoàn thành. Việc không có hạn tính theo ngày bắt đầu.';
    document.querySelectorAll('#member-chart .chart-row').forEach(row => {
      row.addEventListener('click', () => {
        document.getElementById('task-assignee-filter').value = row.dataset.member;
        document.getElementById('task-status-filter').value = 'all';
        document.getElementById('task-deadline-filter').value = 'all';
        document.getElementById('task-period-filter').value = period;
        switchView('tasks');
      });
    });

    // Monthly deadline bar chart (6 months: -2 to +3)
    const now = new Date();
    const months = [];
    for (let i = -2; i <= 3; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const list = filtered.filter(t => (t.dueDate || '').startsWith(key));
      months.push({
        label: `T${d.getMonth() + 1}/${String(d.getFullYear()).slice(2)}`,
        isCurrent: i === 0,
        done: list.filter(t => t.status === 'done').length,
        over: list.filter(t => getDeadlineStatus(t, soonDays) === 'overdue').length,
        open: list.filter(t => t.status !== 'done' && getDeadlineStatus(t, soonDays) !== 'overdue').length,
        total: list.length
      });
    }
    const maxMonth = Math.max(2, ...months.map(m => m.total));
    document.getElementById('monthly-chart').innerHTML = months.map(m => {
      const parts = [['Quá hạn', m.over, 'danger'], ['Còn hạn', m.open, 'primary'], ['Hoàn thành', m.done, 'success']].filter(([, n]) => n > 0);
      // Đoạn quá thấp thì không ghi số bên trong
      const segs = parts.map(([, n, color]) => `<div class="month-seg" style="flex-grow:${n};background:var(--${color})">${n / maxMonth >= 0.08 ? n : ''}</div>`).join('');
      const detail = parts.length ? parts.map(([label, n]) => `${label}: ${n}`).join(', ') : 'Không có việc';
      return `
        <div class="month-col${m.isCurrent ? ' current' : ''}" title="${m.label}. ${detail}">
          <div class="month-plot">
            <strong class="tabular${m.total ? '' : ' zero'}">${m.total}</strong>
            <div class="month-bar" style="height:calc((100% - 24px) * ${m.total / maxMonth})">${segs}</div>
          </div>
          <div class="month-label">${m.label}</div>
        </div>`;
    }).join('');

    renderCompleted(filtered, assigneeFilter);
    renderActivity();
  }

  // ----- Thẻ "Hoạt động gần đây" -----
  const FIELD_LABELS = {
    title: 'tên việc', description: 'mô tả', notes: 'ghi chú', assigneeId: 'người phụ trách', assigneeIds: 'người phụ trách', collaborators: 'người phối hợp',
    status: 'trạng thái', priority: 'mức ưu tiên', startDate: 'ngày bắt đầu', dueDate: 'hạn hoàn thành', completedDate: 'ngày hoàn thành',
    progress: 'tiến độ', name: 'tên', email: 'email', role: 'vai trò', color: 'màu', inactive: 'trạng thái làm việc',
    memberId: 'người vắng mặt', memberIds: 'người trực', type: 'loại lịch', fromDate: 'từ ngày', toDate: 'đến ngày', note: 'ghi chú'
  };
  const STATUS_COLORS = { done: 'var(--success)', in_progress: 'var(--primary)', review: 'var(--warning)', todo: 'var(--danger)' };
  let activityLimit = 30;
  // Chỉ hiện 60 ngày gần nhất; nhật ký cũ hơn vẫn được lưu và mở bằng nút ở cuối danh sách
  const ACTIVITY_DAYS = 60;
  let showOldActivity = false;

  // Gom nhật ký của mọi người. Thay đổi từ trước khi có nhật ký chỉ biết giá trị mới, không biết giá trị cũ.
  function collectActivity() {
    if (!own) return [];
    const files = [...[...changeFiles.values()].map(f => f.data.entries), own.entries];
    const baseFlat = flatten(base, true);
    const events = new Map();
    const names = new Map();
    const itemKey = (k) => k.split(SEP).slice(0, 2).join(SEP);
    const logged = new Set();
    files.forEach(entries => Object.entries(entries).forEach(([k, e]) => {
      if (!k.startsWith('log' + SEP)) return;
      logged.add(`${e.v.key}@${e.t}`);
      if (e.v.name) names.set(e.v.key, e.v.name);
      events.set(k, { t: e.t, by: e.by, ...e.v });
    }));
    files.forEach(entries => Object.entries(entries).forEach(([k, e]) => {
      const [col, , field, sub] = k.split(SEP);
      if (col !== 'members' && col !== 'tasks') return;
      const key = itemKey(k);
      if (field === 'title' || field === 'name') names.set(key, names.get(key) || e.v);
      if (e.quiet || !e.t || !e.by || logged.has(`${key}@${e.t}`) || REMOVED_FIELDS.includes(field)) return;
      const inBase = baseFlat.has(key + SEP + (col === 'tasks' ? 'title' : 'name'));
      let ev = { t: e.t, by: e.by, key, field, to: shortText(e.v) };
      if (field === '_del') ev = { ...ev, to: undefined };
      else if (field === 'comments') {
        // Mã ghi chú có giờ tạo: khác giờ lưu nghĩa là web chỉ sửa tên người viết
        if (Math.abs(Number(sub.slice(1, 14)) - e.t) > 60000) return;
        ev.to = shortText(e.v.text);
      } else if (!inBase && entries[key + SEP + (col === 'tasks' ? 'createdDate' : 'email')]?.t === e.t) ev = { ...ev, field: '_new', to: undefined };
      else if (field === 'inactive' || field === 'progress' || field === 'completedDate') return;
      else if (typeof e.v === 'string' && baseFlat.has(k) && toMs(String(baseFlat.get(k))) === e.v) return;
      events.set(`${ev.key}@${ev.t}@${ev.field}${ev.field === 'comments' ? sub : ''}`, ev);
    }));
    const current = new Map([...state.tasks.map(t => [`tasks${SEP}${t.id}`, t.title]), ...state.members.map(m => [`members${SEP}${m.id}`, m.name])]);
    return [...events.values()]
      .map(ev => ({ ...ev, exists: current.has(ev.key), name: current.get(ev.key) || names.get(ev.key) || baseFlat.get(ev.key + SEP + 'title') || baseFlat.get(ev.key + SEP + 'name') || ev.key.split(SEP)[1] }))
      .sort((a, b) => b.t - a.t);
  }

  function activityText(ev) {
    const isTask = ev.key.startsWith('tasks');
    const show = (v) => {
      if (v === undefined || v === null || v === '') return '<em>trống</em>';
      if (ev.field === 'status') return `<i class="legend-swatch" style="background:${STATUS_COLORS[v] || 'var(--text-muted)'}"></i> <b>${esc(STATUS_LABELS[v] || v)}</b>`;
      if (ev.field === 'priority') return `<b>${esc(PRIORITY_LABELS[v] || v)}</b>`;
      if (ev.field === 'memberIds' || ev.field === 'assigneeIds') return `<b>${esc(memberNames(v))}</b>`;
      if (ev.field === 'type') return `<b>${esc(ABSENCE_TYPES[v] || v)}</b>`;
      if (ev.field === 'assigneeId' || ev.field === 'memberId') return `<b>${esc(getMember(v).name)}</b>`;
      if (/Date$/.test(ev.field)) return `<b>${esc(formatDateVN(v))}</b>`;
      if (ev.field === 'progress') return `<b>${esc(v)}%</b>`;
      return `<b>${esc(v)}</b>`;
    };
    if (ev.key.startsWith('duty' + SEP)) return dutyActivityText(ev);
    if (ev.key.startsWith('shifts' + SEP) && ev.field === 'title') return `đã đổi tên lịch trực thành ${show(ev.to)}`;
    if (/^(absences|shifts)/.test(ev.key)) {
      if (ev.field === '_new') return `đã thêm lịch: ${show(ev.to)}`;
      if (ev.field === '_del') return `đã xóa lịch: ${show(ev.from)}`;
    }
    if (ev.field === '_new') return isTask ? 'đã tạo việc này' : 'đã thêm thành viên này';
    if (ev.field === '_del') return isTask ? 'đã xóa việc này' : 'đã xóa thành viên này';
    if (ev.field === 'comments') return `đã thêm ghi chú: ${show(ev.to)}`;
    if (ev.field === 'inactive') return ev.to ? 'đã đánh dấu đã nghỉ' : 'đã bỏ đánh dấu đã nghỉ';
    if (ev.field === 'assigneeIds' && ev.from !== undefined) {
      const split = (v) => String(v || '').split(',').filter(Boolean);
      const from = split(ev.from), to = split(ev.to);
      const added = to.filter(id => !from.includes(id)), removed = from.filter(id => !to.includes(id));
      return [added.length && `đã thêm người phụ trách ${show(added.join(','))}`, removed.length && `đã bỏ người phụ trách ${show(removed.join(','))}`].filter(Boolean).join(', ') || 'đã đổi thứ tự người phụ trách';
    }
    if (ev.field === 'color') return 'đã đổi màu';
    if (ev.field === 'avatar') return ev.to ? 'đã đổi ảnh đại diện' : 'đã bỏ ảnh đại diện';
    const label = FIELD_LABELS[ev.field] || ev.field;
    if (ev.to === '' || ev.to === null) return `đã xóa ${label}${ev.from ? ` ${show(ev.from)}` : ''}`;
    if (ev.field === 'description' || ev.field === 'notes') return `đã sửa ${label}: ${show(ev.to)}`;
    return ev.from === undefined ? `đã đổi ${label} thành ${show(ev.to)}` : `đã đổi ${label} từ ${show(ev.from)} thành ${show(ev.to)}`;
  }

  function renderActivity() {
    const saved = collectActivity();
    const recentFrom = Date.now() - ACTIVITY_DAYS * 86400000;
    const all = showOldActivity ? saved : saved.filter(ev => ev.t >= recentFrom);
    const today = toYMD(new Date());
    const yesterday = toYMD(new Date(Date.now() - 86400000));
    const days = new Map();
    all.slice(0, activityLimit).forEach(ev => {
      const day = toYMD(new Date(ev.t));
      if (!days.has(day)) days.set(day, new Map());
      const groups = days.get(day);
      if (!groups.has(ev.key)) groups.set(ev.key, []);
      groups.get(ev.key).push(ev);
    });
    const actor = (ev) => {
      const m = state.members.find(x => ev.u ? x.id === ev.u : x.name === toMs(ev.by || '')) || { name: toMs(ev.by || 'Không rõ'), color: '#64748b' };
      return { ...m, label: currentUser && m.id && m.id === currentUser.id ? 'Bạn' : m.name };
    };
    const line = (ev) => {
      const who = actor(ev);
      const time = new Date(ev.t).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
      return `<div class="activity-line">
        ${avatarHTML(who, 22)}
        <span class="activity-text">${esc(who.label)} ${activityText(ev)}</span>
        <time class="tabular">${time}</time>
      </div>`;
    };
    const group = (evs) => {
      const [col, id] = evs[0].key.split(SEP);
      const task = col === 'tasks' && state.tasks.find(t => t.id === id);
      const dot = task ? STATUS_COLORS[shownStatus(task)] : 'var(--text-muted)';
      const title = `<i class="legend-swatch" style="background:${dot}"></i><span>${esc(evs[0].name)}</span>`;
      return `<div class="activity-group">
        ${task ? `<button class="activity-title" data-activity-task="${esc(id)}">${title}</button>` : `<div class="activity-title">${title}</div>`}
        ${evs.map(line).join('')}
      </div>`;
    };
    const older = saved.length > all.length ? `<button class="btn btn-sm" id="activity-older">Xem cũ hơn ${ACTIVITY_DAYS} ngày</button>` : '';
    document.getElementById('activity-list').innerHTML = all.length
      ? [...days].map(([day, groups]) => `
          <h4 class="activity-day">${day === today ? 'Hôm nay' : day === yesterday ? 'Hôm qua' : formatDateVN(day)}</h4>
          ${[...groups.values()].map(group).join('')}`).join('')
        + (all.length > activityLimit ? `<button class="btn btn-sm" id="activity-more">Xem thêm</button>` : older)
      : `<div class="empty">${older ? `Không có thay đổi nào trong ${ACTIVITY_DAYS} ngày gần đây.` : 'Chưa có thay đổi nào.'}</div>${older}`;
    document.querySelectorAll('[data-activity-task]').forEach(btn => btn.addEventListener('click', () => openTaskModal(btn.dataset.activityTask)));
    document.getElementById('activity-more')?.addEventListener('click', () => { activityLimit += 30; renderActivity(); });
    document.getElementById('activity-older')?.addEventListener('click', () => { showOldActivity = true; activityLimit += 30; renderActivity(); });
  }

  // ----- Thẻ "Việc hoàn thành trong tháng" -----
  const COMPLETED_STAT_KEY = 'ssqa_thong_ke_thang';
  function renderCompleted(tasks, assigneeFilter) {
    const monthSel = document.getElementById('completed-month');
    const now = new Date();
    const months = Array.from({ length: 12 }, (_, i) => toYMD(new Date(now.getFullYear(), now.getMonth() - i, 1)).slice(0, 7));
    const month = months.includes(monthSel.value) ? monthSel.value : months[0];
    monthSel.innerHTML = months.map(m => `<option value="${m}">Tháng ${Number(m.slice(5))}/${m.slice(0, 4)}</option>`).join('');
    monthSel.value = month;

    const done = tasks.filter(t => t.status === 'done');
    const inMonth = done.filter(t => (t.completedDate || '').startsWith(month));
    const people = activeMembers().filter(m => assigneeFilter === 'all' || m.id === assigneeFilter);
    const rows = people
      .map(m => ({ name: m.name, color: m.color, avatar: m.avatar, count: inMonth.filter(t => isAssigned(t, m.id)).length }))
      .sort((a, b) => b.count - a.count);
    const counts = rows.map(r => r.count);
    const unassigned = inMonth.filter(t => isAssigned(t, '')).length;
    if (unassigned) rows.push({ name: 'Chưa gán', color: '#64748b', count: unassigned });

    document.getElementById('completed-list').innerHTML = rows.map(r => `
      <div class="completed-row">
        <span class="completed-count tabular${r.count ? '' : ' zero'}">${r.count}</span>
        ${avatarHTML(r)}
        <span>${esc(r.name)}</span>
      </div>`).join('');

    // Trung bình và khoảng tính trên từng thành viên đang làm việc, kể cả người có 0 việc
    // Tổng đếm theo mã việc: việc có nhiều người phụ trách chỉ tính một lần
    const sum = inMonth.filter(t => isAssigned(t, '') || people.some(m => isAssigned(t, m.id))).length;
    const min = Math.min(...counts), max = Math.max(...counts);
    const avg = counts.length ? counts.reduce((n, c) => n + c, 0) / counts.length : 0;
    const stat = document.getElementById('completed-stat').value;
    document.getElementById('completed-value').textContent = stat === 'avg'
      ? `${avg.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} việc/người`
      : stat === 'range' ? (counts.length ? `${min} đến ${max} việc/người` : '0 việc') : `${sum} việc`;
    const undated = done.filter(t => !t.completedDate).length;
    document.getElementById('completed-note').textContent = undated ? `${undated} việc Done không có hạn và ngày hoàn thành nên không được tính vào tháng nào.` : '';
  }
  document.getElementById('completed-stat').value = localStorage.getItem(COMPLETED_STAT_KEY) || 'sum';
  document.getElementById('completed-stat').addEventListener('change', (e) => {
    localStorage.setItem(COMPLETED_STAT_KEY, e.target.value);
    renderDashboard();
  });
  document.getElementById('completed-month').addEventListener('change', renderDashboard);

  document.getElementById('dash-assignee-filter').addEventListener('change', renderDashboard);
  document.getElementById('member-period').addEventListener('change', renderDashboard);
  document.getElementById('dash-soon-days').addEventListener('change', (e) => {
    state.emailConfig.soonDays = Number(e.target.value);
    document.getElementById('email-soon-days').value = e.target.value;
    saveState();
    renderAll();
  });
  document.getElementById('dash-reset-filters').addEventListener('click', () => {
    document.getElementById('dash-assignee-filter').value = 'all';
    document.getElementById('member-period').value = 'all';
    renderDashboard();
  });

  // ---------------- RENDER TASKS ----------------
  function getFilteredTasks() {
    const q = document.getElementById('task-search').value.trim().toLowerCase();
    const assignee = document.getElementById('task-assignee-filter').value;
    const status = document.getElementById('task-status-filter').value;
    const deadline = document.getElementById('task-deadline-filter').value;
    const period = document.getElementById('task-period-filter').value;
    const soonDays = Number(state.emailConfig.soonDays || 7);

    let list = state.tasks.filter(t => {
      if (assignee !== 'all' && !isAssigned(t, assignee)) return false;
      if (status !== 'all' && shownStatus(t) !== status) return false;
      if (deadline !== 'all' && getDeadlineStatus(t, soonDays) !== deadline) return false;
      if (!inPeriod(t, period)) return false;
      if (q) {
        const hay = `${t.id} ${t.title} ${t.description || ''} ${assigneeNames(t)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const dir = sortState.dir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      const k = sortState.key;
      if (k === 'id') return a.id.localeCompare(b.id, 'vi', { numeric: true }) * dir;
      if (k === 'priority') return ((PRIORITY_WEIGHT[a.priority] || 0) - (PRIORITY_WEIGHT[b.priority] || 0)) * dir;
      if (k === 'progress') return ((a.progress || 0) - (b.progress || 0)) * dir;
      if (k === 'assignee') return assigneeNames(a).localeCompare(assigneeNames(b), 'vi') * dir;
      if (k === 'dueDate') { const av = a.dueDate || '9999-12-31', bv = b.dueDate || '9999-12-31'; return av.localeCompare(bv) * dir; }
      if (k === 'status') return shownStatus(a).localeCompare(shownStatus(b)) * dir;
      return String(a[k] || '').localeCompare(String(b[k] || ''), 'vi') * dir;
    });
    return list;
  }

  function renderTasks() {
    const soonDays = Number(state.emailConfig.soonDays || 7);
    const list = getFilteredTasks();
    const sortSel = document.getElementById('task-sort');
    sortSel.value = `${sortState.key}-${sortState.dir}`;
    if (!sortSel.value) sortSel.value = 'other';
    const activeFilters = ['assignee', 'status', 'deadline', 'period'].filter(k => document.getElementById(`task-${k}-filter`).value !== 'all').length;
    const filterBtn = document.getElementById('task-filter-toggle');
    filterBtn.textContent = activeFilters ? `Lọc (${activeFilters})` : 'Lọc';
    filterBtn.classList.toggle('btn-primary', activeFilters > 0);
    document.getElementById('tasks-list-wrap').style.display = taskViewMode === 'list' ? 'block' : 'none';
    document.getElementById('tasks-kanban-wrap').style.display = taskViewMode === 'kanban' ? 'grid' : 'none';
    document.getElementById('tasks-view-list').classList.toggle('btn-primary', taskViewMode === 'list');
    document.getElementById('tasks-view-kanban').classList.toggle('btn-primary', taskViewMode === 'kanban');

    // Selected button
    const selBtn = document.getElementById('btn-email-selected');
    document.getElementById('selected-count').textContent = selectedTaskIds.size;
    selBtn.style.display = selectedTaskIds.size > 0 ? 'inline-flex' : 'none';

    document.getElementById('tasks-total').innerHTML = `Tổng: <strong class="tabular">${list.length}</strong> việc${list.length < state.tasks.length ? ` theo bộ lọc (tất cả có ${state.tasks.length} việc)` : ''}`;

    if (taskViewMode === 'list') {
      const tbody = document.getElementById('tasks-tbody');
      if (!list.length) {
        tbody.innerHTML = `<tr><td colspan="9" class="empty">Không tìm thấy công việc phù hợp bộ lọc.</td></tr>`;
        return;
      }
      tbody.innerHTML = list.map(t => {
        const checked = selectedTaskIds.has(t.id) ? 'checked' : '';
        return `
          <tr>
            <td><input type="checkbox" class="task-check" data-id="${esc(t.id)}" ${checked} aria-label="Chọn ${esc(t.id)}" /></td>
            <td class="tabular" style="font-weight:600;color:var(--text-muted);font-size:12px;">${esc(t.id)}</td>
            <td>
              <div style="font-weight:600;cursor:pointer;color:var(--text);" data-edit="${esc(t.id)}">${esc(t.title)}</div>
              ${t.description ? `<div style="font-size:12px;color:var(--text-muted);max-width:300px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(t.description)}</div>` : ''}
            </td>
            <td>${assigneesHTML(t)}</td>
            <td>${priorityBadgeHTML(t.priority)}</td>
            <td>
              <div class="tabular" style="font-size:12px;font-weight:500;">${formatDateVN(t.dueDate)}</div>
              <div style="margin-top:2px;">${deadlineBadgeHTML(t, soonDays)}</div>
            </td>
            <td>
              <select class="quick-status" data-id="${esc(t.id)}" style="padding:4px 6px;font-size:12px;">
                ${Object.entries(STATUS_LABELS).map(([k, v]) => `<option value="${k}" ${shownStatus(t) === k ? 'selected' : ''}>${v}</option>`).join('')}
              </select>
            </td>
            <td>
              <div style="display:flex;align-items:center;gap:6px;">
                <div class="progress-bar" style="width:60px;"><div class="progress-fill" style="width:${t.progress || 0}%;background:${t.status === 'done' ? 'var(--success)' : 'var(--primary)'}"></div></div>
                <span class="tabular" style="font-size:12px;">${t.progress || 0}%</span>
              </div>
            </td>
            <td>
              <button class="btn btn-sm" data-edit="${esc(t.id)}">Sửa</button>
            </td>
          </tr>
        `;
      }).join('');

      tbody.querySelectorAll('[data-edit]').forEach(el => el.addEventListener('click', () => openTaskModal(el.dataset.edit)));
      tbody.querySelectorAll('.quick-status').forEach(sel => sel.addEventListener('change', (e) => {
        const t = state.tasks.find(x => x.id === sel.dataset.id);
        if (!t) return;
        setStatus(t, e.target.value);
        saveState();
        renderAll();
        statusToast(t, `Đã cập nhật ${t.id} → ${STATUS_LABELS[t.status]}`);
      }));
      tbody.querySelectorAll('.task-check').forEach(chk => chk.addEventListener('change', () => {
        if (chk.checked) selectedTaskIds.add(chk.dataset.id);
        else selectedTaskIds.delete(chk.dataset.id);
        document.getElementById('selected-count').textContent = selectedTaskIds.size;
        selBtn.style.display = selectedTaskIds.size > 0 ? 'inline-flex' : 'none';
      }));
    } else {
      // Kanban
      const wrap = document.getElementById('tasks-kanban-wrap');
      const cols = [
        { key: 'todo', label: 'Late' },
        { key: 'in_progress', label: 'In process' },
        { key: 'review', label: 'On hold' },
        { key: 'done', label: 'Done' }
      ];
      wrap.innerHTML = cols.map(c => {
        const items = list.filter(t => shownStatus(t) === c.key);
        return `
          <div class="kanban-col" data-status="${c.key}">
            <div class="kanban-head">
              <span>${c.label}</span>
              <span class="badge badge-neutral tabular">${items.length}</span>
            </div>
            ${items.map(t => {
              return `
                <div class="kanban-card" draggable="true" data-id="${esc(t.id)}">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                    <span style="font-size:11px;font-weight:700;color:var(--text-muted);">${esc(t.id)}</span>
                    ${priorityBadgeHTML(t.priority)}
                  </div>
                  <div class="kanban-title" data-edit="${esc(t.id)}">${esc(t.title)}</div>
                  <div style="display:flex;align-items:center;justify-content:space-between;font-size:12px;">
                    <span class="tabular" style="color:var(--text-muted);">${formatDateVN(t.dueDate)}</span>
                    ${deadlineBadgeHTML(t, soonDays)}
                  </div>
                  <div class="kanban-foot">
                    ${assigneesHTML(t, 22)}
                    <span class="tabular" style="font-size:12px;font-weight:600;color:var(--text-secondary);">${t.progress || 0}%</span>
                  </div>
                </div>
              `;
            }).join('')}
            ${items.length === 0 ? `<div style="font-size:12px;color:var(--text-muted);text-align:center;padding:18px 8px;">Kéo công việc vào đây</div>` : ''}
          </div>
        `;
      }).join('');

      wrap.querySelectorAll('[data-edit]').forEach(el => el.addEventListener('click', () => openTaskModal(el.dataset.edit)));
      wrap.querySelectorAll('.kanban-card').forEach(card => {
        card.addEventListener('dragstart', (e) => e.dataTransfer.setData('text/plain', card.dataset.id));
      });
      wrap.querySelectorAll('.kanban-col').forEach(col => {
        col.addEventListener('dragover', (e) => { e.preventDefault(); col.classList.add('drag-over'); });
        col.addEventListener('dragleave', () => col.classList.remove('drag-over'));
        col.addEventListener('drop', (e) => {
          e.preventDefault();
          col.classList.remove('drag-over');
          const id = e.dataTransfer.getData('text/plain');
          const t = state.tasks.find(x => x.id === id);
          if (t && shownStatus(t) !== col.dataset.status) {
            setStatus(t, col.dataset.status);
            saveState();
            renderAll();
            statusToast(t, `Đã chuyển ${t.id} sang ${STATUS_LABELS[t.status]}`);
          }
        });
      });
    }
  }

  document.getElementById('tasks-view-list').addEventListener('click', () => { taskViewMode = 'list'; renderTasks(); });
  document.getElementById('tasks-view-kanban').addEventListener('click', () => { taskViewMode = 'kanban'; renderTasks(); });
  // Khung lọc và hàng tiêu đề cột luôn nằm ngay dưới thanh đầu trang: đo chiều cao thật vì chúng xuống dòng trên màn hình hẹp
  const topbar = document.querySelector('.topbar');
  const filterBox = document.getElementById('task-filters');
  const measure = new ResizeObserver(() => {
    document.documentElement.style.setProperty('--topbar-h', `${Math.floor(topbar.getBoundingClientRect().height)}px`);
    document.documentElement.style.setProperty('--filter-h', `${Math.floor(filterBox.getBoundingClientRect().height)}px`);
  });
  measure.observe(topbar);
  measure.observe(filterBox);
  // Đang cuộn giữa danh sách mà đổi bộ lọc thì quay về đầu kết quả
  function scrollToListTop() {
    document.querySelector('#tasks-list-wrap .table-wrap').scrollTop = 0;
    const list = document.getElementById(taskViewMode === 'list' ? 'tasks-list-wrap' : 'tasks-kanban-wrap');
    const hidden = filterBox.getBoundingClientRect().bottom - list.getBoundingClientRect().top;
    if (hidden > 0) window.scrollBy(0, -hidden);
  }
  ['task-search', 'task-assignee-filter', 'task-status-filter', 'task-deadline-filter', 'task-period-filter'].forEach(id => {
    document.getElementById(id).addEventListener(id === 'task-search' ? 'input' : 'change', () => { renderTasks(); scrollToListTop(); });
  });
  document.getElementById('task-clear-filters').addEventListener('click', () => {
    document.getElementById('task-search').value = '';
    document.getElementById('task-assignee-filter').value = 'all';
    document.getElementById('task-status-filter').value = 'all';
    document.getElementById('task-deadline-filter').value = 'all';
    document.getElementById('task-period-filter').value = 'all';
    renderTasks();
    scrollToListTop();
  });
  document.getElementById('check-all-tasks').addEventListener('change', (e) => {
    const list = getFilteredTasks();
    if (e.target.checked) list.forEach(t => selectedTaskIds.add(t.id));
    else selectedTaskIds.clear();
    renderTasks();
  });
  // Trên điện thoại các ô lọc gọn lại sau nút Lọc
  document.getElementById('task-filter-toggle').addEventListener('click', (e) => {
    const open = filterBox.classList.toggle('open');
    e.currentTarget.setAttribute('aria-expanded', String(open));
  });
  document.getElementById('task-sort').addEventListener('change', (e) => {
    const [key, dir] = e.target.value.split('-');
    sortState.key = key;
    sortState.dir = dir;
    renderTasks();
    scrollToListTop();
  });
  document.querySelectorAll('th.sortable').forEach(th => {
    th.addEventListener('click', () => {
      const k = th.dataset.sort;
      if (sortState.key === k) sortState.dir = sortState.dir === 'asc' ? 'desc' : 'asc';
      else { sortState.key = k; sortState.dir = 'asc'; }
      renderTasks();
    });
  });
  document.getElementById('btn-email-selected').addEventListener('click', () => {
    const tasks = state.tasks.filter(t => selectedTaskIds.has(t.id));
    const emails = [...new Set(tasks.flatMap(assigneesOf).map(getMember).filter(m => m.email && !m.inactive).map(m => m.email))];
    const bodyLines = tasks.map(t => `- [${t.id}] ${t.title} | Hạn: ${formatDateVN(t.dueDate)} | Phụ trách: ${assigneeNames(t)} | Trạng thái: ${STATUS_LABELS[shownStatus(t)]}`);
    const subj = `[SSQA-Track] Nhắc tiến độ ${tasks.length} đầu mục công việc`;
    const body = `Chào Anh/Chị,\n\nNhờ Anh/Chị cập nhật tiến độ các công việc sau:\n\n${bodyLines.join('\n')}\n\nTrân trọng.`;
    window.location.href = `mailto:${encodeURIComponent(emails.join(','))}?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(body)}`;
    showToast('Đang mở ứng dụng Email (Outlook)...', 'success');
  });

  // Task CRUD Modal
  let formOriginal = {};
  // Dropdown "Người phụ trách" chọn được nhiều người. Giữ thứ tự: người đang phụ trách trước, người mới chọn nối vào sau
  let formAssigneeOrder = [];
  const assigneeBtn = document.getElementById('f-assignee');
  const assigneeList = document.getElementById('f-assignee-list');
  function toggleAssigneeList(open) {
    assigneeList.hidden = !open;
    assigneeBtn.setAttribute('aria-expanded', String(open));
  }
  function showFormAssignees() {
    const people = formAssigneeOrder.map(getMember);
    assigneeBtn.innerHTML = people.length
      ? people.map(m => `<span class="person-chip">${avatarHTML(m, 20)}${esc(m.name)}</span>`).join('')
      : '<span>Chưa gán</span>';
  }
  function setFormAssignees(ids) {
    formAssigneeOrder = [...ids];
    assigneeList.innerHTML = state.members.filter(m => !m.inactive || ids.includes(m.id)).map(m => `
      <label class="check-row"><input type="checkbox" value="${esc(m.id)}"${ids.includes(m.id) ? ' checked' : ''} /> ${avatarHTML(m, 24)} ${esc(m.name)}${m.inactive ? ' (đã nghỉ)' : ''}</label>`).join('');
    toggleAssigneeList(false);
    showFormAssignees();
  }
  assigneeBtn.addEventListener('click', () => toggleAssigneeList(assigneeList.hidden));
  assigneeList.addEventListener('change', (e) => {
    formAssigneeOrder = formAssigneeOrder.filter(id => id !== e.target.value);
    if (e.target.checked) formAssigneeOrder.push(e.target.value);
    showFormAssignees();
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('.multi-select')) toggleAssigneeList(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || assigneeList.hidden) return;
    toggleAssigneeList(false);
    assigneeBtn.focus();
  });
  function readTaskForm() {
    return {
      title: document.getElementById('f-title').value.trim(),
      description: document.getElementById('f-desc').value.trim(),
      assigneeIds: [...document.querySelectorAll('#f-assignee-list input:checked')].map(x => x.value).sort((a, b) => formAssigneeOrder.indexOf(a) - formAssigneeOrder.indexOf(b)).join(','),
      status: document.getElementById('f-status').value,
      priority: document.getElementById('f-priority').value,
      startDate: document.getElementById('f-start').value,
      dueDate: document.getElementById('f-due').value,
      completedDate: document.getElementById('f-status').value === 'done' ? document.getElementById('f-completed').value : '',
      progress: Number(document.getElementById('f-progress').value)
    };
  }
  function openTaskModal(id = null) {
    populateSelects();
    const isEdit = Boolean(id);
    const task = isEdit ? state.tasks.find(t => t.id === id) : null;
    document.getElementById('task-modal-title').textContent = isEdit ? `Chỉnh sửa ${task.id}` : 'Thêm đầu mục công việc mới';
    document.getElementById('f-id').value = task ? task.id : '';
    document.getElementById('f-title').value = task ? task.title : '';
    document.getElementById('f-desc').value = task ? (task.description || '') : '';
    setFormAssignees(task ? assigneesOf(task) : activeMembers().filter(m => currentUser && m.id === currentUser.id).map(m => m.id));
    document.getElementById('f-status').value = task ? shownStatus(task) : 'in_progress';
    document.getElementById('f-priority').value = task ? task.priority : 'medium';
    document.getElementById('f-start').value = task ? (task.startDate || '') : toYMD(new Date());
    document.getElementById('f-due').value = task ? (task.dueDate || '') : addDays(new Date(), 7);
    document.getElementById('f-completed').value = task ? (task.completedDate || '') : '';
    document.getElementById('f-completed-group').hidden = !task || task.status !== 'done';
    document.getElementById('f-progress').value = task ? (task.progress || 0) : 0;
    document.getElementById('f-progress-val').textContent = `${task ? (task.progress || 0) : 0}%`;
    const edit = task && lastEdit.get(task.id);
    document.getElementById('f-last-edit').textContent = edit ? `Sửa lần cuối: ${edit.by || 'không rõ'}, ${new Date(edit.t).toLocaleString('vi-VN')}` : '';
    formOriginal = readTaskForm();
    document.getElementById('btn-delete-task').style.display = isEdit ? 'inline-flex' : 'none';
    document.getElementById('f-comments-section').style.display = isEdit ? 'block' : 'none';
    if (isEdit) renderComments(task);
    openModal('task-modal');
  }

  function renderComments(task) {
    const list = [...(task.comments || [])];
    // Ô ghi chú riêng đã bỏ. Nội dung cũ chưa có trong các cập nhật thì vẫn hiện ở đây để không mất
    const oldNote = (task.notes || '').trim();
    if (oldNote && !list.some(c => (c.text || '').trim() === oldNote)) list.unshift({ author: 'Ghi chú cũ', time: '', text: oldNote });
    document.getElementById('f-comment-list').innerHTML = list.length
      ? list.slice().reverse().map(c => `<div class="comment-item"><div class="comment-meta"><strong>${esc(c.author)}</strong>${c.time ? ` · ${esc(c.time)}` : ''}</div><div>${esc(c.text)}</div></div>`).join('')
      : `<div style="font-size:12px;color:var(--text-muted);padding:6px 0;">Chưa có ghi chú nào.</div>`;
  }

  document.getElementById('btn-new-task').addEventListener('click', () => openTaskModal());
  document.getElementById('f-status').addEventListener('change', (e) => {
    const done = e.target.value === 'done';
    const input = document.getElementById('f-completed');
    document.getElementById('f-completed-group').hidden = !done;
    if (done && !input.value && formOriginal.status !== 'done') input.value = toYMD(new Date());
  });
  document.getElementById('f-progress').addEventListener('input', (e) => {
    document.getElementById('f-progress-val').textContent = `${e.target.value}%`;
  });
  document.getElementById('btn-add-comment').addEventListener('click', () => {
    const id = document.getElementById('f-id').value;
    const txt = document.getElementById('f-new-comment').value.trim();
    const task = state.tasks.find(t => t.id === id);
    if (!task || !txt) return;
    task.comments = task.comments || [];
    task.comments.push({ author: currentUser ? currentUser.name : '', time: toYMD(new Date()), text: txt });
    document.getElementById('f-new-comment').value = '';
    saveState();
    renderComments(task);
    showToast('Đã thêm ghi chú', 'success');
  });

  function nextTaskId() {
    let max = 0;
    state.tasks.forEach(t => {
      const m = String(t.id).match(/^SSQA-(\d+)/);
      if (m) max = Math.max(max, Number(m[1]));
    });
    // Đuôi theo từng máy để hai người thêm việc cùng lúc không trùng mã
    return `SSQA-${String(max + 1).padStart(3, '0')}-${own.writer.slice(0, 2)}`;
  }

  document.getElementById('task-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const id = document.getElementById('f-id').value;
    const payload = readTaskForm();
    if (payload.status === 'done') {
      payload.progress = 100;
      if (!payload.completedDate && (!id || formOriginal.status !== 'done')) payload.completedDate = toYMD(new Date());
    }
    if (id) {
      const t = state.tasks.find(x => x.id === id);
      if (!t) {
        closeModal('task-modal');
        return showToast(`${id} vừa bị người khác xóa nên không lưu được`, 'danger');
      }
      // Chỉ ghi các ô vừa sửa, để không đè lên ô người khác sửa trong lúc form đang mở
      const wasOverdue = getDeadlineStatus(t, 0) === 'overdue';
      Object.keys(payload).forEach(k => {
        if (payload[k] === formOriginal[k]) return;
        if (k !== 'assigneeIds') { t[k] = payload[k]; return; }
        // Chỉ thêm và bỏ đúng những người vừa bấm, để giữ người mà ai khác vừa gán trong lúc form đang mở
        const before = formOriginal[k].split(',').filter(Boolean), after = payload[k].split(',').filter(Boolean);
        const kept = assigneesOf(t).filter(id => after.includes(id) || !before.includes(id));
        setAssignees(t, [...kept, ...after.filter(id => !before.includes(id) && !kept.includes(id))]);
      });
      // Việc từng được chọn Late bằng tay: gia hạn xong cũng trở về In process
      if (t.status === 'todo' && payload.status === formOriginal.status && wasOverdue && getDeadlineStatus(t, 0) !== 'overdue') t.status = 'in_progress';
      if (payload.status !== formOriginal.status) statusToast(t, `Đã cập nhật ${id}`);
      else showToast(`Đã cập nhật ${id}`, 'success');
    } else {
      const newId = nextTaskId();
      const task = { id: newId, createdDate: toYMD(new Date()), ...payload, comments: [] };
      setAssignees(task, payload.assigneeIds.split(',').filter(Boolean));
      state.tasks.unshift(task);
      showToast(`Đã thêm công việc ${newId}`, 'success');
    }
    saveState();
    closeModal('task-modal');
    renderAll();
  });

  document.getElementById('btn-delete-task').addEventListener('click', () => {
    const id = document.getElementById('f-id').value;
    if (!id) return;
    if (!confirm(`Bạn có chắc muốn xóa công việc ${id}?`)) return;
    state.tasks = state.tasks.filter(t => t.id !== id);
    selectedTaskIds.delete(id);
    saveState();
    closeModal('task-modal');
    renderAll();
    showToast(`Đã xóa ${id}`, 'info');
  });

  // ---------------- RENDER TEAM ----------------
  function renderTeam() {
    const soonDays = Number(state.emailConfig.soonDays || 7);
    document.getElementById('team-grid').innerHTML = activeMembers().map(m => {
      const list = state.tasks.filter(t => isAssigned(t, m.id));
      const open = list.filter(t => t.status !== 'done').length;
      const over = list.filter(t => getDeadlineStatus(t, soonDays) === 'overdue').length;
      const done = list.filter(t => t.status === 'done').length;
      return `
        <div class="member-card" data-member="${esc(m.id)}">
          <div class="member-top">
            <div class="member-info">
              ${avatarHTML(m, 40)}
              <div style="min-width:0;">
                <div style="font-weight:700;font-size:14px;">${esc(m.name)}</div>
                <div style="font-size:12px;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;">${esc(m.email)}</div>
                <div style="font-size:11px;color:var(--text-secondary);">${esc(m.role || 'Thành viên')}</div>
              </div>
            </div>
            <button class="btn btn-sm" data-edit-member="${esc(m.id)}">Sửa</button>
          </div>
          <div class="member-stats">
            <div class="member-stat"><strong>${open}</strong><span>Đang mở</span></div>
            <div class="member-stat"><strong style="color:${over ? 'var(--danger)' : 'inherit'}">${over}</strong><span>Quá hạn</span></div>
            <div class="member-stat"><strong style="color:var(--success)">${done}</strong><span>Hoàn thành</span></div>
          </div>
          <div style="display:flex;gap:8px;">
            <button class="btn btn-sm" style="flex:1;" data-view-member-tasks="${esc(m.id)}">Xem công việc</button>
            <button class="btn btn-sm btn-primary" style="flex:1;" data-email-member="${esc(m.id)}">Nhắc qua Email</button>
          </div>
        </div>
      `;
    }).join('');

    const retired = retiredMembers();
    document.getElementById('team-retired').innerHTML = retired.length ? `
      <h3 class="card-title">Đã nghỉ</h3>
      ${retired.map(m => `
        <div class="retired-row" data-member="${esc(m.id)}">
          <span>${esc(m.name)}</span>
          <button class="btn btn-sm" data-view-member-tasks="${esc(m.id)}">Xem công việc cũ</button>
          <button class="btn btn-sm" data-edit-member="${esc(m.id)}">Sửa</button>
        </div>`).join('')}` : '';

    document.querySelectorAll('[data-edit-member]').forEach(btn => btn.addEventListener('click', () => openMemberModal(btn.dataset.editMember)));
    document.querySelectorAll('[data-view-member-tasks]').forEach(btn => btn.addEventListener('click', () => {
      document.getElementById('task-assignee-filter').value = btn.dataset.viewMemberTasks;
      document.getElementById('task-status-filter').value = 'all';
      document.getElementById('task-deadline-filter').value = 'all';
      document.getElementById('task-period-filter').value = 'all';
      switchView('tasks');
    }));
    document.querySelectorAll('[data-email-member]').forEach(btn => btn.addEventListener('click', () => {
      document.getElementById('email-target').value = btn.dataset.emailMember;
      switchView('email');
    }));
  }

  // Tên người viết ghi chú là chữ thường, không theo mã thành viên, nên đổi tên thì sửa cả ở đó
  function renameInTasks(oldName, newName) {
    state.tasks.forEach(t => {
      (t.comments || []).forEach(c => { if (c.author === oldName) c.author = newName; });
    });
  }

  function openMemberModal(id = null) {
    const mem = id ? state.members.find(m => m.id === id) : null;
    document.getElementById('member-modal-title').textContent = mem ? 'Sửa thông tin thành viên' : 'Thêm thành viên nhóm';
    document.getElementById('m-id').value = mem ? mem.id : '';
    document.getElementById('m-name').value = mem ? mem.name : '';
    document.getElementById('m-email').value = mem ? mem.email : '';
    document.getElementById('m-role').value = mem ? (mem.role || '') : '';
    document.getElementById('m-color').value = mem ? (mem.color || '#0f6cbd') : '#0f6cbd';
    document.getElementById('m-inactive').checked = Boolean(mem && mem.inactive);
    formAvatar = mem ? (mem.avatar || '') : '';
    // Tên, email và nút xóa của người đã có trong danh sách: chỉ người quản lý dùng được
    ['m-name', 'm-email', 'btn-delete-member'].forEach(field => {
      const input = document.getElementById(field);
      input.disabled = Boolean(mem) && !isManager();
      input.title = input.disabled ? `Chỉ ${getMember(MANAGER_ID).name} ${field === 'btn-delete-member' ? 'xóa' : 'sửa'} được` : '';
    });
    // Đổi email của chính mình khi đang đăng nhập thì lần sau web không nhận ra tài khoản nữa
    if (mem && store && store.kind === 'firebase' && currentUser && mem.id === currentUser.id) {
      const input = document.getElementById('m-email');
      input.disabled = true;
      input.title = 'Email này đang dùng để đăng nhập';
    }
    document.getElementById('m-avatar-group').hidden = !(mem && currentUser && (mem.id === currentUser.id || isManager()));
    renderFormAvatar();
    document.getElementById('btn-delete-member').style.display = mem && state.members.length > 1 ? 'inline-flex' : 'none';
    openModal('member-modal');
  }
  // Ảnh được cắt vuông, thu nhỏ rồi lưu cùng dữ liệu của phòng, nên chỉ người đăng nhập mới xem được
  const MANAGER_ID = 'u6';
  // Dữ liệu mẫu không có người quản lý nên không khóa
  const isManager = () => Boolean(currentUser) && (currentUser.id === MANAGER_ID || (TEST_MODE && !state.members.some(m => m.id === MANAGER_ID)));
  const AVATAR_PX = 128;
  let formAvatar = '';
  function renderFormAvatar() {
    document.getElementById('m-avatar-preview').innerHTML = avatarHTML({
      name: document.getElementById('m-name').value || '?', color: document.getElementById('m-color').value, avatar: formAvatar
    }, 56);
    document.getElementById('btn-avatar-clear').hidden = !formAvatar;
  }
  async function readAvatar(file) {
    const img = await createImageBitmap(file);
    const side = Math.min(img.width, img.height);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = AVATAR_PX;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, AVATAR_PX, AVATAR_PX);
    ctx.imageSmoothingQuality = 'high';
    // Ảnh dọc: lấy phần phía trên nhiều hơn vì khuôn mặt thường nằm ở đó
    ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 4, side, side, 0, 0, AVATAR_PX, AVATAR_PX);
    return canvas.toDataURL('image/jpeg', 0.85);
  }
  document.getElementById('btn-avatar-pick').addEventListener('click', () => document.getElementById('m-avatar-file').click());
  document.getElementById('btn-avatar-clear').addEventListener('click', () => { formAvatar = ''; renderFormAvatar(); });
  document.getElementById('m-color').addEventListener('input', renderFormAvatar);
  document.getElementById('m-avatar-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      formAvatar = await readAvatar(file);
      renderFormAvatar();
    } catch (err) {
      showToast('Không đọc được ảnh này. Hãy dùng ảnh JPG hoặc PNG.', 'danger');
    }
  });

  document.getElementById('btn-new-member').addEventListener('click', () => openMemberModal());
  document.getElementById('member-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const id = document.getElementById('m-id').value;
    const payload = {
      name: document.getElementById('m-name').value.trim(),
      email: document.getElementById('m-email').value.trim(),
      role: document.getElementById('m-role').value.trim(),
      color: document.getElementById('m-color').value
    };
    if (id) {
      const m = state.members.find(x => x.id === id);
      if (m && !isManager()) { payload.name = m.name; payload.email = m.email; }
      const inactive = document.getElementById('m-inactive').checked;
      if (inactive || (m && m.inactive)) payload.inactive = inactive;
      if (formAvatar || (m && m.avatar)) payload.avatar = formAvatar;
      if (m) {
        if (m.name !== payload.name) renameInTasks(m.name, payload.name);
        Object.assign(m, payload);
      }
      showToast('Đã cập nhật thành viên', 'success');
    } else {
      state.members.push({ id: `u_${Date.now()}`, ...payload });
      showToast('Đã thêm thành viên mới', 'success');
    }
    saveState();
    if (currentUser && currentUser.id === id) setUser(getMember(id));
    populateSelects();
    closeModal('member-modal');
    renderAll();
  });
  document.getElementById('btn-delete-member').addEventListener('click', () => {
    const id = document.getElementById('m-id').value;
    if (!isManager()) return;
    if (!confirm('Xóa thành viên này? Việc chỉ có người này phụ trách sẽ hiện là Chưa gán.')) return;
    state.members = state.members.filter(m => m.id !== id);
    saveState();
    populateSelects();
    closeModal('member-modal');
    renderAll();
  });

  // ---------------- THÔNG BÁO LỊCH ----------------
  // state.absences: { id, memberId, type, fromDate, toDate, note }
  // state.shifts: { id, title, memberIds: 'mã,mã', fromDate, toDate }  trực Lễ Tết, không tính vào vòng trực thứ 7
  // state.duty có hai loại mục, không mục nào bị xóa để ghép dữ liệu giữa các máy luôn đúng:
  //   "r2026-12-26" { date, order: 'mã,mã,...', off }  vòng trực áp dụng từ thứ 7 đó, tuần đầu là người đầu tiên
  //   "2026-12-26"  { date, memberId, note }           đổi riêng một tuần: '' là theo vòng trực, '-' là không có người trực
  //                 (người tới lượt mất lượt), '*' là ngày nghỉ (không tính lượt, mọi người lùi một tuần), note là tên ngày nghỉ
  const ABSENCE_TYPES = { study: 'Đi học', business: 'Đi công tác', leave: 'Nghỉ phép' };
  const DUTY_WEEKS = 8;
  const NO_DUTY = '-';
  const HOLIDAY = '*';
  let calMonth = toYMD(new Date()).slice(0, 7);
  const hasMember = (id) => state.members.some(m => m.id === id);
  const nextSaturday = (from = new Date()) => addDays(from, (6 - from.getDay() + 7) % 7);
  const rangeText = (from, to) => from === to ? formatDateVN(from) : `${formatDateVN(from)} – ${formatDateVN(to)}`;

  const memberNames = (ids) => String(ids || '').split(',').map(id => getMember(id).name).join(', ');

  // Tên và nội dung của mục lịch trong khung "Hoạt động gần đây"; get(trường) trả về giá trị của mục đó
  function scheduleName(key, get) {
    const [col, id] = key.split(SEP);
    if (col === 'absences') return `Lịch vắng mặt của ${getMember(get('memberId')).name}`;
    if (col === 'duty') return id.startsWith('r') ? 'Vòng trực thứ 7' : `Trực thứ 7 ngày ${formatDateVN(id)}`;
    return '';
  }
  function scheduleSummary(key, get) {
    const [col, id] = key.split(SEP);
    if (col === 'absences') return `${ABSENCE_TYPES[get('type')] || ''} ${rangeText(get('fromDate'), get('toDate'))}`;
    if (col === 'shifts') return `${memberNames(get('memberIds'))}, ${rangeText(get('fromDate'), get('toDate'))}`;
    if (col === 'duty') return id.startsWith('r') ? get('order') : get('memberId');
    return undefined;
  }
  function dutyActivityText(ev) {
    if (ev.field === 'note') return ev.to ? `đã ghi chú ngày nghỉ: <b>${esc(ev.to)}</b>` : 'đã xóa ghi chú ngày nghỉ';
    if (ev.to === HOLIDAY) return 'đã đặt là ngày nghỉ, lượt trực lùi một tuần';
    if (ev.key.split(SEP)[1].startsWith('r')) return `đã đặt vòng trực: <b>${esc(memberNames(ev.to))}</b>`;
    if (ev.to === NO_DUTY) return 'đã đặt tuần này không có người trực';
    return ev.to ? `đã xếp <b>${esc(getMember(ev.to).name)}</b> trực tuần này` : 'đã đổi về người theo vòng trực';
  }

  // Khi chưa ai lưu vòng trực: bắt đầu từ thứ 7 26/12/2026 với u3, rồi lần lượt theo danh sách thành viên
  const canEditSchedule = () => Boolean(currentUser) && hasMember(currentUser.id);
  function defaultRota() {
    const ids = activeMembers().map(m => m.id);
    const at = Math.max(0, ids.indexOf('u3'));
    return ids.length ? { date: '2026-12-26', order: [...ids.slice(at), ...ids.slice(0, at)].join(',') } : undefined;
  }
  function dutyRota(date) {
    const saved = state.duty.filter(d => d.id.startsWith('r') && !d.off && d.order && d.date <= date).sort((a, b) => b.date.localeCompare(a.date))[0];
    const start = defaultRota();
    return saved || (start && start.date <= date ? start : undefined);
  }
  // Người tới lượt theo vòng trực, không tính các thứ 7 là ngày nghỉ trước đó
  function dutyTurn(date) {
    const rota = dutyRota(date);
    if (!rota) return '';
    const order = rota.order.split(',');
    const weeks = Math.round((parseYMD(date) - parseYMD(rota.date)) / (7 * 86400000));
    const holidays = state.duty.filter(d => d.memberId === HOLIDAY && d.date >= rota.date && d.date < date).length;
    return order[(weeks - holidays) % order.length];
  }
  function dutyOn(date) {
    const turn = dutyTurn(date);
    const change = state.duty.find(d => d.id === date);
    const memberId = change && change.memberId ? change.memberId : turn;
    const holiday = memberId === HOLIDAY;
    return { date, turn, memberId, holiday, note: holiday ? change.note || '' : '', changed: Boolean(change && change.memberId) && !holiday && change.memberId !== turn };
  }
  const absentOn = (date) => state.absences.filter(a => hasMember(a.memberId) && a.fromDate <= date && a.toDate >= date);
  const shiftsOn = (date) => state.shifts.filter(x => x.fromDate <= date && x.toDate >= date);
  const overlaps = (a, b) => a.fromDate <= b.toDate && a.toDate >= b.fromDate;
  const shiftHas = (x, memberId) => x.memberIds.split(',').includes(memberId);

  function renderDuty() {
    const first = nextSaturday();
    const box = document.getElementById('duty-list');
    const weeks = Array.from({ length: DUTY_WEEKS }, (_, i) => dutyOn(addDays(parseYMD(first), i * 7)));
    const nameOf = (id) => id === HOLIDAY ? 'Ngày nghỉ' : id === NO_DUTY ? 'Không có người trực' : id && hasMember(id) ? getMember(id).name : 'Chưa xếp người';
    const badges = (w) => {
      const away = absentOn(w.date).find(a => a.memberId === w.memberId);
      const m = getMember(w.memberId);
      return (w.changed ? '<span class="badge badge-info">Đã đổi</span>' : '')
        + (m.inactive ? '<span class="badge badge-danger">Đã nghỉ, cần đổi người</span>' : '')
        + (away ? `<span class="badge badge-danger">${esc(ABSENCE_TYPES[away.type] || 'Vắng mặt')}, cần đổi người</span>` : '')
        + shiftsOn(w.date).map(x => `<span class="cal-type shift">${esc(x.title)}: ${esc(memberNames(x.memberIds))}</span>`).join('');
    };
    const who = (id, size) => hasMember(id) ? avatarHTML(getMember(id), size) : '';
    const until = daysDiffFromToday(first);
    const next = weeks[0];
    const after = weeks.find(w => hasMember(w.memberId));
    const picker = (w) => `
      <select data-duty-date="${w.date}" aria-label="Người trực ngày ${formatDateVN(w.date)}">
        <option value="">${esc(nameOf(w.turn))}</option>
        ${activeMembers().filter(m => m.id !== w.turn).map(m => `<option value="${esc(m.id)}"${w.changed && w.memberId === m.id ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}
        <option value="${HOLIDAY}"${w.holiday ? ' selected' : ''}>Ngày nghỉ</option>
        <option value="${NO_DUTY}"${w.memberId === NO_DUTY ? ' selected' : ''}>Không có người trực</option>
      </select>`;
    box.innerHTML = `
      <div class="duty-next">
        ${who(next.memberId, 48)}
        <div>
          <span>${until ? `Còn ${until} ngày tới` : 'Hôm nay'} Thứ 7 - ${formatDateVN(first)}</span>
          <strong>${esc(nameOf(next.memberId))}${next.note ? `: ${esc(next.note)}` : ''}</strong>
          ${next.holiday && after ? `<span>Lượt kế tiếp: ${esc(nameOf(after.memberId))} - ${formatDateVN(after.date)}</span>` : ''}
          ${badges(next)}
        </div>
      </div>
      ${weeks.map((w, i) => `
        <div class="duty-row${currentUser && w.memberId === currentUser.id ? ' mine' : ''}">
          <time class="tabular">${formatDateVN(w.date)}</time>
          <span class="duty-who">${who(w.memberId, 22)}${canEditSchedule() ? picker(w) : `<span>${esc(nameOf(w.memberId))}</span>`}</span>
          ${i ? badges(w) : ''}
          ${w.holiday && canEditSchedule() ? `<input type="text" data-duty-note="${w.date}" value="${esc(w.note)}" maxlength="60" placeholder="Ghi chú, ví dụ: Tết Nguyên đán" aria-label="Ghi chú ngày nghỉ ${formatDateVN(w.date)}" />` : w.note ? `<span class="duty-holiday">${esc(w.note)}</span>` : ''}
        </div>`).join('')}`;
    box.querySelectorAll('[data-duty-date]').forEach(sel => sel.addEventListener('change', () => {
      const date = sel.dataset.dutyDate;
      if (!canEditSchedule()) return;
      const item = state.duty.find(d => d.id === date);
      if (item) {
        item.memberId = sel.value;
        if (item.note) item.note = '';
      } else if (sel.value) state.duty.push({ id: date, date, memberId: sel.value });
      saveState();
      renderSchedule();
      if (sel.value === HOLIDAY) box.querySelector(`[data-duty-note="${date}"]`).focus();
    }));
    box.querySelectorAll('[data-duty-note]').forEach(input => input.addEventListener('change', () => {
      const item = state.duty.find(d => d.id === input.dataset.dutyNote);
      if (!canEditSchedule() || !item || item.memberId !== HOLIDAY) return;
      item.note = input.value.trim();
      saveState();
      // Chờ người dùng bấm xong vào ô khác rồi mới vẽ lại
      setTimeout(renderSchedule, 200);
    }));
    box.querySelectorAll('[data-duty-note]').forEach(input => input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); }));
  }

  function renderCalendar() {
    const [y, m] = calMonth.split('-').map(Number);
    const firstDay = new Date(y, m - 1, 1);
    const lastDate = toYMD(new Date(y, m, 0));
    const today = toYMD(new Date());
    document.getElementById('cal-title').textContent = `Tháng ${m}/${y}`;
    const lead = (firstDay.getDay() + 6) % 7;
    const cells = Math.ceil((lead + parseYMD(lastDate).getDate()) / 7) * 7;
    const chip = (a) => {
      const mem = getMember(a.memberId);
      const text = `${mem.name}: ${ABSENCE_TYPES[a.type] || 'Vắng mặt'}, ${rangeText(a.fromDate, a.toDate)}${a.note ? `. ${a.note}` : ''}`;
      return `<button type="button" class="cal-chip ${esc(a.type)}" data-absence="${esc(a.id)}" title="${esc(text)}" aria-label="${esc(text)}"><span>${esc(mem.name)}</span><i>${esc(initials(mem.name))}</i></button>`;
    };
    const shiftChips = (x) => x.memberIds.split(',').map(id => {
      const name = getMember(id).name;
      const text = `${x.title}: ${name}, ${rangeText(x.fromDate, x.toDate)}`;
      return `<button type="button" class="cal-chip shift" data-shift="${esc(x.id)}" title="${esc(text)}" aria-label="${esc(text)}"><span>Trực: ${esc(name)}</span><i>${esc(initials(name))}</i></button>`;
    }).join('');
    document.getElementById('cal-grid').innerHTML = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map(d => `<div class="cal-head">${d}</div>`).join('')
      + Array.from({ length: cells }, (_, i) => {
        const date = addDays(firstDay, i - lead);
        const inMonth = date.slice(0, 7) === calMonth;
        const duty = i % 7 === 5 ? dutyOn(date) : null;
        const holiday = duty && duty.holiday ? `Nghỉ${duty.note ? `: ${duty.note}` : ''}` : '';
        const dutyMember = duty && hasMember(duty.memberId) ? getMember(duty.memberId) : null;
        return `<div class="cal-day${inMonth ? '' : ' out'}${date === today ? ' today' : ''}${i % 7 > 4 ? ' weekend' : ''}" data-day="${date}">
          <b class="tabular">${Number(date.slice(8))}</b>
          ${holiday ? `<div class="cal-duty" title="${esc(holiday)}"><span>${esc(holiday)}</span><i>Nghỉ</i></div>` : ''}
          ${dutyMember ? `<div class="cal-duty" title="${esc(`Trực thứ 7: ${dutyMember.name}`)}"><span>Trực: ${esc(dutyMember.name)}</span><i>${esc(initials(dutyMember.name))}</i></div>` : ''}
          ${shiftsOn(date).map(shiftChips).join('')}
          ${absentOn(date).map(chip).join('')}
        </div>`;
      }).join('');

    const away = absentOn(today);
    const onShift = shiftsOn(today).map(x => `${memberNames(x.memberIds)} (${x.title})`).join(', ');
    document.getElementById('absence-today').textContent = (onShift ? `Hôm nay trực: ${onShift}. ` : '') + (away.length
      ? `Hôm nay vắng: ${away.map(a => `${getMember(a.memberId).name} (${(ABSENCE_TYPES[a.type] || 'vắng mặt').toLowerCase()})`).join(', ')}`
      : 'Hôm nay không có ai vắng mặt');
    const month = { fromDate: `${calMonth}-01`, toDate: lastDate };
    const list = [...state.shifts, ...state.absences.filter(a => hasMember(a.memberId))].filter(x => overlaps(x, month))
      .sort((a, b) => a.fromDate.localeCompare(b.fromDate) || a.toDate.localeCompare(b.toDate));
    const absenceRow = (a) => `
      <div class="absence-row">
        ${avatarHTML(getMember(a.memberId), 26)}
        <div>
          <strong>${esc(getMember(a.memberId).name)}</strong> <span class="cal-type ${esc(a.type)}">${esc(ABSENCE_TYPES[a.type] || 'Vắng mặt')}</span>
          <div class="tabular">${rangeText(a.fromDate, a.toDate)}${a.note ? ` · ${esc(a.note)}` : ''}</div>
        </div>
        ${canEditSchedule() ? `<button type="button" class="btn btn-sm" data-absence="${esc(a.id)}">Sửa</button>` : ''}
      </div>`;
    const shiftRow = (x) => {
      const clash = state.absences.filter(a => hasMember(a.memberId) && shiftHas(x, a.memberId) && overlaps(a, x));
      return `
      <div class="absence-row">
        ${avatarHTML(getMember(x.memberIds.split(',')[0]), 26)}
        <div>
          <strong>${esc(x.title)}</strong> <span class="cal-type shift">Lịch trực Lễ Tết</span>
          <div class="tabular">${rangeText(x.fromDate, x.toDate)} · ${esc(memberNames(x.memberIds))}</div>
          ${clash.map(a => `<span class="badge badge-danger">${esc(getMember(a.memberId).name)} ${esc((ABSENCE_TYPES[a.type] || 'vắng mặt').toLowerCase())} ${rangeText(a.fromDate, a.toDate)}</span>`).join(' ')}
        </div>
        ${canEditSchedule() ? `<button type="button" class="btn btn-sm" data-shift="${esc(x.id)}">Sửa</button>` : ''}
      </div>`;
    };
    document.getElementById('absence-list').innerHTML = list.length
      ? list.map(x => x.memberIds ? shiftRow(x) : absenceRow(x)).join('')
      : '<div class="empty">Tháng này chưa có lịch nào.</div>';

    document.querySelectorAll('#view-schedule [data-shift]').forEach(btn => btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const x = state.shifts.find(y => y.id === btn.dataset.shift);
      if (x && canEditSchedule()) openShiftModal(x);
    }));
    document.querySelectorAll('#view-schedule [data-absence]').forEach(btn => btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const a = state.absences.find(x => x.id === btn.dataset.absence);
      if (a && canEditSchedule()) openAbsenceModal(a);
    }));
    document.querySelectorAll('#cal-grid [data-day]').forEach(cell => cell.addEventListener('click', () => openAbsenceModal(null, cell.dataset.day)));
  }

  function renderSchedule() {
    document.getElementById('btn-edit-rota').hidden = !canEditSchedule();
    document.getElementById('btn-new-absence').hidden = !(currentUser && hasMember(currentUser.id));
    renderDuty();
    renderCalendar();
  }

  function moveMonth(step) {
    const [y, m] = calMonth.split('-').map(Number);
    calMonth = step ? toYMD(new Date(y, m - 1 + step, 1)).slice(0, 7) : toYMD(new Date()).slice(0, 7);
    renderCalendar();
  }
  document.getElementById('cal-prev').addEventListener('click', () => moveMonth(-1));
  document.getElementById('cal-next').addEventListener('click', () => moveMonth(1));
  document.getElementById('cal-today').addEventListener('click', () => moveMonth(0));

  // Một form cho hai loại lịch: vắng mặt (một người) và trực Lễ Tết (chọn nhiều người).
  // Ai cũng thêm, sửa, xóa được lịch của mọi người
  const SHIFT = 'shift';
  const field = (id) => document.getElementById(id);
  function showFormKind() {
    const shift = field('a-type').value === SHIFT;
    field('a-member-group').hidden = shift;
    field('a-note-group').hidden = shift;
    field('a-title-group').hidden = !shift;
    field('a-people-group').hidden = !shift;
    field('a-title').required = shift;
  }
  function openScheduleForm(item, kind, day) {
    const shift = kind === SHIFT;
    field('absence-modal-title').textContent = item ? (shift ? 'Sửa lịch trực Lễ Tết' : 'Sửa lịch vắng mặt') : 'Thêm lịch';
    field('a-id').value = item ? item.id : '';
    // Lịch đã lưu thì không đổi được giữa vắng mặt và trực
    [...field('a-type').options].forEach(o => { o.hidden = o.disabled = Boolean(item) && (o.value === SHIFT) !== shift; });
    field('a-type').value = kind;
    const owner = item && !shift ? item.memberId : currentUser.id;
    const people = state.members.filter(m => !m.inactive || m.id === owner);
    field('a-member').innerHTML = people.map(m => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('');
    field('a-member').value = owner;
    field('a-people').innerHTML = state.members.filter(m => !m.inactive || (item && shift && shiftHas(item, m.id))).map(m => `
      <label class="check-row"><input type="checkbox" value="${esc(m.id)}"${item && shift && shiftHas(item, m.id) ? ' checked' : ''} /> ${avatarHTML(m, 24)} ${esc(m.name)}</label>`).join('');
    field('a-title').value = item && shift ? item.title : '';
    field('a-note').value = item && !shift ? (item.note || '') : '';
    field('a-from').value = item ? item.fromDate : day;
    field('a-to').value = item ? item.toDate : day;
    field('a-to').min = field('a-from').value;
    field('btn-delete-absence').hidden = !item;
    showFormKind();
    openModal('absence-modal');
  }
  function openAbsenceModal(a = null, day = toYMD(new Date())) {
    if (!a && !(currentUser && hasMember(currentUser.id))) return;
    openScheduleForm(a, a ? a.type : 'leave', day);
  }
  function openShiftModal(x) { openScheduleForm(x, SHIFT); }
  field('a-type').addEventListener('change', showFormKind);
  field('btn-new-absence').addEventListener('click', () => openAbsenceModal());
  field('a-from').addEventListener('change', (e) => {
    const to = field('a-to');
    to.min = e.target.value;
    if (to.value < e.target.value) to.value = e.target.value;
  });
  field('absence-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const shift = field('a-type').value === SHIFT;
    const col = shift ? 'shifts' : 'absences';
    const dates = { fromDate: field('a-from').value, toDate: field('a-to').value };
    if (dates.toDate < dates.fromDate) return showToast('Ngày kết thúc phải từ ngày bắt đầu trở đi.', 'danger');
    const payload = shift
      ? { title: field('a-title').value.trim(), memberIds: [...field('a-people').querySelectorAll('input:checked')].map(x => x.value).join(','), ...dates }
      : { memberId: field('a-member').value, type: field('a-type').value, ...dates, note: field('a-note').value.trim() };
    if (shift && !payload.title) return showToast('Nhập tên lịch trực, ví dụ: Trực Tết.', 'danger');
    if (shift && !payload.memberIds) return showToast('Chọn ít nhất một người trực.', 'danger');
    const id = field('a-id').value;
    const old = id && state[col].find(x => x.id === id);
    if (id && !old) { closeModal('absence-modal'); renderSchedule(); return showToast('Lịch này vừa được người khác xóa.', 'danger'); }
    if (!canEditSchedule()) return;
    if (old) Object.assign(old, payload);
    else state[col].push({ id: `${shift ? 's' : 'a'}${Date.now()}${randomId(4)}`, ...payload });
    saveState();
    calMonth = payload.fromDate.slice(0, 7);
    closeModal('absence-modal');
    renderSchedule();
    const clash = [];
    if (shift) {
      const away = state.absences.filter(a => hasMember(a.memberId) && shiftHas(payload, a.memberId) && overlaps(a, payload));
      if (away.length) clash.push(`${[...new Set(away.map(a => getMember(a.memberId).name))].join(', ')} có lịch vắng mặt trong thời gian này`);
    } else {
      const days = [];
      for (let d = nextSaturday(parseYMD(payload.fromDate)); d <= payload.toDate; d = addDays(parseYMD(d), 7)) {
        if (dutyOn(d).memberId === payload.memberId) days.push(formatDateVN(d));
      }
      if (days.length) clash.push(`Trùng lịch trực thứ 7 ngày ${days.join(', ')}, cần đổi người trực`);
      const shifts = state.shifts.filter(x => shiftHas(x, payload.memberId) && overlaps(x, payload));
      if (shifts.length) clash.push(`Trùng lịch ${shifts.map(x => x.title).join(', ')}`);
    }
    showToast(clash.length ? `Đã lưu. ${clash.join('. ')}.` : shift ? 'Đã lưu lịch trực' : 'Đã lưu lịch vắng mặt', clash.length ? 'danger' : 'success');
  });
  field('btn-delete-absence').addEventListener('click', () => {
    const col = field('a-type').value === SHIFT ? 'shifts' : 'absences';
    const item = state[col].find(x => x.id === field('a-id').value);
    if (!canEditSchedule()) return;
    if (!confirm(col === 'shifts' ? 'Xóa lịch trực này?' : `Xóa lịch vắng mặt của ${getMember(item && item.memberId).name}?`)) return;
    state[col] = state[col].filter(x => x !== item);
    saveState();
    closeModal('absence-modal');
    renderSchedule();
  });

  // Sửa vòng trực: người đầu danh sách trực thứ 7 bắt đầu, các tuần trước đó giữ như cũ
  let rotaDraft = [];
  function renderRotaDraft() {
    document.getElementById('rota-list').innerHTML = rotaDraft.map((r, i) => `
      <div class="rota-row${r.on ? '' : ' off'}">
        <label class="check-row"><input type="checkbox" data-rota-on="${i}"${r.on ? ' checked' : ''} /> ${avatarHTML(getMember(r.id), 24)} ${esc(getMember(r.id).name)}</label>
        <button type="button" class="btn btn-icon btn-sm" data-rota-move="${i}" data-step="-1" aria-label="Đưa ${esc(getMember(r.id).name)} lên"${i ? '' : ' disabled'}>↑</button>
        <button type="button" class="btn btn-icon btn-sm" data-rota-move="${i}" data-step="1" aria-label="Đưa ${esc(getMember(r.id).name)} xuống"${i < rotaDraft.length - 1 ? '' : ' disabled'}>↓</button>
      </div>`).join('');
  }
  document.getElementById('rota-list').addEventListener('change', (e) => {
    rotaDraft[Number(e.target.dataset.rotaOn)].on = e.target.checked;
    renderRotaDraft();
  });
  document.getElementById('rota-list').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-rota-move]');
    if (!btn) return;
    const i = Number(btn.dataset.rotaMove);
    const j = i + Number(btn.dataset.step);
    [rotaDraft[i], rotaDraft[j]] = [rotaDraft[j], rotaDraft[i]];
    renderRotaDraft();
  });
  document.getElementById('btn-edit-rota').addEventListener('click', () => {
    if (!canEditSchedule()) return;
    const start = nextSaturday();
    const rota = dutyRota(start);
    const active = activeMembers().map(m => m.id);
    let order = active;
    if (rota) {
      // Xoay để người tới lượt đứng đầu: lưu lại mà không sửa gì thì lịch không đổi
      const ids = rota.order.split(',');
      const at = ids.indexOf(dutyTurn(start));
      order = [...ids.slice(at), ...ids.slice(0, at)].filter(id => active.includes(id));
    }
    rotaDraft = [...order.map(id => ({ id, on: true })), ...active.filter(id => !order.includes(id)).map(id => ({ id, on: false }))];
    document.getElementById('r-start').value = start;
    renderRotaDraft();
    openModal('rota-modal');
  });
  document.getElementById('rota-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!canEditSchedule()) return;
    const date = document.getElementById('r-start').value;
    if (!parseYMD(date) || parseYMD(date).getDay() !== 6) return showToast('Ngày bắt đầu phải là thứ 7.', 'danger');
    const order = rotaDraft.filter(r => r.on).map(r => r.id).join(',');
    if (!order) return showToast('Chọn ít nhất một người trực.', 'danger');
    state.duty.forEach(d => { if (d.id.startsWith('r') && d.date > date && !d.off) d.off = true; });
    const same = state.duty.find(d => d.id === `r${date}`);
    if (same) Object.assign(same, { order, off: false });
    else state.duty.push({ id: `r${date}`, date, order, off: false });
    saveState();
    closeModal('rota-modal');
    renderSchedule();
    showToast('Đã lưu vòng trực', 'success');
  });

  // ---------------- EMAIL REMINDER CENTER ----------------
  function getEmailContext() {
    const target = document.getElementById('email-target').value || 'all';
    const soonDays = Number(document.getElementById('email-soon-days').value || state.emailConfig.soonDays || 7);
    const recipients = target === 'all'
      ? activeMembers().filter(m => m.email)
      : state.members.filter(m => m.id === target);
    const scopedTasks = target === 'all'
      ? state.tasks
      : state.tasks.filter(t => isAssigned(t, target));

    const overdue = scopedTasks.filter(t => getDeadlineStatus(t, soonDays) === 'overdue').sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999'));
    const soon = scopedTasks.filter(t => getDeadlineStatus(t, soonDays) === 'soon').sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999'));
    const to = recipients.map(m => m.email).join('; ');
    const toMailto = recipients.map(m => m.email).join(',');
    const cc = document.getElementById('email-cc').value.trim();
    const subject = document.getElementById('email-subject').value.trim() || state.emailConfig.subject;
    const intro = document.getElementById('email-intro').value.trim() || state.emailConfig.intro;
    return { target, soonDays, recipients, overdue, soon, to, toMailto, cc, subject, intro };
  }

  function buildOutlookHTML(ctx) {
    const renderTable = (items, color, emptyMsg) => {
      if (!items.length) return `<p style="font-size:13px;color:#64748b;margin:8px 0 0;">${emptyMsg}</p>`;
      return `
        <table cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;margin-top:8px;font-size:13px;font-family:'Segoe UI',Arial,sans-serif;">
          <thead>
            <tr style="background:#f4f7fb;">
              <th align="left" style="padding:8px;border:1px solid #d9e1eb;color:#475569;">Mã</th>
              <th align="left" style="padding:8px;border:1px solid #d9e1eb;color:#475569;">Đầu mục công việc</th>
              <th align="left" style="padding:8px;border:1px solid #d9e1eb;color:#475569;">Phụ trách</th>
              <th align="left" style="padding:8px;border:1px solid #d9e1eb;color:#475569;">Hạn</th>
            </tr>
          </thead>
          <tbody>
            ${items.map(t => {
              const diff = daysDiffFromToday(t.dueDate);
              const note = diff < 0 ? `Quá hạn ${Math.abs(diff)}n` : diff === 0 ? 'Hôm nay' : `Còn ${diff}n`;
              return `
                <tr>
                  <td style="padding:8px;border:1px solid #d9e1eb;font-weight:600;color:#475569;">${esc(t.id)}</td>
                  <td style="padding:8px;border:1px solid #d9e1eb;color:#152233;"><strong>${esc(t.title)}</strong><br><span style="font-size:11px;color:#64748b;">${esc(STATUS_LABELS[shownStatus(t)])} · ${t.progress || 0}%</span></td>
                  <td style="padding:8px;border:1px solid #d9e1eb;color:#334155;">${esc(assigneeNames(t))}</td>
                  <td style="padding:8px;border:1px solid #d9e1eb;white-space:nowrap;"><strong style="color:${color};">${formatDateVN(t.dueDate)}</strong><br><span style="font-size:11px;color:${color};">${note}</span></td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      `;
    };
    return `
      <div style="font-family:'Segoe UI',Arial,sans-serif;color:#1c2836;line-height:1.5;">
        <div style="background:#0f6cbd;color:#ffffff;padding:18px 22px;">
          <div style="font-size:12px;opacity:0.9;text-transform:uppercase;letter-spacing:0.05em;">SSQA-Track · Nhắc việc định kỳ</div>
          <div style="font-size:19px;font-weight:700;margin-top:4px;">Tổng hợp công việc</div>
        </div>
        <div style="padding:20px 22px;">
          <p style="margin:0 0 14px;font-size:13px;white-space:pre-line;">${esc(ctx.intro)}</p>
          <table cellpadding="0" cellspacing="0" border="0" style="margin-bottom:18px;font-family:'Segoe UI',Arial,sans-serif;">
            <tr>
              <td style="padding:10px 16px;background:#fce8ec;border-radius:6px;text-align:center;">
                <div style="font-size:20px;font-weight:700;color:#c4314b;">${ctx.overdue.length}</div>
                <div style="font-size:11px;color:#8a1f32;">Quá hạn</div>
              </td>
              <td style="width:12px;"></td>
              <td style="padding:10px 16px;background:#fff3df;border-radius:6px;text-align:center;">
                <div style="font-size:20px;font-weight:700;color:#b86200;">${ctx.soon.length}</div>
                <div style="font-size:11px;color:#7a4100;">Sắp đến hạn (${ctx.soonDays}n)</div>
              </td>
            </tr>
          </table>
          <h4 style="margin:14px 0 4px;font-size:14px;color:#c4314b;">1. Công việc QUÁ HẠN (${ctx.overdue.length})</h4>
          ${renderTable(ctx.overdue, '#c4314b', 'Không có công việc quá hạn.')}
          <h4 style="margin:18px 0 4px;font-size:14px;color:#b86200;">2. Công việc GẦN ĐẾN HẠN trong ${ctx.soonDays} ngày (${ctx.soon.length})</h4>
          ${renderTable(ctx.soon, '#b86200', 'Không có công việc sắp đến hạn trong kỳ này.')}
          <p style="margin:20px 0 0;font-size:12px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:12px;">
            Email được tạo từ SSQA-Track. Vui lòng mở tệp quản lý công việc chung để cập nhật tiến độ.
          </p>
        </div>
      </div>
    `;
  }

  function buildPlainText(ctx) {
    const lines = [];
    lines.push(ctx.intro, '');
    lines.push(`=== 1. CÔNG VIỆC QUÁ HẠN (${ctx.overdue.length}) ===`);
    if (!ctx.overdue.length) lines.push('(Không có)');
    ctx.overdue.forEach(t => {
      const d = Math.abs(daysDiffFromToday(t.dueDate));
      lines.push(`- [${t.id}] ${t.title} | ${assigneeNames(t)} | Hạn: ${formatDateVN(t.dueDate)} (quá hạn ${d} ngày)`);
    });
    lines.push('', `=== 2. GẦN ĐẾN HẠN TRONG ${ctx.soonDays} NGÀY (${ctx.soon.length}) ===`);
    if (!ctx.soon.length) lines.push('(Không có)');
    ctx.soon.forEach(t => {
      const d = daysDiffFromToday(t.dueDate);
      lines.push(`- [${t.id}] ${t.title} | ${assigneeNames(t)} | Hạn: ${formatDateVN(t.dueDate)} (${d === 0 ? 'hôm nay' : `còn ${d} ngày`})`);
    });
    lines.push('', 'Trân trọng, SSQA-Track');
    return lines.join('\n');
  }

  // CC đã lưu từ trước có thể còn email của người đã nghỉ, trong dữ liệu gốc hoặc trong trình duyệt: bỏ các email đó
  function withoutRetired(cc) {
    const retired = retiredMembers().map(m => (m.email || '').trim().toLowerCase()).filter(Boolean);
    const list = String(cc || '').split(/[;,]/).map(x => x.trim()).filter(Boolean);
    return list.filter(x => !retired.includes(x.toLowerCase())).join('; ');
  }

  // Tiêu đề mẫu cũ có ghi tháng, còn nằm trong dữ liệu gốc hoặc trong trình duyệt. Tiêu đề do người dùng tự đặt thì giữ nguyên
  function withoutMonth(subject) {
    return String(subject || '').replace(/^(\[SSQA \d{4} - Nhắc việc) tháng \d{1,2}\/\d{4}\]/, '$1]');
  }

  function renderEmailView() {
    document.getElementById('email-send-hint').hidden = true;
    document.getElementById('email-soon-days').value = String(state.emailConfig.soonDays || 7);
    if (!document.getElementById('email-cc').dataset.init) {
      state.emailConfig.cc = withoutRetired(state.emailConfig.cc);
      document.getElementById('email-cc').value = state.emailConfig.cc;
      state.emailConfig.subject = withoutMonth(state.emailConfig.subject);
      document.getElementById('email-subject').value = state.emailConfig.subject;
      document.getElementById('email-intro').value = state.emailConfig.intro || '';
      document.getElementById('email-cc').dataset.init = '1';
    }

    const ctx = getEmailContext();
    document.getElementById('email-summary-stats').textContent = `${ctx.overdue.length} việc quá hạn · ${ctx.soon.length} việc sắp đến hạn`;
    document.getElementById('email-meta-box').innerHTML = `
      <div><strong>Tới (To):</strong> ${esc(ctx.to || '(Chưa có email)')}</div>
      ${ctx.cc ? `<div><strong>CC:</strong> ${esc(ctx.cc)}</div>` : ''}
      <div><strong>Tiêu đề:</strong> ${esc(ctx.subject)}</div>
    `;
    document.getElementById('email-html-preview').innerHTML = buildOutlookHTML(ctx);

    const hist = state.reminderHistory || [];
    document.getElementById('reminder-history').innerHTML = hist.length
      ? hist.slice().reverse().map(h => `
          <div style="display:flex;justify-content:space-between;gap:8px;padding:7px 0;border-bottom:1px solid var(--border);">
            <div><strong>${formatDateVN(h.sentAt)}</strong> · ${esc(h.target)}<div style="font-size:11px;color:var(--text-muted);">${esc(h.method || 'Email')}</div></div>
            <div class="tabular" style="white-space:nowrap;font-weight:600;color:var(--danger);">${h.overdueCount} quá · <span style="color:var(--warning);">${h.soonCount} sắp</span></div>
          </div>
        `).join('')
      : 'Chưa có lịch sử gửi nhắc việc.';
  }

  ['email-target', 'email-soon-days', 'email-cc', 'email-subject', 'email-intro'].forEach(id => {
    document.getElementById(id).addEventListener('input', () => {
      state.emailConfig.soonDays = Number(document.getElementById('email-soon-days').value || 7);
      state.emailConfig.cc = document.getElementById('email-cc').value.trim();
      state.emailConfig.subject = document.getElementById('email-subject').value;
      state.emailConfig.intro = document.getElementById('email-intro').value;
      document.getElementById('dash-soon-days').value = String(state.emailConfig.soonDays);
      saveState();
      renderEmailView();
      updateAlertsAndBanner();
    });
  });

  // Link dài hơn mức này có thể bị Windows hoặc máy chủ từ chối. Khi đó không cắt bớt việc: chép cả email
  // (có bảng màu) vào bộ nhớ tạm, mở thư đã có người nhận, CC, tiêu đề, và nhắc người dùng dán nội dung.
  const MAX_MAIL_LINK = 2000;
  const splitEmails = (text) => String(text || '').split(/[;,]/).map(x => x.trim()).filter(Boolean).map(encodeURIComponent).join(',');
  function mailLink(ctx, viaWeb, body) {
    const to = splitEmails(ctx.toMailto);
    const params = [];
    if (viaWeb && to) params.push(`to=${to}`);
    if (ctx.cc) params.push(`cc=${splitEmails(ctx.cc)}`);
    params.push(`subject=${encodeURIComponent(ctx.subject || '')}`);
    if (body) params.push(`body=${encodeURIComponent(body.replace(/\n/g, '\r\n'))}`);
    return `${viaWeb ? 'https://outlook.office.com/mail/deeplink/compose' : `mailto:${to}`}?${params.join('&')}`;
  }
  async function copyEmail(ctx) {
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([buildOutlookHTML(ctx)], { type: 'text/html' }),
        'text/plain': new Blob([buildPlainText(ctx)], { type: 'text/plain' })
      })]);
      return true;
    } catch (e) { return false; }
  }
  async function sendWithOutlook(viaWeb) {
    const ctx = getEmailContext();
    const hint = document.getElementById('email-send-hint');
    let link = mailLink(ctx, viaWeb, buildPlainText(ctx));
    let message = 'Thư đã có sẵn toàn bộ nội dung.';
    if (link.length > MAX_MAIL_LINK) {
      // Chép xong mới mở Outlook, vì khi trang mất tiêu điểm thì trình duyệt không cho chép nữa
      if (!await copyEmail(ctx)) {
        hint.textContent = 'Trình duyệt không cho chép nội dung email nên chưa mở Outlook. Hãy cho phép trang này dùng bộ nhớ tạm (clipboard) rồi bấm lại.';
        hint.hidden = false;
        return;
      }
      link = mailLink(ctx, viaWeb, '');
      message = 'Email dài nên nội dung đã được chép sẵn: bấm vào phần nội dung thư rồi nhấn Ctrl+V.';
    }
    if (viaWeb) {
      const win = window.open(link, '_blank');
      if (win) win.opener = null;
      else message = 'Trình duyệt đã chặn cửa sổ mới. Hãy cho phép trang này mở cửa sổ (pop-up) rồi bấm lại.';
    } else {
      window.location.href = link;
    }
    hint.textContent = message;
    hint.hidden = false;
  }
  document.getElementById('btn-email-app').addEventListener('click', () => sendWithOutlook(false));
  document.getElementById('btn-email-web').addEventListener('click', () => sendWithOutlook(true));

  document.getElementById('btn-mark-month-sent').addEventListener('click', () => {
    const ctx = getEmailContext();
    state.reminderHistory = state.reminderHistory || [];
    state.reminderHistory.push({
      month: currentMonthKey(),
      sentAt: toYMD(new Date()),
      target: ctx.target === 'all' ? 'Toàn bộ nhóm' : getMember(ctx.target).name,
      overdueCount: ctx.overdue.length,
      soonCount: ctx.soon.length,
      method: 'Outlook / Thủ công'
    });
    saveState();
    renderEmailView();
    updateAlertsAndBanner();
    showToast('Đã ghi nhận gửi email nhắc việc', 'success');
  });

  // ---------------- LƯU TRỮ (FIREBASE HOẶC THƯ MỤC ONEDRIVE) ----------------
  // ssqa-data.json là dữ liệu gốc và không bao giờ bị web ghi đè. Mỗi trình duyệt chỉ ghi vào
  // tệp riêng của mình trong thư mục "changes", nên hai người lưu cùng lúc không đè mất nhau.
  // Khi đọc, web ghép dữ liệu gốc với mọi tệp thay đổi; cùng một ô thì lần sửa sau cùng được giữ.
  const DATA_FILE = 'ssqa-data.json';
  const CHANGES_DIR = 'changes';
  const POLL_MS = 20000;
  const USER_KEY = 'ssqa_user';
  const EMAIL_KEY = 'ssqa_email';
  const MAIL_CFG_KEY = 'ssqa_email_config';
  const SEP = '|';
  const COLLECTIONS = ['members', 'tasks', 'absences', 'shifts', 'duty'];
  // Trường đã bỏ nhưng còn trong dữ liệu gốc hoặc tệp thay đổi cũ: không đọc vào nữa
  const REMOVED_FIELDS = ['aspectId'];

  let store = null;
  let backend = null;
  let base = null;
  let baseTag = null;
  let changeFiles = new Map();
  let own = null;
  let lastFlat = new Map();
  let lastEdit = new Map();
  let clock = 0;
  // Số thứ tự lần sửa gần nhất và lần sửa cuối cùng đã nằm trong bản ghi lên nơi lưu
  let editSeq = 0;
  let savedSeq = 0;
  let flushTimer = null;
  let refreshing = false;
  let refreshAgain = false;
  let renderPending = false;
  let currentUser = null;
  let needPermission = false;
  let installPrompt = null;

  function emptyState() {
    return { members: [], tasks: [], absences: [], shifts: [], duty: [], reminderHistory: [], emailConfig: { soonDays: 7 } };
  }
  function readLocal(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; }
  }
  function writeLocal(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
  }
  function randomId(len) {
    const bytes = crypto.getRandomValues(new Uint8Array(len));
    return [...bytes].map(b => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
  }

  // Trải dữ liệu thành từng ô "bảng|mã|trường" để so sánh và ghép theo ô
  function flatten(src, isBase) {
    const flat = new Map();
    const childId = (item, i) => item.id || (item.id = isBase ? `b${String(i).padStart(4, '0')}` : `n${Date.now()}${randomId(4)}`);
    COLLECTIONS.forEach(col => (src[col] || []).forEach(item => {
      Object.keys(item).forEach(field => {
        if (field === 'id' || field === 'comments' || item[field] === undefined || REMOVED_FIELDS.includes(field)) return;
        flat.set([col, item.id, field].join(SEP), item[field]);
      });
      (item.comments || []).forEach((c, i) => flat.set([col, item.id, 'comments', childId(c, i)].join(SEP), c));
    }));
    (src.reminderHistory || []).forEach((h, i) => flat.set(['history', childId(h, i)].join(SEP), h));
    return flat;
  }

  function newer(a, b) {
    return !b || a.t > b.t || (a.t === b.t && String(a.w) > String(b.w));
  }

  // Ô "Người phối hợp" cũ là chữ tự gõ (tên không có Ms./Mr., "All", "2Tên" là hai người cùng tên). Ô đó đã bỏ:
  // ai nhận ra được tên thì thành người đồng phụ trách. Dữ liệu cũ vẫn giữ nguyên, chỉ quy đổi khi đọc,
  // và so với tên trong dữ liệu gốc để sau này đổi tên thành viên cũng không mất người
  function oldCollaborators(text, members) {
    if (!text || !text.trim()) return [];
    const people = base.members.map(m => ({ id: m.id, name: m.name.normalize('NFC').replace(/^(Mrs|Ms|Mr)\b\.?\s*/i, '').trim() }))
      .filter(p => p.name).sort((a, b) => b.name.length - a.name.length);
    let rest = ` ${text.normalize('NFC')} `;
    const found = [];
    const take = (name, idsOf) => {
      const pattern = new RegExp(`([^\\p{L}\\d])(\\d?)\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\p{L})`, 'giu');
      rest = rest.replace(pattern, (all, before, count, at) => {
        found.push({ at, ids: idsOf(Number(count)) });
        return before + '.'.repeat(all.length - before.length);
      });
    };
    take('All', () => base.members.filter(m => members.get(m.id) && !members.get(m.id).inactive).map(m => m.id));
    people.forEach(p => take(p.name, count => count > 1 ? base.members.filter(m => people.find(x => x.id === m.id)?.name.startsWith(p.name)).map(m => m.id) : [p.id]));
    return found.sort((a, b) => a.at - b.at).flatMap(f => f.ids);
  }
  function mergedAssignees(task, members) {
    const first = task.assigneeId || '';
    const ids = (task.assigneeIds || '').split(',').filter(Boolean);
    // Chưa ai sửa người phụ trách bằng trang mới: người phụ trách cũ cộng người phối hợp cũ.
    // Người đầu không khớp assigneeId nghĩa là trang phiên bản cũ vừa đổi người: thay người đầu, giữ những người còn lại
    const list = task.assigneeIds === undefined ? [first, ...oldCollaborators(task.collaborators, members)]
      : (ids[0] || '') === first ? ids : [first, ...ids.slice(1)];
    return [...new Set(list)].filter(Boolean).join(',');
  }

  function mergeAll() {
    const cells = new Map();
    flatten(base, true).forEach((v, k) => cells.set(k, { v, t: 0, w: '' }));
    const apply = (file) => Object.entries(file.entries).forEach(([k, e]) => {
      const cell = { ...e, w: file.writer };
      if (e.t > clock) clock = e.t;
      if (newer(cell, cells.get(k))) cells.set(k, cell);
    });
    changeFiles.forEach(f => apply(f.data));
    apply(own);

    const items = Object.fromEntries(COLLECTIONS.map(col => [col, new Map()]));
    const history = [];
    lastEdit = new Map();
    cells.forEach((cell, key) => {
      const [col, id, field, sub] = key.split(SEP);
      if (col === 'history') { history.push({ cell, item: cell.v }); return; }
      if (!items[col] || REMOVED_FIELDS.includes(field)) return;
      if (!items[col].has(id)) items[col].set(id, { obj: { id }, comments: [], deleted: false });
      const it = items[col].get(id);
      if (field === '_del') it.deleted = Boolean(cell.v);
      else if (field === 'comments') it.comments.push({ cell, item: cell.v });
      else it.obj[field] = cell.v;
      if (col === 'tasks' && field === 'status' && cell.v === 'done' && cell.t) it.doneAt = cell.t;
      if (col === 'tasks' && cell.t > (lastEdit.get(id)?.t || 0)) lastEdit.set(id, { t: cell.t, by: cell.by });
    });
    // Việc Done chưa có ngày hoàn thành: lấy ngày bấm Done; việc đã Done từ trước khi có web thì lấy hạn hoàn thành
    const completedFrom = (it) => it.obj.status === 'done' && !it.obj.completedDate
      ? { completedDate: it.doneAt ? toYMD(new Date(it.doneAt)) : it.obj.dueDate || '' } : {};
    const byTime = (a, b) => a.cell.t - b.cell.t || String(a.item.id).localeCompare(String(b.item.id));
    const collect = (col, required) => [...items[col].values()]
      .filter(it => !it.deleted && it.obj[required])
      .map(it => col === 'tasks' ? { ...it.obj, ...completedFrom(it), comments: it.comments.sort(byTime).map(c => ({ ...c.item })) } : it.obj);
    const members = collect('members', 'name');
    const byId = new Map(members.map(m => [m.id, m]));
    return {
      members,
      tasks: collect('tasks', 'title').map(t => ({ ...t, assigneeIds: mergedAssignees(t, byId) })),
      absences: collect('absences', 'memberId'),
      shifts: collect('shifts', 'memberIds'),
      duty: collect('duty', 'date'),
      reminderHistory: history.sort(byTime).map(h => ({ ...h.item })),
      emailConfig: { soonDays: 7, ...(base.emailConfig || {}), ...(readLocal(MAIL_CFG_KEY) || {}) }
    };
  }

  function sameFlat(a, b) {
    if (a.size !== b.size) return false;
    for (const [k, v] of a) if (!b.has(k) || JSON.stringify(v) !== JSON.stringify(b.get(k))) return false;
    return true;
  }

  // Nhật ký nằm chung tệp thay đổi của từng trình duyệt với mã "log|...", nên không cần thêm quyền trên máy chủ
  // Giữ 1 năm. Firestore chỉ nhận 1 MiB mỗi tài liệu, nên tệp quá lớn thì bỏ dòng nhật ký cũ nhất để luôn lưu được công việc.
  const LOG_DAYS = 365;
  const FILE_MAX_BYTES = 700000;
  // Tệp dài hơn mức này thì lần mở web sau ghi sang tệp mới; tệp cũ vẫn được đọc và không bị xóa
  const FILE_ROTATE_CHARS = 150000;
  const shortText = (v) => typeof v === 'string' && v.length > 160 ? `${v.slice(0, 160)}…` : v;
  function logChanges(now, t, by) {
    const add = (v) => { own.entries[['log', `${t}${randomId(5)}`].join(SEP)] = { v: { u: currentUser ? currentUser.id : '', ...v }, t, by }; };
    const itemKey = (k) => k.split(SEP).slice(0, 2).join(SEP);
    const before = new Set([...lastFlat.keys()].map(itemKey));
    const after = new Set([...now.keys()].map(itemKey));
    const getOf = (flat, key) => (field) => flat.get(key + SEP + field);
    const nameOf = (flat, key) => flat.get(key + SEP + 'title') || flat.get(key + SEP + 'name') || scheduleName(key, getOf(flat, key));
    const isItem = (key) => COLLECTIONS.includes(key.split(SEP)[0]);
    after.forEach(key => { if (isItem(key) && !before.has(key)) add({ key, field: '_new', name: nameOf(now, key), to: scheduleSummary(key, getOf(now, key)) }); });
    before.forEach(key => { if (isItem(key) && !after.has(key)) add({ key, field: '_del', name: nameOf(lastFlat, key), from: scheduleSummary(key, getOf(lastFlat, key)) }); });
    now.forEach((v, k) => {
      const key = itemKey(k);
      const [, , field] = k.split(SEP);
      if (!isItem(key) || !before.has(key) || JSON.stringify(lastFlat.get(k)) === JSON.stringify(v)) return;
      if (field === 'comments') { if (!lastFlat.has(k)) add({ key, field, to: shortText(v.text) }); return; }
      // Tiến độ và ngày hoàn thành tự đổi theo trạng thái thì không ghi thành dòng riêng
      const statusKey = key + SEP + 'status';
      if ((field === 'progress' || field === 'completedDate') && now.get(statusKey) !== lastFlat.get(statusKey)) return;
      if (field === 'assigneeId') return; // đi kèm assigneeIds
      if (key.startsWith('duty' + SEP) && !['order', 'memberId', 'note'].includes(field)) return;
      if (/^(absences|shifts|duty)/.test(key)) { add({ key, field, name: nameOf(now, key), from: shortText(lastFlat.get(k)), to: shortText(v) }); return; }
      if (field === 'avatar') { add({ key, field, to: v ? 1 : '' }); return; }
      add({ key, field, from: shortText(lastFlat.get(k)), to: shortText(v) });
    });
  }
  function pruneLog(entries) {
    const logs = Object.keys(entries).filter(k => k.startsWith('log' + SEP)).sort((a, b) => entries[a].t - entries[b].t);
    const bytes = (v) => new TextEncoder().encode(JSON.stringify(v)).length;
    const oldest = Date.now() - LOG_DAYS * 86400000;
    let size = bytes(entries);
    for (const k of logs) {
      if (entries[k].t >= oldest && size <= FILE_MAX_BYTES) break;
      size -= bytes(k) + bytes(entries[k]) + 2;
      delete entries[k];
    }
  }

  // quiet: web tự chỉnh dữ liệu, không phải thao tác của người dùng, nên không ghi nhật ký
  function saveState({ quiet = false } = {}) {
    writeLocal(MAIL_CFG_KEY, state.emailConfig);
    const now = flatten(state, false);
    const t = Math.max(Date.now(), clock + 1);
    const by = currentUser ? currentUser.name : '';
    let changed = 0;
    const put = (key, v) => { own.entries[key] = quiet ? { v, t, by, quiet } : { v, t, by }; changed++; };
    now.forEach((v, k) => {
      if (!lastFlat.has(k) || JSON.stringify(lastFlat.get(k)) !== JSON.stringify(v)) put(k, JSON.parse(JSON.stringify(v)));
    });
    const idsOf = (flat) => new Set([...flat.keys()].map(k => k.split(SEP)).filter(p => p[0] !== 'history').map(p => p[0] + SEP + p[1]));
    const kept = idsOf(now);
    idsOf(lastFlat).forEach(id => { if (!kept.has(id)) put(id + SEP + '_del', true); });
    if (!changed) return;
    if (!quiet) logChanges(now, t, by);
    clock = t;
    editSeq++;
    lastFlat = new Map([...now].map(([k, v]) => [k, JSON.parse(JSON.stringify(v))]));
    now.forEach((v, k) => { const p = k.split(SEP); if (p[0] === 'tasks' && own.entries[k]?.t === t) lastEdit.set(p[1], { t, by }); });
    if (!persistOwn()) showToast('Trình duyệt hết chỗ lưu tạm. Đừng đóng trang cho tới khi hiện "Đã lưu".', 'danger');
    setSyncStatus('saving');
    clearTimeout(flushTimer);
    flushTimer = setTimeout(flush, 700);
  }

  function isDirty() { return editSeq > savedSeq; }
  function ownKey() { return ['ssqa_own', base.datasetId || 'default', store.scope].filter(Boolean).join('_'); }
  function persistOwn() { return writeLocal(ownKey(), { ...own, dirty: isDirty() }); }
  function unionEntries(target, source) {
    Object.entries(source || {}).forEach(([k, e]) => { if (!target[k] || e.t > target[k].t) target[k] = e; });
  }

  function withLock(fn) {
    return navigator.locks ? navigator.locks.request('ssqa-write', fn) : fn();
  }

  // Ghi tệp thay đổi của riêng trình duyệt này
  async function flush() {
    if (!store || !isDirty()) return;
    let writtenSeq = 0;
    try {
      await withLock(async () => {
        const saved = await store.readChange(own.file);
        if (saved) unionEntries(own.entries, JSON.parse(saved).entries);
        unionEntries(own.entries, (readLocal(ownKey()) || {}).entries);
        pruneLog(own.entries);
        writtenSeq = editSeq;
        await store.writeChange(own.file, JSON.stringify({ writer: own.writer, entries: own.entries }));
      });
      savedSeq = Math.max(savedSeq, writtenSeq);
      if (!isDirty()) {
        persistOwn();
        setSyncStatus('ok');
      } else {
        clearTimeout(flushTimer);
        flushTimer = setTimeout(flush, 300);
      }
    } catch (err) {
      reportSyncError(err, true);
    }
  }

  async function refresh() {
    if (!store) return;
    if (refreshing) { refreshAgain = true; return; }
    refreshing = true;
    try {
      if (isDirty()) await flush();
      const listing = await store.list();
      if (listing.baseTag !== baseTag) {
        base = parseBase(await store.readBase());
        baseTag = listing.baseTag;
      }
      const seen = new Set();
      for (const f of listing.changes) {
        seen.add(f.name);
        if (f.name === own.file || changeFiles.get(f.name)?.tag === f.tag) continue;
        try {
          const data = JSON.parse(await f.read());
          if (data && data.entries) changeFiles.set(f.name, { tag: f.tag, data });
        } catch (err) {
          // OneDrive có thể đang tải dở tệp này: giữ bản đã đọc trước đó và thử lại lượt sau
          if (!(err instanceof SyntaxError) && err.name !== 'NotReadableError' && err.name !== 'NotFoundError') throw err;
        }
      }
      [...changeFiles.keys()].forEach(name => { if (!seen.has(name)) changeFiles.delete(name); });
      const merged = mergeAll();
      const flat = flatten(merged, false);
      if (!sameFlat(flat, lastFlat)) {
        state = merged;
        lastFlat = new Map([...flat].map(([k, v]) => [k, JSON.parse(JSON.stringify(v))]));
        renderPending = true;
      }
      renderIfIdle();
      if (!isDirty()) setSyncStatus('ok');
    } catch (err) {
      reportSyncError(err, false);
    } finally {
      refreshing = false;
      if (refreshAgain) { refreshAgain = false; refresh(); }
    }
  }

  // Không vẽ lại màn hình khi người dùng đang mở form, mở danh sách chọn hoặc kéo thẻ
  let dragging = false;
  document.addEventListener('dragstart', () => { dragging = true; });
  document.addEventListener('dragend', () => { dragging = false; });
  // Thả vào cột khác thì thẻ cũ bị vẽ lại, trình duyệt không báo dragend nữa
  document.addEventListener('drop', () => { dragging = false; });
  let renderedDay = toYMD(new Date());
  function renderIfIdle() {
    // Trang mở qua đêm: vẽ lại để việc vừa quá hạn sang Late
    if (toYMD(new Date()) !== renderedDay) { renderedDay = toYMD(new Date()); renderPending = true; }
    if (!renderPending) return;
    const el = document.activeElement;
    const busy = dragging || document.querySelector('.modal-backdrop.open') || (el && el.matches('main select, #view-schedule input, #view-email input, #view-email textarea'));
    if (busy) return;
    renderPending = false;
    populateSelects();
    renderAll();
  }
  setInterval(renderIfIdle, 1500);

  function parseBase(text) {
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed.tasks) || !Array.isArray(parsed.members)) throw new Error(`Tệp ${DATA_FILE} không đúng định dạng`);
    return parsed;
  }

  function setSyncStatus(kind, text) {
    const labels = { off: 'Chưa mở dữ liệu', saving: 'Đang lưu...', ok: 'Đã lưu', error: 'Chưa lưu được' };
    if (kind === 'ok' && store && store.kind === 'folder') labels.ok = 'Đã lưu vào thư mục OneDrive';
    document.getElementById('sync-status-text').textContent = text || labels[kind];
    document.querySelector('.sync-dot').className = `sync-dot ${kind === 'ok' ? '' : kind === 'error' ? 'error' : 'local'}`;
  }

  let lastErrorShown = '';
  function reportSyncError(err, writing) {
    console.warn('Sync error', err);
    let msg = writing ? 'Chưa lưu được, web sẽ tự thử lại. Thay đổi đang được giữ trên máy này.' : 'Chưa đọc được dữ liệu mới, web sẽ tự thử lại.';
    if (err.name === 'NotAllowedError' && store.kind === 'folder') { needPermission = true; msg = 'Trình duyệt đã tạm khóa quyền vào thư mục. Bấm vào ô trạng thái ở góc trên để mở lại. Thay đổi của bạn vẫn được giữ trên máy này.'; }
    else if (err.code === 'permission-denied' || err.name === 'NoModificationAllowedError') msg = 'Bạn chưa có quyền sửa dữ liệu. Hãy nhờ người quản lý cấp quyền chỉnh sửa.';
    setSyncStatus('error', needPermission ? 'Bấm để mở lại quyền' : writing || isDirty() ? 'Chưa lưu được' : 'Mất kết nối');
    if (msg !== lastErrorShown) { showToast(msg, 'danger'); lastErrorShown = msg; setTimeout(() => { lastErrorShown = ''; }, 60000); }
  }

  // ----- Cách 1: thư mục OneDrive đã đồng bộ về máy (Edge / Chrome trên máy tính) -----
  function folderStore(dir) {
    const readFrom = async (d, name) => (await (await d.getFileHandle(name)).getFile()).text();
    return {
      kind: 'folder',
      dir,
      label: dir.name,
      readBase: () => readFrom(dir, DATA_FILE),
      async list() {
        const baseFile = await (await dir.getFileHandle(DATA_FILE)).getFile();
        const sub = await dir.getDirectoryHandle(CHANGES_DIR, { create: true });
        const changes = [];
        for await (const [name, handle] of sub.entries()) {
          if (handle.kind !== 'file' || !name.endsWith('.json')) continue;
          const file = await handle.getFile();
          changes.push({ name, tag: `${file.lastModified}-${file.size}`, read: () => file.text() });
        }
        return { baseTag: `${baseFile.lastModified}-${baseFile.size}`, changes };
      },
      async readChange(name) {
        const sub = await dir.getDirectoryHandle(CHANGES_DIR, { create: true });
        try { return await readFrom(sub, name); } catch (e) { if (e.name === 'NotFoundError') return null; throw e; }
      },
      async writeChange(name, text) {
        const sub = await dir.getDirectoryHandle(CHANGES_DIR, { create: true });
        const w = await (await sub.getFileHandle(name, { create: true })).createWritable();
        await w.write(text);
        await w.close();
      }
    };
  }

  function handleDb(mode, fn) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open('ssqa', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('handles');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        try {
          const tx = open.result.transaction('handles', mode);
          const req = fn(tx.objectStore('handles'));
          tx.oncomplete = () => resolve(req.result);
          tx.onerror = () => reject(tx.error);
        } catch (err) { reject(err); }
      };
    });
  }

  // ----- Cách 2: đăng nhập và lưu trên Firebase (một đường link cho mọi người) -----
  function firebaseStore(user) {
    let docs = null;
    let listenError = null;
    let stop = null;
    let ready = null;
    const listen = () => {
      listenError = null;
      ready = new Promise((resolve) => {
        stop = backend.watchChanges((next) => {
          const first = docs === null;
          docs = next;
          resolve();
          if (!first) refresh();
        }, (err) => { listenError = err; stop = null; resolve(); });
      });
    };
    const current = async () => {
      if (!stop) listen();
      await Promise.race([ready, new Promise((_, reject) => setTimeout(() => reject(new Error('Hết thời gian chờ kết nối')), 15000))]);
      if (listenError) throw listenError;
      return docs;
    };
    const idOf = (name) => name.replace(/\.json$/, '');
    return {
      kind: 'firebase',
      label: 'Firebase',
      scope: user.uid,
      fileName: (writer) => `${user.uid}_${writer}.json`,
      readBase: () => backend.readBase(),
      async list() {
        const all = await current();
        return {
          baseTag: 'base',
          changes: [...all].map(([id, d]) => ({ name: `${id}.json`, tag: `${d.updatedAt ? d.updatedAt.toMillis() : 0}-${d.text.length}`, read: async () => d.text }))
        };
      },
      async readChange(name) {
        const found = (await current()).get(idOf(name));
        return found ? found.text : null;
      },
      writeChange: (name, text) => backend.writeChange(idOf(name), text),
      close() { if (stop) stop(); }
    };
  }

  // ----- Chạy thử trên máy: dữ liệu mẫu hoặc bản sao dữ liệu thật, chỉ lưu trong trình duyệt này -----
  const TEST_MODE = location.hostname !== LIVE_HOST;
  const TEST_COPY_KEY = 'ssqa_ban_sao';
  const TEST_CHANGES_KEY = 'ssqa_mau';
  function sampleStore() {
    const copy = readLocal(TEST_COPY_KEY);
    const files = () => readLocal(TEST_CHANGES_KEY) || {};
    return {
      kind: 'sample',
      label: copy ? 'Bản sao dữ liệu thật' : 'Dữ liệu mẫu',
      readBase: async () => JSON.stringify(copy ? copy.data : window.DU_LIEU_MAU),
      list: async () => ({
        baseTag: 'mau',
        changes: Object.entries(files()).map(([name, text]) => ({ name, tag: String(text.length), read: async () => text }))
      }),
      readChange: async (name) => files()[name] || null,
      writeChange: async (name, text) => { if (!writeLocal(TEST_CHANGES_KEY, { ...files(), [name]: text })) throw new Error('Trình duyệt hết chỗ lưu'); }
    };
  }

  function initTestMode() {
    document.body.classList.add('test-mode');
    const copy = readLocal(TEST_COPY_KEY);
    if (copy) document.getElementById('test-text').textContent = `CHẠY THỬ: bản sao dữ liệu thật, nạp lúc ${new Date(copy.time).toLocaleString('vi-VN')}. Sửa ở đây không ảnh hưởng dữ liệu của phòng`;
    document.getElementById('btn-test-sample').hidden = !copy;
    // Đổi bộ dữ liệu thì bỏ mọi chỉnh sửa thử trước đó
    const switchData = async (change = () => {}) => {
      await flush();
      localStorage.removeItem(TEST_CHANGES_KEY);
      Object.keys(localStorage).filter(k => k.startsWith('ssqa_own_mau')).forEach(k => localStorage.removeItem(k));
      change();
      location.reload();
    };
    const input = document.getElementById('test-file');
    document.getElementById('btn-test-load').addEventListener('click', () => input.click());
    input.addEventListener('change', async () => {
      const file = input.files[0];
      input.value = '';
      if (!file) return;
      let data = null;
      try { data = JSON.parse(await file.text()); } catch (e) { /* báo lỗi bên dưới */ }
      if (!data || !['members', 'tasks'].every(k => Array.isArray(data[k]))) {
        return showToast('Tệp này không phải bản sao lưu JSON tải từ web của phòng.', 'danger');
      }
      const time = Date.now();
      if (!writeLocal(TEST_COPY_KEY, { time, data: { ...data, datasetId: `mau_${time}` } })) {
        return showToast('Trình duyệt hết chỗ lưu, chưa nạp được bản sao.', 'danger');
      }
      switchData();
    });
    document.getElementById('btn-test-sample').addEventListener('click', () => switchData(() => localStorage.removeItem(TEST_COPY_KEY)));
  }

  // ----- Mở dữ liệu -----
  function showGate(html, error) {
    const gate = document.getElementById('gate');
    document.getElementById('gate-body').innerHTML = html;
    document.getElementById('gate-error').textContent = error || '';
    gate.style.display = 'grid';
  }
  // Màn hình tải có máy bay: phần hình nằm sẵn trong index.html nên hiện ngay, không chờ dữ liệu
  const LOADING_LINES = [
    'Máy bay đang lăn bánh...',
    'Xin thắt dây an toàn, dữ liệu sắp cất cánh...',
    'Đang xếp công việc lên khoang hành lý...',
    'Đang xin đài kiểm soát cho phép cất cánh...',
    'Tổ bay đang đếm lại deadline...',
    'Đang bay qua một đám mây dữ liệu...',
    'Tiếp viên đang mang danh sách việc ra cho bạn...'
  ];
  const LOADING_HTML = document.getElementById('gate-body').innerHTML;
  function nextLoadingLine() {
    const el = document.querySelector('#gate .loading-text');
    if (!el) return;
    const others = LOADING_LINES.filter(line => line !== el.textContent);
    el.textContent = others[Math.floor(Math.random() * others.length)];
  }
  function showLoading() {
    if (document.querySelector('#gate .loading') && document.getElementById('gate').style.display !== 'none') return;
    showGate(LOADING_HTML);
    nextLoadingLine();
  }
  nextLoadingLine();
  setInterval(nextLoadingLine, 2500);
  function hideGate() { document.getElementById('gate').style.display = 'none'; }

  async function openStore(nextStore, email) {
    const text = await nextStore.readBase();
    base = parseBase(text);
    store = nextStore;
    baseTag = null;
    changeFiles = new Map();
    let saved = readLocal(ownKey());
    // Firestore giới hạn 1 MB mỗi tài liệu: phần đã đầy thì giữ nguyên trên máy chủ và mở phần mới
    if (saved && !saved.dirty && JSON.stringify(saved.entries).length > FILE_ROTATE_CHARS) saved = null;
    const writer = saved ? saved.writer : randomId(8);
    own = { writer, file: store.fileName ? store.fileName(writer) : `${writer}.json`, entries: saved ? saved.entries : {} };
    editSeq = saved && saved.dirty ? 1 : 0;
    savedSeq = 0;
    // Tệp của chính máy này: đọc trước để không mất gì nếu trình duyệt đã xóa bộ nhớ tạm
    const mine = await store.readChange(own.file);
    if (mine) unionEntries(own.entries, JSON.parse(mine).entries);
    lastFlat = new Map();
    await refresh();
    if (baseTag === null) throw new Error('chưa đọc được thư mục, hãy thử lại');
    document.getElementById('dash-soon-days').value = String(state.emailConfig.soonDays || 7);
    const known = email
      ? state.members.find(m => (m.email || '').toLowerCase() === email.toLowerCase())
      : state.members.find(m => m.id === (readLocal(USER_KEY) || {}).id);
    if (known) setUser(known);
    else if (email) setUser({ id: '', name: email });
    // Bản chạy thử không có đăng nhập: mở luôn với tài khoản người quản lý, nút ở dải vàng để thử tài khoản khác
    else if (store.kind === 'sample') setUser(state.members.find(m => m.id === MANAGER_ID) || state.members[0]);
    else askUser();
  }

  // Chỉ dùng khi không có đăng nhập. Trên web của phòng, tên và quyền luôn theo email đăng nhập
  function askUser() {
    const trial = store.kind === 'sample';
    showGate(`<h2>${trial ? 'Thử với tài khoản khác' : 'Bạn là ai?'}</h2>
      <p>${trial ? 'Chọn một tài khoản để xem web như người đó thấy. Trên web của phòng không có bước này: đăng nhập bằng email nào thì web tự nhận tên và quyền của email đó.' : 'Tên này được ghi kèm mỗi thay đổi bạn thực hiện.'}</p>
      <div class="gate-accounts">${activeMembers().map(m => `<button class="btn" data-user="${esc(m.id)}">${avatarHTML(m, 30)}<span><b>${esc(m.name)}</b><small>${esc(m.email)}${m.id === MANAGER_ID ? ' · Người quản lý' : ''}</small></span></button>`).join('')}</div>
      ${currentUser ? '<div class="gate-actions" style="margin-top:14px;"><button class="btn" id="gate-cancel">Quay lại</button></div>' : ''}`);
    document.querySelectorAll('[data-user]').forEach(btn => btn.addEventListener('click', () => setUser(getMember(btn.dataset.user))));
    if (currentUser) document.getElementById('gate-cancel').addEventListener('click', hideGate);
  }
  function showUser(member) {
    document.getElementById('btn-user').innerHTML = `${member.id ? avatarHTML(member, 20) : ''}<span>${esc(member.name)}</span>`;
  }
  function setUser(member) {
    currentUser = { id: member.id, name: member.name };
    writeLocal(USER_KEY, currentUser);
    showUser(member);
    document.getElementById('btn-user').style.display = '';
    hideGate();
    updateMemberNames();
    populateSelects();
    renderAll();
  }
  // Cập nhật một lần theo yêu cầu 23/12/2026, chạy trên máy của người quản lý: đổi "Mrs" thành "Ms",
  // đánh dấu hai người đã nghỉ. Nếu sau này bỏ tick "Đã nghỉ" thì không đánh dấu lại.
  function toMs(text) { return text.replace(/\bMrs\b\.?\s*/g, 'Ms. '); }
  function updateMemberNames() {
    if (currentUser.id !== MANAGER_ID) return;
    state.members.forEach(m => {
      m.name = toMs(m.name);
      if (['u1', 'u2'].includes(m.id) && m.inactive === undefined) m.inactive = true;
    });
    state.tasks.forEach(t => {
      (t.comments || []).forEach(c => { if (c.author) c.author = toMs(c.author); });
    });
    saveState({ quiet: true });
  }
  // Menu ở tên người dùng: Profile và Log out
  const userMenu = document.getElementById('user-menu');
  function toggleUserMenu(open) {
    userMenu.hidden = !open;
    document.getElementById('btn-user').setAttribute('aria-expanded', String(open));
  }
  document.getElementById('btn-user').addEventListener('click', () => {
    if (!store) return;
    document.getElementById('menu-profile').hidden = !state.members.some(m => m.id === currentUser.id);
    toggleUserMenu(userMenu.hidden);
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('.user-box')) toggleUserMenu(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || userMenu.hidden) return;
    toggleUserMenu(false);
    document.getElementById('btn-user').focus();
  });
  document.getElementById('menu-profile').addEventListener('click', () => {
    toggleUserMenu(false);
    switchView('team');
    const card = [...document.querySelectorAll('#view-team [data-member]')].find(el => el.dataset.member === currentUser.id);
    if (!card) return;
    card.scrollIntoView({ block: 'center' });
    card.classList.add('spotlight');
  });
  document.getElementById('menu-logout').addEventListener('click', () => {
    toggleUserMenu(false);
    if (store.kind === 'firebase') signOut();
    else askUser();
  });
  document.getElementById('btn-test-account').addEventListener('click', () => { if (store) askUser(); });
  document.getElementById('sync-status-pill').addEventListener('click', async () => {
    if (needPermission) {
      if (await store.dir.requestPermission({ mode: 'readwrite' }) !== 'granted') return;
      needPermission = false;
    }
    refresh();
  });

  function folderGate(savedDir, error) {
    if (!('showDirectoryPicker' in window)) {
      showGate('<h2>Cần mở bằng Edge hoặc Chrome trên máy tính</h2><p>Trình duyệt này không ghi được vào thư mục OneDrive.</p>', error);
      return;
    }
    showGate(`<h2>Mở dữ liệu công việc SSQA</h2>
      ${savedDir
        ? `<p>Web đã nhớ thư mục <strong>${esc(savedDir.name)}</strong>, bạn không cần chọn lại.</p>
           <p>Bấm nút dưới đây. Khi trình duyệt hỏi, chọn <strong>Cho phép trong mọi lần truy cập</strong> (Allow on every visit) để lần sau web tự mở.</p>`
        : `<p>Chọn thư mục OneDrive dùng chung của phòng, là thư mục có tệp <code>${DATA_FILE}</code>. Trình duyệt sẽ hỏi quyền sửa tệp, hãy chọn cho phép.</p>`}
      <div class="gate-actions">
        ${savedDir ? '<button class="btn btn-primary" id="gate-reopen">Mở lại dữ liệu</button>' : ''}
        <button class="btn btn-install" style="display:none;">Cài thành ứng dụng</button>
        <button class="btn ${savedDir ? '' : 'btn-primary'}" id="gate-pick">${savedDir ? 'Chọn thư mục khác' : 'Chọn thư mục'}</button>
      </div>`, error);
    updateInstallButtons();
    const connect = async (dir) => {
      try {
        await openStore(folderStore(dir));
        if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
        handleDb('readwrite', s => s.put(dir, 'dir')).catch((err) => {
          console.warn('Cannot remember folder', err);
          showToast('Trình duyệt này không cho web ghi nhớ thư mục, nên lần sau bạn phải chọn lại.', 'danger');
        });
      } catch (err) {
        store = null;
        folderGate(null, err.name === 'NotFoundError' ? `Thư mục "${dir.name}" không có tệp ${DATA_FILE}. Hãy chọn lại.` : `Không mở được dữ liệu: ${err.message}`);
      }
    };
    document.getElementById('gate-pick').addEventListener('click', async () => {
      try { await connect(await window.showDirectoryPicker({ id: 'ssqa', mode: 'readwrite' })); }
      catch (err) { if (err.name !== 'AbortError') document.getElementById('gate-error').textContent = err.message; }
    });
    if (savedDir) document.getElementById('gate-reopen').addEventListener('click', async () => {
      if (await savedDir.requestPermission({ mode: 'readwrite' }) === 'granted') await connect(savedDir);
      else document.getElementById('gate-error').textContent = 'Bạn chưa cho phép web sửa thư mục này.';
    });
  }

  const AUTH_ERRORS = {
    'auth/invalid-credential': 'Email hoặc mật khẩu chưa đúng.',
    'auth/wrong-password': 'Email hoặc mật khẩu chưa đúng.',
    'auth/user-not-found': 'Email hoặc mật khẩu chưa đúng.',
    'auth/invalid-email': 'Email chưa đúng định dạng.',
    'auth/user-disabled': 'Tài khoản này đã bị khóa.',
    'auth/too-many-requests': 'Bạn đã thử sai nhiều lần. Hãy chờ vài phút rồi thử lại.',
    'auth/network-request-failed': 'Không kết nối được. Hãy kiểm tra mạng.'
  };

  function signInGate(error) {
    const lastEmail = readLocal(EMAIL_KEY) || '';
    showGate(`<div class="gate-brand"><img src="${document.querySelector('.brand-logo').getAttribute('src')}" alt="" /><h2>${document.querySelector('.brand h1').innerHTML}</h2></div>
      <form id="gate-form">
        <div class="form-group"><label for="gate-email">Email</label><input type="email" id="gate-email" autocomplete="username" required value="${esc(lastEmail)}" /></div>
        <div class="form-group"><label for="gate-password">Mật khẩu</label><input type="password" id="gate-password" autocomplete="current-password" required /></div>
        <div class="gate-actions">
          <button class="btn btn-primary" type="submit" id="gate-login">Đăng nhập</button>
          <button class="btn" type="button" id="gate-reset">Lần đầu hoặc quên mật khẩu</button>
        </div>
      </form>
      <p id="gate-note" class="gate-note" role="status"></p>`, error);
    const emailBox = document.getElementById('gate-email');
    const fail = (err) => { document.getElementById('gate-error').textContent = AUTH_ERRORS[err.code] || `Không thực hiện được: ${err.message}`; };
    document.getElementById('gate-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('gate-login');
      btn.disabled = true;
      document.getElementById('gate-error').textContent = '';
      try {
        const email = emailBox.value.trim().toLowerCase();
        await backend.signIn(email, document.getElementById('gate-password').value);
        writeLocal(EMAIL_KEY, email);
      } catch (err) { btn.disabled = false; fail(err); }
    });
    document.getElementById('gate-reset').addEventListener('click', async () => {
      if (!emailBox.reportValidity()) return;
      document.getElementById('gate-error').textContent = '';
      try {
        await backend.sendPasswordEmail(emailBox.value.trim().toLowerCase());
        document.getElementById('gate-note').textContent = 'Nếu email này đã được thêm vào danh sách, bạn sẽ nhận được thư có link đặt mật khẩu. Kiểm tra cả mục thư rác. Đặt xong, quay lại đây để đăng nhập.';
      } catch (err) { fail(err); }
    });
  }

  // Lần đầu dùng Firebase: người quản lý chuyển dữ liệu từ thư mục OneDrive hoặc từ bản sao lưu
  function importGate(user, error) {
    showGate(`<h2>Chưa có dữ liệu</h2><p>Người quản lý nạp dữ liệu một lần. Chọn thư mục OneDrive đang dùng để giữ mọi thay đổi đã nhập, hoặc chọn file sao lưu JSON.</p>
      <div class="gate-actions">
        ${'showDirectoryPicker' in window ? '<button class="btn btn-primary" id="gate-import-dir">Chọn thư mục OneDrive</button>' : ''}
        <label class="btn">Chọn file JSON<input type="file" id="gate-import-file" accept=".json,application/json" style="display:none;" /></label>
        <button class="btn" id="gate-logout">Đăng xuất</button>
      </div>`, error);
    const upload = async (merged) => {
      const taskCount = merged.tasks.length;
      if (!confirm(`Nạp ${taskCount} công việc lên Firebase?`)) return;
      await backend.writeBase(JSON.stringify({ ...merged, version: 3, datasetId: `fb-${randomId(8)}` }));
      await openFirebase(user);
      showToast(`Đã nạp ${taskCount} công việc`, 'success');
    };
    const guard = (fn) => async (e) => {
      try { await fn(e); } catch (err) {
        if (err.name === 'AbortError') return;
        store = null;
        importGate(user, err.code === 'permission-denied' ? 'Chỉ người quản lý được nạp dữ liệu.' : `Không nạp được: ${err.message}`);
      }
    };
    const dirBtn = document.getElementById('gate-import-dir');
    if (dirBtn) dirBtn.addEventListener('click', guard(async () => upload(await readFolderOnce(await window.showDirectoryPicker({ id: 'ssqa', mode: 'readwrite' })))));
    document.getElementById('gate-import-file').addEventListener('change', guard(async (e) => {
      if (e.target.files[0]) await upload(parseBase(await e.target.files[0].text()));
    }));
    document.getElementById('gate-logout').addEventListener('click', () => backend.signOut());
  }

  // Ghép dữ liệu gốc với mọi tệp thay đổi trong thư mục, không ghi gì vào thư mục
  async function readFolderOnce(dir) {
    const source = folderStore(dir);
    base = parseBase(await source.readBase());
    changeFiles = new Map();
    for (const f of (await source.list()).changes) {
      changeFiles.set(f.name, { tag: f.tag, data: JSON.parse(await f.read()) });
    }
    own = { writer: '', entries: {} };
    return mergeAll();
  }

  async function openFirebase(user) {
    const next = firebaseStore(user);
    const text = await next.readBase();
    if (text === null) return importGate(user);
    await openStore(next, user.email);
  }

  function startFirebase() {
    showLoading();
    backend = window.ssqaFirebase(FIREBASE_CONFIG);
    backend.onUser(async (user) => {
      if (store && store.close) store.close();
      store = null;
      document.getElementById('btn-user').style.display = 'none';
      if (!user) { setSyncStatus('off'); return signInGate(); }
      showLoading();
      try {
        await openFirebase(user);
      } catch (err) {
        store = null;
        if (err.code === 'permission-denied') {
          await backend.signOut();
          signInGate('Tài khoản này chưa được cấp quyền, hoặc chưa đặt mật khẩu qua email. Bấm "Lần đầu hoặc quên mật khẩu", nếu vẫn không được hãy liên hệ người quản lý.');
        } else {
          showGate('<h2>Chưa mở được dữ liệu</h2><div class="gate-actions"><button class="btn btn-primary" id="gate-retry">Thử lại</button></div>', err.message);
          document.getElementById('gate-retry').addEventListener('click', () => location.reload());
        }
      }
    });
  }

  // Khi đã cài thành ứng dụng, trình duyệt giữ quyền vào thư mục nên web tự mở dữ liệu
  function updateInstallButtons() {
    document.querySelectorAll('.btn-install').forEach(btn => { btn.style.display = installPrompt ? '' : 'none'; });
    const installed = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    const iphone = /iPhone|iPad/.test(navigator.userAgent);
    document.getElementById('install-info').textContent = installed ? 'Bạn đang mở web bằng ứng dụng đã cài.'
      : installPrompt ? 'Mở web bằng biểu tượng riêng trên máy, không cần mở trình duyệt.'
      : iphone ? 'Trên Safari, bấm nút Chia sẻ rồi chọn "Thêm vào Màn hình chính".'
      : 'Mở web bằng Edge hoặc Chrome để cài. Nếu đã cài rồi, hãy mở bằng biểu tượng SSQA-Track trên máy.';
  }
  updateInstallButtons();
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; updateInstallButtons(); });
  window.addEventListener('appinstalled', () => { installPrompt = null; updateInstallButtons(); });
  document.addEventListener('click', async (e) => {
    if (!installPrompt || !e.target.closest('.btn-install')) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    updateInstallButtons();
  });

  // Trình duyệt có thể giữ index.html cũ tới 10 phút. Nếu trên máy chủ đã có phiên bản khác thì tải lại một lần.
  async function reloadIfOutdated() {
    if (TEST_MODE) return;
    try {
      const html = await (await fetch(location.pathname, { cache: 'reload', signal: AbortSignal.timeout(3000) })).text();
      const latest = (html.match(/name="phien-ban" content="([^"]+)"/) || [])[1];
      const mine = document.querySelector('meta[name="phien-ban"]').content;
      if (!latest || latest === mine || sessionStorage.getItem('ssqa_ban_moi') === latest) return;
      sessionStorage.setItem('ssqa_ban_moi', latest);
      location.reload();
    } catch (e) { /* mất mạng thì dùng bản đang có */ }
  }

  async function start() {
    if (TEST_MODE) {
      initTestMode();
      // Bản chạy thử đọc dữ liệu tức thì, nên giữ màn hình tải 2 giây để còn nhìn thấy. Web của phòng không chờ
      await new Promise(resolve => setTimeout(resolve, 2000));
      return openStore(sampleStore());
    }
    await reloadIfOutdated();
    if (FIREBASE_CONFIG) return startFirebase();
    let dir = null;
    try { dir = await handleDb('readonly', s => s.get('dir')); } catch (e) { /* chưa từng mở */ }
    if (dir && await dir.queryPermission({ mode: 'readwrite' }) === 'granted') {
      try { return await openStore(folderStore(dir)); } catch (err) {
        store = null;
        return folderGate(dir, err.name === 'NotFoundError' ? `Không thấy tệp ${DATA_FILE} trong thư mục. Hãy kiểm tra OneDrive đã đồng bộ xong chưa.` : `Không mở được dữ liệu: ${err.message}`);
      }
    }
    folderGate(dir || null);
  }

  setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); else refresh(); });
  window.addEventListener('beforeunload', (e) => { if (isDirty()) { flush(); e.preventDefault(); } });

  // ----- Sao lưu -----
  const currentVersion = document.querySelector(`.version[data-version="${document.querySelector('meta[name="phien-ban"]').content}"] h4`);
  if (currentVersion) currentVersion.insertAdjacentHTML('beforeend', ' <b class="badge badge-success">Đang dùng</b>');
  function renderSyncView() {
    document.getElementById('store-info').innerHTML = store
      ? `<strong>${esc(store.label)}</strong> · ${state.tasks.length} công việc · ${store.kind === 'firebase' ? 'cập nhật ngay cho mọi người' : store.kind === 'sample' ? 'chạy thử, chỉ lưu trong trình duyệt này' : 'thư mục OneDrive đồng bộ trên máy này'}`
      : 'Chưa mở dữ liệu.';
    document.getElementById('btn-change-folder').style.display = store && store.kind === 'folder' ? '' : 'none';
  }
  async function signOut() {
    await flush();
    if (isDirty() && !confirm('Còn thay đổi chưa lưu được lên máy chủ. Vẫn đăng xuất?')) return;
    closeModal('member-modal');
    backend.signOut();
  }
  document.querySelectorAll('.btn-sign-out').forEach(btn => btn.addEventListener('click', signOut));
  document.getElementById('btn-refresh-now').addEventListener('click', refresh);
  document.getElementById('btn-change-folder').addEventListener('click', () => folderGate(null));

  function downloadFile(filename, content, mime) {
    const url = URL.createObjectURL(new Blob([content], { type: mime }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  document.getElementById('btn-export-json').addEventListener('click', () => {
    downloadFile(`ssqa-sao-luu-${toYMD(new Date())}.json`, JSON.stringify({ version: 3, datasetId: base.datasetId, ...state }, null, 2), 'application/json');
    showToast('Đã tải bản sao lưu', 'success');
  });

  function exportCSV() {
    const headers = ['CreatedDate', 'Title', 'WorkUpdate', 'Priority', 'AssigneeName', 'AssigneeEmail', 'StartDate', 'DueDate', 'CompletedDate', 'Status', 'Notes'];
    const csvEsc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = state.tasks.map(t => [
      t.createdDate || t.startDate || '', t.title, t.description || '',
      PRIORITY_LABELS[t.priority] || t.priority,
      assigneeNames(t), assigneesOf(t).map(id => getMember(id).email).filter(Boolean).join('; '),
      t.startDate || '', t.dueDate || '', t.completedDate || '',
      STATUS_LABELS[shownStatus(t)] || t.status, t.notes || ''
    ].map(csvEsc).join(','));
    const content = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
    downloadFile('cong-viec-ssqa.csv', content, 'text/csv;charset=utf-8;');
    showToast('Đã xuất file CSV (UTF-8 BOM, mở chuẩn tiếng Việt trong Excel)', 'success');
  }

  document.getElementById('btn-export-csv').addEventListener('click', exportCSV);

  // Ai cũng xem được tab Dữ liệu, nhưng chọn nơi lưu, sao lưu và xuất file chỉ dành cho người quản lý
  function renderAccess() {
    const signedIn = Boolean(store) && store.kind === 'firebase';
    document.querySelectorAll('.manager-only').forEach(btn => {
      btn.disabled = !isManager();
      btn.title = btn.disabled ? `Chỉ ${getMember(MANAGER_ID).name} dùng được` : '';
    });
    // Web tự đồng bộ nên người khác không cần nút này. Khi mất kết nối, ai cũng bấm được ô trạng thái ở góc trên để thử lại
    document.getElementById('btn-refresh-now').hidden = !isManager();
    document.querySelectorAll('.btn-sign-out').forEach(btn => { btn.style.display = signedIn ? '' : 'none'; });
  }
  function renderAll() {
    renderAccess();
    updateAlertsAndBanner();
    if (currentView === 'dashboard') renderDashboard();
    if (currentView === 'tasks') renderTasks();
    if (currentView === 'schedule') renderSchedule();
    if (currentView === 'team') renderTeam();
    if (currentView === 'email') renderEmailView();
    if (currentView === 'sync') renderSyncView();
  }

  // Init
  initTheme();
  populateSelects();
  renderAll();
  setSyncStatus('off');
  start();
})();
