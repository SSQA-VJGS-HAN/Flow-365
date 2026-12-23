(function () {
  'use strict';

  const THEME_KEY = 'taskflow365_theme';
  let bannerDismissed = false;
  let currentView = 'dashboard';
  let taskViewMode = 'list';
  let sortState = { key: 'dueDate', dir: 'asc' };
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

  function deadlineBadgeHTML(task, soonDays) {
    const ds = getDeadlineStatus(task, soonDays);
    if (ds === 'done') return `<span class="badge badge-success">Done</span>`;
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

  function getAspect(id) {
    return state.aspects.find(a => a.id === id) || { id: id || 'other', name: 'Khác', color: '#64748b' };
  }
  function getMember(id) {
    return state.members.find(m => m.id === id) || { id: id || '', name: 'Chưa gán', email: '', role: '', color: '#64748b' };
  }

  // Người đã nghỉ: không còn trong thống kê, danh sách giao việc và email; việc cũ vẫn giữ tên
  const activeMembers = () => state.members.filter(m => !m.inactive);
  const retiredMembers = () => state.members.filter(m => m.inactive);

  // Populate dropdowns
  function populateSelects() {
    const aspectOpts = state.aspects.map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('');
    const memberOpts = activeMembers().map(m => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('');
    const retiredOpts = (attr) => retiredMembers().map(m => `<option value="${esc(m.id)}"${attr}>${esc(m.name)} (đã nghỉ)</option>`).join('');

    const setKeepVal = (id, html) => {
      const el = document.getElementById(id);
      if (!el) return;
      const prev = el.value;
      el.innerHTML = html;
      if ([...el.options].some(o => o.value === prev)) el.value = prev;
    };

    setKeepVal('dash-aspect-filter', `<option value="all">Tất cả khía cạnh</option>${aspectOpts}`);
    setKeepVal('dash-assignee-filter', `<option value="all">Tất cả thành viên</option>${memberOpts}`);
    setKeepVal('task-aspect-filter', `<option value="all">Mọi khía cạnh</option>${aspectOpts}`);
    setKeepVal('task-assignee-filter', `<option value="all">Mọi người</option>${memberOpts}<option value="">Chưa gán</option>${retiredOpts('')}`);
    setKeepVal('f-aspect', aspectOpts);
    setKeepVal('f-assignee', `<option value="">Chưa gán</option>${memberOpts}${retiredOpts(' disabled')}`);
    setKeepVal('email-target', `<option value="all">Toàn bộ nhóm (Tổng hợp tháng)</option>` + activeMembers().map(m => `<option value="${esc(m.id)}">${esc(m.name)} (${esc(m.email)})</option>`).join(''));
  }

  // Theme
  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark') document.documentElement.classList.add('dark');
    document.getElementById('theme-toggle').textContent = document.documentElement.classList.contains('dark') ? '☀' : '☾';
  }
  document.getElementById('theme-toggle').addEventListener('click', () => {
    const isDark = document.documentElement.classList.toggle('dark');
    localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
    document.getElementById('theme-toggle').textContent = isDark ? '☀' : '☾';
  });

  // Navigation
  function switchView(view) {
    currentView = view;
    document.querySelectorAll('.nav-tab').forEach(btn => btn.classList.toggle('active', btn.dataset.view === view));
    document.querySelectorAll('.view').forEach(sec => sec.classList.toggle('active', sec.id === `view-${view}`));
    renderAll();
  }
  document.querySelectorAll('.nav-tab').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  // Modals
  function openModal(id) { document.getElementById(id).classList.add('open'); }
  function closeModal(id) { document.getElementById(id).classList.remove('open'); }
  document.querySelectorAll('[data-close]').forEach(btn => {
    btn.addEventListener('click', () => closeModal(btn.dataset.close));
  });
  document.querySelectorAll('.modal-backdrop').forEach(bd => {
    bd.addEventListener('click', (e) => { if (e.target === bd) bd.classList.remove('open'); });
  });

  // Banner & Alerts
  function updateAlertsAndBanner() {
    const soonDays = Number(state.emailConfig.soonDays || 7);
    const overdue = state.tasks.filter(t => getDeadlineStatus(t, soonDays) === 'overdue').length;
    const soon = state.tasks.filter(t => getDeadlineStatus(t, soonDays) === 'soon').length;
    const badge = document.getElementById('nav-alert-count');
    badge.textContent = overdue + soon;
    badge.style.display = (overdue + soon) > 0 ? 'inline-flex' : 'none';

    const mk = currentMonthKey();
    const sentThisMonth = (state.reminderHistory || []).some(h => h.month === mk);
    const banner = document.getElementById('monthly-banner');
    if (!bannerDismissed && !sentThisMonth && (overdue > 0 || soon > 0)) {
      document.getElementById('banner-month').textContent = mk;
      document.getElementById('banner-text').textContent =
        `Có ${overdue} việc quá hạn và ${soon} việc gần đến hạn (${soonDays} ngày tới) chưa được gửi email nhắc trong tháng này.`;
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
  function renderDashboard() {
    const aspectFilter = document.getElementById('dash-aspect-filter').value;
    const assigneeFilter = document.getElementById('dash-assignee-filter').value;
    const soonDays = Number(document.getElementById('dash-soon-days').value || 7);

    const filtered = state.tasks.filter(t => {
      if (aspectFilter !== 'all' && t.aspectId !== aspectFilter) return false;
      if (assigneeFilter !== 'all' && t.assigneeId !== assigneeFilter) return false;
      return true;
    });

    const total = filtered.length;
    const done = filtered.filter(t => t.status === 'done').length;
    const inProg = filtered.filter(t => t.status === 'in_progress' || t.status === 'review').length;
    const overdue = filtered.filter(t => getDeadlineStatus(t, soonDays) === 'overdue').length;
    const soon = filtered.filter(t => getDeadlineStatus(t, soonDays) === 'soon').length;
    const pct = total ? Math.round((done / total) * 100) : 0;

    document.getElementById('kpi-grid').innerHTML = `
      <button class="kpi-card" data-kpi="all">
        <div class="kpi-label">Tổng công việc</div>
        <div class="kpi-value">${total}</div>
        <div class="kpi-meta"><span class="badge badge-success">${pct}% hoàn thành</span> ${done}/${total} việc</div>
      </button>
      <button class="kpi-card" data-kpi="in_progress">
        <div class="kpi-label">Đang thực hiện / Duyệt</div>
        <div class="kpi-value" style="color:var(--primary);">${inProg}</div>
        <div class="kpi-meta">Theo sát tiến độ tuần này</div>
      </button>
      <button class="kpi-card warning" data-kpi="soon">
        <div class="kpi-label">Sắp đến hạn (${soonDays} ngày)</div>
        <div class="kpi-value">${soon}</div>
        <div class="kpi-meta">Cần nhắc nhở sớm</div>
      </button>
      <button class="kpi-card danger" data-kpi="overdue">
        <div class="kpi-label">Đang quá hạn</div>
        <div class="kpi-value">${overdue}</div>
        <div class="kpi-meta">Ưu tiên xử lý &amp; gửi mail</div>
      </button>
    `;
    document.querySelectorAll('.kpi-card').forEach(card => {
      card.addEventListener('click', () => {
        const k = card.dataset.kpi;
        document.getElementById('task-aspect-filter').value = aspectFilter;
        document.getElementById('task-assignee-filter').value = assigneeFilter;
        document.getElementById('task-status-filter').value = k === 'in_progress' ? 'in_progress' : 'all';
        document.getElementById('task-deadline-filter').value = (k === 'overdue' || k === 'soon') ? k : 'all';
        switchView('tasks');
      });
    });

    // Aspect stacked horizontal chart
    const aspectRows = state.aspects.map(a => {
      const list = filtered.filter(t => t.aspectId === a.id);
      const cDone = list.filter(t => t.status === 'done').length;
      const cOver = list.filter(t => getDeadlineStatus(t, soonDays) === 'overdue').length;
      const cSoon = list.filter(t => getDeadlineStatus(t, soonDays) === 'soon').length;
      const cOn = list.length - cDone - cOver - cSoon;
      return { aspect: a, total: list.length, done: cDone, over: cOver, soon: cSoon, on: cOn };
    }).filter(r => aspectFilter === 'all' || r.aspect.id === aspectFilter);

    const maxAspect = Math.max(1, ...aspectRows.map(r => r.total));
    document.getElementById('aspect-chart').innerHTML = aspectRows.length ? aspectRows.map(r => {
      const scale = (n) => (n / maxAspect) * 100;
      const titleText = `${r.aspect.name}: ${r.done} hoàn thành, ${r.on} đúng hạn, ${r.soon} sắp hạn, ${r.over} quá hạn`;
      return `
        <div class="aspect-row" data-aspect="${esc(r.aspect.id)}" title="${esc(titleText)}">
          <div class="aspect-name">
            <i class="aspect-dot" style="background:${esc(r.aspect.color)}"></i>
            <span>${esc(r.aspect.name)}</span>
          </div>
          <div class="stacked-track">
            <div class="stacked-seg" style="width:${scale(r.done)}%;background:var(--success)"></div>
            <div class="stacked-seg" style="width:${scale(r.on)}%;background:var(--primary)"></div>
            <div class="stacked-seg" style="width:${scale(r.soon)}%;background:var(--warning)"></div>
            <div class="stacked-seg" style="width:${scale(r.over)}%;background:var(--danger)"></div>
          </div>
          <div class="tabular" style="text-align:right;font-size:12px;font-weight:600;color:var(--text-secondary);">${r.done}/${r.total}</div>
        </div>
      `;
    }).join('') : `<div class="empty">Không có dữ liệu khía cạnh.</div>`;

    document.querySelectorAll('#aspect-chart .aspect-row').forEach(row => {
      row.addEventListener('click', () => {
        document.getElementById('task-aspect-filter').value = row.dataset.aspect;
        document.getElementById('task-assignee-filter').value = assigneeFilter;
        document.getElementById('task-status-filter').value = 'all';
        document.getElementById('task-deadline-filter').value = 'all';
        switchView('tasks');
      });
    });

    // Status Donut SVG
    const statusSeries = [
      { key: 'done', label: 'Done', color: 'var(--success)', count: filtered.filter(t => t.status === 'done').length },
      { key: 'in_progress', label: 'In process', color: 'var(--primary)', count: filtered.filter(t => t.status === 'in_progress').length },
      { key: 'review', label: 'On hold', color: 'var(--warning)', count: filtered.filter(t => t.status === 'review').length },
      { key: 'todo', label: 'Late', color: 'var(--border-strong)', count: filtered.filter(t => t.status === 'todo').length }
    ];
    const r = 60, circ = 2 * Math.PI * r;
    let offset = 0;
    const segments = total > 0 ? statusSeries.map(s => {
      if (s.count === 0) return '';
      const dash = (s.count / total) * circ;
      const el = `<circle cx="80" cy="80" r="${r}" fill="none" stroke="${s.color}" stroke-width="22" stroke-dasharray="${dash} ${circ}" stroke-dashoffset="${-offset}" transform="rotate(-90 80 80)"/>`;
      offset += dash;
      return el;
    }).join('') : `<circle cx="80" cy="80" r="${r}" fill="none" stroke="var(--bg-subtle)" stroke-width="22"/>`;

    document.getElementById('status-donut').innerHTML = `
      <div class="donut-layout">
        <svg width="160" height="160" viewBox="0 0 160 160" role="img" aria-label="Biểu đồ tròn phân bổ trạng thái">
          ${segments}
          <text x="80" y="75" text-anchor="middle" fill="var(--text)" font-size="24" font-weight="700" class="tabular">${pct}%</text>
          <text x="80" y="96" text-anchor="middle" fill="var(--text-muted)" font-size="12">Hoàn thành</text>
        </svg>
        <div class="donut-stats">
          ${statusSeries.map(s => `
            <div class="donut-stat-row">
              <span class="legend-item"><i class="legend-swatch" style="background:${s.color}"></i>${s.label}</span>
              <strong class="tabular">${s.count}</strong>
            </div>
          `).join('')}
        </div>
      </div>
    `;

    // Member workload chart
    const memberRows = activeMembers().map(m => {
      const list = filtered.filter(t => t.assigneeId === m.id);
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
        <div class="aspect-row" data-member="${esc(r.member.id)}" title="${esc(r.member.name)}: ${r.total} việc (${r.over} quá hạn)">
          <div class="aspect-name">
            <span class="avatar" style="width:22px;height:22px;font-size:10px;background:${esc(r.member.color)}">${esc(initials(r.member.name))}</span>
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
    document.querySelectorAll('#member-chart .aspect-row').forEach(row => {
      row.addEventListener('click', () => {
        document.getElementById('task-assignee-filter').value = row.dataset.member;
        document.getElementById('task-aspect-filter').value = aspectFilter;
        document.getElementById('task-status-filter').value = 'all';
        document.getElementById('task-deadline-filter').value = 'all';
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
    const chartH = 140;
    const barW = 36;
    const gap = 36;
    const svgW = months.length * (barW + gap) + 20;
    const barsSVG = months.map((m, i) => {
      const x = 22 + i * (barW + gap);
      const hDone = (m.done / maxMonth) * chartH;
      const hOpen = (m.open / maxMonth) * chartH;
      const hOver = (m.over / maxMonth) * chartH;
      const yDone = chartH + 22 - hDone;
      const yOpen = yDone - hOpen;
      const yOver = yOpen - hOver;
      return `
        <g>
          <rect x="${x}" y="${yDone}" width="${barW}" height="${hDone}" rx="3" fill="var(--success)" />
          <rect x="${x}" y="${yOpen}" width="${barW}" height="${hOpen}" rx="3" fill="var(--primary)" />
          <rect x="${x}" y="${yOver}" width="${barW}" height="${hOver}" rx="3" fill="var(--danger)" />
          <text x="${x + barW / 2}" y="${Math.max(14, yOver - 6)}" text-anchor="middle" fill="var(--text-secondary)" font-size="12" font-weight="600">${m.total}</text>
          <text x="${x + barW / 2}" y="${chartH + 40}" text-anchor="middle" fill="${m.isCurrent ? 'var(--primary)' : 'var(--text-muted)'}" font-size="12" font-weight="${m.isCurrent ? '700' : '500'}">${m.label}</text>
        </g>
      `;
    }).join('');
    document.getElementById('monthly-chart').innerHTML = `
      <div style="overflow-x:auto;">
        <svg viewBox="0 0 ${svgW} ${chartH + 54}" style="width:100%;max-height:205px;" role="img" aria-label="Biểu đồ lịch hạn công việc theo tháng">
          <line x1="12" y1="${chartH + 22}" x2="${svgW - 12}" y2="${chartH + 22}" stroke="var(--border)" stroke-width="1"/>
          ${barsSVG}
        </svg>
      </div>
      <div class="chart-legend" style="justify-content:center;margin-top:4px;">
        <span class="legend-item"><i class="legend-swatch" style="background:var(--success)"></i>Hoàn thành</span>
        <span class="legend-item"><i class="legend-swatch" style="background:var(--primary)"></i>Còn hạn</span>
        <span class="legend-item"><i class="legend-swatch" style="background:var(--danger)"></i>Quá hạn</span>
      </div>
    `;

    // Aspect health table
    const tbody = document.querySelector('#aspect-health-table tbody');
    tbody.innerHTML = aspectRows.map(r => {
      const p = r.total ? Math.round((r.done / r.total) * 100) : 0;
      return `
        <tr>
          <td><span class="aspect-name"><i class="aspect-dot" style="background:${esc(r.aspect.color)}"></i>${esc(r.aspect.name)}</span></td>
          <td class="tabular"><strong>${r.total}</strong></td>
          <td class="tabular" style="color:var(--success);font-weight:600;">${r.done}</td>
          <td class="tabular">${r.on}</td>
          <td class="tabular" style="color:${r.soon ? 'var(--warning)' : 'var(--text-muted)'};font-weight:${r.soon ? '700' : '400'};">${r.soon}</td>
          <td class="tabular" style="color:${r.over ? 'var(--danger)' : 'var(--text-muted)'};font-weight:${r.over ? '700' : '400'};">${r.over}</td>
          <td>
            <div style="display:flex;align-items:center;gap:8px;">
              <div class="progress-bar"><div class="progress-fill" style="width:${p}%;background:${p === 100 ? 'var(--success)' : 'var(--primary)'}"></div></div>
              <span class="tabular" style="font-size:12px;font-weight:600;">${p}%</span>
            </div>
          </td>
          <td><button class="btn btn-sm" data-open-aspect="${esc(r.aspect.id)}">Xem việc</button></td>
        </tr>
      `;
    }).join('');
    tbody.querySelectorAll('[data-open-aspect]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.getElementById('task-aspect-filter').value = btn.dataset.openAspect;
        document.getElementById('task-assignee-filter').value = 'all';
        document.getElementById('task-status-filter').value = 'all';
        document.getElementById('task-deadline-filter').value = 'all';
        switchView('tasks');
      });
    });
  }

  document.getElementById('dash-aspect-filter').addEventListener('change', renderDashboard);
  document.getElementById('dash-assignee-filter').addEventListener('change', renderDashboard);
  document.getElementById('dash-soon-days').addEventListener('change', (e) => {
    state.emailConfig.soonDays = Number(e.target.value);
    document.getElementById('email-soon-days').value = e.target.value;
    saveState();
    renderAll();
  });
  document.getElementById('dash-reset-filters').addEventListener('click', () => {
    document.getElementById('dash-aspect-filter').value = 'all';
    document.getElementById('dash-assignee-filter').value = 'all';
    renderDashboard();
  });

  // ---------------- RENDER TASKS ----------------
  function getFilteredTasks() {
    const q = document.getElementById('task-search').value.trim().toLowerCase();
    const aspect = document.getElementById('task-aspect-filter').value;
    const assignee = document.getElementById('task-assignee-filter').value;
    const status = document.getElementById('task-status-filter').value;
    const deadline = document.getElementById('task-deadline-filter').value;
    const soonDays = Number(state.emailConfig.soonDays || 7);

    let list = state.tasks.filter(t => {
      if (aspect !== 'all' && t.aspectId !== aspect) return false;
      if (assignee !== 'all' && t.assigneeId !== assignee) return false;
      if (status !== 'all' && t.status !== status) return false;
      if (deadline !== 'all' && getDeadlineStatus(t, soonDays) !== deadline) return false;
      if (q) {
        const hay = `${t.id} ${t.title} ${t.description || ''} ${t.collaborators || ''} ${getMember(t.assigneeId).name} ${getAspect(t.aspectId).name}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const dir = sortState.dir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      const k = sortState.key;
      if (k === 'priority') return ((PRIORITY_WEIGHT[a.priority] || 0) - (PRIORITY_WEIGHT[b.priority] || 0)) * dir;
      if (k === 'progress') return ((a.progress || 0) - (b.progress || 0)) * dir;
      if (k === 'assignee') return getMember(a.assigneeId).name.localeCompare(getMember(b.assigneeId).name, 'vi') * dir;
      if (k === 'aspect') return getAspect(a.aspectId).name.localeCompare(getAspect(b.aspectId).name, 'vi') * dir;
      if (k === 'dueDate') { const av = a.dueDate || '9999-12-31', bv = b.dueDate || '9999-12-31'; return av.localeCompare(bv) * dir; }
      return String(a[k] || '').localeCompare(String(b[k] || ''), 'vi') * dir;
    });
    return list;
  }

  function renderTasks() {
    const soonDays = Number(state.emailConfig.soonDays || 7);
    const list = getFilteredTasks();
    document.getElementById('tasks-list-wrap').style.display = taskViewMode === 'list' ? 'block' : 'none';
    document.getElementById('tasks-kanban-wrap').style.display = taskViewMode === 'kanban' ? 'grid' : 'none';
    document.getElementById('tasks-view-list').classList.toggle('btn-primary', taskViewMode === 'list');
    document.getElementById('tasks-view-kanban').classList.toggle('btn-primary', taskViewMode === 'kanban');

    // Selected button
    const selBtn = document.getElementById('btn-email-selected');
    document.getElementById('selected-count').textContent = selectedTaskIds.size;
    selBtn.style.display = selectedTaskIds.size > 0 ? 'inline-flex' : 'none';

    if (taskViewMode === 'list') {
      const tbody = document.getElementById('tasks-tbody');
      if (!list.length) {
        tbody.innerHTML = `<tr><td colspan="10" class="empty">Không tìm thấy công việc phù hợp bộ lọc.</td></tr>`;
        return;
      }
      tbody.innerHTML = list.map(t => {
        const asp = getAspect(t.aspectId);
        const mem = getMember(t.assigneeId);
        const checked = selectedTaskIds.has(t.id) ? 'checked' : '';
        return `
          <tr>
            <td><input type="checkbox" class="task-check" data-id="${esc(t.id)}" ${checked} aria-label="Chọn ${esc(t.id)}" /></td>
            <td class="tabular" style="font-weight:600;color:var(--text-muted);font-size:12px;">${esc(t.id)}</td>
            <td>
              <div style="font-weight:600;cursor:pointer;color:var(--text);" data-edit="${esc(t.id)}">${esc(t.title)}</div>
              ${t.description ? `<div style="font-size:12px;color:var(--text-muted);max-width:300px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(t.description)}</div>` : ''}
            </td>
            <td><span class="aspect-name"><i class="aspect-dot" style="background:${esc(asp.color)}"></i>${esc(asp.name)}</span></td>
            <td>
              <div class="assignee-cell">
                <span class="avatar" style="background:${esc(mem.color)}">${esc(initials(mem.name))}</span>
                <span>${esc(mem.name)}</span>
              </div>
            </td>
            <td>${priorityBadgeHTML(t.priority)}</td>
            <td>
              <div class="tabular" style="font-size:12px;font-weight:500;">${formatDateVN(t.dueDate)}</div>
              <div style="margin-top:2px;">${deadlineBadgeHTML(t, soonDays)}</div>
            </td>
            <td>
              <select class="quick-status" data-id="${esc(t.id)}" style="padding:4px 6px;font-size:12px;">
                ${Object.entries(STATUS_LABELS).map(([k, v]) => `<option value="${k}" ${t.status === k ? 'selected' : ''}>${v}</option>`).join('')}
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
        t.status = e.target.value;
        if (t.status === 'done') t.progress = 100;
        else if (t.progress === 100) t.progress = 80;
        saveState();
        renderAll();
        showToast(`Đã cập nhật ${t.id} → ${STATUS_LABELS[t.status]}`, 'success');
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
        const items = list.filter(t => t.status === c.key);
        return `
          <div class="kanban-col" data-status="${c.key}">
            <div class="kanban-head">
              <span>${c.label}</span>
              <span class="badge badge-neutral tabular">${items.length}</span>
            </div>
            ${items.map(t => {
              const asp = getAspect(t.aspectId);
              const mem = getMember(t.assigneeId);
              return `
                <div class="kanban-card" draggable="true" data-id="${esc(t.id)}">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                    <span style="font-size:11px;font-weight:700;color:var(--text-muted);">${esc(t.id)}</span>
                    ${priorityBadgeHTML(t.priority)}
                  </div>
                  <div class="kanban-title" data-edit="${esc(t.id)}">${esc(t.title)}</div>
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                    <span class="aspect-name" style="font-size:12px;color:var(--text-secondary);"><i class="aspect-dot" style="background:${esc(asp.color)}"></i>${esc(asp.name)}</span>
                  </div>
                  <div style="display:flex;align-items:center;justify-content:space-between;font-size:12px;">
                    <span class="tabular" style="color:var(--text-muted);">${formatDateVN(t.dueDate)}</span>
                    ${deadlineBadgeHTML(t, soonDays)}
                  </div>
                  <div class="kanban-foot">
                    <div class="assignee-cell" style="font-size:12px;">
                      <span class="avatar" style="width:22px;height:22px;font-size:10px;background:${esc(mem.color)}">${esc(initials(mem.name))}</span>
                      <span>${esc(mem.name.split(' ').slice(-2).join(' '))}</span>
                    </div>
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
          if (t && t.status !== col.dataset.status) {
            t.status = col.dataset.status;
            if (t.status === 'done') t.progress = 100;
            else if (t.progress === 100) t.progress = 80;
            saveState();
            renderAll();
            showToast(`Đã chuyển ${t.id} sang ${STATUS_LABELS[t.status]}`, 'success');
          }
        });
      });
    }
  }

  document.getElementById('tasks-view-list').addEventListener('click', () => { taskViewMode = 'list'; renderTasks(); });
  document.getElementById('tasks-view-kanban').addEventListener('click', () => { taskViewMode = 'kanban'; renderTasks(); });
  ['task-search', 'task-aspect-filter', 'task-assignee-filter', 'task-status-filter', 'task-deadline-filter'].forEach(id => {
    document.getElementById(id).addEventListener(id === 'task-search' ? 'input' : 'change', renderTasks);
  });
  document.getElementById('task-clear-filters').addEventListener('click', () => {
    document.getElementById('task-search').value = '';
    document.getElementById('task-aspect-filter').value = 'all';
    document.getElementById('task-assignee-filter').value = 'all';
    document.getElementById('task-status-filter').value = 'all';
    document.getElementById('task-deadline-filter').value = 'all';
    renderTasks();
  });
  document.getElementById('check-all-tasks').addEventListener('change', (e) => {
    const list = getFilteredTasks();
    if (e.target.checked) list.forEach(t => selectedTaskIds.add(t.id));
    else selectedTaskIds.clear();
    renderTasks();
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
    const emails = [...new Set(tasks.map(t => getMember(t.assigneeId)).filter(m => m.email && !m.inactive).map(m => m.email))];
    const bodyLines = tasks.map(t => `- [${t.id}] ${t.title} | Hạn: ${formatDateVN(t.dueDate)} | Phụ trách: ${getMember(t.assigneeId).name} | Trạng thái: ${STATUS_LABELS[t.status]}`);
    const subj = `[TaskFlow] Nhắc tiến độ ${tasks.length} đầu mục công việc`;
    const body = `Chào Anh/Chị,\n\nNhờ Anh/Chị cập nhật tiến độ các công việc sau:\n\n${bodyLines.join('\n')}\n\nTrân trọng.`;
    window.location.href = `mailto:${encodeURIComponent(emails.join(','))}?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(body)}`;
    showToast('Đang mở ứng dụng Email (Outlook)...', 'success');
  });

  // Task CRUD Modal
  let formOriginal = {};
  function readTaskForm() {
    return {
      title: document.getElementById('f-title').value.trim(),
      description: document.getElementById('f-desc').value.trim(),
      aspectId: document.getElementById('f-aspect').value,
      assigneeId: document.getElementById('f-assignee').value,
      status: document.getElementById('f-status').value,
      priority: document.getElementById('f-priority').value,
      startDate: document.getElementById('f-start').value,
      dueDate: document.getElementById('f-due').value,
      progress: Number(document.getElementById('f-progress').value),
      collaborators: document.getElementById('f-collaborators').value.trim(),
      notes: document.getElementById('f-notes').value.trim()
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
    document.getElementById('f-aspect').value = task ? task.aspectId : (state.aspects[0]?.id || '');
    document.getElementById('f-assignee').value = task ? (task.assigneeId || '') : (currentUser?.id || '');
    document.getElementById('f-status').value = task ? task.status : 'in_progress';
    document.getElementById('f-priority').value = task ? task.priority : 'medium';
    document.getElementById('f-start').value = task ? (task.startDate || '') : toYMD(new Date());
    document.getElementById('f-due').value = task ? (task.dueDate || '') : addDays(new Date(), 7);
    document.getElementById('f-progress').value = task ? (task.progress || 0) : 0;
    document.getElementById('f-progress-val').textContent = `${task ? (task.progress || 0) : 0}%`;
    document.getElementById('f-collaborators').value = task ? (task.collaborators || '') : '';
    document.getElementById('f-notes').value = task ? (task.notes || '') : '';
    const edit = task && lastEdit.get(task.id);
    document.getElementById('f-last-edit').textContent = edit ? `Sửa lần cuối: ${edit.by || 'không rõ'}, ${new Date(edit.t).toLocaleString('vi-VN')}` : '';
    formOriginal = readTaskForm();
    document.getElementById('btn-delete-task').style.display = isEdit ? 'inline-flex' : 'none';
    document.getElementById('f-comments-section').style.display = isEdit ? 'block' : 'none';
    if (isEdit) renderComments(task);
    openModal('task-modal');
  }

  function renderComments(task) {
    const list = task.comments || [];
    document.getElementById('f-comment-list').innerHTML = list.length
      ? list.slice().reverse().map(c => `<div class="comment-item"><div class="comment-meta"><strong>${esc(c.author)}</strong> · ${esc(c.time)}</div><div>${esc(c.text)}</div></div>`).join('')
      : `<div style="font-size:12px;color:var(--text-muted);padding:6px 0;">Chưa có ghi chú nào.</div>`;
  }

  document.getElementById('btn-new-task').addEventListener('click', () => openTaskModal());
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
    if (payload.status === 'done') payload.progress = 100;
    if (id) {
      const t = state.tasks.find(x => x.id === id);
      if (!t) {
        closeModal('task-modal');
        return showToast(`${id} vừa bị người khác xóa nên không lưu được`, 'danger');
      }
      // Chỉ ghi các ô vừa sửa, để không đè lên ô người khác sửa trong lúc form đang mở
      Object.keys(payload).forEach(k => { if (payload[k] !== formOriginal[k]) t[k] = payload[k]; });
      showToast(`Đã cập nhật ${id}`, 'success');
    } else {
      const newId = nextTaskId();
      state.tasks.unshift({ id: newId, createdDate: toYMD(new Date()), ...payload, comments: [] });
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
      const list = state.tasks.filter(t => t.assigneeId === m.id);
      const open = list.filter(t => t.status !== 'done').length;
      const over = list.filter(t => getDeadlineStatus(t, soonDays) === 'overdue').length;
      const done = list.filter(t => t.status === 'done').length;
      return `
        <div class="member-card">
          <div class="member-top">
            <div class="member-info">
              <span class="avatar" style="width:40px;height:40px;font-size:14px;background:${esc(m.color)}">${esc(initials(m.name))}</span>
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
        <div class="retired-row">
          <span>${esc(m.name)}</span>
          <button class="btn btn-sm" data-view-member-tasks="${esc(m.id)}">Xem công việc cũ</button>
          <button class="btn btn-sm" data-edit-member="${esc(m.id)}">Sửa</button>
        </div>`).join('')}` : '';

    document.querySelectorAll('[data-edit-member]').forEach(btn => btn.addEventListener('click', () => openMemberModal(btn.dataset.editMember)));
    document.querySelectorAll('[data-view-member-tasks]').forEach(btn => btn.addEventListener('click', () => {
      document.getElementById('task-assignee-filter').value = btn.dataset.viewMemberTasks;
      document.getElementById('task-aspect-filter').value = 'all';
      document.getElementById('task-status-filter').value = 'all';
      document.getElementById('task-deadline-filter').value = 'all';
      switchView('tasks');
    }));
    document.querySelectorAll('[data-email-member]').forEach(btn => btn.addEventListener('click', () => {
      document.getElementById('email-target').value = btn.dataset.emailMember;
      switchView('email');
    }));
  }

  // Tên trong ô phối hợp và ghi chú là chữ thường, không theo mã thành viên, nên đổi tên thì sửa cả ở đó.
  // Chỉ thay khi trùng nguyên tên, để không sửa nhầm người có tên gần giống.
  function renameInTasks(oldName, newName) {
    state.tasks.forEach(t => {
      if (t.collaborators) {
        t.collaborators = t.collaborators.split(/([,;&\n])/).map(part => {
          const name = part.trim();
          return name === oldName || name.startsWith(`${oldName} (`) ? part.replace(oldName, () => newName) : part;
        }).join('');
      }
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
    document.getElementById('btn-delete-member').style.display = mem && state.members.length > 1 ? 'inline-flex' : 'none';
    openModal('member-modal');
  }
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
      const inactive = document.getElementById('m-inactive').checked;
      if (inactive || (m && m.inactive)) payload.inactive = inactive;
      if (m) {
        if (m.name !== payload.name) renameInTasks(m.name, payload.name);
        Object.assign(m, payload);
        if (currentUser && currentUser.id === id) setUser(m);
      }
      showToast('Đã cập nhật thành viên', 'success');
    } else {
      state.members.push({ id: `u_${Date.now()}`, ...payload });
      showToast('Đã thêm thành viên mới', 'success');
    }
    saveState();
    populateSelects();
    closeModal('member-modal');
    renderAll();
  });
  document.getElementById('btn-delete-member').addEventListener('click', () => {
    const id = document.getElementById('m-id').value;
    if (!confirm('Xóa thành viên này? Các công việc đang gán sẽ hiện là Chưa gán.')) return;
    state.members = state.members.filter(m => m.id !== id);
    saveState();
    populateSelects();
    closeModal('member-modal');
    renderAll();
  });

  // Aspect Manager Modal
  function renderAspectManager() {
    document.getElementById('aspect-list').innerHTML = state.aspects.map(a => `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border:1px solid var(--border);border-radius:var(--radius-sm);">
        <span class="aspect-name"><i class="aspect-dot" style="background:${esc(a.color)}"></i>${esc(a.name)}</span>
        <button class="btn btn-sm btn-danger" data-del-aspect="${esc(a.id)}">Xóa</button>
      </div>
    `).join('');
    document.querySelectorAll('[data-del-aspect]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (state.aspects.length <= 1) return showToast('Cần giữ lại ít nhất 1 khía cạnh', 'danger');
        state.aspects = state.aspects.filter(a => a.id !== btn.dataset.delAspect);
        saveState();
        populateSelects();
        renderAspectManager();
        renderAll();
      });
    });
  }
  document.getElementById('btn-manage-aspects').addEventListener('click', () => {
    renderAspectManager();
    openModal('aspect-modal');
  });
  document.getElementById('btn-add-aspect').addEventListener('click', () => {
    const name = document.getElementById('new-aspect-name').value.trim();
    const color = document.getElementById('new-aspect-color').value;
    if (!name) return;
    state.aspects.push({ id: `asp_${Date.now()}`, name, color });
    document.getElementById('new-aspect-name').value = '';
    saveState();
    populateSelects();
    renderAspectManager();
    renderAll();
    showToast(`Đã thêm khía cạnh "${name}"`, 'success');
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
      : state.tasks.filter(t => t.assigneeId === target);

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
    const mk = currentMonthKey();
    const renderTable = (items, color, emptyMsg) => {
      if (!items.length) return `<p style="font-size:13px;color:#64748b;margin:8px 0 0;">${emptyMsg}</p>`;
      return `
        <table cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;margin-top:8px;font-size:13px;font-family:'Segoe UI',Arial,sans-serif;">
          <thead>
            <tr style="background:#f4f7fb;">
              <th align="left" style="padding:8px;border:1px solid #d9e1eb;color:#475569;">Mã</th>
              <th align="left" style="padding:8px;border:1px solid #d9e1eb;color:#475569;">Đầu mục công việc</th>
              <th align="left" style="padding:8px;border:1px solid #d9e1eb;color:#475569;">Khía cạnh</th>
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
                  <td style="padding:8px;border:1px solid #d9e1eb;color:#152233;"><strong>${esc(t.title)}</strong><br><span style="font-size:11px;color:#64748b;">${esc(STATUS_LABELS[t.status])} · ${t.progress || 0}%</span></td>
                  <td style="padding:8px;border:1px solid #d9e1eb;color:#334155;">${esc(getAspect(t.aspectId).name)}</td>
                  <td style="padding:8px;border:1px solid #d9e1eb;color:#334155;">${esc(getMember(t.assigneeId).name)}</td>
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
          <div style="font-size:12px;opacity:0.9;text-transform:uppercase;letter-spacing:0.05em;">TaskFlow 365 · Nhắc việc định kỳ</div>
          <div style="font-size:19px;font-weight:700;margin-top:4px;">Tổng hợp công việc tháng ${mk}</div>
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
            Email được tạo từ TaskFlow 365. Vui lòng mở tệp quản lý công việc chung để cập nhật tiến độ.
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
      lines.push(`- [${t.id}] ${t.title} | ${getAspect(t.aspectId).name} | ${getMember(t.assigneeId).name} | Hạn: ${formatDateVN(t.dueDate)} (quá hạn ${d} ngày)`);
    });
    lines.push('', `=== 2. GẦN ĐẾN HẠN TRONG ${ctx.soonDays} NGÀY (${ctx.soon.length}) ===`);
    if (!ctx.soon.length) lines.push('(Không có)');
    ctx.soon.forEach(t => {
      const d = daysDiffFromToday(t.dueDate);
      lines.push(`- [${t.id}] ${t.title} | ${getAspect(t.aspectId).name} | ${getMember(t.assigneeId).name} | Hạn: ${formatDateVN(t.dueDate)} (${d === 0 ? 'hôm nay' : `còn ${d} ngày`})`);
    });
    lines.push('', 'Trân trọng, TaskFlow 365');
    return lines.join('\n');
  }

  function renderEmailView() {
    document.getElementById('email-soon-days').value = String(state.emailConfig.soonDays || 7);
    if (!document.getElementById('email-cc').dataset.init) {
      document.getElementById('email-cc').value = state.emailConfig.cc || '';
      document.getElementById('email-subject').value = state.emailConfig.subject || '';
      document.getElementById('email-intro').value = state.emailConfig.intro || '';
      document.getElementById('email-cc').dataset.init = '1';
    }
    document.getElementById('mark-month-label').textContent = currentMonthKey();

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
            <div><strong>Tháng ${esc(h.month)}</strong> · ${esc(h.target)}<div style="font-size:11px;color:var(--text-muted);">${formatDateVN(h.sentAt)} · ${esc(h.method || 'Email')}</div></div>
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

  document.getElementById('btn-email-mailto').addEventListener('click', () => {
    const ctx = getEmailContext();
    const plain = buildPlainText(ctx);
    const clipped = plain.length > 1600 ? plain.slice(0, 1600) + '\n... (Xem đầy đủ bằng nút Sao chép HTML đẹp hoặc tải .eml)' : plain;
    const params = [];
    if (ctx.cc) params.push(`cc=${encodeURIComponent(ctx.cc)}`);
    params.push(`subject=${encodeURIComponent(ctx.subject)}`);
    params.push(`body=${encodeURIComponent(clipped)}`);
    window.location.href = `mailto:${encodeURIComponent(ctx.toMailto)}?${params.join('&')}`;
    showToast('Đang mở Outlook / ứng dụng Email...', 'success');
  });

  document.getElementById('btn-email-copy-html').addEventListener('click', async () => {
    const ctx = getEmailContext();
    const html = buildOutlookHTML(ctx);
    const text = buildPlainText(ctx);
    try {
      if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([html], { type: 'text/html' }),
            'text/plain': new Blob([text], { type: 'text/plain' })
          })
        ]);
      } else {
        await navigator.clipboard.writeText(html);
      }
      showToast('Đã sao chép HTML đẹp — Dán thẳng vào Outlook (Ctrl+V)!', 'success');
    } catch (err) {
      showToast('Trình duyệt không hỗ trợ copy HTML trực tiếp. Hãy dùng nút Tải file .eml.', 'danger');
    }
  });

  document.getElementById('btn-email-copy-text').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(buildPlainText(getEmailContext()));
      showToast('Đã sao chép nội dung văn bản', 'success');
    } catch (e) { showToast('Không thể sao chép tự động', 'danger'); }
  });

  document.getElementById('btn-email-download-eml').addEventListener('click', () => {
    const ctx = getEmailContext();
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>${buildOutlookHTML(ctx)}</body></html>`;
    const b64Subject = `=?UTF-8?B?${btoa(unescape(encodeURIComponent(ctx.subject)))}?=`;
    const eml = [
      'X-Unsent: 1',
      `To: ${ctx.toMailto}`,
      ctx.cc ? `Cc: ${ctx.cc}` : '',
      `Subject: ${b64Subject}`,
      'MIME-Version: 1.0',
      'Content-Type: text/html; charset=UTF-8',
      'Content-Transfer-Encoding: 8bit',
      '',
      html
    ].filter(Boolean).join('\r\n');
    downloadFile(`nhac-viec-thang-${currentMonthKey().replace('/', '-')}.eml`, eml, 'message/rfc822');
    showToast('Đã tải file .eml — Nhấp đúp để mở sẵn trong Outlook!', 'success');
  });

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
    showToast(`Đã ghi nhận gửi nhắc tháng ${currentMonthKey()}`, 'success');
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
  const COLLECTIONS = ['aspects', 'members', 'tasks'];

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
    return { aspects: [], members: [], tasks: [], reminderHistory: [], emailConfig: { soonDays: 7 } };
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
        if (field === 'id' || field === 'comments' || item[field] === undefined) return;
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

    const items = { aspects: new Map(), members: new Map(), tasks: new Map() };
    const history = [];
    lastEdit = new Map();
    cells.forEach((cell, key) => {
      const [col, id, field, sub] = key.split(SEP);
      if (col === 'history') { history.push({ cell, item: cell.v }); return; }
      if (!items[col]) return;
      if (!items[col].has(id)) items[col].set(id, { obj: { id }, comments: [], deleted: false });
      const it = items[col].get(id);
      if (field === '_del') it.deleted = Boolean(cell.v);
      else if (field === 'comments') it.comments.push({ cell, item: cell.v });
      else it.obj[field] = cell.v;
      if (col === 'tasks' && cell.t > (lastEdit.get(id)?.t || 0)) lastEdit.set(id, { t: cell.t, by: cell.by });
    });
    const byTime = (a, b) => a.cell.t - b.cell.t || String(a.item.id).localeCompare(String(b.item.id));
    const collect = (col, required) => [...items[col].values()]
      .filter(it => !it.deleted && it.obj[required])
      .map(it => col === 'tasks' ? { ...it.obj, comments: it.comments.sort(byTime).map(c => ({ ...c.item })) } : it.obj);
    return {
      aspects: collect('aspects', 'name'),
      members: collect('members', 'name'),
      tasks: collect('tasks', 'title'),
      reminderHistory: history.sort(byTime).map(h => ({ ...h.item })),
      emailConfig: { soonDays: 7, ...(base.emailConfig || {}), ...(readLocal(MAIL_CFG_KEY) || {}) }
    };
  }

  function sameFlat(a, b) {
    if (a.size !== b.size) return false;
    for (const [k, v] of a) if (!b.has(k) || JSON.stringify(v) !== JSON.stringify(b.get(k))) return false;
    return true;
  }

  function saveState() {
    writeLocal(MAIL_CFG_KEY, state.emailConfig);
    const now = flatten(state, false);
    const t = Math.max(Date.now(), clock + 1);
    const by = currentUser ? currentUser.name : '';
    let changed = 0;
    const put = (key, v) => { own.entries[key] = { v, t, by }; changed++; };
    now.forEach((v, k) => {
      if (!lastFlat.has(k) || JSON.stringify(lastFlat.get(k)) !== JSON.stringify(v)) put(k, JSON.parse(JSON.stringify(v)));
    });
    const idsOf = (flat) => new Set([...flat.keys()].map(k => k.split(SEP)).filter(p => p[0] !== 'history').map(p => p[0] + SEP + p[1]));
    const kept = idsOf(now);
    idsOf(lastFlat).forEach(id => { if (!kept.has(id)) put(id + SEP + '_del', true); });
    if (!changed) return;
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
  function renderIfIdle() {
    if (!renderPending) return;
    const el = document.activeElement;
    const busy = dragging || document.querySelector('.modal-backdrop.open') || (el && el.matches('main select, #view-email input, #view-email textarea'));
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
      if (!data || !['aspects', 'members', 'tasks'].every(k => Array.isArray(data[k]))) {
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
  function hideGate() { document.getElementById('gate').style.display = 'none'; }

  async function openStore(nextStore, email) {
    const text = await nextStore.readBase();
    base = parseBase(text);
    store = nextStore;
    baseTag = null;
    changeFiles = new Map();
    let saved = readLocal(ownKey());
    // Firestore giới hạn 1 MB mỗi tài liệu: phần đã đầy thì giữ nguyên trên máy chủ và mở phần mới
    if (saved && !saved.dirty && JSON.stringify(saved.entries).length > 300000) saved = null;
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
    else askUser();
  }

  function askUser() {
    showGate(`<h2>Bạn là ai?</h2><p>Tên này được ghi kèm mỗi thay đổi bạn thực hiện.</p>
      <div class="gate-people">${activeMembers().map(m => `<button class="btn" data-user="${esc(m.id)}">${esc(m.name)}</button>`).join('')}</div>`);
    document.querySelectorAll('[data-user]').forEach(btn => btn.addEventListener('click', () => setUser(getMember(btn.dataset.user))));
  }
  function setUser(member) {
    currentUser = { id: member.id, name: member.name };
    writeLocal(USER_KEY, currentUser);
    document.getElementById('btn-user').textContent = member.name;
    document.getElementById('btn-user').style.display = '';
    hideGate();
    updateMemberNames();
    populateSelects();
    renderAll();
  }
  // Cập nhật một lần theo yêu cầu 23/12/2026, chạy trên máy của người quản lý: đổi "Mrs" thành "Ms",
  // đánh dấu hai người đã nghỉ. Nếu sau này bỏ tick "Đã nghỉ" thì không đánh dấu lại.
  function updateMemberNames() {
    if (currentUser.id !== 'u6') return;
    const toMs = (text) => text.replace(/\bMrs\b\.?\s*/g, 'Ms. ');
    state.members.forEach(m => {
      m.name = toMs(m.name);
      if (['u1', 'u2'].includes(m.id) && m.inactive === undefined) m.inactive = true;
    });
    state.tasks.forEach(t => {
      if (t.collaborators) t.collaborators = toMs(t.collaborators);
      (t.comments || []).forEach(c => { if (c.author) c.author = toMs(c.author); });
    });
    saveState();
  }
  document.getElementById('btn-user').addEventListener('click', () => { if (store && store.kind !== 'firebase') askUser(); });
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
    showGate(`<h2>Công việc phòng SSQA</h2><p>Đăng nhập bằng email công ty.</p>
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
    showGate('<h2>Đang mở...</h2>');
    backend = window.ssqaFirebase(FIREBASE_CONFIG);
    backend.onUser(async (user) => {
      if (store && store.close) store.close();
      store = null;
      document.getElementById('btn-user').style.display = 'none';
      if (!user) { setSyncStatus('off'); return signInGate(); }
      showGate('<h2>Đang tải dữ liệu...</h2>');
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
  }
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
  function renderSyncView() {
    document.getElementById('store-info').innerHTML = store
      ? `<strong>${esc(store.label)}</strong> · ${state.tasks.length} công việc · ${store.kind === 'firebase' ? 'cập nhật ngay cho mọi người' : store.kind === 'sample' ? 'chạy thử, chỉ lưu trong trình duyệt này' : 'thư mục OneDrive đồng bộ trên máy này'}`
      : 'Chưa mở dữ liệu.';
    document.getElementById('btn-sign-out').style.display = store && store.kind === 'firebase' ? '' : 'none';
    document.getElementById('btn-change-folder').style.display = store && store.kind === 'folder' ? '' : 'none';
  }
  document.getElementById('btn-sign-out').addEventListener('click', async () => {
    await flush();
    if (isDirty() && !confirm('Còn thay đổi chưa lưu được lên máy chủ. Vẫn đăng xuất?')) return;
    backend.signOut();
  });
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
    const headers = ['CreatedDate', 'Title', 'WorkUpdate', 'Priority', 'AssigneeName', 'AssigneeEmail', 'Collaborator/Supporter', 'StartDate', 'DueDate', 'Status', 'Category', 'Notes'];
    const csvEsc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = state.tasks.map(t => [
      t.createdDate || t.startDate || '', t.title, t.description || '',
      PRIORITY_LABELS[t.priority] || t.priority,
      getMember(t.assigneeId).name, getMember(t.assigneeId).email, t.collaborators || '',
      t.startDate || '', t.dueDate || '',
      STATUS_LABELS[t.status] || t.status, getAspect(t.aspectId).name, t.notes || ''
    ].map(csvEsc).join(','));
    const content = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
    downloadFile('cong-viec-ssqa.csv', content, 'text/csv;charset=utf-8;');
    showToast('Đã xuất file CSV (UTF-8 BOM, mở chuẩn tiếng Việt trong Excel)', 'success');
  }

  document.getElementById('btn-export-csv').addEventListener('click', exportCSV);
  document.getElementById('btn-export-csv-dash').addEventListener('click', exportCSV);

  function renderAll() {
    updateAlertsAndBanner();
    if (currentView === 'dashboard') renderDashboard();
    if (currentView === 'tasks') renderTasks();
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
