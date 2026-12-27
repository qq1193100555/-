/* 钻石账本 · 单页应用（无外部依赖） */
(() => {
  'use strict';

  // -------------------------------------------------------------------------
  // 基础工具
  // -------------------------------------------------------------------------
  const appEl = document.getElementById('app');
  const modalRoot = document.getElementById('modal-root');
  const toastRoot = document.getElementById('toast-root');
  const MAX_DIAMONDS = 1000000000;
  const MAX_EXPENSE_YUAN = 1000000000;
  const MAX_HISTORY = 100000000000;
  const MAX_RATE_YUAN = 10000000;
  const RECORDS_PAGE_SIZE = 10;
  const DAY_MS = 86400000;

  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ESC_MAP[ch]);
  const charLength = (value) => Array.from(String(value ?? '')).length;
  const pad2 = (n) => String(n).padStart(2, '0');
  const sleepOnly = undefined;

  function localDateStr(d = new Date()) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }
  function parseDateParts(str) {
    const [y, m, d] = String(str).split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  }
  function shiftDate(str, days) {
    const dt = parseDateParts(str);
    dt.setUTCDate(dt.getUTCDate() + days);
    return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
  }
  function weekdayShort(str) {
    return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][parseDateParts(str).getUTCDay()];
  }
  function fmtDateLong(str) {
    const dt = parseDateParts(str);
    return `${dt.getUTCMonth() + 1}月${dt.getUTCDate()}日 ${weekdayShort(str)}`;
  }
  function fmtDateShort(str) {
    if (!str) return '—';
    const dt = parseDateParts(str);
    return `${dt.getUTCFullYear()}/${pad2(dt.getUTCMonth() + 1)}/${pad2(dt.getUTCDate())}`;
  }
  function fmtDateTime(ts) {
    if (!ts) return '—';
    const d = new Date(Number(ts));
    if (Number.isNaN(d.getTime())) return '—';
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }
  function fmtShortDateTime(ts) {
    if (!ts) return '—';
    const d = new Date(Number(ts));
    if (Number.isNaN(d.getTime())) return '—';
    return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }
  const numberFormatter = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 });
  function fmtNum(n) {
    const value = Number(n) || 0;
    return numberFormatter.format(value);
  }
  function fmtAvg(n) {
    const value = Number(n) || 0;
    return Number.isInteger(value) ? fmtNum(value) : value.toLocaleString('zh-CN', { maximumFractionDigits: 1 });
  }
  function money(cents) {
    const value = Number(cents) || 0;
    const sign = value < 0 ? '-' : '';
    const abs = Math.abs(value) / 100;
    return `${sign}¥${abs.toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
  }
  function initialOf(name) {
    return Array.from(String(name || '钻').trim())[0] || '钻';
  }
  function colorIndex(name) {
    let hash = 0;
    for (const ch of String(name || '')) hash = (hash * 31 + ch.codePointAt(0)) % 1000003;
    return hash % 8;
  }
  function normalizeMethodName(value) {
    return String(value ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();
  }
  function usernameProblem(username) {
    if (!username) return '请输入用户名';
    const len = charLength(username);
    if (len < 3 || len > 20) return '用户名需为 3–20 个字符';
    if (!/^[A-Za-z0-9_\u4e00-\u9fff]+$/.test(username)) return '用户名只能包含中英文、数字和下划线';
    return null;
  }
  function passwordProblem(password) {
    if (!password) return '请输入密码';
    const len = charLength(password);
    if (len < 8 || len > 72) return '密码需为 8–72 个字符';
    if (/\s/.test(password)) return '密码不能包含空格或换行';
    if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return '密码需同时包含字母和数字';
    return null;
  }
  function nicknameProblem(nickname) {
    if (!nickname) return '请输入昵称';
    if (charLength(nickname) > 30) return '昵称最多 30 个字';
    return null;
  }

  // -------------------------------------------------------------------------
  // 图标（lucide 风格线性图标）
  // -------------------------------------------------------------------------
  const ICONS = {
    diamond: '<path d="M6 3h12l4 6-10 13L2 9Z"/><path d="M11 3 8 9l4 13 4-13-3-6"/><path d="M2 9h20"/>',
    gems: '<path d="M6 3h12l4 6-10 13L2 9Z"/><path d="M11 3 8 9l4 13 4-13-3-6"/><path d="M2 9h20"/>',
    sparkles: '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/><path d="M5 3v4"/><path d="M19 17v4"/><path d="M3 5h4"/><path d="M17 19h4"/>',
    home: '<path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M9 22V12h6v10"/>',
    list: '<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>',
    chart: '<path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/>',
    shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1 1 0 0 1 1.52 0C14.5 3.8 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
    user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/>',
    plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>',
    calendar: '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>',
    lock: '<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    checkCircle: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
    alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    arrowRight: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
    arrowLeft: '<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>',
    chevronLeft: '<path d="m15 18-6-6 6-6"/>',
    chevronRight: '<path d="m9 18 6-6-6-6"/>',
    key: '<path d="m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4"/><path d="m21 2-9.6 9.6"/><circle cx="7.5" cy="15.5" r="5.5"/>',
    copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    crown: '<path d="M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294z"/><path d="M5 21h14"/>',
    trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    trend: '<polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/>',
    wallet: '<path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v3h-3a2 2 0 0 0 0 4h3v1a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2V5"/><path d="M19 13v1"/>',
    route: '<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" x2="4" y1="22" y2="15"/>',
    medal: '<path d="M7.21 15 2.66 7.14a2 2 0 0 1 .13-2.2L4.4 2.8A2 2 0 0 1 6 2h12a2 2 0 0 1 1.6.8l1.6 2.14a2 2 0 0 1 .14 2.2L16.79 15"/><path d="M11 12 5.12 2.2"/><path d="m13 12 5.88-9.8"/><path d="M8 7h8"/><circle cx="12" cy="17" r="5"/><path d="M12 18v-2h-.5"/>',
  };
  function icon(name, cls = '') {
    return `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.info}</svg>`;
  }

  // -------------------------------------------------------------------------
  // 状态与 API
  // -------------------------------------------------------------------------
  function emptyAdmin() {
    return {
      overview: null, audit: [], users: [], total: 0, page: 1, page_size: 10, total_pages: 1,
      q: '', status: '', role: '', loading: false, loaded: false, error: null,
      timer: null, usersReq: 0, fullReq: 0,
    };
  }
  const state = {
    user: null, settings: null, records: [], view: 'today', authTab: 'login',
    filters: { q: '', method: '', month: '', sort: 'date_desc', page: 1 },
    recordsSearchTimer: null,
    methodSort: 'avg',
    modal: null,
    admin: emptyAdmin(),
    loggingOut: false,
  };
  let sessionEpoch = 0;

  function handleSessionExpired() {
    sessionEpoch += 1;
    state.user = null;
    state.settings = null;
    state.records = [];
    state.admin = emptyAdmin();
    if (state.modal) closeModal();
    renderAuth('login');
    toast('登录已过期，请重新登录', 'info');
  }

  async function api(path, options = {}) {
    const method = options.method || 'GET';
    const init = { method, credentials: 'same-origin', headers: { Accept: 'application/json' } };
    if (options.body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(options.body);
    }
    const epochBefore = sessionEpoch;
    let response;
    try {
      response = await fetch(path, init);
    } catch (e) {
      const err = new Error('网络连接失败，请检查网络后重试');
      err.code = 'NETWORK';
      throw err;
    }
    let data = null;
    try { data = await response.json(); } catch (e) { /* 非 JSON 响应 */ }
    if (!response.ok) {
      const err = new Error(data?.error?.message || (response.status === 429 ? '操作太频繁，请稍后再试' : '请求失败，请稍后再试'));
      err.status = response.status;
      err.code = data?.error?.code || 'HTTP_ERROR';
      err.fields = data?.error?.fields || null;
      if (response.status === 401 && !options.noAuthEvent && state.user && epochBefore === sessionEpoch) {
        handleSessionExpired();
      }
      if (response.status === 403 && err.code === 'PASSWORD_CHANGE_REQUIRED' && state.user) {
        state.user.must_change_password = true;
        renderForcedPassword();
      }
      throw err;
    }
    return data;
  }

  // -------------------------------------------------------------------------
  // Toast / 表单公共方法
  // -------------------------------------------------------------------------
  function toast(message, type = 'success') {
    if (!toastRoot) return;
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    const iconName = type === 'error' ? 'alert' : type === 'info' ? 'info' : 'checkCircle';
    el.innerHTML = `${icon(iconName)}<span>${esc(message)}</span>`;
    toastRoot.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 280); }, type === 'error' ? 4600 : 3000);
  }

  function resetFormErrors(form) {
    form.querySelectorAll('.field.has-error').forEach((el) => el.classList.remove('has-error'));
    form.querySelectorAll('[data-error-for]').forEach((el) => { el.textContent = ''; });
    const box = form.querySelector('[data-form-error]');
    if (box) { box.textContent = ''; box.classList.add('hidden'); }
  }
  function showFormError(form, message) {
    const box = form.querySelector('[data-form-error]');
    if (box) { box.textContent = message; box.classList.remove('hidden'); box.scrollIntoView({ block: 'nearest' }); }
    else toast(message, 'error');
  }
  function showFieldErrors(form, errors) {
    let first = null;
    Object.entries(errors || {}).forEach(([name, msg]) => {
      const errEl = form.querySelector(`[data-error-for="${name}"]`);
      const field = form.querySelector(`[data-field="${name}"]`);
      if (errEl) { errEl.textContent = msg; field?.classList.add('has-error'); if (!first) first = field?.querySelector('input,textarea,select'); }
    });
    if (first) { first.focus(); first.scrollIntoView({ block: 'nearest' }); }
  }
  function showApiError(form, err) {
    if (err.fields && Object.keys(err.fields).length) showFieldErrors(form, err.fields);
    showFormError(form, err.message || '操作失败，请稍后再试');
  }
  function setBusy(form, busy, busyText) {
    const btn = form.querySelector('button[type="submit"]');
    if (!btn) return;
    if (busy) {
      if (btn.dataset.label === undefined) btn.dataset.label = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = `<span class="spinner"></span>${esc(busyText || '处理中…')}`;
    } else {
      btn.disabled = false;
      if (btn.dataset.label !== undefined) btn.innerHTML = btn.dataset.label;
    }
  }
  async function runForm(form, busyText, task) {
    if (form.dataset.busy === '1') return;
    form.dataset.busy = '1';
    setBusy(form, true, busyText);
    try {
      await task();
    } catch (err) {
      showApiError(form, err);
    } finally {
      form.dataset.busy = '';
      if (form.isConnected) setBusy(form, false);
    }
  }

  // -------------------------------------------------------------------------
  // 数据派生
  // -------------------------------------------------------------------------
  function sortRecords(list) {
    return [...list].sort((a, b) => String(b.date).localeCompare(String(a.date)) || Number(b.id) - Number(a.id));
  }
  function upsertRecord(record) {
    state.records = sortRecords([...state.records.filter((r) => r.id !== record.id), record]);
  }
  function aggregateMethods(records = state.records) {
    const map = new Map();
    for (const r of records) {
      const name = r.method || '未命名跑法';
      let m = map.get(name);
      if (!m) { m = { name, count: 0, diamonds: 0, expense_cents: 0, lastDate: r.date }; map.set(name, m); }
      m.count += 1;
      m.diamonds += Number(r.diamonds) || 0;
      m.expense_cents += Number(r.expense_cents) || 0;
      if (r.date > m.lastDate) m.lastDate = r.date;
    }
    const out = [...map.values()].map((m) => ({ ...m, avg: m.count ? m.diamonds / m.count : 0 }));
    return out;
  }
  function compareMethodAvg(a, b) {
    return b.avg - a.avg || b.diamonds - a.diamonds || b.count - a.count || a.name.localeCompare(b.name, 'zh-CN');
  }
  function compareMethodTotal(a, b) {
    return b.diamonds - a.diamonds || b.avg - a.avg || b.count - a.count || a.name.localeCompare(b.name, 'zh-CN');
  }
  function compareMethodCount(a, b) {
    return b.count - a.count || b.diamonds - a.diamonds || b.avg - a.avg || a.name.localeCompare(b.name, 'zh-CN');
  }
  function computeStats() {
    const s = state.settings || {};
    const rate = Number(s.rate100_cents ?? 0);
    const history = Number(s.history_diamonds ?? 0);
    const today = localDateStr();
    let added = 0, expense = 0, todayDiamonds = 0, todayExpense = 0, todayCount = 0;
    for (const r of state.records) {
      const d = Number(r.diamonds) || 0;
      const e = Number(r.expense_cents) || 0;
      added += d; expense += e;
      if (r.date === today) { todayDiamonds += d; todayExpense += e; todayCount += 1; }
    }
    const totalDiamonds = history + added;
    const totalValueCents = Math.round((totalDiamonds * rate) / 100);
    const todayValueCents = Math.round((todayDiamonds * rate) / 100);
    return {
      rate, history, added, expense, todayDiamonds, todayExpense, todayCount,
      totalDiamonds, totalValueCents, totalNetCents: totalValueCents - expense,
      todayValueCents, todayNetCents: todayValueCents - todayExpense,
    };
  }
  function getSevenDayTrend() {
    const today = localDateStr();
    const days = [];
    for (let i = 6; i >= 0; i -= 1) {
      const date = shiftDate(today, -i);
      const diamonds = state.records.filter((r) => r.date === date).reduce((sum, r) => sum + (Number(r.diamonds) || 0), 0);
      days.push({ date, label: i === 0 ? '今天' : weekdayShort(date), short: `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`, diamonds, isToday: i === 0 });
    }
    return days;
  }

  // -------------------------------------------------------------------------
  // 登录 / 注册 / 强制改密
  // -------------------------------------------------------------------------
  function authHeroHTML() {
    return `
      <section class="auth-hero">
        <div class="brand-hero"><div class="brand-mark">${icon('diamond')}</div><span>钻石账本</span></div>
        <div class="auth-hero-main">
          <p class="auth-kicker">YOUR DIAMOND LEDGER</p>
          <h1>每一颗钻石，<br><span>都算数。</span></h1>
          <p class="auth-hero-lead">把每天的钻石收入、脚本跑法和开支记清楚。比较不同跑法的真实产出，让下一次选择更有底气。</p>
          <ul class="auth-features">
            <li><span class="feature-icon">${icon('sparkles')}</span><span>随手记账：新增钻石、开支、日期，一笔不漏</span></li>
            <li><span class="feature-icon">${icon('route')}</span><span>跑法档案：今日怎么跑、历史怎么改，都清清楚楚</span></li>
            <li><span class="feature-icon">${icon('chart')}</span><span>产出对比：哪种跑法更会赚，用数据说话</span></li>
          </ul>
        </div>
        <p class="auth-hero-foot">PRIVATE · SIMPLE · INSIGHTFUL</p>
      </section>`;
  }

  function renderAuth(tab = 'login') {
    state.authTab = tab === 'register' ? 'register' : 'login';
    document.body.dataset.mode = 'auth';
    document.body.classList.remove('modal-open');
    document.title = `${state.authTab === 'register' ? '注册' : '登录'} · 钻石账本`;
    const isLogin = state.authTab === 'login';
    appEl.innerHTML = `
      <div class="auth-page">
        ${authHeroHTML()}
        <section class="auth-panel">
          <div class="auth-card">
            <div class="auth-card-head">
              <p class="eyebrow">${isLogin ? 'WELCOME BACK' : 'CREATE ACCOUNT'}</p>
              <h2>${isLogin ? '欢迎回来' : '创建你的账本'}</h2>
              <p>${isLogin ? '登录后继续记录今天的钻石与跑法。' : '注册一个账号，开始管理你的钻石记录。'}</p>
            </div>
            ${isLogin ? loginFormHTML() : registerFormHTML()}
            <p class="auth-switch">${isLogin ? '还没有账号？' : '已经有账号了？'}
              <button type="button" class="link-btn" data-action="auth-switch" data-tab="${isLogin ? 'register' : 'login'}">${isLogin ? '立即注册' : '去登录'}</button>
            </p>
            <p class="auth-note">${icon('shield')}<span>账号独立存储，只有你能查看和修改自己的钻石记录。登录状态会在此设备保留 30 天。</span></p>
          </div>
        </section>
      </div>`;
  }

  function loginFormHTML() {
    return `
      <form id="login-form" class="auth-form" novalidate autocomplete="on">
        <div class="form-error hidden" data-form-error role="alert"></div>
        <div class="field" data-field="username">
          <label for="login-username">用户名</label>
          <div class="input-wrap">${icon('user')}<input id="login-username" name="username" type="text" autocomplete="username" placeholder="输入用户名" maxlength="20" required></div>
          <p class="field-error" data-error-for="username"></p>
        </div>
        <div class="field" data-field="password">
          <label for="login-password">密码</label>
          <div class="input-wrap">${icon('lock')}<input id="login-password" name="password" type="password" autocomplete="current-password" placeholder="输入密码" maxlength="72" required></div>
          <p class="field-error" data-error-for="password"></p>
        </div>
        <button class="btn primary block" type="submit">${icon('arrowRight')} 登录账本</button>
      </form>`;
  }

  function registerFormHTML() {
    return `
      <form id="register-form" class="auth-form" novalidate autocomplete="on">
        <div class="form-error hidden" data-form-error role="alert"></div>
        <div class="field" data-field="username">
          <label for="reg-username">用户名 <span class="optional">登录时使用</span></label>
          <div class="input-wrap">${icon('user')}<input id="reg-username" name="username" type="text" autocomplete="username" placeholder="3–20 位中文、字母、数字或下划线" maxlength="20" required></div>
          <p class="field-error" data-error-for="username"></p>
        </div>
        <div class="field" data-field="nickname">
          <label for="reg-nickname">昵称 <span class="optional">选填，默认同用户名</span></label>
          <div class="input-wrap">${icon('sparkles')}<input id="reg-nickname" name="nickname" type="text" autocomplete="nickname" placeholder="账本里怎么称呼你" maxlength="30"></div>
          <p class="field-error" data-error-for="nickname"></p>
        </div>
        <div class="field" data-field="password">
          <label for="reg-password">密码</label>
          <div class="input-wrap">${icon('lock')}<input id="reg-password" name="password" type="password" autocomplete="new-password" placeholder="8–72 位，需同时包含字母和数字" maxlength="72" required></div>
          <p class="field-error" data-error-for="password"></p>
          <p class="password-rules">密码不能包含空格或换行；请使用只有你自己知道的密码。</p>
        </div>
        <div class="field" data-field="confirm_password">
          <label for="reg-confirm">确认密码</label>
          <div class="input-wrap">${icon('lock')}<input id="reg-confirm" name="confirm_password" type="password" autocomplete="new-password" placeholder="再输入一次密码" maxlength="72" required></div>
          <p class="field-error" data-error-for="confirm_password"></p>
        </div>
        <button class="btn primary block" type="submit">${icon('sparkles')} 创建账号并开始</button>
      </form>`;
  }

  async function finishAuthentication(data) {
    sessionEpoch += 1;
    state.user = data.user;
    state.settings = data.settings;
    state.records = [];
    state.admin = emptyAdmin();
    state.view = 'today';
    state.methodSort = 'avg';
    state.filters = { q: '', method: '', month: '', sort: 'date_desc', page: 1 };
    if (data.user.must_change_password) { renderForcedPassword(); return; }
    await loadRecordsAndShow();
  }

  async function handleLoginSubmit(form) {
    resetFormErrors(form);
    const fd = new FormData(form);
    const username = String(fd.get('username') || '').trim();
    const password = String(fd.get('password') || '');
    const errors = {};
    if (!username) errors.username = '请输入用户名';
    if (!password) errors.password = '请输入密码';
    if (Object.keys(errors).length) { showFieldErrors(form, errors); return; }
    await runForm(form, '正在登录…', async () => {
      const data = await api('/api/auth/login', { method: 'POST', body: { username, password }, noAuthEvent: true });
      toast(`欢迎回来，${data.user.nickname || data.user.username}`, 'success');
      await finishAuthentication(data);
    });
  }

  async function handleRegisterSubmit(form) {
    resetFormErrors(form);
    const fd = new FormData(form);
    const username = String(fd.get('username') || '').trim();
    const nickname = String(fd.get('nickname') || '').replace(/\s+/g, ' ').trim();
    const password = String(fd.get('password') || '');
    const confirm = String(fd.get('confirm_password') || '');
    const errors = {};
    const up = usernameProblem(username); if (up) errors.username = up;
    if (nickname) { const np = nicknameProblem(nickname); if (np) errors.nickname = np; }
    const pp = passwordProblem(password); if (pp) errors.password = pp;
    if (!confirm) errors.confirm_password = '请再输入一次密码';
    else if (confirm !== password) errors.confirm_password = '两次输入的密码不一致';
    if (Object.keys(errors).length) { showFieldErrors(form, errors); return; }
    await runForm(form, '正在创建账号…', async () => {
      const body = { username, nickname, password };
      const data = await api('/api/auth/register', { method: 'POST', body, noAuthEvent: true });
      toast('注册成功，欢迎使用钻石账本', 'success');
      await finishAuthentication(data);
    });
  }

  function passwordFieldsHTML(prefix, opts = {}) {
    return `
      <div class="field" data-field="current_password">
        <label for="${prefix}-current">当前密码${opts.tempHint ? ' <span class="optional">临时密码</span>' : ''}</label>
        <div class="input-wrap">${icon('key')}<input id="${prefix}-current" name="current_password" type="password" autocomplete="current-password" placeholder="${opts.tempHint ? '输入管理员发放的临时密码' : '输入当前登录密码'}" maxlength="72" required></div>
        <p class="field-error" data-error-for="current_password"></p>
      </div>
      <div class="field" data-field="new_password">
        <label for="${prefix}-new">新密码</label>
        <div class="input-wrap">${icon('lock')}<input id="${prefix}-new" name="new_password" type="password" autocomplete="new-password" placeholder="8–72 位，需同时包含字母和数字" maxlength="72" required></div>
        <p class="field-error" data-error-for="new_password"></p>
        <p class="password-rules">不能有空格或换行，且不能与当前密码相同。</p>
      </div>
      <div class="field" data-field="confirm_password">
        <label for="${prefix}-confirm">确认新密码</label>
        <div class="input-wrap">${icon('lock')}<input id="${prefix}-confirm" name="confirm_password" type="password" autocomplete="new-password" placeholder="再输入一次新密码" maxlength="72" required></div>
        <p class="field-error" data-error-for="confirm_password"></p>
      </div>`;
  }

  function renderForcedPassword() {
    document.body.dataset.mode = 'auth';
    document.title = '修改临时密码 · 钻石账本';
    appEl.innerHTML = `
      <div class="auth-panel auth-panel-simple">
        <div class="auth-card">
          <div class="auth-logo-mobile"><div class="brand-mark">${icon('diamond')}</div><span>钻石账本</span></div>
          <div class="auth-card-head">
            <p class="eyebrow">SECURITY CHECK</p>
            <h2>请先修改临时密码</h2>
            <p>你正在使用管理员发放的临时密码。为了账号安全，请先设置一个只有你自己知道的新密码，再进入账本。</p>
          </div>
          <form id="forced-password-form" class="auth-form" novalidate>
            <div class="form-error hidden" data-form-error role="alert"></div>
            ${passwordFieldsHTML('fp', { tempHint: true })}
            <button class="btn primary block" type="submit">${icon('shield')} 保存新密码并进入</button>
          </form>
          <p class="auth-switch"><button type="button" class="link-btn" data-action="logout">退出登录</button></p>
        </div>
      </div>`;
  }

  function readPasswordChange(form) {
    const fd = new FormData(form);
    const current = String(fd.get('current_password') || '');
    const next = String(fd.get('new_password') || '');
    const confirm = String(fd.get('confirm_password') || '');
    const errors = {};
    if (!current) errors.current_password = '请输入当前密码';
    const pp = passwordProblem(next); if (pp) errors.new_password = pp;
    if (!confirm) errors.confirm_password = '请再输入一次新密码';
    else if (confirm !== next) errors.confirm_password = '两次输入的新密码不一致';
    return { current, next, errors };
  }

  async function handlePasswordChange(form, forced) {
    resetFormErrors(form);
    const { current, next, errors } = readPasswordChange(form);
    if (Object.keys(errors).length) { showFieldErrors(form, errors); return; }
    await runForm(form, '正在更新密码…', async () => {
      const data = await api('/api/account/password', { method: 'POST', body: { current_password: current, new_password: next } });
      sessionEpoch += 1;
      state.user = data.user;
      state.settings = data.settings;
      toast('密码已更新', 'success');
      if (forced) { await loadRecordsAndShow(); return; }
      renderApp();
    });
  }

  // -------------------------------------------------------------------------
  // 应用外壳 / 路由
  // -------------------------------------------------------------------------
  async function loadRecordsAndShow() {
    try {
      const data = await api('/api/records');
      state.records = sortRecords(Array.isArray(data.records) ? data.records : []);
    } catch (err) {
      if (err.status === 401) return;
      renderBootError(err.message || '加载记录失败');
      return;
    }
    let initial = 'today';
    try { initial = String(location.hash || '').replace(/^#/, ''); } catch (e) { /* ignore */ }
    const allowed = ['today', 'records', 'methods', 'me'];
    if (initial === 'admin' && state.user.role === 'admin') allowed.push('admin');
    state.view = allowed.includes(initial) ? initial : 'today';
    state.admin = emptyAdmin();
    renderApp();
  }

  function renderBootError(message) {
    document.body.dataset.mode = 'boot';
    appEl.innerHTML = `<div class="boot-screen"><div class="boot-mark">${icon('diamond')}</div><p>${esc(message || '页面加载失败，请稍后重试')}</p><button type="button" class="btn ghost" data-action="retry-boot">${icon('refresh')} 重新加载</button></div>`;
  }

  function navLink(view, label, iconName, extraClass = '', count = null) {
    const active = state.view === view ? 'active' : '';
    return `<a class="${extraClass} ${active}" href="#${view}" data-action="navigate" data-view="${view}">${icon(iconName)}<span>${label}</span>${count !== null ? `<span class="nav-count">${count}</span>` : ''}</a>`;
  }

  function sidebarHTML() {
    const u = state.user;
    const methodCount = aggregateMethods().length;
    const isAdmin = u.role === 'admin';
    return `
      <aside class="sidebar">
        <a class="side-brand" href="#today" data-action="navigate" data-view="today">
          <div class="brand-mark">${icon('diamond')}</div>
          <div><div class="side-brand-name">钻石账本</div><div class="side-brand-sub">DIAMOND JOURNAL</div></div>
        </a>
        <div class="side-label">记账</div>
        <nav class="side-nav" aria-label="主要导航">
          ${navLink('today', '今日记录', 'home')}
          ${navLink('records', '钻石记录', 'list', '', state.records.length)}
          ${navLink('methods', '跑法分析', 'chart', '', methodCount)}
        </nav>
        ${isAdmin ? `<div class="side-label">管理</div><nav class="side-nav" aria-label="管理导航">${navLink('admin', '后台管理', 'shield')}</nav>` : ''}
        <div class="side-foot">
          <a class="side-user" href="#me" data-action="navigate" data-view="me">
            <span class="avatar md">${esc(initialOf(u.nickname || u.username))}</span>
            <div class="side-user-info"><div class="side-user-name">${esc(u.nickname || u.username)}</div><div class="side-user-role">${isAdmin ? '管理员' : '我的账本'}</div></div>
            ${icon('chevronRight')}
          </a>
          <button class="side-logout" type="button" data-action="logout">${icon('logout')} 退出登录</button>
        </div>
      </aside>`;
  }

  function mobileNavHTML() {
    const items = [['today', '今日', 'home'], ['records', '记录', 'list'], ['methods', '分析', 'chart'], ['me', '我的', 'user']];
    return `<nav class="mobile-bottom-nav" aria-label="底部导航">${items.map(([view, label, ic]) => `<a class="mnav-link ${state.view === view ? 'active' : ''}" href="#${view}" data-action="navigate" data-view="${view}">${icon(ic)}<span>${label}</span></a>`).join('')}</nav>`;
  }

  function renderApp() {
    if (!state.user) { renderAuth('login'); return; }
    if (state.view === 'admin' && state.user.role !== 'admin') state.view = 'today';
    document.body.dataset.mode = 'app';
    const u = state.user;
    appEl.innerHTML = `
      <div class="app-shell">
        ${sidebarHTML()}
        <div class="main-wrap">
          <header class="mobile-topbar">
            <a class="mobile-brand" href="#today" data-action="navigate" data-view="today"><div class="brand-mark">${icon('diamond')}</div><span>钻石账本</span></a>
            <button class="mobile-top-avatar" type="button" data-action="navigate" data-view="me" aria-label="打开我的账本"><span class="avatar sm">${esc(initialOf(u.nickname || u.username))}</span><span>${esc(u.nickname || u.username)}</span></button>
          </header>
          <main class="main"><div id="page"></div></main>
        </div>
        ${mobileNavHTML()}
      </div>`;
    renderPage();
  }

  const VIEW_TITLES = { today: '今日记录', records: '钻石记录', methods: '跑法分析', admin: '后台管理', me: '我的账本' };
  function renderPage() {
    if (!state.user) return;
    const pageEl = document.getElementById('page');
    if (!pageEl) return;
    const title = VIEW_TITLES[state.view] || '钻石账本';
    document.title = `${title} · 钻石账本`;
    let html = '';
    if (state.view === 'records') html = recordsPageHTML();
    else if (state.view === 'methods') html = methodsPageHTML();
    else if (state.view === 'admin') html = adminPageHTML();
    else if (state.view === 'me') html = mePageHTML();
    else html = todayPageHTML();
    pageEl.innerHTML = html;
    if (state.view === 'admin') {
      if (!state.admin.loaded && !state.admin.loading && !state.admin.error) void loadAdmin();
      else if (state.admin.timer) { clearTimeout(state.admin.timer); state.admin.timer = null; }
    }
  }

  function navigate(view) {
    if (!state.user) return;
    if (!['today', 'records', 'methods', 'me', 'admin'].includes(view)) view = 'today';
    if (view === 'admin' && state.user.role !== 'admin') { toast('需要管理员权限才能访问后台', 'error'); return; }
    if (state.modal) closeModal();
    const prevAdmin = state.admin;
    if (prevAdmin?.timer) { clearTimeout(prevAdmin.timer); prevAdmin.timer = null; }
    if (state.recordsSearchTimer) { clearTimeout(state.recordsSearchTimer); state.recordsSearchTimer = null; }
    if (state.view !== view) {
      state.view = view;
      if (view === 'admin') state.admin = emptyAdmin();
      try { history.replaceState(null, '', `#${view}`); } catch (e) { /* ignore */ }
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
    renderApp();
  }

  async function doLogout() {
    if (state.loggingOut) return;
    state.loggingOut = true;
    try { await api('/api/auth/logout', { method: 'POST', noAuthEvent: true }); } catch (e) { /* 本地仍退出 */ }
    state.loggingOut = false;
    sessionEpoch += 1;
    state.user = null; state.settings = null; state.records = []; state.admin = emptyAdmin(); state.modal = null; state.view = 'today';
    modalRoot.innerHTML = ''; document.body.classList.remove('modal-open');
    try { history.replaceState(null, '', location.pathname); } catch (e) { /* ignore */ }
    renderAuth('login');
    toast('已退出登录', 'info');
  }

  function pageTopHTML(title, sub, actions = '') {
    return `<div class="page-top"><div><h1>${title}</h1><p class="page-sub">${sub}</p></div>${actions ? `<div class="top-actions">${actions}</div>` : ''}</div>`;
  }

  // -------------------------------------------------------------------------
  // 记录表单（供今日内联表单和新增/编辑弹窗共用）
  // -------------------------------------------------------------------------
  function frequentMethods(limit = 6) {
    return aggregateMethods().sort((a, b) => b.count - a.count || b.lastDate.localeCompare(a.lastDate) || a.name.localeCompare(b.name, 'zh-CN')).slice(0, limit);
  }
  function methodDatalistHTML(prefix) {
    const names = aggregateMethods().sort((a, b) => a.name.localeCompare(b.name, 'zh-CN')).map((m) => m.name);
    return `<datalist id="${prefix}-method-options">${names.map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist>`;
  }

  function recordFieldsHTML(prefix, values = {}) {
    const today = localDateStr();
    const date = values.date || today;
    const method = values.method || '';
    const diamonds = values.diamonds === undefined || values.diamonds === null ? '' : String(values.diamonds);
    const expense = values.expense === undefined || values.expense === null ? '' : String(values.expense);
    const note = values.note || '';
    const freq = frequentMethods(6);
    const chips = freq.length ? `<div class="chips-block"><span class="chips-caption">常用跑法</span>${freq.map((m) => `<button type="button" class="chip" data-action="pick-method" data-target="${prefix}-method" data-method="${esc(m.name)}" title="使用跑法：${esc(m.name)}">${esc(m.name)}</button>`).join('')}</div>` : '';
    return `
      <div class="form-row">
        <div class="field" data-field="date">
          <label for="${prefix}-date">日期</label>
          <div class="input-wrap">${icon('calendar')}<input id="${prefix}-date" name="date" type="date" value="${esc(date)}" max="${today}" required></div>
          <p class="field-error" data-error-for="date"></p>
        </div>
        <div class="field" data-field="diamonds">
          <label for="${prefix}-diamonds">新增钻石</label>
          <div class="input-wrap">${icon('diamond')}<input id="${prefix}-diamonds" name="diamonds" type="number" inputmode="numeric" min="0" max="${MAX_DIAMONDS}" step="1" placeholder="0" value="${esc(diamonds)}" required></div>
          <p class="field-error" data-error-for="diamonds"></p>
        </div>
      </div>
      <div class="form-row">
        <div class="field" data-field="method">
          <label for="${prefix}-method">脚本跑法 <span class="optional">最多 30 字</span></label>
          <div class="input-wrap">${icon('route')}<input id="${prefix}-method" name="method" type="text" maxlength="30" list="${prefix}-method-options" autocomplete="off" placeholder="如：每日任务脚本" value="${esc(method)}" required></div>
          <p class="field-error" data-error-for="method"></p>
        </div>
        <div class="field" data-field="expense">
          <label for="${prefix}-expense">本笔开支 <span class="optional">选填</span></label>
          <div class="input-affix"><span>¥</span><input id="${prefix}-expense" name="expense" type="number" inputmode="decimal" min="0" max="${MAX_EXPENSE_YUAN}" step="0.01" placeholder="0.00" value="${esc(expense)}"></div>
          <p class="field-error" data-error-for="expense"></p>
        </div>
      </div>
      ${chips}
      ${methodDatalistHTML(prefix)}
      <div class="field" data-field="note" style="margin-top:14px">
        <label for="${prefix}-note">备注 <span class="optional">选填，最多 200 字</span></label>
        <textarea id="${prefix}-note" name="note" rows="2" maxlength="200" placeholder="记录今天的跑法细节、耗时或心得…">${esc(note)}</textarea>
        <p class="field-error" data-error-for="note"></p>
      </div>
      <div class="entry-preview" data-entry-preview><span>本笔钻石估值</span><strong>${money(0)}</strong></div>`;
  }

  function parseRecordForm(form) {
    const fd = new FormData(form);
    const errors = {};
    const today = localDateStr();
    const date = String(fd.get('date') || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) errors.date = '请选择日期';
    else {
      const dt = parseDateParts(date);
      if (`${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}` !== date) errors.date = '请输入真实存在的日期';
      else if (date > today) errors.date = '不能记录未来日期的收入';
      else if (dt.getUTCFullYear() < 2000) errors.date = '日期不能早于 2000 年';
    }
    const method = normalizeMethodName(fd.get('method'));
    if (!method) errors.method = '请填写脚本跑法名称';
    else if (charLength(method) > 30) errors.method = '跑法名称最多 30 个字';
    const diamondsRaw = String(fd.get('diamonds') || '').trim();
    const diamonds = Number(diamondsRaw);
    if (diamondsRaw === '' || !Number.isFinite(diamonds) || !Number.isInteger(diamonds) || diamonds < 0) errors.diamonds = '请输入 0 或更大的整数';
    else if (diamonds > MAX_DIAMONDS) errors.diamonds = '单笔新增钻石不能超过 10 亿';
    const expenseRaw = String(fd.get('expense') || '').trim();
    let expenseCents = 0;
    if (expenseRaw !== '') {
      const expense = Number(expenseRaw);
      if (!Number.isFinite(expense) || expense < 0) errors.expense = '开支需为不小于 0 的金额';
      else if (expense > MAX_EXPENSE_YUAN) errors.expense = '单笔开支金额过大';
      else if (Math.abs(expense * 100 - Math.round(expense * 100)) > 1e-6) errors.expense = '金额最多保留两位小数';
      else expenseCents = Math.round(expense * 100);
    }
    const note = String(fd.get('note') || '').replace(/\r\n?/g, '\n').trim();
    if (charLength(note) > 200) errors.note = '备注最多 200 个字';
    return { errors, value: { date, method, diamonds, expense_cents: expenseCents, note } };
  }

  function updateEntryPreview(form) {
    const box = form.querySelector('[data-entry-preview]');
    if (!box) return;
    const diamondsRaw = String(form.elements.diamonds?.value || '').trim();
    const expenseRaw = String(form.elements.expense?.value || '').trim();
    const diamonds = diamondsRaw === '' ? 0 : Number(diamondsRaw);
    const expense = expenseRaw === '' ? 0 : Number(expenseRaw);
    const safeDiamonds = Number.isFinite(diamonds) && diamonds > 0 ? diamonds : 0;
    const safeExpense = Number.isFinite(expense) && expense > 0 ? Math.round(expense * 100) : 0;
    const rate = Number(state.settings?.rate100_cents ?? 0);
    const valueCents = Math.round((safeDiamonds * rate) / 100);
    const netCents = valueCents - safeExpense;
    box.classList.toggle('negative', netCents < 0);
    box.innerHTML = `<span>本笔钻石估值${safeExpense > 0 ? ' · 扣除开支后' : ''}</span><strong>${money(netCents)}</strong>`;
  }

  // -------------------------------------------------------------------------
  // 今日记录页
  // -------------------------------------------------------------------------
  function todayEmptyHTML() {
    return `<div class="empty"><div class="empty-icon">${icon('sparkles')}</div><h3>今天还没有记账</h3><p>在左边记下今天第一笔钻石收入，填上你用的跑法。之后这里会列出今天每一笔记录。</p></div>`;
  }
  function todayRecordItemHTML(r) {
    const ci = colorIndex(r.method);
    return `
      <div class="record-item">
        <div class="method-avatar mc-${ci}" aria-hidden="true">${esc(initialOf(r.method))}</div>
        <div class="record-main">
          <p class="record-method" title="${esc(r.method)}">${esc(r.method)}</p>
          <p class="record-note" title="${esc(r.note || '')}">${r.note ? esc(r.note) : '无备注'}</p>
        </div>
        <div class="record-amount">
          <span class="record-diamonds">+${fmtNum(r.diamonds)} 钻</span>
          <span class="record-expense">${r.expense_cents ? `开支 ${money(r.expense_cents)}` : '无开支'}</span>
        </div>
        <div class="record-actions">
          <button type="button" class="icon-btn" data-action="edit-record" data-id="${r.id}" aria-label="编辑这条记录" title="编辑">${icon('edit')}</button>
          <button type="button" class="icon-btn danger" data-action="delete-record" data-id="${r.id}" aria-label="删除这条记录" title="删除">${icon('trash')}</button>
        </div>
      </div>`;
  }

  function todayPageHTML() {
    const today = localDateStr();
    const now = new Date();
    const hour = now.getHours();
    const greeting = hour < 5 ? '夜深了' : hour < 11 ? '早上好' : hour < 13 ? '中午好' : hour < 18 ? '下午好' : '晚上好';
    const s = computeStats();
    const todayRecords = state.records.filter((r) => r.date === today);
    const trend = getSevenDayTrend();
    const weekTotal = trend.reduce((sum, d) => sum + d.diamonds, 0);
    const maxDay = Math.max(0, ...trend.map((d) => d.diamonds));
    const sharePct = weekTotal > 0 ? Math.round((s.todayDiamonds / weekTotal) * 100) : 0;
    const methods = aggregateMethods();
    const byAvg = [...methods].sort(compareMethodAvg);
    const topMethods = byAvg.slice(0, 4);
    const topMethod = byAvg[0];
    const netTodaySign = s.todayNetCents < 0 ? '-' : '';
    const netTodayAbs = Math.abs(s.todayNetCents);
    const totalNetClass = s.totalNetCents < 0 ? 'negative' : s.totalNetCents > 0 ? 'positive' : '';

    const hero = `
      <section class="hero" aria-label="今日摘要">
        <div class="hero-left">
          <p class="hero-label">${icon('sparkles')} 今日新增钻石 · ${Number(today.slice(5, 7))}月${Number(today.slice(8, 10))}日 ${weekdayShort(today)}</p>
          <p class="hero-amount"><span class="num">${fmtNum(s.todayDiamonds)}</span><span class="unit">钻石</span></p>
          <p class="hero-value">今日估值 <strong>${money(s.todayValueCents)}</strong> · 开支 ${money(s.todayExpense)} · 净收益 <strong>${netTodaySign}${money(netTodayAbs)}</strong></p>
          <div class="hero-pills">
            <span class="hero-pill">${icon('route')} 今日 ${s.todayCount} 笔</span>
            <span class="hero-pill">${icon('diamond')} 累计 ${fmtNum(s.totalDiamonds)} 钻</span>
            <span class="hero-pill">${icon('flag')} ${todayRecords.length ? `今日跑法 ${todayRecords.length} 种记录` : '今天还没记录跑法'}</span>
          </div>
        </div>
        <div class="hero-ring" style="--pct:${sharePct}%" aria-label="今日占近7日${sharePct}%">
          <div class="ring-inner"><span class="ring-value">${sharePct}%</span><span class="ring-label">占近7日</span></div>
        </div>
      </section>`;

    const stats = `
      <section class="stats-grid" aria-label="累计数据">
        <div class="stat-card">
          <div class="stat-icon violet">${icon('diamond')}</div>
          <div class="stat-body"><p class="stat-label">累计钻石</p><p class="stat-value">${fmtNum(s.totalDiamonds)}<span class="unit">钻</span></p><p class="stat-foot">含历史基数 ${fmtNum(s.history)} 钻</p></div>
        </div>
        <div class="stat-card">
          <div class="stat-icon amber">${icon('wallet')}</div>
          <div class="stat-body"><p class="stat-label">钻石估值</p><p class="stat-value">${money(s.totalValueCents)}</p><p class="stat-foot">每 100 钻按 ${money(s.rate)} 计</p></div>
        </div>
        <div class="stat-card">
          <div class="stat-icon green">${icon('trend')}</div>
          <div class="stat-body"><p class="stat-label">累计净收益</p><p class="stat-value ${totalNetClass}">${money(s.totalNetCents)}</p><p class="stat-foot">已扣累计开支 ${money(s.expense)}</p></div>
        </div>
      </section>`;

    const form = `
      <section class="card" aria-labelledby="today-form-title">
        <div class="card-head"><div><h2 id="today-form-title">记一笔钻石收入</h2><p class="card-sub">记录日期、用的脚本跑法和新增钻石。开支与备注可留空。</p></div><span class="card-tag">${icon('plus')} 今日记账</span></div>
        <form id="today-form" class="today-form entry-form" data-prefix="tf" novalidate autocomplete="off">
          <div class="form-error hidden" data-form-error role="alert"></div>
          ${recordFieldsHTML('tf', { date: today })}
          <button class="btn primary block" type="submit">${icon('plus')} 保存这笔记录</button>
          <p class="form-tip">${icon('info')}<span>保存后可在右侧「今日跑法记录」或「钻石记录」里随时编辑、删除；历史跑法会自动成为下次填写的候选。</span></p>
        </form>
      </section>`;

    const todayCard = `
      <section class="card today-card" aria-labelledby="today-list-title">
        <div class="card-head"><div><h2 id="today-list-title">今日跑法记录</h2><p class="card-sub">今天用了哪些跑法，各自产出多少。</p></div><span class="today-card-head-total">${todayRecords.length} 笔 · ${fmtNum(s.todayDiamonds)} 钻</span></div>
        ${todayRecords.length ? `<div class="record-list">${todayRecords.map(todayRecordItemHTML).join('')}</div>` : todayEmptyHTML()}
      </section>`;

    const trendHTML = `
      <section class="card trend-card" aria-labelledby="trend-title">
        <div class="card-head"><div><h2 id="trend-title">近 7 天钻石趋势</h2><p class="card-sub">每日新增钻石合计 · 7 日共 ${fmtNum(weekTotal)} 钻</p></div><span class="card-tag neutral">${icon('chart')} 每日产出</span></div>
        <div class="trend-chart" role="img" aria-label="近7天每日新增钻石趋势图">
          ${trend.map((d) => {
            const h = maxDay > 0 && d.diamonds > 0 ? Math.round((d.diamonds / maxDay) * 118) + 6 : 4;
            return `<div class="trend-col ${d.isToday ? 'today' : ''}" title="${esc(d.date)}：${fmtNum(d.diamonds)} 钻"><div class="trend-bar-area"><span class="trend-val">${d.diamonds > 0 ? fmtNum(d.diamonds) : ''}</span><div class="trend-bar ${d.diamonds > 0 ? '' : 'zero'}" style="height:${h}px"></div></div><span class="trend-day">${d.label}</span><span class="trend-date">${d.short}</span></div>`;
          }).join('')}
        </div>
      </section>`;

    let topHTML;
    if (!topMethods.length) {
      topHTML = `<div class="empty"><div class="empty-icon">${icon('trophy')}</div><h3>还没有跑法数据</h3><p>记下第一笔时填上脚本跑法，这里就会告诉你哪种跑法平均产出更高。</p></div>`;
    } else {
      topHTML = `<div class="top-list">${topMethods.map((m, i) => `<div class="top-item"><span class="top-rank r${i + 1}">${i + 1}</span><div class="top-main"><p class="top-method" title="${esc(m.name)}">${esc(m.name)}</p><p class="top-meta">共 ${m.count} 次 · 累计 ${fmtNum(m.diamonds)} 钻</p></div><div class="top-avg"><strong>${fmtAvg(m.avg)}</strong><span>均钻/次</span></div></div>`).join('')}</div>`;
    }
    let insight = '';
    if (topMethod) {
      if (topMethod.count < 2) insight = `<strong>${esc(topMethod.name)}</strong> 目前只有 ${topMethod.count} 次记录，样本较少，建议多记几次再判断哪种跑法更稳。`;
      else insight = `按每次平均新增钻石来看，目前 <strong>${esc(topMethod.name)}</strong> 最高，为 ${fmtAvg(topMethod.avg)} 钻/次。想换角度比较，可以到「跑法分析」切换总钻或次数排行。`;
    }
    const topCard = `
      <section class="card" aria-labelledby="top-title">
        <div class="card-head"><div><h2 id="top-title">跑法效率榜</h2><p class="card-sub">同样跑一次，哪种跑法平均得钻更多？</p></div><button type="button" class="link-btn" data-action="navigate" data-view="methods">查看完整分析 ${icon('arrowRight')}</button></div>
        ${topHTML}
        ${insight ? `<p class="insight-text">${icon('info')} ${insight}</p>` : ''}
      </section>`;

    return `
      <div class="page">
        ${pageTopHTML(`${greeting}，${esc(state.user.nickname || state.user.username)}`, `今天是 ${fmtDateLong(today)}。把今天赚到的每一颗钻石记下来。`, `<button type="button" class="btn ghost" data-action="navigate" data-view="records">${icon('list')} 全部记录</button><button type="button" class="btn primary" data-action="open-record-modal" data-mode="add">${icon('plus')} 新增一笔</button>`)}
        ${hero}
        ${stats}
        <div class="dashboard-grid">${form}${todayCard}</div>
        <div class="lower-grid">${trendHTML}${topCard}</div>
      </div>`;
  }

  function clampRecordsPage() {
    // 页面渲染时根据筛选结果自动修正；这里只确保至少为 1。
    if (!Number.isFinite(state.filters.page) || state.filters.page < 1) state.filters.page = 1;
  }

  async function handleTodaySubmit(form) {
    resetFormErrors(form);
    const { errors, value } = parseRecordForm(form);
    if (Object.keys(errors).length) { showFieldErrors(form, errors); return; }
    await runForm(form, '正在保存…', async () => {
      const data = await api('/api/records', { method: 'POST', body: value });
      upsertRecord(data.record);
      toast(value.date === localDateStr() ? '已记入今日账本' : '记录已保存', 'success');
      renderApp();
    });
  }

  // -------------------------------------------------------------------------
  // 钻石记录页
  // -------------------------------------------------------------------------
  function getFilteredRecords() {
    const f = state.filters;
    const q = normalizeMethodName(f.q).toLowerCase();
    let list = state.records.filter((r) => {
      if (f.method && r.method !== f.method) return false;
      if (f.month && String(r.date).slice(0, 7) !== f.month) return false;
      if (q) {
        const hay = `${r.method || ''} ${r.note || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (f.sort === 'date_asc') list.sort((a, b) => String(a.date).localeCompare(String(b.date)) || Number(a.id) - Number(b.id));
    else if (f.sort === 'diamonds_desc') list.sort((a, b) => b.diamonds - a.diamonds || String(b.date).localeCompare(String(a.date)) || Number(b.id) - Number(a.id));
    else if (f.sort === 'expense_desc') list.sort((a, b) => b.expense_cents - a.expense_cents || String(b.date).localeCompare(String(a.date)) || Number(b.id) - Number(a.id));
    else list.sort((a, b) => String(b.date).localeCompare(String(a.date)) || Number(b.id) - Number(a.id));
    return list;
  }

  function recordRowHTML(r) {
    const ci = colorIndex(r.method);
    return `
      <div class="hist-row">
        <div class="hist-date"><strong>${fmtDateShort(r.date)}</strong><span>${weekdayShort(r.date)}${r.date === localDateStr() ? '<i class="hist-today">今天</i>' : ''}</span></div>
        <div class="hist-method"><span class="method-pill mc-${ci}" title="${esc(r.method)}"><span class="pill-dot"></span><span class="pill-text">${esc(r.method)}</span></span></div>
        <div class="hist-amounts"><span class="hist-diamonds">+${fmtNum(r.diamonds)} 钻</span><span class="hist-expense">${r.expense_cents > 0 ? `开支 ${money(r.expense_cents)}` : '无开支'}</span></div>
        <div class="hist-note ${r.note ? '' : 'is-empty'}" title="${esc(r.note || '')}">${r.note ? esc(r.note) : '无备注'}</div>
        <div class="hist-actions">
          <button type="button" class="icon-btn" data-action="edit-record" data-id="${r.id}" aria-label="编辑这条记录" title="编辑">${icon('edit')}</button>
          <button type="button" class="icon-btn danger" data-action="delete-record" data-id="${r.id}" aria-label="删除这条记录" title="删除">${icon('trash')}</button>
        </div>
      </div>`;
  }

  function recordsResultsHTML() {
    const filtered = getFilteredRecords();
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / RECORDS_PAGE_SIZE));
    if (state.filters.page > totalPages) state.filters.page = totalPages;
    const page = Math.min(Math.max(1, state.filters.page), totalPages);
    state.filters.page = page;
    const start = (page - 1) * RECORDS_PAGE_SIZE;
    const rows = filtered.slice(start, start + RECORDS_PAGE_SIZE);
    const sumDiamonds = filtered.reduce((sum, r) => sum + (Number(r.diamonds) || 0), 0);
    const sumExpense = filtered.reduce((sum, r) => sum + (Number(r.expense_cents) || 0), 0);
    const rate = Number(state.settings?.rate100_cents ?? 0);
    const sumValue = Math.round((sumDiamonds * rate) / 100);
    const filtersActive = !!(state.filters.q.trim() || state.filters.method || state.filters.month);
    const summary = `<div class="records-summary-line"><span class="summary-count">筛选结果 <strong>${total}</strong> 笔</span><span class="summary-meta"><span>合计新增 <strong>${fmtNum(sumDiamonds)}</strong> 钻</span><span>估值 ${money(sumValue)}</span><span>开支 ${money(sumExpense)}</span></span></div>`;
    if (!rows.length) {
      const allEmpty = state.records.length === 0;
      const empty = allEmpty
        ? `<div class="empty"><div class="empty-icon">${icon('diamond')}</div><h3>还没有任何钻石记录</h3><p>从第一笔开始吧。记下日期、跑法和新增钻石，之后随时可以回来查看或编辑。</p><button type="button" class="btn primary" data-action="open-record-modal" data-mode="add">${icon('plus')} 新增第一笔记录</button></div>`
        : `<div class="empty"><div class="empty-icon">${icon('search')}</div><h3>没有找到符合条件的记录</h3><p>试试换一个关键词，或者清空日期和跑法筛选。</p>${filtersActive ? `<button type="button" class="btn ghost" data-action="records-clear-filters">清除全部筛选</button>` : ''}</div>`;
      return summary + `<div class="card records-card">${empty}</div>`;
    }
    const pag = `<div class="pagination"><span class="pagination-info">第 ${page} / ${totalPages} 页 · 每页 ${RECORDS_PAGE_SIZE} 条</span><div class="pagination-btns"><button type="button" class="btn ghost sm" data-action="records-page" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''} aria-label="上一页">${icon('chevronLeft')} 上一页</button><button type="button" class="btn ghost sm" data-action="records-page" data-page="${page + 1}" ${page >= totalPages ? 'disabled' : ''} aria-label="下一页">下一页 ${icon('chevronRight')}</button></div></div>`;
    return `${summary}<div class="card records-card"><div class="records-head"><span>日期</span><span>脚本跑法</span><span class="ta-r">新增 / 开支</span><span>备注</span><span class="ta-r">操作</span></div>${rows.map(recordRowHTML).join('')}${pag}</div>`;
  }

  function recordsPageHTML() {
    const f = state.filters;
    const methods = aggregateMethods().map((m) => m.name).sort((a, b) => a.localeCompare(b, 'zh-CN'));
    if (f.method && !methods.includes(f.method)) f.method = '';
    const opts = [['date_desc', '日期：新到旧'], ['date_asc', '日期：旧到新'], ['diamonds_desc', '新增钻石：多到少'], ['expense_desc', '开支：高到低']];
    return `
      <div class="page">
        ${pageTopHTML('钻石记录', '查看、筛选、编辑或删除每一笔历史新增钻石记录。', `<button type="button" class="btn primary" data-action="open-record-modal" data-mode="add">${icon('plus')} 新增记录</button>`)}
        <div class="records-toolbar">
          <div class="filter-search">${icon('search')}<input type="search" id="records-search" placeholder="搜索跑法或备注…" value="${esc(f.q)}" aria-label="搜索跑法或备注" autocomplete="off"></div>
          <select class="filter-select" id="records-method-filter" aria-label="按跑法筛选">
            <option value="">全部跑法</option>
            ${methods.map((m) => `<option value="${esc(m)}" ${f.method === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}
          </select>
          <input class="filter-select" type="month" id="records-month-filter" value="${esc(f.month)}" aria-label="按月份筛选">
          <select class="filter-select" id="records-sort" aria-label="排序方式">
            ${opts.map(([v, label]) => `<option value="${v}" ${f.sort === v ? 'selected' : ''}>${label}</option>`).join('')}
          </select>
          <button type="button" class="btn ghost sm" data-action="records-clear-filters">${icon('x')} 清除筛选</button>
        </div>
        <div id="records-results">${recordsResultsHTML()}</div>
      </div>`;
  }

  function refreshRecordsResults() {
    const box = document.getElementById('records-results');
    if (box) box.innerHTML = recordsResultsHTML();
  }

  function clearRecordFilters() {
    state.filters.q = '';
    state.filters.method = '';
    state.filters.month = '';
    state.filters.sort = 'date_desc';
    state.filters.page = 1;
    const search = document.getElementById('records-search');
    const method = document.getElementById('records-method-filter');
    const month = document.getElementById('records-month-filter');
    const sort = document.getElementById('records-sort');
    if (search) search.value = '';
    if (method) method.value = '';
    if (month) month.value = '';
    if (sort) sort.value = 'date_desc';
    refreshRecordsResults();
  }

  // -------------------------------------------------------------------------
  // 跑法分析页
  // -------------------------------------------------------------------------
  function methodRankingSorted(methods, sortKey) {
    const arr = [...methods];
    if (sortKey === 'total') arr.sort(compareMethodTotal);
    else if (sortKey === 'count') arr.sort(compareMethodCount);
    else arr.sort(compareMethodAvg);
    return arr;
  }

  function methodsPageHTML() {
    const methods = aggregateMethods();
    const byAvg = [...methods].sort(compareMethodAvg);
    const byTotal = [...methods].sort(compareMethodTotal);
    const bestAvg = byAvg[0];
    const bestTotal = byTotal[0];
    const sumAll = methods.reduce((sum, m) => sum + m.diamonds, 0);
    const sortKey = ['avg', 'total', 'count'].includes(state.methodSort) ? state.methodSort : 'avg';
    const ranked = methodRankingSorted(methods, sortKey);
    const topBars = byTotal.slice(0, 5);
    const maxTotal = topBars[0]?.diamonds || 0;

    const highlight = bestAvg ? `
      <section class="highlight-grid" aria-label="跑法亮点">
        <div class="highlight-card hc-purple">
          <div class="highlight-icon">${icon('crown')}</div>
          <div class="highlight-body">
            <p class="highlight-label">均钻最高 · 每次平均产出</p>
            <p class="highlight-method">${esc(bestAvg.name)}</p>
            <p class="highlight-meta">每次约 <strong>${fmtAvg(bestAvg.avg)} 钻</strong> · 共 ${bestAvg.count} 次 · 累计 ${fmtNum(bestAvg.diamonds)} 钻${bestAvg.count < 2 ? ' · 样本较少，仅供参考' : ''}</p>
          </div>
        </div>
        <div class="highlight-card hc-teal">
          <div class="highlight-icon">${icon('trophy')}</div>
          <div class="highlight-body">
            <p class="highlight-label">总钻最多 · 累计新增产出</p>
            <p class="highlight-method">${esc(bestTotal.name)}</p>
            <p class="highlight-meta">累计 <strong>${fmtNum(bestTotal.diamonds)} 钻</strong> · 共 ${bestTotal.count} 次 · 每次约 ${fmtAvg(bestTotal.avg)} 钻</p>
          </div>
        </div>
      </section>` : '';

    const bars = topBars.length ? `
      <section class="card rank-bars-card" aria-labelledby="rb-title">
        <div class="card-head"><div><h2 id="rb-title">钻石贡献排行</h2><p class="card-sub">按累计新增钻石排序，看看谁贡献最多。</p></div><span class="card-tag neutral">TOP ${topBars.length}</span></div>
        <div class="rank-bars">${topBars.map((m) => `<div class="rb-row"><span class="rb-name" title="${esc(m.name)}">${esc(m.name)}</span><div class="rb-track"><div class="rb-fill" style="width:${maxTotal > 0 ? Math.max(2, Math.round((m.diamonds / maxTotal) * 100)) : 0}%"></div></div><span class="rb-val">${fmtNum(m.diamonds)} 钻</span></div>`).join('')}</div>
      </section>` : '';

    const tabs = `<div class="seg-tabs" role="tablist" aria-label="跑法排序方式">
      <button type="button" role="tab" aria-selected="${sortKey === 'avg'}" class="seg-btn ${sortKey === 'avg' ? 'active' : ''}" data-action="method-sort" data-sort="avg">均钻优先</button>
      <button type="button" role="tab" aria-selected="${sortKey === 'total'}" class="seg-btn ${sortKey === 'total' ? 'active' : ''}" data-action="method-sort" data-sort="total">总钻优先</button>
      <button type="button" role="tab" aria-selected="${sortKey === 'count'}" class="seg-btn ${sortKey === 'count' ? 'active' : ''}" data-action="method-sort" data-sort="count">次数优先</button>
    </div>`;

    let rankBody;
    if (!ranked.length) {
      rankBody = `<div class="empty"><div class="empty-icon">${icon('chart')}</div><h3>还没有可分析的跑法</h3><p>每当你记录一笔钻石收入并填上脚本跑法，这里就会统计它的次数、总钻与每次平均产出。</p><button type="button" class="btn primary" data-action="open-record-modal" data-mode="add">${icon('plus')} 记录第一笔</button></div>`;
    } else {
      rankBody = ranked.map((m, i) => {
        const ci = colorIndex(m.name);
        const share = sumAll > 0 ? Math.round((m.diamonds / sumAll) * 100) : 0;
        const medalClass = i === 0 ? 'r1' : i === 1 ? 'r2' : i === 2 ? 'r3' : '';
        return `
          <div class="method-row">
            <div class="rank-num ${medalClass}">${i + 1}</div>
            <div class="method-info">
              <div class="m-name"><span class="m-dot mc-${ci}" style="background:currentColor"></span><strong title="${esc(m.name)}">${esc(m.name)}</strong></div>
              <p class="m-meta">累计开支 ${money(m.expense_cents)} · 占总钻 ${share}% · 最近 ${fmtDateShort(m.lastDate)}</p>
            </div>
            <div class="method-metrics">
              <div class="m-metric"><span>累计新增</span><strong>${fmtNum(m.diamonds)} 钻</strong></div>
              <div class="m-metric"><span>记录次数</span><strong>${m.count} 次</strong></div>
              <div class="m-metric primary"><span>${sortKey === 'avg' ? '均钻 / 次 ★' : '均钻 / 次'}</span><strong>${fmtAvg(m.avg)} 钻</strong></div>
            </div>
            <button type="button" class="btn ghost sm rename-btn" data-action="rename-method" data-method="${esc(m.name)}" aria-label="重命名跑法 ${esc(m.name)}" title="重命名跑法">${icon('edit')}<span>重命名</span></button>
          </div>`;
      }).join('');
    }

    return `
      <div class="page">
        ${pageTopHTML('跑法分析', '看看哪种脚本跑法得钻石更多。均钻/次 = 该跑法累计新增钻石 ÷ 记录笔数。', `<button type="button" class="btn ghost" data-action="navigate" data-view="records">${icon('list')} 记录明细</button><button type="button" class="btn primary" data-action="open-record-modal" data-mode="add">${icon('plus')} 记一笔</button>`)}
        ${highlight}
        ${bars}
        <section class="card rank-card" aria-labelledby="rank-title">
          <div class="rank-card-head"><h2 id="rank-title">跑法排行 <span class="muted" style="font-size:12px;font-weight:600">共 ${methods.length} 种跑法 · ${fmtNum(sumAll)} 钻</span></h2>${tabs}</div>
          ${rankBody}
          <p class="rank-footnote">${icon('info')} 同样的样本下，「均钻优先」更适合比较单个跑法的平均产出；次数很少的跑法可能只是偶然，建议积累几次记录后再下结论。重命名会同步更新使用该名字的全部历史记录。</p>
        </section>
      </div>`;
  }

  // -------------------------------------------------------------------------
  // 我的账本
  // -------------------------------------------------------------------------
  function badgeHTML(text, cls, dot = false) {
    return `<span class="badge ${cls}">${dot ? '<span class="badge-dot"></span>' : ''}${esc(text)}</span>`;
  }

  function mePageHTML() {
    const u = state.user;
    const s = computeStats();
    const history = Number(state.settings?.history_diamonds ?? 0);
    const rateYuan = (Number(state.settings?.rate100_cents ?? 0) / 100).toString();
    return `
      <div class="page">
        ${pageTopHTML('我的账本', '管理你的昵称、历史钻石基数、估值和登录密码。')}
        <div class="me-layout">
          <section class="card profile-card">
            <div class="avatar xl">${esc(initialOf(u.nickname || u.username))}</div>
            <h2 class="profile-name">${esc(u.nickname || u.username)}</h2>
            <p class="profile-username">@${esc(u.username)}</p>
            <div class="profile-badges">${badgeHTML(u.role === 'admin' ? '管理员' : '普通用户', u.role === 'admin' ? 'badge-role-admin' : 'badge-role-user')}${badgeHTML('账号正常', 'badge-active', true)}</div>
            <div class="profile-meta">
              <div class="profile-meta-row"><span>加入时间</span><strong>${fmtDateTime(u.created_at)}</strong></div>
              <div class="profile-meta-row"><span>最近登录</span><strong>${fmtDateTime(u.last_login_at)}</strong></div>
              <div class="profile-meta-row"><span>账本记录</span><strong>${state.records.length} 笔</strong></div>
              <div class="profile-meta-row"><span>累计钻石</span><strong>${fmtNum(s.totalDiamonds)} 钻</strong></div>
            </div>
            <div class="profile-actions">
              ${u.role === 'admin' ? `<button type="button" class="btn soft block" data-action="navigate" data-view="admin">${icon('shield')} 进入管理后台</button>` : ''}
              <button type="button" class="btn ghost block" data-action="logout">${icon('logout')} 退出登录</button>
            </div>
          </section>
          <div class="settings-stack">
            <section class="card" aria-labelledby="settings-title">
              <div class="card-head"><div><h2 id="settings-title">资料与记账设置</h2><p class="card-sub">昵称、已有钻石基数和每百钻估值。修改后统计会自动重算。</p></div><span class="card-tag">${icon('edit')} 可编辑</span></div>
              <form id="profile-settings-form" novalidate autocomplete="off">
                <div class="form-error hidden" data-form-error role="alert"></div>
                <div class="field" data-field="nickname">
                  <label for="me-nickname">昵称</label>
                  <div class="input-wrap">${icon('user')}<input id="me-nickname" name="nickname" type="text" maxlength="30" value="${esc(u.nickname || u.username)}" placeholder="账本里怎么称呼你" required></div>
                  <p class="field-error" data-error-for="nickname"></p>
                </div>
                <div class="form-row">
                  <div class="field" data-field="history_diamonds">
                    <label for="me-history">历史累计钻石 <span class="optional">基数</span></label>
                    <div class="input-wrap">${icon('diamond')}<input id="me-history" name="history_diamonds" type="number" inputmode="numeric" min="0" max="${MAX_HISTORY}" step="1" value="${history}" placeholder="0"></div>
                    <p class="field-error" data-error-for="history_diamonds"></p>
                  </div>
                  <div class="field" data-field="rate100_yuan">
                    <label for="me-rate">每 100 钻估值（元）</label>
                    <div class="input-wrap">${icon('wallet')}<input id="me-rate" name="rate100_yuan" type="number" inputmode="decimal" min="0" max="${MAX_RATE_YUAN}" step="0.01" value="${esc(rateYuan)}" placeholder="10" required></div>
                    <p class="field-error" data-error-for="rate100_yuan"></p>
                  </div>
                </div>
                <p class="form-hint" style="margin-bottom:13px">历史基数只计入「累计钻石」，不计入今日新增和跑法排行。估值 = 总钻石 ÷ 100 × 每百钻估值。</p>
                <button type="submit" class="btn primary block">${icon('check')} 保存资料与设置</button>
              </form>
            </section>
            <section class="card" aria-labelledby="password-title">
              <div class="card-head"><div><h2 id="password-title">修改登录密码</h2><p class="card-sub">修改后其他设备上的登录会立即失效。</p></div><span class="card-tag neutral">${icon('lock')} 账号安全</span></div>
              <form id="change-password-form" class="auth-form" novalidate autocomplete="off">
                <div class="form-error hidden" data-form-error role="alert"></div>
                ${passwordFieldsHTML('cp', {})}
                <button type="submit" class="btn ghost block">${icon('lock')} 更新登录密码</button>
              </form>
            </section>
          </div>
        </div>
      </div>`;
  }

  async function handleProfileSettingsSubmit(form) {
    resetFormErrors(form);
    const fd = new FormData(form);
    const nickname = normalizeMethodName(fd.get('nickname'));
    const historyRaw = String(fd.get('history_diamonds') ?? '').trim();
    const rateRaw = String(fd.get('rate100_yuan') ?? '').trim();
    const errors = {};
    const np = nicknameProblem(nickname); if (np) errors.nickname = np;
    const history = historyRaw === '' ? 0 : Number(historyRaw);
    if (historyRaw === '' || !Number.isFinite(history) || !Number.isInteger(history) || history < 0) errors.history_diamonds = '历史累计钻石需为 0 或正整数';
    else if (history > MAX_HISTORY) errors.history_diamonds = '历史累计钻石数值过大';
    const rate = Number(rateRaw);
    let rateCents = 0;
    if (rateRaw === '' || !Number.isFinite(rate) || rate < 0) errors.rate100_yuan = '请输入不小于 0 的估值金额';
    else if (rate > MAX_RATE_YUAN) errors.rate100_yuan = '每百钻估值金额过大';
    else if (Math.abs(rate * 100 - Math.round(rate * 100)) > 1e-6) errors.rate100_yuan = '金额最多保留两位小数';
    else rateCents = Math.round(rate * 100);
    if (Object.keys(errors).length) { showFieldErrors(form, errors); return; }
    await runForm(form, '正在保存…', async () => {
      try {
        const data = await api('/api/me', { method: 'PATCH', body: { nickname, history_diamonds: history, rate100_cents: rateCents } });
        state.user = data.user;
        state.settings = data.settings;
        renderApp();
        toast('资料与设置已保存', 'success');
      } catch (err) {
        if (err.fields) {
          const local = {};
          for (const [k, v] of Object.entries(err.fields)) local[k === 'rate100_cents' ? 'rate100_yuan' : k] = v;
          err.fields = local;
        }
        throw err;
      }
    });
  }

  // -------------------------------------------------------------------------
  // 弹窗
  // -------------------------------------------------------------------------
  function closeModal() {
    state.modal = null;
    modalRoot.innerHTML = '';
    document.body.classList.remove('modal-open');
  }
  function renderModal() {
    const m = state.modal;
    if (!m) {
      modalRoot.innerHTML = '';
      document.body.classList.remove('modal-open');
      return;
    }
    document.body.classList.add('modal-open');
    let html = '';
    if (m.type === 'record') html = recordModalHTML(m);
    else if (m.type === 'confirm') html = confirmModalHTML(m);
    else if (m.type === 'rename') html = renameModalHTML(m);
    else if (m.type === 'temp-password') html = tempPasswordModalHTML(m);
    else if (m.type === 'admin-detail') html = adminDetailModalHTML(m);
    modalRoot.innerHTML = html;
    requestAnimationFrame(() => {
      const root = document.getElementById('modal-root');
      const current = state.modal;
      if (!root || !current) return;
      const target = root.querySelector('[data-autofocus]') || root.querySelector('input:not([type="hidden"]), select, textarea, button');
      if (target) { try { target.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    });
  }

  function modalHeadHTML(title, eyebrow) {
    return `<div class="modal-head"><div><p class="eyebrow">${esc(eyebrow)}</p><h2 id="modal-title">${esc(title)}</h2></div><button type="button" class="icon-btn" data-action="modal-close" aria-label="关闭弹窗">${icon('x')}</button></div>`;
  }

  function recordModalHTML(m) {
    const editing = m.mode === 'edit';
    const r = m.record || {};
    const values = editing ? { date: r.date, method: r.method, diamonds: r.diamonds, expense: (Number(r.expense_cents) / 100).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1'), note: r.note } : { date: m.defaultDate || localDateStr() };
    return `
      <div class="modal-card wide" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        ${modalHeadHTML(editing ? '编辑钻石记录' : '新增钻石记录', editing ? 'EDIT RECORD' : 'NEW RECORD')}
        <div class="modal-body">
          <p class="modal-lead">${editing ? '修改日期、脚本跑法、钻石或开支。保存后，今日统计、历史列表和跑法排行会同步更新。' : '可以把今天或过去某一天的收入补记进来。跑法名称会作为历史跑法保存，下次填一笔时可直接从候选中选择。'}</p>
          <form id="record-modal-form" class="entry-form" data-prefix="rm" novalidate autocomplete="off">
            <div class="form-error hidden" data-form-error role="alert"></div>
            ${recordFieldsHTML('rm', values)}
          </form>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn ghost" data-action="modal-close">取消</button>
          <button type="submit" form="record-modal-form" class="btn primary">${icon('check')} ${editing ? '保存修改' : '保存记录'}</button>
        </div>
      </div>`;
  }

  function openRecordModal(mode = 'add', id = null, defaultDate = null) {
    if (mode === 'edit') {
      const record = state.records.find((r) => Number(r.id) === Number(id));
      if (!record) { toast('记录不存在，可能已被删除', 'error'); return; }
      state.modal = { type: 'record', mode: 'edit', id: record.id, record };
    } else {
      state.modal = { type: 'record', mode: 'add', id: null, defaultDate };
    }
    renderModal();
  }

  async function handleRecordModalSubmit(form) {
    const m = state.modal;
    if (!m || m.type !== 'record') return;
    resetFormErrors(form);
    const { errors, value } = parseRecordForm(form);
    if (Object.keys(errors).length) { showFieldErrors(form, errors); return; }
    await runForm(form, '正在保存…', async () => {
      try {
        const editing = m.mode === 'edit';
        const data = editing
          ? await api(`/api/records/${m.id}`, { method: 'PATCH', body: value })
          : await api('/api/records', { method: 'POST', body: value });
        upsertRecord(data.record);
        closeModal();
        if (['today', 'records', 'methods'].includes(state.view)) renderApp();
        toast(editing ? '记录已更新' : '记录已添加', 'success');
      } catch (err) {
        if (err.code === 'RECORD_NOT_FOUND') {
          state.records = state.records.filter((r) => Number(r.id) !== Number(m.id));
          closeModal();
          if (['today', 'records', 'methods'].includes(state.view)) renderApp();
          toast('这条记录已不存在，列表已刷新', 'error');
          return;
        }
        throw err;
      }
    });
  }

  function openConfirm({ title, message, confirmLabel = '确认', tone = 'primary', onConfirm }) {
    state.modal = { type: 'confirm', title, message, confirmLabel, tone, onConfirm, busy: false };
    renderModal();
  }
  function confirmModalHTML(m) {
    return `
      <div class="modal-card" role="alertdialog" aria-modal="true" aria-labelledby="modal-title">
        <div class="modal-head"><div><p class="eyebrow">${m.tone === 'danger' ? 'PLEASE CONFIRM' : 'CONFIRM'}</p><h2 id="modal-title">${esc(m.title)}</h2></div><button type="button" class="icon-btn" data-action="modal-close" aria-label="关闭弹窗">${icon('x')}</button></div>
        <div class="modal-body"><p class="modal-lead">${esc(m.message)}</p></div>
        <div class="modal-foot"><button type="button" class="btn ghost" data-action="modal-close" data-autofocus>取消</button><button type="button" class="btn ${m.tone === 'danger' ? 'danger' : 'primary'}" data-action="confirm-ok">${esc(m.confirmLabel)}</button></div>
      </div>`;
  }
  async function handleConfirmOk(btn) {
    const m = state.modal;
    if (!m || m.type !== 'confirm' || m.busy) return;
    m.busy = true;
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>处理中…'; }
    try {
      await m.onConfirm();
      if (state.modal === m) closeModal();
    } catch (err) {
      m.busy = false;
      if (state.modal !== m) return;
      if (err.status === 401) return;
      closeModal();
      toast(err.message || '操作失败，请稍后再试', 'error');
    }
  }

  function requestDeleteRecord(id) {
    const r = state.records.find((x) => Number(x.id) === Number(id));
    if (!r) { toast('记录不存在，可能已被删除', 'error'); return; }
    openConfirm({
      title: '删除这条钻石记录？',
      message: `「${r.method}」在 ${fmtDateLong(r.date)} 的新增 ${fmtNum(r.diamonds)} 钻${r.expense_cents ? `、开支 ${money(r.expense_cents)}` : ''}及其备注将被永久移除，统计也会随之更新。此操作无法撤销。`,
      confirmLabel: '确认删除',
      tone: 'danger',
      onConfirm: async () => {
        await api(`/api/records/${r.id}`, { method: 'DELETE' });
        state.records = state.records.filter((x) => Number(x.id) !== Number(r.id));
        if (state.view === 'records' && state.filters.page > 1 && (state.filters.page - 1) * RECORDS_PAGE_SIZE >= getFilteredRecords().length) state.filters.page = Math.max(1, state.filters.page - 1);
        if (['today', 'records', 'methods'].includes(state.view)) renderApp();
        toast('记录已删除', 'success');
      },
    });
  }

  function renameModalHTML(m) {
    const old = m.method || '';
    return `
      <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        ${modalHeadHTML('重命名跑法', 'RENAME METHOD')}
        <div class="modal-body">
          <p class="modal-lead">把「${esc(old)}」改成新的名字后，所有使用这个旧名字的历史记录都会同步更新。若新名字已经存在，两次记录会合并到同一个跑法统计中。</p>
          <form id="rename-form" novalidate autocomplete="off">
            <div class="form-error hidden" data-form-error role="alert"></div>
            <div class="field" data-field="new_name">
              <label for="rename-new">新的跑法名称 <span class="optional">最多 30 字</span></label>
              <div class="input-wrap">${icon('route')}<input id="rename-new" name="new_name" type="text" maxlength="30" value="${esc(old)}" placeholder="输入新的脚本跑法名称" required></div>
              <p class="field-error" data-error-for="new_name"></p>
            </div>
          </form>
        </div>
        <div class="modal-foot"><button type="button" class="btn ghost" data-action="modal-close">取消</button><button type="submit" form="rename-form" class="btn primary">${icon('check')} 保存新名字</button></div>
      </div>`;
  }
  function openRenameModal(oldName) {
    state.modal = { type: 'rename', method: oldName };
    renderModal();
  }
  async function handleRenameSubmit(form) {
    const m = state.modal;
    if (!m || m.type !== 'rename') return;
    resetFormErrors(form);
    const newName = normalizeMethodName(new FormData(form).get('new_name'));
    const problem = newName ? (charLength(newName) > 30 ? '跑法名称最多 30 个字' : null) : '请填写脚本跑法名称';
    if (problem) { showFieldErrors(form, { new_name: problem }); return; }
    if (newName === m.method) { showFieldErrors(form, { new_name: '新名称与原来的名称相同' }); return; }
    await runForm(form, '正在重命名…', async () => {
      const data = await api('/api/methods/rename', { method: 'POST', body: { old_name: m.method, new_name: newName } });
      state.records = state.records.map((r) => (r.method === m.method ? { ...r, method: newName } : r));
      closeModal();
      if (state.view === 'methods') renderApp(); else if (state.view === 'today' || state.view === 'records') renderPage();
      toast(data.merged ? `已重命名，并与已有的「${newName}」合并统计` : `已重命名为「${newName}」`, 'success');
    });
  }

  // -------------------------------------------------------------------------
  // 管理员后台
  // -------------------------------------------------------------------------
  function adminStatsCardsHTML() {
    const o = state.admin.overview;
    if (!o) {
      return [
        ['用户总数', 'users'], ['活跃账号', 'shield'], ['全站钻石记录', 'diamond'], ['全站记账开支', 'wallet'],
      ].map(([label, ic]) => `<div class="admin-stat"><div class="admin-stat-top"><span class="admin-stat-label">${label}</span><span class="admin-stat-icon">${icon(ic)}</span></div><p class="admin-stat-value">—</p><p class="admin-stat-foot">正在加载…</p></div>`).join('');
    }
    return `
      <div class="admin-stat"><div class="admin-stat-top"><span class="admin-stat-label">用户总数</span><span class="admin-stat-icon">${icon('users')}</span></div><p class="admin-stat-value">${fmtNum(o.total_users)}</p><p class="admin-stat-foot">近 7 天新增 ${fmtNum(o.new_users_7d)} 人</p></div>
      <div class="admin-stat"><div class="admin-stat-top"><span class="admin-stat-label">活跃账号</span><span class="admin-stat-icon green">${icon('shield')}</span></div><p class="admin-stat-value">${fmtNum(o.active_users)}</p><p class="admin-stat-foot">已禁用 ${fmtNum(o.disabled_users)} 人</p></div>
      <div class="admin-stat"><div class="admin-stat-top"><span class="admin-stat-label">全站钻石记录</span><span class="admin-stat-icon blue">${icon('diamond')}</span></div><p class="admin-stat-value">${fmtNum(o.total_records)}</p><p class="admin-stat-foot">累计新增 ${fmtNum(o.total_diamonds)} 钻</p></div>
      <div class="admin-stat"><div class="admin-stat-top"><span class="admin-stat-label">全站记账开支</span><span class="admin-stat-icon amber">${icon('wallet')}</span></div><p class="admin-stat-value">${money(o.total_expense_cents)}</p><p class="admin-stat-foot">管理员 ${fmtNum(o.admin_users)} 位</p></div>`;
  }

  function adminUsersAreaHTML() {
    const a = state.admin;
    if (a.error) return `<div class="admin-error"><p>${esc(a.error)}</p><button type="button" class="btn ghost sm" data-action="admin-refresh">${icon('refresh')} 重新加载</button></div>`;
    if (!a.loaded && a.loading) return `<div class="admin-loading"><span class="spinner spinner-primary"></span>正在加载用户列表…</div>`;
    if (!a.users.length) {
      const filtered = !!(a.q.trim() || a.status || a.role);
      return `<div class="empty"><div class="empty-icon">${icon('users')}</div><h3>${filtered ? '没有找到符合条件的用户' : '还没有用户'}</h3><p>${filtered ? '试试换一个搜索词，或把状态、角色筛选改为「全部」。' : '新用户注册后会出现在这里。'}</p></div>`;
    }
    return `<div class="admin-user-list">${a.users.map((u) => {
      const isSelf = Number(u.id) === Number(state.user.id);
      const locked = !!(u.locked_until && Number(u.locked_until) > Date.now());
      return `
        <article class="admin-user">
          <div class="au-primary"><span class="avatar md ${u.status === 'disabled' ? 'is-disabled' : ''}">${esc(initialOf(u.nickname || u.username))}</span><div class="au-names"><strong>${esc(u.nickname || u.username)}</strong><span class="au-uname">@${esc(u.username)}</span><span class="au-meta">#${u.id} · 注册 ${fmtDateTime(u.created_at)}</span></div></div>
          <div class="au-badges">${badgeHTML(u.role === 'admin' ? '管理员' : '普通用户', u.role === 'admin' ? 'badge-role-admin' : 'badge-role-user')}${badgeHTML(u.status === 'active' ? '正常' : '已禁用', u.status === 'active' ? 'badge-active' : 'badge-disabled')}${u.must_change_password ? badgeHTML('需改密', 'badge-must') : ''}${locked ? badgeHTML('登录已锁定', 'badge-locked') : ''}${isSelf ? badgeHTML('当前账号', 'badge-role-user') : ''}</div>
          <div class="au-data"><strong>${fmtNum(u.total_diamonds)} 钻 · ${fmtNum(u.record_count)} 笔记录</strong><span>开支 ${money(u.total_expense_cents)} · 历史基数 ${fmtNum(u.history_diamonds)}</span></div>
          <div class="au-actions"><button type="button" class="btn ghost sm" data-action="admin-detail" data-id="${u.id}">${icon('eye')} 详情</button><button type="button" class="btn soft sm" data-action="admin-reset" data-id="${u.id}" ${isSelf ? 'disabled title="请到「我的」页面修改自己的密码"' : ''}>${icon('key')} 重置密码</button></div>
        </article>`;
    }).join('')}</div>`;
  }
  function adminPaginationHTML() {
    const a = state.admin;
    if (!a.loaded || !a.total) return '';
    return `<div class="pagination"><span class="pagination-info">第 ${a.page} / ${a.total_pages} 页 · 共 ${fmtNum(a.total)} 位用户 · 每页 ${a.page_size} 位</span><div class="pagination-btns"><button type="button" class="btn ghost sm" data-action="admin-page" data-page="${a.page - 1}" ${a.page <= 1 ? 'disabled' : ''}>${icon('chevronLeft')} 上一页</button><button type="button" class="btn ghost sm" data-action="admin-page" data-page="${a.page + 1}" ${a.page >= a.total_pages ? 'disabled' : ''}>下一页 ${icon('chevronRight')}</button></div></div>`;
  }
  function adminAuditHTML() {
    const a = state.admin;
    if (!a.overview && a.loading) return `<div class="admin-loading"><span class="spinner spinner-primary"></span>正在加载操作记录…</div>`;
    if (a.error) return `<div class="admin-loading">暂无操作记录</div>`;
    if (!a.audit.length) return `<div class="admin-loading">还没有管理员操作记录</div>`;
    const labels = { 'user.disable': '禁用了账号', 'user.enable': '启用了账号', 'user.promote': '设为管理员', 'user.demote': '取消了管理员身份', 'user.reset_password': '重置了登录密码', 'user.unlock': '解除了登录锁定', 'user.delete': '删除了账号' };
    return `<div class="audit-list">${a.audit.map((x) => `<div class="audit-item"><span class="audit-dot"></span><div class="audit-body"><p class="audit-text"><strong>${esc(x.actor_username || '管理员')}</strong> ${labels[x.action] || esc(x.action)} <strong>${esc(x.target_username || '—')}</strong>${x.detail ? `（${esc(x.detail)}）` : ''}</p><span class="audit-time">${fmtDateTime(x.created_at)}</span></div></div>`).join('')}</div>`;
  }
  function adminContentHTML() {
    const a = state.admin;
    if (a.error) return `<div class="card admin-error"><p>${esc(a.error)}</p><button type="button" class="btn primary" data-action="admin-refresh">${icon('refresh')} 重新加载</button></div>`;
    return `
      <div class="admin-stats" id="admin-stats">${adminStatsCardsHTML()}</div>
      <section class="card admin-users-card" aria-labelledby="admin-users-title">
        <div class="card-head"><div><h2 id="admin-users-title">用户管理</h2><p class="card-sub">查看用户账本概况，调整状态和角色，重置密码或解除登录锁定。</p></div><span class="card-tag" id="admin-result-tag">${a.loaded ? `共 ${fmtNum(a.total)} 位` : '加载中…'}</span></div>
        <div class="admin-toolbar">
          <div class="filter-search">${icon('search')}<input type="search" id="admin-search" placeholder="搜索用户名或昵称…" value="${esc(a.q)}" aria-label="搜索用户名或昵称" autocomplete="off"></div>
          <select class="filter-select" id="admin-status" aria-label="按账号状态筛选"><option value="">全部状态</option><option value="active" ${a.status === 'active' ? 'selected' : ''}>正常</option><option value="disabled" ${a.status === 'disabled' ? 'selected' : ''}>已禁用</option></select>
          <select class="filter-select" id="admin-role" aria-label="按角色筛选"><option value="">全部角色</option><option value="user" ${a.role === 'user' ? 'selected' : ''}>普通用户</option><option value="admin" ${a.role === 'admin' ? 'selected' : ''}>管理员</option></select>
          <button type="button" class="btn ghost sm" data-action="admin-refresh">${icon('refresh')} 刷新</button>
        </div>
        <div id="admin-users">${adminUsersAreaHTML()}</div>
        <div id="admin-pagination">${adminPaginationHTML()}</div>
      </section>
      <section class="card audit-card" aria-labelledby="audit-title">
        <div class="card-head"><div><h2 id="audit-title">最近管理操作</h2><p class="card-sub">展示最近 20 条管理员操作，方便追溯。</p></div><span class="card-tag neutral">${icon('clock')} 审计记录</span></div>
        <div id="admin-audit">${adminAuditHTML()}</div>
      </section>`;
  }
  function adminQueryParams() {
    const a = state.admin;
    const params = new URLSearchParams();
    if (a.q.trim()) params.set('q', a.q.trim());
    if (a.status) params.set('status', a.status);
    if (a.role) params.set('role', a.role);
    params.set('page', String(a.page || 1));
    return params.toString();
  }
  function applyAdminUsers(data) {
    const a = state.admin;
    a.users = Array.isArray(data.users) ? data.users : [];
    a.total = Number(data.total) || 0;
    a.page = Number(data.page) || 1;
    a.page_size = Number(data.page_size) || 10;
    a.total_pages = Number(data.total_pages) || 1;
  }
  function refreshAdminSummaryAndAudit() {
    const stats = document.getElementById('admin-stats');
    if (stats) stats.innerHTML = adminStatsCardsHTML();
    const audit = document.getElementById('admin-audit');
    if (audit) audit.innerHTML = adminAuditHTML();
  }
  function refreshAdminUsersOnly() {
    const a = state.admin;
    const users = document.getElementById('admin-users');
    if (users) users.innerHTML = adminUsersAreaHTML();
    const pag = document.getElementById('admin-pagination');
    if (pag) pag.innerHTML = adminPaginationHTML();
    const tag = document.getElementById('admin-result-tag');
    if (tag) tag.textContent = a.loaded ? `共 ${fmtNum(a.total)} 位` : '加载中…';
  }
  function updateAdminDOM() {
    const box = document.getElementById('admin-content');
    if (box) box.innerHTML = adminContentHTML();
  }

  function adminPageHTML() {
    return `
      <div class="page">
        ${pageTopHTML('后台管理', '管理员视图：查看全站用户和记账概况，管理系统账号与访问权限。', `<button type="button" class="btn ghost" data-action="admin-refresh">${icon('refresh')} 刷新数据</button>`)}
        <div id="admin-content">${adminContentHTML()}</div>
      </div>`;
  }

  async function loadAdmin() {
    const a = state.admin;
    if (!a) return;
    const req = ++a.fullReq;
    a.loading = true;
    a.error = null;
    const usersReqAtStart = a.usersReq + 1;
    a.usersReq = usersReqAtStart;
    try {
      const [ov, users] = await Promise.all([
        api('/api/admin/overview'),
        api(`/api/admin/users?${adminQueryParams()}`),
      ]);
      if (state.view !== 'admin' || state.admin !== a || req !== a.fullReq) return;
      a.overview = ov.overview;
      a.audit = Array.isArray(ov.audit) ? ov.audit : [];
      if (a.usersReq === usersReqAtStart) {
        applyAdminUsers(users);
        a.loaded = true;
        a.loading = false;
        updateAdminDOM();
      } else {
        // 用户在加载过程中改了筛选条件，新的用户列表请求会负责更新列表区域。
        a.loaded = true;
        a.loading = false;
        refreshAdminSummaryAndAudit();
      }
    } catch (err) {
      if (state.view !== 'admin' || state.admin !== a || req !== a.fullReq) return;
      a.loading = false;
      if (err.status === 401) return;
      a.error = err.message || '加载后台数据失败';
      updateAdminDOM();
    }
  }

  async function fetchAdminUsersOnly() {
    const a = state.admin;
    if (state.view !== 'admin' || !a) return;
    const req = ++a.usersReq;
    const usersEl = document.getElementById('admin-users');
    if (usersEl) usersEl.innerHTML = '<div class="admin-loading"><span class="spinner spinner-primary"></span>正在查询用户…</div>';
    try {
      const data = await api(`/api/admin/users?${adminQueryParams()}`);
      if (state.view !== 'admin' || state.admin !== a || req !== a.usersReq) return;
      applyAdminUsers(data);
      a.loaded = true;
      a.loading = false;
      refreshAdminUsersOnly();
    } catch (err) {
      if (state.view !== 'admin' || state.admin !== a || req !== a.usersReq) return;
      if (err.status === 401) return;
      if (usersEl) usersEl.innerHTML = `<div class="admin-error"><p>${esc(err.message || '查询用户失败，请重试')}</p><button type="button" class="btn ghost sm" data-action="admin-refresh">${icon('refresh')} 重新加载</button></div>`;
      const pag = document.getElementById('admin-pagination'); if (pag) pag.innerHTML = '';
    }
  }

  function handleAdminSearchInput(value) {
    const a = state.admin;
    if (!a) return;
    a.q = value;
    if (a.timer) clearTimeout(a.timer);
    a.timer = setTimeout(() => {
      a.timer = null;
      if (state.view !== 'admin' || state.admin !== a) return;
      a.page = 1;
      void fetchAdminUsersOnly();
    }, 300);
  }

  function findAdminUser(id) {
    const a = state.admin;
    return a.users.find((u) => Number(u.id) === Number(id)) || (a.detail?.user && Number(a.detail.user.id) === Number(id) ? a.detail.user : null);
  }

  async function openAdminDetail(id) {
    state.modal = { type: 'admin-detail', loading: true, id, data: null };
    renderModal();
    try {
      const data = await api(`/api/admin/users/${id}`);
      if (state.modal && state.modal.type === 'admin-detail' && Number(state.modal.id) === Number(id)) {
        state.admin.detail = data;
        state.modal.loading = false;
        state.modal.data = data;
        renderModal();
      }
    } catch (err) {
      if (err.status === 401) return;
      if (state.modal && state.modal.type === 'admin-detail' && Number(state.modal.id) === Number(id)) {
        closeModal();
        toast(err.message || '加载用户详情失败', 'error');
      }
    }
  }

  function adminDetailModalHTML(m) {
    if (m.loading || !m.data) {
      return `<div class="modal-card wide" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div class="modal-head"><div><p class="eyebrow">USER DETAIL</p><h2 id="modal-title">用户详情</h2></div><button type="button" class="icon-btn" data-action="modal-close" aria-label="关闭弹窗">${icon('x')}</button></div><div class="admin-loading"><span class="spinner spinner-primary"></span>正在加载用户信息…</div><div class="modal-foot"><button type="button" class="btn ghost" data-action="modal-close">关闭</button></div></div>`;
    }
    const u = m.data.user;
    const st = m.data.stats;
    const recent = m.data.recent_records || [];
    const isSelf = Number(u.id) === Number(state.user.id);
    const locked = !!(u.locked_until && Number(u.locked_until) > Date.now());
    const roleAction = u.role === 'admin' ? 'demote' : 'promote';
    return `
      <div class="modal-card wide" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div class="modal-head"><div><p class="eyebrow">USER #${u.id}</p><h2 id="modal-title">用户详情</h2></div><button type="button" class="icon-btn" data-action="modal-close" aria-label="关闭弹窗">${icon('x')}</button></div>
        <div class="modal-body">
          <div class="detail-top"><span class="avatar lg">${esc(initialOf(u.nickname || u.username))}</span><div><h3 class="detail-name">${esc(u.nickname || u.username)}</h3><p class="detail-username">@${esc(u.username)} · ID #${u.id}</p><div class="profile-badges" style="justify-content:flex-start;margin-top:8px">${badgeHTML(u.role === 'admin' ? '管理员' : '普通用户', u.role === 'admin' ? 'badge-role-admin' : 'badge-role-user')}${badgeHTML(u.status === 'active' ? '正常' : '已禁用', u.status === 'active' ? 'badge-active' : 'badge-disabled')}${u.must_change_password ? badgeHTML('需修改临时密码', 'badge-must') : ''}${locked ? badgeHTML('登录已锁定', 'badge-locked') : ''}</div></div></div>
          <div class="detail-grid">
            <div class="detail-stat"><span>累计新增钻石</span><strong>${fmtNum(st.total_diamonds)} 钻</strong></div>
            <div class="detail-stat"><span>记录笔数</span><strong>${fmtNum(st.record_count)} 笔</strong></div>
            <div class="detail-stat"><span>记账开支</span><strong>${money(st.total_expense_cents)}</strong></div>
          </div>
          <div class="detail-info-list">
            <div><span>历史累计钻石</span><strong>${fmtNum(u.history_diamonds)} 钻</strong></div>
            <div><span>密码状态</span><strong>${u.must_change_password ? '需修改临时密码' : '正常'}</strong></div>
            <div><span>注册时间</span><strong>${fmtDateTime(u.created_at)}</strong></div>
            <div><span>最近登录</span><strong>${fmtDateTime(u.last_login_at)}</strong></div>
            <div><span>首个记录日</span><strong>${st.first_record_date ? fmtDateShort(st.first_record_date) : '—'}</strong></div>
            <div><span>最近记录日</span><strong>${st.last_record_date ? fmtDateShort(st.last_record_date) : '—'}</strong></div>
          </div>
          <p class="modal-section-title">最近 5 笔记录</p>
          ${recent.length ? `<div class="detail-recent">${recent.map((r) => `<div class="detail-recent-item"><span class="dr-name">${fmtDateShort(r.date)} · ${esc(r.method)}${r.note ? ` · ${esc(r.note)}` : ''}</span><span class="dr-right">+${fmtNum(r.diamonds)} 钻</span></div>`).join('')}</div>` : `<p class="modal-lead">这位用户还没有钻石记录。</p>`}
          ${isSelf ? `<div class="info-banner soft">${icon('info')}<span>这是你当前登录的账号。为避免把自己锁在外面，不能在这里禁用、降级或删除自己；如需修改密码，请到「我的」页面操作。</span></div>` : `<div class="info-banner soft">${icon('shield')}<span>以下管理操作会影响这位用户的登录与数据，请确认对象后再继续。</span></div>`}
        </div>
        <div class="modal-foot">
          ${isSelf ? '' : `
            <button type="button" class="btn ghost" data-action="admin-toggle-role" data-id="${u.id}" data-role="${roleAction}">${icon(u.role === 'admin' ? 'user' : 'shield')} ${u.role === 'admin' ? '取消管理员' : '设为管理员'}</button>
            ${locked || u.failed_attempts > 0 ? `<button type="button" class="btn ghost" data-action="admin-unlock" data-id="${u.id}">${icon('key')} 解除登录锁定</button>` : ''}
            <button type="button" class="btn ${u.status === 'active' ? 'danger-soft' : 'soft'}" data-action="admin-toggle-status" data-id="${u.id}">${icon('shield')} ${u.status === 'active' ? '禁用账号' : '启用账号'}</button>
            <button type="button" class="btn soft" data-action="admin-reset" data-id="${u.id}">${icon('key')} 重置密码</button>
            <button type="button" class="btn danger-soft" data-action="admin-delete" data-id="${u.id}">${icon('trash')} 删除用户</button>
          `}
          <button type="button" class="btn ghost" data-action="modal-close" ${isSelf ? 'data-autofocus' : ''}>关闭</button>
        </div>
      </div>`;
  }

  function requestAdminReset(id) {
    const u = findAdminUser(id) || state.admin.users.find((x) => Number(x.id) === Number(id));
    if (!u) { toast('没有找到该用户，请刷新后重试', 'error'); return; }
    if (Number(u.id) === Number(state.user.id)) { toast('请到「我的」页面修改自己的密码', 'info'); return; }
    openConfirm({
      title: '重置该用户的登录密码？',
      message: `将为 ${u.nickname || u.username}（@${u.username}）生成一个随机临时密码。原密码立即失效，已有登录会全部退出；对方下次登录后必须先修改临时密码。`,
      confirmLabel: '生成临时密码',
      tone: 'danger',
      onConfirm: async () => {
        const data = await api(`/api/admin/users/${u.id}/reset-password`, { method: 'POST' });
        state.modal = { type: 'temp-password', username: data.user.username, password: data.temporary_password };
        renderModal();
        toast('临时密码已生成', 'success');
        if (state.view === 'admin') await loadAdmin();
      },
    });
  }
  function tempPasswordModalHTML(m) {
    return `
      <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        ${modalHeadHTML('临时密码已生成', 'TEMPORARY PASSWORD')}
        <div class="modal-body">
          <p class="modal-lead">请把下面的临时密码发给 <strong>@${esc(m.username)}</strong>。此密码只显示这一次，关闭弹窗后无法再查看；对方登录后会被要求立即设置新密码。</p>
          <div class="temp-box"><p class="temp-label">TEMP PASSWORD</p><p class="temp-password" data-temp-password>${esc(m.password)}</p><p class="copy-tip">请通过安全的私聊方式发送，不要发到公开群聊。</p></div>
          <div class="info-banner">${icon('alert')}<span>重置后该用户的旧密码和所有已登录设备都会失效。如果对方没有收到临时密码，可以再次重置。</span></div>
        </div>
        <div class="modal-foot"><button type="button" class="btn ghost" data-action="modal-close">我已保存，关闭</button><button type="button" class="btn primary" data-action="copy-temp-password" data-autofocus>${icon('copy')} 复制临时密码</button></div>
      </div>`;
  }
  function requestAdminToggleStatus(id) {
    const u = findAdminUser(id);
    if (!u) return;
    const disabling = u.status === 'active';
    openConfirm({
      title: disabling ? '禁用该账号？' : '启用该账号？',
      message: disabling ? `禁用后，${u.nickname || u.username}（@${u.username}）将立即被登出且无法再登录；其历史钻石记录会保留。` : `启用后，${u.nickname || u.username}（@${u.username}）可以重新登录并继续使用账本。`,
      confirmLabel: disabling ? '确认禁用' : '确认启用',
      tone: disabling ? 'danger' : 'primary',
      onConfirm: async () => {
        await api(`/api/admin/users/${u.id}`, { method: 'PATCH', body: { status: disabling ? 'disabled' : 'active' } });
        toast(disabling ? '账号已禁用' : '账号已启用', 'success');
        if (state.view === 'admin') await loadAdmin();
      },
    });
  }
  function requestAdminToggleRole(id) {
    const u = findAdminUser(id);
    if (!u) return;
    const promoting = u.role !== 'admin';
    openConfirm({
      title: promoting ? '设为管理员？' : '取消管理员身份？',
      message: promoting ? `设为管理员后，${u.nickname || u.username}（@${u.username}）可以查看全站用户概况、禁用账号、重置用户密码等。请确认对方是可信任的管理员。` : `取消后，${u.nickname || u.username}（@${u.username}）将失去后台管理权限，但个人账本不受影响。`,
      confirmLabel: promoting ? '确认设为管理员' : '确认取消管理员',
      tone: promoting ? 'danger' : 'primary',
      onConfirm: async () => {
        await api(`/api/admin/users/${u.id}`, { method: 'PATCH', body: { role: promoting ? 'admin' : 'user' } });
        toast(promoting ? '已设为管理员' : '已取消管理员身份', 'success');
        if (state.view === 'admin') await loadAdmin();
      },
    });
  }
  function requestAdminUnlock(id) {
    const u = findAdminUser(id);
    if (!u) return;
    openConfirm({
      title: '解除该用户的登录锁定？',
      message: `将清除 ${u.nickname || u.username}（@${u.username}）的失败登录次数与临时锁定，对方可以立即重新尝试登录。`,
      confirmLabel: '解除锁定',
      tone: 'primary',
      onConfirm: async () => {
        await api(`/api/admin/users/${u.id}/unlock`, { method: 'POST' });
        toast('登录锁定已解除', 'success');
        if (state.view === 'admin') await loadAdmin();
      },
    });
  }
  function requestAdminDelete(id) {
    const u = findAdminUser(id);
    if (!u) return;
    openConfirm({
      title: '永久删除这个用户？',
      message: `将永久删除 ${u.nickname || u.username}（@${u.username}）的账号、${fmtNum(u.record_count)} 笔钻石记录、全部设置与登录会话。数据无法恢复，此操作不可撤销。`,
      confirmLabel: '确认永久删除',
      tone: 'danger',
      onConfirm: async () => {
        await api(`/api/admin/users/${u.id}`, { method: 'DELETE' });
        toast('用户已删除', 'success');
        if (state.view === 'admin') await loadAdmin();
      },
    });
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
    } catch (e) { /* fallback below */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) { return false; }
  }

  // -------------------------------------------------------------------------
  // 事件分发
  // -------------------------------------------------------------------------
  async function handleAction(action, el, event) {
    switch (action) {
      case 'navigate': { event.preventDefault(); navigate(el.dataset.view); break; }
      case 'auth-switch': renderAuth(el.dataset.tab); break;
      case 'logout': await doLogout(); break;
      case 'retry-boot': renderBootRetry(); break;
      case 'modal-close': closeModal(); break;
      case 'confirm-ok': await handleConfirmOk(el); break;
      case 'open-record-modal': {
        const mode = el.dataset.mode === 'edit' ? 'edit' : 'add';
        openRecordModal(mode, el.dataset.id || null, el.dataset.date || null);
        break;
      }
      case 'edit-record': openRecordModal('edit', el.dataset.id); break;
      case 'delete-record': requestDeleteRecord(el.dataset.id); break;
      case 'pick-method': {
        const input = document.getElementById(el.dataset.target || '');
        if (input && el.dataset.method) { input.value = el.dataset.method; input.focus(); input.dispatchEvent(new Event('input', { bubbles: true })); }
        break;
      }
      case 'focus-today': navigate('today'); setTimeout(() => document.getElementById('tf-method')?.focus(), 50); break;
      case 'records-page': {
        const page = Number(el.dataset.page) || 1;
        state.filters.page = page;
        refreshRecordsResults();
        break;
      }
      case 'records-clear-filters': clearRecordFilters(); break;
      case 'method-sort': state.methodSort = el.dataset.sort || 'avg'; renderPage(); break;
      case 'rename-method': openRenameModal(el.dataset.method || ''); break;
      case 'admin-refresh': {
        const a = state.admin;
        if (a.timer) { clearTimeout(a.timer); a.timer = null; }
        a.error = null; a.loaded = false; a.loading = false; a.users = []; a.overview = null; a.audit = [];
        renderPage();
        break;
      }
      case 'admin-page': state.admin.page = Math.max(1, Number(el.dataset.page) || 1); await fetchAdminUsersOnly(); break;
      case 'admin-detail': await openAdminDetail(Number(el.dataset.id)); break;
      case 'admin-reset': requestAdminReset(Number(el.dataset.id)); break;
      case 'admin-toggle-status': requestAdminToggleStatus(Number(el.dataset.id)); break;
      case 'admin-toggle-role': requestAdminToggleRole(Number(el.dataset.id)); break;
      case 'admin-unlock': requestAdminUnlock(Number(el.dataset.id)); break;
      case 'admin-delete': requestAdminDelete(Number(el.dataset.id)); break;
      case 'copy-temp-password': {
        const m = state.modal;
        if (m && m.type === 'temp-password') {
          const ok = await copyText(m.password);
          toast(ok ? '临时密码已复制到剪贴板' : '复制失败，请手动选择密码复制', ok ? 'success' : 'error');
        }
        break;
      }
      default: break;
    }
  }

  function renderBootRetry() {
    appEl.innerHTML = `<div class="boot-screen"><div class="boot-mark">${icon('diamond')}</div><span class="spinner spinner-primary"></span><p>正在重新加载…</p></div>`;
    void boot();
  }

  document.addEventListener('click', async (event) => {
    const el = event.target.closest('[data-action]');
    if (!el) {
      if (event.target.classList && event.target.classList.contains('modal-backdrop') && state.modal && !state.modal.busy) closeModal();
      return;
    }
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    const action = el.dataset.action;
    if (action === 'navigate' || action === 'modal-close' || action === 'records-page' || action === 'confirm-ok' || action === 'open-record-modal') event.preventDefault();
    try { await handleAction(action, el, event); }
    catch (err) {
      if (err && err.status !== 401) toast(err.message || '操作失败，请稍后再试', 'error');
    }
  });

  document.addEventListener('submit', async (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    event.preventDefault();
    switch (form.id) {
      case 'login-form': await handleLoginSubmit(form); break;
      case 'register-form': await handleRegisterSubmit(form); break;
      case 'forced-password-form': await handlePasswordChange(form, true); break;
      case 'change-password-form': await handlePasswordChange(form, false); break;
      case 'today-form': await handleTodaySubmit(form); break;
      case 'record-modal-form': await handleRecordModalSubmit(form); break;
      case 'rename-form': await handleRenameSubmit(form); break;
      case 'profile-settings-form': await handleProfileSettingsSubmit(form); break;
      default: break;
    }
  });

  document.addEventListener('input', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.closest('.entry-form')) {
      const form = target.closest('form');
      if (form) updateEntryPreview(form);
      return;
    }
    if (target.id === 'records-search') {
      state.filters.q = target.value;
      state.filters.page = 1;
      if (state.recordsSearchTimer) clearTimeout(state.recordsSearchTimer);
      state.recordsSearchTimer = setTimeout(() => { state.recordsSearchTimer = null; if (state.view === 'records') refreshRecordsResults(); }, 180);
      return;
    }
    if (target.id === 'admin-search') handleAdminSearchInput(target.value);
  });

  document.addEventListener('change', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.id === 'records-method-filter') { state.filters.method = target.value; state.filters.page = 1; refreshRecordsResults(); }
    else if (target.id === 'records-month-filter') { state.filters.month = target.value; state.filters.page = 1; refreshRecordsResults(); }
    else if (target.id === 'records-sort') { state.filters.sort = target.value; state.filters.page = 1; refreshRecordsResults(); }
    else if (target.id === 'admin-status') {
      const a = state.admin; if (a.timer) { clearTimeout(a.timer); a.timer = null; }
      a.status = target.value; a.page = 1; void fetchAdminUsersOnly();
    } else if (target.id === 'admin-role') {
      const a = state.admin; if (a.timer) { clearTimeout(a.timer); a.timer = null; }
      a.role = target.value; a.page = 1; void fetchAdminUsersOnly();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && state.modal && !state.modal.busy) closeModal();
  });

  // -------------------------------------------------------------------------
  // 启动
  // -------------------------------------------------------------------------
  async function boot() {
    document.body.dataset.mode = 'boot';
    document.title = '钻石账本';
    appEl.innerHTML = `<div class="boot-screen"><div class="boot-mark">${icon('diamond')}</div><span class="spinner spinner-primary"></span><p>正在打开你的钻石账本…</p></div>`;
    try {
      const data = await api('/api/me', { noAuthEvent: true });
      state.user = data.user;
      state.settings = data.settings;
      if (data.user.must_change_password) { renderForcedPassword(); return; }
      await loadRecordsAndShow();
    } catch (err) {
      if (err.status === 401 || err.code === 'ACCOUNT_DISABLED' || err.code === 'ACCOUNT_LOCKED') {
        renderAuth('login');
        if (err.status !== 401) toast(err.message || '暂时无法登录该账号', 'error');
      } else {
        renderBootError(err.message || '加载失败，请检查网络后重试');
      }
    }
  }

  void boot();
})();
