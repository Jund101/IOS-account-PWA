/* 随手账 · app.js — 界面、路由、存储、记账面板、账单导入 */
(function () {
  'use strict';

  var C = window.LedgerCore;
  var STORE_KEY = 'sz.v1';
  var VERSION = '1.0.0';
  var PALETTE = ['#3B82F6', '#F59E0B', '#10B981', '#EF4444', '#8B5CF6', '#EC4899', '#14B8A6', '#F97316', '#6366F1', '#84CC16', '#0EA5E9', '#A855F7'];

  var ICONS = {
    book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H19v18H6.5A2.5 2.5 0 0 1 4 18.5z"/><path d="M8 7.5h7M8 11h5"/></svg>',
    chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V11M9.5 20V4M15 20v-6M20.5 20v-9"/></svg>',
    piggy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/><path d="M21 7v6h-6"/></svg>',
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 21v-6"/><path d="M4 9V3"/><path d="M12 21v-9"/><path d="M12 6V3"/><path d="M20 21v-4"/><path d="M20 11V3"/><path d="M1 15h6"/><path d="M9 6h6"/><path d="M17 13h6"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>'
  };

  /* ------------------------------ 基础工具 ------------------------------ */
  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function money(c, o) { return C.fmtMoney(c, o); }
  function signedMoney(c, o) { return (c < 0 ? '-' : '+') + C.fmtMoney(Math.abs(c), o); }
  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function nowTime() { var d = new Date(); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function tint(hex, a) {
    var h = String(hex || '#8E8E93').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + (a || 0.14) + ')';
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }

  var toastTimer = null;
  function toast(msg) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 1900);
  }

  /* ------------------------------ 状态与存储 ------------------------------ */
  var ui = {
    route: '/home',
    summaryPeriod: 'month',
    summaryAnchor: C.todayKey(),
    filter: { type: '', q: '', untagged: false },
    ocrResult: null,
    importItems: null,
    draft: null,
    lastRenderPath: ''
  };

  var state = null;
  var saveTimer = null;

  function freshState() {
    return {
      v: 1,
      categories: clone(C.DEFAULT_CATEGORIES),
      tags: clone(C.DEFAULT_TAGS),
      records: [],
      savings: [],
      imports: {},
      settings: {
        weekStart: 1,
        lastBackup: '',
        bannerDismissed: false,
        learned: {},
        lastCat: { expense: 'c_daily', income: 'c_salary' }
      }
    };
  }

  function migrate(s) {
    if (!s || typeof s !== 'object') return freshState();
    s.categories = Array.isArray(s.categories) && s.categories.length ? s.categories : clone(C.DEFAULT_CATEGORIES);
    s.tags = Array.isArray(s.tags) ? s.tags : clone(C.DEFAULT_TAGS);
    s.records = Array.isArray(s.records) ? s.records : [];
    s.savings = Array.isArray(s.savings) ? s.savings : [];
    s.imports = s.imports && typeof s.imports === 'object' ? s.imports : {};
    s.settings = Object.assign({
      weekStart: 1, lastBackup: '', bannerDismissed: false, learned: {}, lastCat: { expense: 'c_daily', income: 'c_salary' }
    }, s.settings || {});
    s.v = 1;
    return s;
  }

  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) state = migrate(JSON.parse(raw));
    } catch (e) { console.warn('读取本地数据失败', e); }
    if (!state) state = freshState();
  }

  function persist() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 50);
  }

  function flush() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch (e) {
      console.error(e);
      toast('存储空间不足，建议先导出备份');
    }
  }

  function catById(id) {
    for (var i = 0; i < state.categories.length; i++) if (state.categories[i].id === id) return state.categories[i];
    return null;
  }
  function tagById(id) {
    for (var i = 0; i < state.tags.length; i++) if (state.tags[i].id === id) return state.tags[i];
    return null;
  }
  function catName(id) { var c = catById(id); return c ? c.name : '未分类'; }
  function catColor(id) { var c = catById(id); return c ? c.color : '#8E8E93'; }
  function catsOf(kind) { return state.categories.filter(function (c) { return c.kind === kind; }); }
  function findRecord(id) {
    for (var i = 0; i < state.records.length; i++) if (state.records[i].id === id) return state.records[i];
    return null;
  }
  function findSaving(id) {
    for (var i = 0; i < state.savings.length; i++) if (state.savings[i].id === id) return state.savings[i];
    return null;
  }

  /* ------------------------------ 路由 ------------------------------ */
  var TABS = [
    { path: '/home', label: '记账', icon: 'book' },
    { path: '/summary', label: '汇总', icon: 'chart' },
    { path: '/savings', label: '储蓄', icon: 'piggy' },
    { path: '/settings', label: '设置', icon: 'gear' }
  ];

  function parseHash() {
    var h = String(location.hash || '').replace(/^#/, '');
    if (!h) h = '/home';
    var qi = h.indexOf('?');
    var path = qi === -1 ? h : h.slice(0, qi);
    var params = {};
    if (qi !== -1) {
      h.slice(qi + 1).split('&').forEach(function (kv) {
        if (!kv) return;
        var i = kv.indexOf('=');
        var k = i === -1 ? kv : kv.slice(0, i);
        var v = i === -1 ? '' : kv.slice(i + 1);
        try { params[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' ')); }
        catch (e) { params[k] = v; }
      });
    }
    return { path: path, params: params };
  }

  function go(path) { location.hash = '#' + path; }

  function tabBtn(t, path) {
    var on = path.indexOf(t.path) === 0;
    return '<button type="button" class="' + (on ? 'on' : '') + '" data-act="goto" data-route="' + t.path + '"' +
      (on ? ' aria-current="page"' : '') + ' aria-label="' + t.label + '">' + ICONS[t.icon] + '<span>' + t.label + '</span></button>';
  }

  function renderTabbar() {
    var el = $('#tabbar');
    var path = ui.route;
    el.innerHTML =
      TABS.slice(0, 2).map(function (t) { return tabBtn(t, path); }).join('') +
      '<button type="button" class="tab-add" data-act="quick-add" aria-label="记一笔"><span class="tab-add-inner"></span></button>' +
      TABS.slice(2).map(function (t) { return tabBtn(t, path); }).join('');
  }

  function render() {
    var route = ui.route;
    var path = route.split('?')[0];
    var html = '';
    if (path === '/home') html = viewHome();
    else if (path === '/summary') html = viewSummary();
    else if (path === '/savings') html = viewSavings();
    else if (path === '/settings') html = viewSettings();
    else if (path === '/import') html = viewImport();
    else if (path === '/ocr') html = viewOcr();
    else html = viewHome();

    var view = $('#view');
    view.innerHTML = html;
    renderTabbar();

    if (ui.lastRenderPath !== path) {
      window.scrollTo(0, 0);
      ui.lastRenderPath = path;
    }
    if (path === '/import') renderImportPreview();
    if (path === '/ocr') renderOcrResult();
    if (path === '/summary') updateLedgerCount();
  }

  function onHashChange() {
    var parsed = parseHash();
    if (ui.draft) closeSheet(); // 切换页面时收起未完成的面板
    if (parsed.path === '/add') {
      handleQuickLink(parsed.params);
      try { history.replaceState(null, '', '#/home'); } catch (e) { location.hash = '#/home'; }
      ui.route = '/home';
      render();
      return;
    }
    ui.route = parsed.path;
    if (parsed.path === '/summary') {
      // 从别处进入汇总时，周期跟随今天
    }
    render();
  }

  /* 快捷指令 / 外部链接记账： #/add?amount=38&merchant=美团&cat=吃喝玩乐&auto=1 */
  function handleQuickLink(p) {
    var kind = p.type === 'income' ? 'income' : 'expense';
    var catId = '';
    if (p.cat) {
      var byId = catById(p.cat);
      if (byId) catId = byId.id;
      else {
        var byName = state.categories.filter(function (c) { return c.name === p.cat; })[0];
        if (byName) catId = byName.id;
      }
    }
    var amountStr = p.amount ? String(p.amount).replace(/[^\d.]/g, '') : '';
    var cents = C.toCents(amountStr);
    var tags = [];
    if (p.tag) {
      var tg = state.tags.filter(function (t) { return t.name === p.tag || t.id === p.tag; })[0];
      if (tg) tags.push(tg.id);
    }
    if (p.auto === '1' && cents > 0) {
      var finalCat = catId || state.settings.lastCat[kind] || (catsOf(kind)[0] || {}).id;
      saveNewRecord({
        kind: kind, amount: cents, cat: finalCat, tags: tags,
        date: p.date || C.todayKey(), note: p.note || '', merchant: p.merchant || '', source: 'shortcut'
      });
      toast('已记录 ' + money(cents) + ' · ' + catName(finalCat));
      return;
    }
    openSheet({
      kind: kind, amountStr: amountStr, cat: catId, tags: tags,
      date: p.date || C.todayKey(), note: p.note || '', merchant: p.merchant || '',
      source: 'shortcut'
    });
  }

  /* ------------------------------ 图表 ------------------------------ */
  function svgBars(items, opt) {
    opt = opt || {};
    var W = 320, H = opt.height || 118, padT = 16, padB = 18, padL = 2, padR = 2;
    var n = Math.max(1, items.length);
    var gap = opt.gap || 6;
    var plotW = W - padL - padR;
    var bw = Math.max(4, (plotW - gap * (n - 1)) / n);
    var max = 0, min = 0;
    items.forEach(function (it) { if (it.value > max) max = it.value; if (it.value < min) min = it.value; });
    if (max === 0 && min === 0) max = 100;
    var span = max - min || 1;
    var plotH = H - padT - padB;
    var scale = plotH / span;
    var zeroY = padT + max * scale;
    var every = Math.max(1, Math.ceil(n / 7)); // 12 个月时隔一个标一次，避免重叠
    var out = ['<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(opt.label || '柱状图') + '">'];
    if (min < 0) {
      out.push('<line x1="0" y1="' + zeroY.toFixed(1) + '" x2="' + W + '" y2="' + zeroY.toFixed(1) + '" style="stroke:var(--text-3);stroke-width:.5"/>');
    }
    items.forEach(function (it, i) {
      var x = padL + i * (bw + gap);
      var h = Math.abs(it.value) * scale;
      if (h < 2) h = it.value === 0 ? 0 : 2;
      var y = it.value >= 0 ? zeroY - h : zeroY;
      var color = it.value < 0 ? 'var(--red)' : (opt.color || 'var(--blue)');
      var on = opt.highlight === undefined || opt.highlight === i;
      out.push('<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="' + Math.min(3, bw / 2).toFixed(1) + '" style="fill:' + color + ';opacity:' + (on ? 1 : 0.34) + '"/>');
      if ((n - 1 - i) % every === 0) {
        out.push('<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 5) + '" text-anchor="middle">' + esc(it.label) + '</text>');
      }
    });
    out.push('</svg>');
    return out.join('');
  }

  function svgArea(values, opt) {
    opt = opt || {};
    var W = 320, H = opt.height || 104, padT = 8, padB = 14;
    var n = values.length;
    if (!n) return '';
    var max = Math.max.apply(null, values), min = Math.min.apply(null, values);
    if (max === min) { max += 100; min -= 100; }
    if (min > 0) min = 0;
    var span = max - min || 1;
    var x = function (i) { return n === 1 ? W / 2 : 8 + i * (W - 16) / (n - 1); };
    var y = function (v) { return padT + (max - v) / span * (H - padT - padB); };
    var pts = values.map(function (v, i) { return x(i).toFixed(1) + ',' + y(v).toFixed(1); }).join(' L');
    var d = 'M' + pts;
    var gid = 'ga' + Math.random().toString(36).slice(2, 7);
    var area = d + ' L' + x(n - 1).toFixed(1) + ',' + (H - padB) + ' L' + x(0).toFixed(1) + ',' + (H - padB) + ' Z';
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(opt.label || '走势图') + '">' +
      '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" style="stop-color:var(--green);stop-opacity:.3"/>' +
      '<stop offset="1" style="stop-color:var(--green);stop-opacity:0"/></linearGradient></defs>' +
      '<path d="' + area + '" fill="url(#' + gid + ')"/>' +
      '<path d="' + d + '" fill="none" style="stroke:var(--green);stroke-width:2;stroke-linecap:round;stroke-linejoin:round"/>' +
      '</svg>';
  }

  /* ------------------------------ 通用片段 ------------------------------ */
  function recordRow(r) {
    var cat = catById(r.cat);
    var color = cat ? cat.color : '#8E8E93';
    var name = cat ? cat.name : '未分类';
    var title = r.merchant || r.note || name;
    var subs = [];
    if (r.time) subs.push(r.time);
    if (title !== name) subs.push(name);
    else if (r.note && r.note !== name) subs.push(r.note);
    var tagHtml = (r.tags || []).map(function (id) {
      var t = tagById(id);
      return t ? '<span class="tag" style="color:' + esc(t.color) + '">' + esc(t.name) + '</span>' : '';
    }).join('');
    return '<button type="button" class="row" data-act="open-record" data-id="' + esc(r.id) + '">' +
      '<span class="row-ic" style="background:' + tint(color) + ';color:' + esc(color) + '">' + esc(name.slice(0, 1)) + '</span>' +
      '<span class="row-main"><span class="row-title nowrap">' + esc(title) + '</span>' +
      '<span class="row-sub">' + subs.map(esc).join(' · ') + (tagHtml ? ' ' + tagHtml : '') + '</span></span>' +
      '<span class="row-amt' + (r.type === 'income' ? ' in' : '') + '">' + (r.type === 'income' ? '+' : '') + C.fmtCents(Math.abs(r.amount || 0)) + '</span>' +
      '</button>';
  }

  function savingsRow(s) {
    var out = s.direction === 'out';
    var title = s.account || (out ? '取出' : '存入');
    var subs = [C.humanDay(s.date)];
    if (s.note) subs.push(s.note);
    return '<button type="button" class="row" data-act="open-saving" data-id="' + esc(s.id) + '">' +
      '<span class="row-ic" style="background:' + (out ? 'rgba(255,59,48,.14)' : 'rgba(52,199,89,.16)') + ';color:' + (out ? 'var(--red)' : 'var(--green)') + '">' + (out ? '出' : '入') + '</span>' +
      '<span class="row-main"><span class="row-title nowrap">' + esc(title) + '</span>' +
      '<span class="row-sub">' + subs.map(esc).join(' · ') + '</span></span>' +
      '<span class="row-amt' + (out ? '' : ' in') + '">' + (out ? '-' : '+') + C.fmtCents(Math.abs(s.amount || 0)) + '</span>' +
      '</button>';
  }

  function dayGroupsHtml(records, nowKey) {
    var groups = C.groupByDay(records, nowKey);
    if (!groups.length) {
      return '<div class="empty"><div class="big">🗒️</div><p>这一段时间还没有记录。<br>点右下角「+」记上第一笔。</p></div>';
    }
    return groups.map(function (g) {
      var right = [];
      if (g.expense) right.push('支出 ' + money(g.expense, { trim: true }));
      if (g.income) right.push('收入 ' + money(g.income, { trim: true }));
      return '<div class="day-block"><div class="day-head"><span><span class="d">' + esc(g.label) + '</span>' + esc(C.weekday(g.date)) + '</span>' +
        '<span class="sum">' + esc(right.join('  ')) + '</span></div>' +
        g.items.map(recordRow).join('') + '</div>';
    }).join('');
  }

  function segHtml(name, items, index, cls) {
    return '<div class="seg ' + (cls || '') + '" style="--n:' + items.length + ';--i:' + index + '" role="tablist">' +
      '<div class="seg-thumb"></div>' +
      items.map(function (it, i) {
        return '<button type="button" class="' + (i === index ? 'on' : '') + '" data-act="' + name + '" data-v="' + esc(it.v) + '" role="tab">' + esc(it.t) + '</button>';
      }).join('') + '</div>';
  }

  /* ------------------------------ 页面：记账 ------------------------------ */
  function viewHome() {
    var today = C.todayKey();
    var month = C.periodRange('month', today, state.settings.weekStart);
    var week = C.periodRange('week', today, state.settings.weekStart);
    var ms = C.summarize(state.records, month);
    var ws = C.summarize(state.records, week);
    var ts = C.summarize(state.records, { startKey: today, endKey: today });
    var svM = C.savingsSummary(state.savings, month);
    var svTotal = C.savingsTotal(state.savings);
    var dayOfMonth = C.parseDateKey(today).getDate();
    var avg = Math.round(ms.expense / Math.max(1, dayOfMonth));
    var balance = ms.income - ms.expense;
    var recent = C.sortDesc(state.records).slice(0, 60);

    var banner = '';
    var standalone = (window.navigator.standalone === true) ||
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    if (!standalone && !state.settings.bannerDismissed && /iPhone|iPad|iPod/.test(navigator.userAgent)) {
      banner = '<div class="banner"><div class="b-main"><b>把「随手账」装到主屏幕</b><br>点 Safari 底部「分享」按钮 → 「添加到主屏幕」，之后点图标就能全屏打开。</div>' +
        '<button type="button" class="x" data-act="dismiss-banner" aria-label="关闭">✕</button></div>';
    }

    var quick = catsOf('expense').slice(0, 6).map(function (c) {
      return '<button type="button" class="chip" style="color:' + esc(c.color) + '" data-act="quick-cat" data-id="' + esc(c.id) + '">' +
        '<span class="dot" style="background:' + esc(c.color) + '"></span>' + esc(c.name) + '</button>';
    }).join('');

    return '<div class="page-head"><div><h1>记账</h1>' +
      '<div class="sub">' + (C.parseDateKey(today).getMonth() + 1) + '月' + dayOfMonth + '日 ' + C.weekday(today) + ' · 本月第 ' + dayOfMonth + ' 天</div></div>' +
      '<button type="button" class="head-btn" data-act="goto" data-route="/import">导入账单</button></div>' +
      banner +
      '<section class="hero">' +
      '<div class="hero-label">本月支出</div>' +
      '<div class="hero-amount"><span class="cur">¥</span>' + C.fmtCents(ms.expense) + '</div>' +
      '<div class="hero-meta">' +
      '<span>收入 <b>' + money(ms.income, { trim: true }) + '</b></span>' +
      '<span>储蓄 <b>' + signedMoney(svM.net, { trim: true }) + '</b></span>' +
      '<span>结余 <b>' + money(balance, { trim: true }) + '</b></span>' +
      '</div>' +
      '<div class="hero-pill">' + (C.parseDateKey(today).getMonth() + 1) + '月</div>' +
      '</section>' +
      '<div class="stat-grid">' +
      stat('今日支出', money(ts.expense, { trim: true })) +
      stat('本周支出', money(ws.expense, { trim: true })) +
      stat('日均支出', money(avg, { trim: true })) +
      stat('累计储蓄', money(svTotal, { trim: true }), 'green') +
      '</div>' +
      '<div class="section"><div class="section-head"><h2>常用</h2>' +
      '<span class="link" data-act="goto" data-route="/settings">管理</span></div>' +
      '<div class="chips">' + quick + '</div></div>' +
      '<div class="section"><div class="section-head"><h2>最近</h2>' +
      '<span class="link" data-act="goto" data-route="/summary">全部</span></div>' +
      '<div class="list">' + dayGroupsHtml(recent, today) + '</div></div>';
  }

  function stat(k, v, cls) {
    return '<div class="stat"><div class="k">' + esc(k) + '</div><div class="v' + (cls ? ' ' + cls : '') + '">' + v + '</div></div>';
  }

  /* ------------------------------ 页面：汇总 ------------------------------ */
  function periodRecords() {
    var range = C.periodRange(ui.summaryPeriod, ui.summaryAnchor, state.settings.weekStart);
    return C.filterRecords(state.records, { startKey: range.startKey, endKey: range.endKey });
  }

  function viewSummary() {
    var period = ui.summaryPeriod;
    var range = C.periodRange(period, ui.summaryAnchor, state.settings.weekStart);
    var list = periodRecords();
    var sum = C.summarize(list, range);
    var sv = C.savingsSummary(state.savings, range);
    var balance = sum.income - sum.expense;

    var catRows = catsOf('expense').map(function (c) {
      var b = sum.byCat[c.id] || { expense: 0 };
      return { name: c.name, color: c.color, value: b.expense };
    }).filter(function (x) { return x.value > 0; }).sort(function (a, b) { return b.value - a.value; });

    var barHtml = catRows.length ? '<div class="bars">' + catRows.map(function (x) {
      var pct = sum.expense ? Math.round(x.value / sum.expense * 100) : 0;
      return '<div class="bar-item"><div class="bar-line"><span class="l"><span class="dot" style="width:7px;height:7px;border-radius:50%;background:' + esc(x.color) + '"></span>' + esc(x.name) + '</span>' +
        '<span class="r">' + money(x.value, { trim: true }) + ' · ' + pct + '%</span></div>' +
        '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%;background:' + esc(x.color) + '"></div></div></div>';
    }).join('') + '</div>' : '<div class="empty" style="padding:20px"><p>这段时间没有支出</p></div>';

    var tagRows = state.tags.map(function (t) {
      return { name: t.name, color: t.color, value: sum.byTag[t.id] || 0 };
    }).filter(function (x) { return x.value > 0; }).sort(function (a, b) { return b.value - a.value; });
    var untaggedCount = list.filter(function (r) { return r.type === 'expense' && !(r.tags || []).length; }).length;

    var tagHtml = '<div class="bars">' + (tagRows.length ? tagRows.map(function (x) {
      var pct = sum.expense ? Math.round(x.value / sum.expense * 100) : 0;
      return '<div class="bar-item"><div class="bar-line"><span class="l"><span class="dot" style="width:7px;height:7px;border-radius:50%;background:' + esc(x.color) + '"></span>' + esc(x.name) + '</span>' +
        '<span class="r">' + money(x.value, { trim: true }) + ' · ' + pct + '%</span></div>' +
        '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%;background:' + esc(x.color) + '"></div></div></div>';
    }).join('') : '<div style="font-size:13px;color:var(--text-2);padding:2px 0">还没有打过标签。点开任意一笔，选「冲动消费」之类的标签，这里就会统计。</div>') +
      (untaggedCount ? '<button type="button" class="chip sm ghost" style="margin-top:12px" data-act="filter-untagged">有 ' + untaggedCount + ' 笔没打标签 · 去补</button>' : '') +
      '</div>';

    var series = C.seriesByPeriod(state.records, period, range.anchor, period === 'year' ? 5 : 6, state.settings.weekStart);
    var trend = '<div class="chart">' + svgBars(series.map(function (s) { return { label: s.label, value: s.expense }; }), { highlight: series.length - 1, color: 'var(--blue)', label: '支出趋势' }) + '</div>' +
      '<div class="chart-legend"><span><i style="background:var(--blue)"></i>每' + (period === 'week' ? '周' : period === 'year' ? '年' : '月') + '支出</span></div>';

    var periodLabel = segHtml('set-period', [
      { v: 'week', t: '周' }, { v: 'month', t: '月' }, { v: 'year', t: '年' }
    ], ['week', 'month', 'year'].indexOf(period), 'wide');

    return '<div class="page-head"><div><h1>汇总</h1><div class="sub">按周 / 月 / 年查看，支出、收入、储蓄分开</div></div></div>' +
      '<div style="padding:0 0 12px">' + periodLabel + '</div>' +
      '<div class="card" style="padding:14px 16px">' +
      '<div class="day-head" style="padding:0 0 8px;background:none">' +
      '<button type="button" class="head-btn" style="padding:4px 8px" data-act="shift-period" data-delta="-1" aria-label="上一段">‹</button>' +
      '<span style="font-size:14px;font-weight:700;color:var(--text)">' + esc(range.label) + '</span>' +
      '<button type="button" class="head-btn" style="padding:4px 8px" data-act="shift-period" data-delta="1" aria-label="下一段">›</button></div>' +
      '<div class="muted" style="font-size:12.5px;margin-top:2px">支出合计</div>' +
      '<div style="font-size:32px;font-weight:800;letter-spacing:-.025em;font-variant-numeric:tabular-nums">' + money(sum.expense, { trim: false }) + '</div>' +
      '<div class="row-sub" style="margin-top:6px;gap:12px">' +
      '<span>收入 <b style="color:var(--green)">' + money(sum.income, { trim: true }) + '</b></span>' +
      '<span>储蓄净增 <b>' + signedMoney(sv.net, { trim: true }) + '</b></span>' +
      '<span>结余 <b>' + money(balance, { trim: true }) + '</b></span>' +
      '<span>' + sum.count + ' 笔</span></div></div>' +
      '<div class="section"><div class="section-head"><h2>分类占比</h2></div><div class="card">' + barHtml + '</div></div>' +
      '<div class="section"><div class="section-head"><h2>标签</h2></div><div class="card">' + tagHtml + '</div></div>' +
      '<div class="section"><div class="section-head"><h2>趋势</h2><span class="muted" style="font-size:12px">近 ' + series.length + ' 个' + (period === 'week' ? '周' : period === 'year' ? '年' : '月') + '</span></div><div class="card">' + trend + '</div></div>' +
      '<div class="section"><div class="section-head"><h2>流水</h2><span class="muted" style="font-size:12px" id="ledgerCount"></span></div>' +
      '<div class="chips" style="margin-bottom:8px">' +
      [['', '全部'], ['expense', '支出'], ['income', '收入']].map(function (t) {
        return '<button type="button" class="chip sm' + (ui.filter.type === t[0] ? ' on' : '') + '" data-act="filter-type" data-v="' + t[0] + '" style="' + (ui.filter.type === t[0] ? 'color:var(--blue)' : '') + '">' + t[1] + '</button>';
      }).join('') +
      '<button type="button" class="chip sm' + (ui.filter.untagged ? ' on' : '') + '" data-act="filter-untagged" style="' + (ui.filter.untagged ? 'color:var(--orange)' : '') + '">未打标签</button>' +
      '</div>' +
      '<input class="search" type="search" id="ledgerSearch" placeholder="搜商户或备注" value="' + esc(ui.filter.q) + '">' +
      '<div class="list" id="ledgerList">' + ledgerListHtml() + '</div></div>';
  }

  function filteredLedger() {
    var list = periodRecords();
    var f = ui.filter;
    list = C.filterRecords(list, { type: f.type, q: f.q, untagged: f.untagged });
    if (f.untagged) list = list.filter(function (r) { return r.type === 'expense'; });
    return C.sortDesc(list);
  }

  function ledgerListHtml() {
    return dayGroupsHtml(filteredLedger(), C.todayKey());
  }

  function updateLedgerCount() {
    var el = $('#ledgerCount');
    if (!el) return;
    var list = filteredLedger();
    var total = list.reduce(function (a, r) { return a + (r.type === 'income' ? 0 : Math.abs(r.amount || 0)); }, 0);
    el.textContent = list.length + ' 笔' + (total ? ' · ' + money(total, { trim: true }) : '');
  }

  function renderLedger() {
    var el = $('#ledgerList');
    if (!el) return;
    el.innerHTML = dayGroupsHtml(filteredLedger(), C.todayKey());
    updateLedgerCount();
  }

  /* ------------------------------ 页面：储蓄 ------------------------------ */
  function viewSavings() {
    var today = C.todayKey();
    var month = C.periodRange('month', today, state.settings.weekStart);
    var year = C.periodRange('year', today, state.settings.weekStart);
    var total = C.savingsTotal(state.savings);
    var mSum = C.savingsSummary(state.savings, month);
    var ySum = C.savingsSummary(state.savings, year);
    var inc = C.summarize(state.records, month).income;
    var rate = inc > 0 ? Math.round(mSum.net / inc * 100) : 0;
    var series = C.savingsSeries(state.savings, 12, today, state.settings.weekStart);
    var list = state.savings.slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });

    var months = series.map(function (s) { return s.label; });
    var bars = svgBars(series.map(function (s) { return { label: s.label, value: s.net }; }), { color: 'var(--green)', label: '每月储蓄净增', height: 124 });

    var cumHtml = total > 0 ? '<div class="chart">' + svgArea(series.map(function (s) { return s.cumulative; }), { label: '累计储蓄' }) + '</div>' +
      '<div class="chart-legend"><span><i style="background:var(--green)"></i>' + months[0] + ' 至今累计 ' + money(total, { trim: true }) + '</span></div>' :
      '<div class="empty" style="padding:24px"><p>还没有储蓄记录</p></div>';

    return '<div class="page-head"><div><h1>储蓄</h1><div class="sub">和支出完全分开，只看「钱存下来多少」</div></div>' +
      '<button type="button" class="head-btn" data-act="new-saving">记一笔</button></div>' +
      '<section class="hero" style="background:linear-gradient(160deg,#07281A 0%,#0A3B24 55%,#0F5132 100%)">' +
      '<div class="hero-label">累计储蓄</div>' +
      '<div class="hero-amount"><span class="cur">¥</span>' + C.fmtCents(total) + '</div>' +
      '<div class="hero-meta">' +
      '<span>本月 <b>' + signedMoney(mSum.net, { trim: true }) + '</b></span>' +
      '<span>今年 <b>' + signedMoney(ySum.net, { trim: true }) + '</b></span>' +
      '<span>储蓄率 <b>' + (inc > 0 ? rate + '%' : '—') + '</b></span>' +
      '</div></section>' +
      '<div class="stat-grid">' +
      stat('本月存入', money(mSum.in, { trim: true }), 'green') +
      stat('本月取出', money(mSum.out, { trim: true }), mSum.out ? 'red' : '') +
      stat('今年净增', signedMoney(ySum.net, { trim: true })) +
      stat('储蓄笔数', String(state.savings.length)) +
      '</div>' +
      '<div class="section"><div class="section-head"><h2>每月净增</h2><span class="muted" style="font-size:12px">近 12 个月</span></div>' +
      '<div class="card">' + bars + '<div class="chart-legend"><span><i style="background:var(--green)"></i>存入 − 取出</span><span><i style="background:var(--red)"></i>当月净减少</span></div></div></div>' +
      '<div class="section"><div class="section-head"><h2>累计走势</h2></div><div class="card">' + cumHtml + '</div></div>' +
      '<div class="section"><div class="section-head"><h2>记录</h2><span class="link" data-act="new-saving">＋ 记一笔</span></div>' +
      '<div class="list">' + (list.length ? list.map(savingsRow).join('') : '<div class="empty"><div class="big">🐷</div><p>把每月存下的钱记在这里，<br>就能看到储蓄一点点变多。</p></div>') + '</div></div>';
  }

  /* ------------------------------ 页面：设置 ------------------------------ */
  function viewSettings() {
    var tags = state.tags.map(function (t) {
      return '<div class="row"><span class="row-ic" style="background:' + tint(t.color) + ';color:' + esc(t.color) + '">#</span>' +
        '<span class="row-main"><span class="row-title">' + esc(t.name) + '</span></span>' +
        '<button type="button" class="head-btn" data-act="edit-tag" data-id="' + esc(t.id) + '">改名</button>' +
        '<button type="button" class="head-btn" style="color:var(--red)" data-act="del-tag" data-id="' + esc(t.id) + '">删除</button></div>';
    }).join('');

    var lastBackup = state.settings.lastBackup ? C.humanDay(state.settings.lastBackup.slice(0, 10)) + ' ' + state.settings.lastBackup.slice(11, 16) : '从未备份';
    var ocrOk = window.OcrEngine && window.OcrEngine.available;

    return '<div class="page-head"><div><h1>设置</h1><div class="sub">分类、标签、数据与备份</div></div></div>' +
      '<div class="section"><div class="section-head"><h2>支出分类</h2>' +
      '<span class="link" data-act="add-category" data-kind="expense">＋ 新增</span></div>' +
      '<div class="list">' + catsOf('expense').map(function (c) { return catRow(c); }).join('') + '</div></div>' +
      '<div class="section"><div class="section-head"><h2>收入分类</h2>' +
      '<span class="link" data-act="add-category" data-kind="income">＋ 新增</span></div>' +
      '<div class="list">' + catsOf('income').map(function (c) { return catRow(c); }).join('') + '</div></div>' +
      '<div class="section"><div class="section-head"><h2>标签</h2>' +
      '<span class="link" data-act="add-tag">＋ 新增</span></div>' +
      '<div class="list">' + tags + '</div></div>' +
      '<div class="section"><div class="section-head"><h2>录入</h2></div><div class="list">' +
      '<button type="button" class="row" data-act="goto" data-route="/import"><span class="row-ic" style="background:rgba(0,122,255,.14);color:var(--blue)">导</span>' +
      '<span class="row-main"><span class="row-title">导入微信 / 支付宝账单</span><span class="row-sub">每月一次，补齐漏记的流水</span></span><span class="dim">›</span></button>' +
      '<button type="button" class="row" data-act="goto" data-route="/ocr"><span class="row-ic" style="background:rgba(175,82,222,.14);color:var(--purple)">识</span>' +
      '<span class="row-main"><span class="row-title">截图识别金额</span><span class="row-sub">' + (ocrOk ? '选一张支付截图，自动读出金额' : '未安装识别组件，可用剪贴板方式') + '</span></span><span class="dim">›</span></button>' +
      '</div></div>' +
      '<div class="section"><div class="section-head"><h2>数据</h2><span class="muted" style="font-size:12px">' + state.records.length + ' 笔支出/收入 · ' + state.savings.length + ' 笔储蓄</span></div>' +
      '<div class="list">' +
      '<button type="button" class="row" data-act="export-backup"><span class="row-ic" style="background:rgba(52,199,89,.14);color:var(--green)">备</span>' +
      '<span class="row-main"><span class="row-title">导出备份（JSON）</span><span class="row-sub">上次备份：' + esc(lastBackup) + '</span></span><span class="dim">›</span></button>' +
      '<button type="button" class="row" data-act="import-backup"><span class="row-ic" style="background:rgba(255,149,0,.14);color:var(--orange)">恢</span>' +
      '<span class="row-main"><span class="row-title">从备份恢复 / 合并</span><span class="row-sub">换手机、或数据丢了时用</span></span><span class="dim">›</span></button>' +
      '<button type="button" class="row" data-act="export-csv"><span class="row-ic" style="background:rgba(48,176,199,.14);color:var(--teal)">表</span>' +
      '<span class="row-main"><span class="row-title">导出 CSV 表格</span><span class="row-sub">用 Excel / Numbers 打开</span></span><span class="dim">›</span></button>' +
      '<button type="button" class="row" data-act="clear-data"><span class="row-ic" style="background:rgba(255,59,48,.14);color:var(--red)">清</span>' +
      '<span class="row-main"><span class="row-title" style="color:var(--red)">清空全部数据</span><span class="row-sub">不可恢复，先导出备份</span></span><span class="dim">›</span></button>' +
      '</div></div>' +
      '<div class="section"><div class="section-head"><h2>说明</h2></div><div class="note-card">' +
      '「随手账」把数据全部存在这台手机的浏览器本地，不上传任何服务器。<br>' +
      '所以：<b>别清理 Safari 网站数据</b>，换手机前先导出备份。<br><br>' +
      '版本 ' + VERSION + ' · 适配 iOS 18.2 Safari' +
      '</div></div>';
  }

  function catRow(c) {
    return '<div class="row"><span class="row-ic" style="background:' + tint(c.color) + ';color:' + esc(c.color) + '">' + esc(c.name.slice(0, 1)) + '</span>' +
      '<span class="row-main"><span class="row-title">' + esc(c.name) + '</span></span>' +
      '<button type="button" class="head-btn" data-act="edit-category" data-id="' + esc(c.id) + '">改名</button>' +
      '<button type="button" class="head-btn" style="color:var(--red)" data-act="del-category" data-id="' + esc(c.id) + '">删除</button></div>';
  }

  /* ------------------------------ 页面：导入账单 ------------------------------ */
  function viewImport() {
    return '<div class="page-head"><div><h1>导入账单</h1><div class="sub">微信 / 支付宝官方导出的 CSV，自动分类、自动去重</div></div>' +
      '<button type="button" class="head-btn" data-act="goto" data-route="/settings">返回</button></div>' +
      '<label class="file-drop" for="billFile"><span class="big">📄</span><span><b style="color:var(--text)">选择账单文件</b>（.csv，可多选）</span>' +
      '<span style="font-size:12px">解析全部在本机完成，不上传</span></label>' +
      '<input type="file" id="billFile" accept=".csv,text/csv,text/plain" multiple hidden>' +
      '<div id="importResult"></div>' +
      '<div class="section"><div class="section-head"><h2>怎么拿到账单</h2></div><div class="note-card">' +
      '<b>微信支付</b><ol><li>我 → 服务 → 钱包 → 账单 → 右上角「常见问题」</li><li>选「下载账单」→「用于个人对账」</li><li>选时间范围，填邮箱，收到邮件后解压得 CSV</li></ol>' +
      '<b>支付宝</b><ol><li>我的 → 账单 → 右上角「…」→「开具交易流水证明」</li><li>选「用于个人对账」，填邮箱</li><li>邮件里的 zip 解压得 CSV（GBK 编码，本页能自动识别）</li></ol>' +
      '<span class="dim">提示：支付宝账单文件名带 .csv，如果拖进来没反应，确认不是 .zip。</span>' +
      '</div></div>' +
      '<div class="section"><div class="section-head"><h2>或者直接粘贴</h2></div>' +
      '<div class="field"><textarea id="billText" placeholder="把 CSV 内容整段粘到这里也行"></textarea></div>' +
      '<div class="toolbar"><span class="count"></span><button type="button" class="btn primary" style="flex:0 0 auto;padding:0 22px" data-act="parse-text">解析文本</button></div></div>';
  }

  function renderImportPreview() {
    var box = $('#importResult');
    if (!box) return;
    var items = ui.importItems;
    if (!items || !items.length) { box.innerHTML = ''; return; }
    var sel = items.filter(function (i) { return i.selected && !i.dup; });
    var sumSel = sel.reduce(function (a, i) { return a + i.rec.amount; }, 0);
    var rows = items.slice(0, 400).map(function (it, i) {
      var r = it.rec;
      return '<div class="import-row">' +
        '<input type="checkbox" data-act="toggle-import" data-idx="' + i + '" ' + (it.selected ? 'checked' : '') + (it.dup ? ' disabled' : '') + '>' +
        '<span class="import-main"><span class="row-title nowrap">' + esc(r.merchant || r.goods || '—') + (it.dup ? ' <span class="tag">已导入过</span>' : '') + '</span>' +
        '<span class="row-sub">' + esc(r.date) + ' ' + esc(r.time) + (r.goods && r.goods !== r.merchant ? ' · ' + esc(r.goods) : '') + '</span></span>' +
        '<span class="row-amt' + (r.type === 'income' ? ' in' : '') + '" style="font-size:14px">' + (r.type === 'income' ? '+' : '') + C.fmtCents(r.amount) + '</span>' +
        '<select data-act="set-import-cat" data-idx="' + i + '">' +
        catsOf(r.type === 'income' ? 'income' : 'expense').map(function (c) {
          return '<option value="' + esc(c.id) + '"' + (c.id === it.cat ? ' selected' : '') + '>' + esc(c.name) + '</option>';
        }).join('') + '</select></div>';
    }).join('');

    box.innerHTML = '<div class="section"><div class="section-head"><h2>待导入</h2>' +
      '<span class="muted" style="font-size:12px">' + items.length + ' 条</span></div>' +
      '<div class="card"><div class="parse-summary"><span>已选 <b style="color:var(--text)">' + sel.length + '</b> 笔</span>' +
      '<span>合计 <b style="color:var(--text)">' + money(sumSel, { trim: true }) + '</b></span>' +
      '<span>跳过 ' + items.filter(function (i) { return i.dup; }).length + ' 条重复</span></div>' +
      '<div class="toolbar" style="padding:10px 14px"><button type="button" class="chip sm" data-act="select-all">全选</button>' +
      '<button type="button" class="chip sm" data-act="select-expense">只选支出</button>' +
      '<button type="button" class="chip sm" data-act="select-none">全不选</button></div>' +
      '<div>' + rows + '</div></div>' +
      '<div style="padding:14px 0 0"><button type="button" class="btn primary" data-act="commit-import">导入选中的 ' + sel.length + ' 笔</button></div></div>';
  }

  function handleBillFiles(files) {
    files = Array.prototype.slice.call(files || []);
    if (!files.length) return;
    Promise.all(files.map(readFileBuffer)).then(function (buffers) {
      var all = [];
      buffers.forEach(function (buf) {
        var text;
        try { text = C.decodeBillBuffer(buf); } catch (e) { text = ''; }
        var parsed = C.parseBillText(text);
        if (parsed.error) { toast(parsed.error); return; }
        parsed.records.forEach(function (r) { all.push(r); });
      });
      if (!all.length) { toast('没解析到记录，确认是 CSV 账单文件'); return; }
      prepareImport(all);
    }).catch(function (e) {
      console.error(e);
      toast('读取文件失败');
    });
  }

  function readFileBuffer(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = function () { reject(fr.error); };
      fr.readAsArrayBuffer(file);
    });
  }

  function prepareImport(records) {
    var seen = {};
    Object.keys(state.imports).forEach(function (k) { seen[k] = 1; });
    state.records.forEach(function (r) { if (r.importKey) seen[r.importKey] = 1; });
    var items = [];
    records.forEach(function (r) {
      var dup = !!seen[r.importKey];
      seen[r.importKey] = 1;
      var g = C.guessCategory((r.merchant || '') + ' ' + (r.goods || ''), state.categories, state.settings.learned);
      var cat = r.type === 'income' ? C.guessIncomeCategory(r.merchant || r.goods) : g.catId;
      items.push({ rec: r, cat: cat, selected: !dup && r.type === 'expense', dup: dup });
    });
    ui.importItems = items;
    renderImportPreview();
    toast('解析到 ' + items.length + ' 条');
  }

  function commitImport() {
    var items = (ui.importItems || []).filter(function (it) { return it.selected && !it.dup; });
    if (!items.length) { toast('先勾选要导入的记录'); return; }
    var added = 0;
    items.forEach(function (it) {
      var r = it.rec;
      var note = String(r.goods || '').trim();
      if (note.length > 40) note = note.slice(0, 40);
      if (r.note) note = (note ? note + ' · ' : '') + r.note;
      state.records.push({
        id: C.uid('r'), type: r.type, amount: r.amount, date: r.date, time: r.time,
        cat: it.cat || (r.type === 'income' ? C.guessIncomeCategory(r.merchant) : C.guessCategory(r.merchant).catId),
        tags: [], note: note, merchant: r.merchant || '', source: 'import',
        importKey: r.importKey, createdAt: Date.now()
      });
      state.imports[r.importKey] = 1;
      if (r.merchant && r.merchant.length >= 2) state.settings.learned[r.merchant] = it.cat;
      added++;
    });
    persist();
    ui.importItems = null;
    toast('已导入 ' + added + ' 笔');
    go('/summary');
  }

  /* ------------------------------ 页面：截图识别 ------------------------------ */
  function viewOcr() {
    var available = window.OcrEngine && window.OcrEngine.available;
    return '<div class="page-head"><div><h1>截图识别</h1><div class="sub">把支付截图里的金额读出来，不用手敲</div></div>' +
      '<button type="button" class="head-btn" data-act="goto" data-route="/settings">返回</button></div>' +
      (available ? '' : '<div class="banner"><div class="b-main"><b>识别组件没装好</b><br>页面仍可用「从剪贴板识别」：用快捷指令把截图转成文字并复制，再回来粘贴。</div></div>') +
      '<label class="file-drop" for="ocrFile"><span class="big">🖼️</span><span><b style="color:var(--text)">选择支付截图</b></span>' +
      '<span style="font-size:12px">' + (available ? '在你手机上本地识别，几秒钟' : '需要 ocr 组件') + '</span></label>' +
      '<input type="file" id="ocrFile" accept="image/*" hidden>' +
      '<div id="ocrOut" style="margin-top:14px"></div>' +
      '<div class="section"><div class="section-head"><h2>免打字的方式</h2></div><div class="note-card">' +
      '<b>方式一（最稳）：剪贴板</b><ol><li>在「快捷指令」里新建一个：选截图 → 提取文本 → 拷贝到剪贴板</li><li>把它放到分享菜单，或加到「操作按钮」</li><li>回来点下面的「从剪贴板识别」</li></ol>' +
      '<b>方式二：直接选截图</b><br>付完款截个图，回到这里选它，自动读金额。' +
      '</div></div>' +
      '<div class="section"><div class="list"><button type="button" class="row" data-act="paste-clipboard">' +
      '<span class="row-ic" style="background:rgba(0,122,255,.14);color:var(--blue)">贴</span>' +
      '<span class="row-main"><span class="row-title">从剪贴板识别金额</span><span class="row-sub">先复制截图文字或「¥38.00」这类内容</span></span><span class="dim">›</span></button></div></div>';
  }

  function renderOcrResult() {
    var box = $('#ocrOut');
    if (!box) return;
    var r = ui.ocrResult;
    if (!r) { box.innerHTML = ''; return; }
    if (r.loading) {
      box.innerHTML = '<div class="card" style="padding:16px"><div class="muted" style="font-size:13px">正在识别…</div>' +
        '<div class="progress"><i id="ocrBar" style="width:' + (r.progress || 2) + '%"></i></div>' +
        '<div class="muted" style="font-size:11.5px;margin-top:8px">第一次识别要下载语言包，会慢一点</div></div>';
      return;
    }
    if (r.error) {
      box.innerHTML = '<div class="card" style="padding:16px"><div style="color:var(--red);font-size:13.5px">' + esc(r.error) + '</div></div>';
      return;
    }
    box.innerHTML = '<div class="card" style="padding:14px">' +
      (r.preview ? '<img class="ocr-preview" src="' + r.preview + '" alt="识别截图">' : '') +
      '<div class="kv"><span class="k">识别到的金额</span><span class="v" style="color:var(--blue)">' + (r.amount ? money(r.amount) : '没识别到') + '</span></div>' +
      '<div class="kv"><span class="k">商户 / 对方</span><span class="v">' + esc(r.merchant || '—') + '</span></div>' +
      '</div>' +
      (r.amount ? '<div style="padding:12px 0"><button type="button" class="btn primary" data-act="ocr-to-record">用这个金额记一笔</button></div>' : '') +
      '<details style="margin-top:6px"><summary class="muted" style="font-size:12.5px;padding:6px 2px">看识别到的文字</summary>' +
      '<div class="ocr-text">' + esc(r.text || '') + '</div></details>';
  }

  function runOcr(file) {
    if (!window.OcrEngine || !window.OcrEngine.available) { toast('识别组件未加载'); return; }
    var preview = '';
    try { preview = URL.createObjectURL(file); } catch (e) { preview = ''; }
    ui.ocrResult = { loading: true, progress: 2, preview: preview };
    renderOcrResult();
    window.OcrEngine.recognize(file, function (p) {
      if (ui.ocrResult && ui.ocrResult.loading) {
        ui.ocrResult.progress = Math.max(ui.ocrResult.progress || 2, Math.round(p * 100));
        var bar = $('#ocrBar');
        if (bar) bar.style.width = ui.ocrResult.progress + '%';
      }
    }).then(function (res) {
      ui.ocrResult = {
        preview: preview,
        amount: res.amount || 0,
        merchant: res.merchant || '',
        text: res.text || '',
        words: res.words || []
      };
      renderOcrResult();
    }).catch(function (e) {
      console.error(e);
      ui.ocrResult = { error: '识别失败：' + (e && e.message ? e.message : '未知错误') };
      renderOcrResult();
    });
  }

  function pasteClipboard() {
    if (!navigator.clipboard || !navigator.clipboard.readText) { toast('这个浏览器不让读剪贴板'); return; }
    navigator.clipboard.readText().then(function (t) {
      var picked = C.pickAmountFromText(t);
      if (!picked.amount) { toast('剪贴板里没找到金额，可以先手动记账'); return; }
      var guess = C.guessCategory(t, state.categories, state.settings.learned);
      openSheet({
        kind: 'expense', amountStr: C.fmtCents(picked.amount, { group: false }),
        source: 'ocr', merchant: '', cat: guess.catId || ''
      });
      toast('已读取 ' + money(picked.amount));
    }).catch(function () { toast('读取剪贴板被拒绝'); });
  }

  /* ------------------------------ 记账面板 ------------------------------ */
  function openSheet(opts) {
    opts = opts || {};
    var d;
    if (opts.record) {
      var r = opts.record;
      d = {
        id: r.id, kind: r.type, amountStr: C.fmtCents(Math.abs(r.amount || 0), { group: false }),
        cat: r.cat, tags: (r.tags || []).slice(), date: r.date,
        note: r.note || '', merchant: r.merchant || '', source: r.source || 'manual',
        direction: 'in', account: '', editing: true, _time: r.time, _createdAt: r.createdAt
      };
    } else if (opts.saving) {
      var s = opts.saving;
      d = {
        id: s.id, kind: 'saving', amountStr: C.fmtCents(Math.abs(s.amount || 0), { group: false }),
        cat: '', tags: [], date: s.date, note: s.note || '', merchant: '', source: 'manual',
        direction: s.direction || 'in', account: s.account || '', editing: true, _time: s.time, _createdAt: s.createdAt
      };
    } else {
      var kind = opts.kind === 'income' ? 'income' : opts.kind === 'saving' ? 'saving' : 'expense';
      var defaultCat = opts.cat || (kind === 'saving' ? '' : (state.settings.lastCat[kind] || (catsOf(kind)[0] || {}).id || ''));
      d = {
        id: null, kind: kind, amountStr: opts.amountStr || '', cat: defaultCat,
        tags: (opts.tags || []).slice(), date: opts.date || C.todayKey(),
        note: opts.note || '', merchant: opts.merchant || '', source: opts.source || 'manual',
        direction: 'in', account: '', editing: false
      };
    }
    ui.draft = d;
    var sheet = $('#sheet');
    sheet.innerHTML = sheetHtml(d);
    sheet.hidden = false;
    void sheet.offsetHeight; // 强制回流，保证滑入动画生效
    sheet.classList.add('open');
    document.body.style.overflow = 'hidden';
    paintAmount();
  }

  function closeSheet() {
    var sheet = $('#sheet');
    if (!sheet || sheet.hidden) return;
    sheet.classList.remove('open');
    document.body.style.overflow = '';
    setTimeout(function () {
      if (sheet.classList.contains('open')) return; // 期间又打开了，别清
      sheet.hidden = true;
      sheet.innerHTML = '';
      ui.draft = null;
    }, 300);
  }

  function sheetHtml(d) {
    var kinds = [{ v: 'expense', t: '支出' }, { v: 'income', t: '收入' }, { v: 'saving', t: '储蓄' }];
    var kindIdx = kinds.map(function (k) { return k.v; }).indexOf(d.kind);
    var isSaving = d.kind === 'saving';
    var cats = catsOf(isSaving ? 'expense' : d.kind).map(function (c) {
      return '<button type="button" class="chip' + (d.cat === c.id ? ' on' : '') + '" style="color:' + esc(c.color) + '" data-act="pick-cat" data-id="' + esc(c.id) + '">' +
        '<span class="dot" style="background:' + esc(c.color) + '"></span>' + esc(c.name) + '</button>';
    }).join('');

    var tags = state.tags.map(function (t) {
      var on = d.tags.indexOf(t.id) !== -1;
      return '<button type="button" class="chip sm' + (on ? ' on' : '') + '"' + (on ? ' style="color:' + esc(t.color) + '"' : '') +
        ' data-act="pick-tag" data-id="' + esc(t.id) + '">' + esc(t.name) + '</button>';
    }).join('');

    var saveLabel = d.editing ? '保存' : '记上';
    var head = '<div class="sheet-grab"></div><div class="sheet-head">' +
      '<button type="button" class="ghost" data-act="close-sheet">取消</button>' +
      '<div class="t">' + (d.editing ? '修改这笔' : isSaving ? '记储蓄' : '记一笔') + '</div>' +
      '<button type="button" class="save" data-act="save-draft">' + saveLabel + '</button></div>' +
      '<div style="padding:0 16px 10px">' + segHtml('set-kind', kinds, kindIdx, 'wide') + '</div>';

    var body = '<div class="sheet-body">' +
      '<div class="amount-box"><span class="cur">¥</span><span class="val placeholder" id="amtVal">0.00</span>' +
      '<span class="amt-tools">' +
      '<button type="button" class="mini" data-act="ocr-amount">识别截图</button>' +
      '<button type="button" class="mini" data-act="paste-amount">粘贴</button>' +
      '</span></div>' +
      '<input type="file" id="sheetOcrFile" accept="image/*" hidden>';

    if (isSaving) {
      body += '<div class="form-card">' +
        '<div class="chip-block"><div class="lbl">方向</div><div class="chips">' +
        '<button type="button" class="chip' + (d.direction === 'in' ? ' on' : '') + '" style="color:var(--green)" data-act="set-direction" data-v="in">存入</button>' +
        '<button type="button" class="chip' + (d.direction === 'out' ? ' on' : '') + '" style="color:var(--red)" data-act="set-direction" data-v="out">取出</button>' +
        '</div></div>' +
        '<div class="form-line"><span class="k">账户</span><input type="text" id="draftAccount" placeholder="基金 / 定期 / 零钱通（选填）" value="' + esc(d.account) + '"></div>' +
        '<div class="form-line"><span class="k">备注</span><input type="text" id="draftNote" placeholder="选填" value="' + esc(d.note) + '"></div>' +
        '<div class="form-line"><span class="k">日期</span><input type="date" id="draftDate" value="' + esc(d.date) + '"></div>' +
        '</div>';
    } else {
      body += '<div class="form-card"><div class="chip-block"><div class="lbl">类别</div><div class="chips">' + cats +
        '<button type="button" class="chip ghost" data-act="add-category-inline" data-kind="' + esc(d.kind) + '">＋</button></div></div>' +
        '<div class="form-line"><span class="k">商户</span><input type="text" id="draftMerchant" placeholder="选填，例如 美团" value="' + esc(d.merchant) + '"></div>' +
        '<div class="form-line"><span class="k">备注</span><input type="text" id="draftNote" placeholder="选填" value="' + esc(d.note) + '"></div>' +
        '<div class="form-line"><span class="k">日期</span><input type="date" id="draftDate" value="' + esc(d.date) + '"></div>' +
        '</div>' +
        '<div class="form-card"><div class="chip-block"><div class="lbl">标签（可之后再加）</div><div class="chips">' + tags +
        '<button type="button" class="chip ghost" data-act="add-tag-inline">＋</button></div></div></div>';
    }

    if (d.editing) {
      body += '<div style="padding:16px 0 4px"><button type="button" class="btn danger" data-act="delete-draft">删除这笔</button></div>';
    }
    body += '</div>';

    var keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del'];
    var keypad = '<div class="keypad">' + keys.map(function (k) {
      if (k === 'del') return '<button type="button" class="fn" data-act="key" data-k="del" aria-label="删除">⌫</button>';
      return '<button type="button" data-act="key" data-k="' + k + '">' + k + '</button>';
    }).join('') + '</div>';

    return '<div class="sheet-backdrop" data-act="close-sheet"></div><div class="sheet-panel">' + head + body + keypad + '</div>';
  }

  function repaintSheet() {
    var d = ui.draft;
    if (!d) return;
    var sheet = $('#sheet');
    var scrollTop = 0;
    var body = $('.sheet-body', sheet);
    if (body) scrollTop = body.scrollTop;
    sheet.innerHTML = sheetHtml(d);
    paintAmount();
    var newBody = $('.sheet-body', sheet);
    if (newBody) newBody.scrollTop = scrollTop;
  }

  function paintAmount() {
    var d = ui.draft;
    if (!d) return;
    var el = $('#amtVal');
    if (!el) return;
    var txt = C.fmtAmountInput(d.amountStr);
    el.textContent = txt || '0.00';
    el.classList.toggle('placeholder', !txt);
    var btn = $('.sheet-head .save');
    if (btn) btn.disabled = C.toCents(d.amountStr) <= 0;
  }

  function keyPress(k) {
    var d = ui.draft;
    if (!d) return;
    var s = d.amountStr;
    if (k === 'del') {
      d.amountStr = s.slice(0, -1);
    } else if (k === '.') {
      if (s.indexOf('.') === -1) d.amountStr = (s || '0') + '.';
    } else {
      var dot = s.indexOf('.');
      if (dot !== -1 && s.length - dot > 2) return;
      if (s.replace('.', '').length >= 8) return;
      if (s === '0') d.amountStr = k;
      else d.amountStr = s + k;
    }
    paintAmount();
  }

  function syncDraftFromInputs() {
    var d = ui.draft;
    if (!d) return;
    var n = $('#draftNote'), m = $('#draftMerchant'), dt = $('#draftDate'), ac = $('#draftAccount');
    if (n) d.note = n.value;
    if (m) d.merchant = m.value;
    if (dt && dt.value) d.date = dt.value;
    if (ac) d.account = ac.value;
  }

  function saveNewRecord(o) {
    var rec = {
      id: C.uid('r'), type: o.kind, amount: o.amount, date: o.date, time: nowTime(),
      cat: o.cat, tags: (o.tags || []).slice(), note: o.note || '', merchant: o.merchant || '',
      source: o.source || 'manual', createdAt: Date.now()
    };
    state.records.push(rec);
    if (o.merchant && o.merchant.length >= 2) state.settings.learned[o.merchant] = o.cat;
    state.settings.lastCat[o.kind] = o.cat;
    persist();
    return rec;
  }

  function saveDraft() {
    syncDraftFromInputs();
    var d = ui.draft;
    if (!d) return;
    var cents = C.toCents(d.amountStr);
    if (cents <= 0) { toast('先输入金额'); return; }

    if (d.kind === 'saving') {
      if (d.id) {
        var s = findSaving(d.id);
        if (s) Object.assign(s, { amount: cents, direction: d.direction, account: d.account.trim(), note: d.note.trim(), date: d.date });
      } else {
        state.savings.push({
          id: C.uid('s'), date: d.date, time: nowTime(), direction: d.direction,
          amount: cents, account: d.account.trim(), note: d.note.trim(), createdAt: Date.now()
        });
      }
      persist();
      toast('已记储蓄 ' + (d.direction === 'out' ? '-' : '+') + money(cents));
    } else {
      if (!d.cat) { toast('选一个类别'); return; }
      if (d.id) {
        var r = findRecord(d.id);
        if (r) Object.assign(r, {
          type: d.kind, amount: cents, cat: d.cat, tags: d.tags.slice(), date: d.date,
          note: d.note.trim(), merchant: d.merchant.trim()
        });
      } else {
        state.records.push({
          id: C.uid('r'), type: d.kind, amount: cents, date: d.date, time: nowTime(),
          cat: d.cat, tags: d.tags.slice(), note: d.note.trim(), merchant: d.merchant.trim(),
          source: d.source || 'manual', createdAt: Date.now()
        });
      }
      if (d.merchant && d.merchant.trim().length >= 2) state.settings.learned[d.merchant.trim()] = d.cat;
      state.settings.lastCat[d.kind] = d.cat;
      persist();
      toast('已记录 ' + (d.kind === 'income' ? '+' : '') + money(cents) + ' · ' + catName(d.cat));
    }
    closeSheet();
    render();
  }

  function deleteDraft() {
    var d = ui.draft;
    if (!d || !d.id) return;
    if (!confirm('删除这笔记录？不可恢复。')) return;
    if (d.kind === 'saving') state.savings = state.savings.filter(function (x) { return x.id !== d.id; });
    else state.records = state.records.filter(function (x) { return x.id !== d.id; });
    persist();
    closeSheet();
    render();
    toast('已删除');
  }

  /* ------------------------------ 分类 / 标签维护 ------------------------------ */
  function addCategory(kind) {
    var name = prompt(kind === 'income' ? '新收入分类名称' : '新支出分类名称', '');
    if (!name) return;
    name = name.trim().slice(0, 8);
    if (!name) return;
    if (state.categories.some(function (c) { return c.name === name; })) { toast('已经有这个分类了'); return; }
    var cat = { id: C.uid('c'), name: name, color: PALETTE[state.categories.length % PALETTE.length], kind: kind };
    state.categories.push(cat);
    persist();
    if (ui.draft && ui.draft.kind === kind) { ui.draft.cat = cat.id; repaintSheet(); }
    else render();
    toast('已新增分类「' + name + '」');
  }

  function editCategory(id) {
    var c = catById(id);
    if (!c) return;
    var name = prompt('分类名称', c.name);
    if (!name) return;
    name = name.trim().slice(0, 8);
    if (!name) return;
    c.name = name;
    persist();
    render();
  }

  function delCategory(id) {
    var c = catById(id);
    if (!c) return;
    if (state.categories.filter(function (x) { return x.kind === c.kind; }).length <= 1) {
      toast('至少留一个' + (c.kind === 'income' ? '收入' : '支出') + '分类');
      return;
    }
    var used = state.records.filter(function (r) { return r.cat === id; }).length;
    if (!confirm('删除「' + c.name + '」？' + (used ? '\n这 ' + used + ' 笔记录会归到同类的第一个分类。' : ''))) return;
    var fallback = state.categories.filter(function (x) { return x.kind === c.kind && x.id !== id; })[0];
    state.records.forEach(function (r) { if (r.cat === id) r.cat = fallback ? fallback.id : ''; });
    state.categories = state.categories.filter(function (x) { return x.id !== id; });
    persist();
    render();
  }

  function addTag() {
    var name = prompt('新标签名称，例如：冲动消费', '');
    if (!name) return;
    name = name.trim().slice(0, 8);
    if (!name) return;
    if (state.tags.some(function (t) { return t.name === name; })) { toast('已经有这个标签了'); return; }
    var tag = { id: C.uid('t'), name: name, color: PALETTE[(state.tags.length + 4) % PALETTE.length] };
    state.tags.push(tag);
    persist();
    if (ui.draft) { ui.draft.tags.push(tag.id); repaintSheet(); }
    else render();
    toast('已新增标签「' + name + '」');
  }

  function editTag(id) {
    var t = tagById(id);
    if (!t) return;
    var name = prompt('标签名称', t.name);
    if (!name) return;
    t.name = name.trim().slice(0, 8);
    persist();
    render();
  }

  function delTag(id) {
    var t = tagById(id);
    if (!t) return;
    var used = state.records.filter(function (r) { return (r.tags || []).indexOf(id) !== -1; }).length;
    if (!confirm('删除标签「' + t.name + '」？' + (used ? '\n会从 ' + used + ' 笔记录上移除。' : ''))) return;
    state.records.forEach(function (r) {
      r.tags = (r.tags || []).filter(function (x) { return x !== id; });
    });
    state.tags = state.tags.filter(function (x) { return x.id !== id; });
    persist();
    render();
  }

  /* ------------------------------ 数据导入导出 ------------------------------ */
  function download(name, content, mime) {
    try {
      var blob = new Blob([content], { type: mime || 'application/octet-stream' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(url); if (a.parentNode) a.parentNode.removeChild(a); }, 2000);
      return true;
    } catch (e) {
      console.error(e);
      return false;
    }
  }

  function stamp() {
    var d = new Date();
    return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-' + pad2(d.getHours()) + pad2(d.getMinutes());
  }

  function exportBackup() {
    var payload = {
      app: 'suishouzhang', version: VERSION, exportedAt: new Date().toISOString(),
      categories: state.categories, tags: state.tags, records: state.records,
      savings: state.savings, imports: state.imports, settings: state.settings
    };
    var ok = download('随手账备份-' + stamp() + '.json', JSON.stringify(payload, null, 1), 'application/json');
    if (ok) {
      state.settings.lastBackup = new Date().toISOString().slice(0, 16).replace('T', ' ');
      persist();
      render();
      toast('备份已导出');
    } else toast('导出失败');
  }

  function importBackup(file) {
    var fr = new FileReader();
    fr.onload = function () {
      try {
        var p = JSON.parse(fr.result);
        if (!p || !Array.isArray(p.records)) throw new Error('不是随手账的备份文件');
        var recIds = {};
        state.records.forEach(function (r) { recIds[r.id] = 1; });
        var addedR = 0, addedS = 0;
        p.records.forEach(function (r) {
          if (!recIds[r.id]) { state.records.push(r); recIds[r.id] = 1; addedR++; }
        });
        var sIds = {};
        state.savings.forEach(function (s) { sIds[s.id] = 1; });
        (p.savings || []).forEach(function (s) {
          if (!sIds[s.id]) { state.savings.push(s); sIds[s.id] = 1; addedS++; }
        });
        if (p.imports) Object.keys(p.imports).forEach(function (k) { state.imports[k] = 1; });
        if (p.settings && p.settings.learned) {
          Object.keys(p.settings.learned).forEach(function (k) { state.settings.learned[k] = p.settings.learned[k]; });
        }
        persist();
        render();
        toast('已合并 ' + addedR + ' 笔记录、' + addedS + ' 笔储蓄');
      } catch (e) {
        console.error(e);
        toast('备份文件解析失败');
      }
    };
    fr.readAsText(file);
  }

  function exportCsv() {
    if (!state.records.length) { toast('还没有记录'); return; }
    var csv = C.recordsToCsv(state.records, state.categories, state.tags);
    download('随手账-' + stamp() + '.csv', csv, 'text/csv;charset=utf-8');
  }

  function clearData() {
    if (!confirm('清空全部记录和储蓄？\n这会删除这台手机上的所有数据，且无法撤销。')) return;
    if (!confirm('再确认一次：真的清空？建议先导出备份。')) return;
    var keepCats = state.categories, keepTags = state.tags, settings = state.settings;
    state = freshState();
    state.categories = keepCats;
    state.tags = keepTags;
    state.settings = settings;
    persist();
    render();
    toast('已清空');
  }

  /* ------------------------------ 事件 ------------------------------ */
  function onClick(e) {
    var t = e.target.closest ? e.target.closest('[data-act]') : null;
    if (!t) return;
    var act = t.getAttribute('data-act');

    switch (act) {
      case 'goto':
        go(t.getAttribute('data-route'));
        break;
      case 'quick-add':
        openSheet(ui.route.indexOf('/savings') === 0 ? { kind: 'saving' } : {});
        break;
      case 'new-expense':
        openSheet({});
        break;
      case 'new-saving':
        openSheet({ kind: 'saving' });
        break;
      case 'quick-cat':
        openSheet({ cat: t.getAttribute('data-id') });
        break;
      case 'open-record': {
        var rec = findRecord(t.getAttribute('data-id'));
        if (rec) openSheet({ record: rec });
        break;
      }
      case 'open-saving': {
        var sv = findSaving(t.getAttribute('data-id'));
        if (sv) openSheet({ saving: sv });
        break;
      }
      case 'close-sheet':
        syncDraftFromInputs();
        closeSheet();
        break;
      case 'save-draft':
        saveDraft();
        break;
      case 'delete-draft':
        deleteDraft();
        break;
      case 'key':
        keyPress(t.getAttribute('data-k'));
        break;
      case 'set-kind': {
        if (!ui.draft) break;
        syncDraftFromInputs();
        var k = t.getAttribute('data-v');
        if (ui.draft.kind === k) break;
        ui.draft.kind = k;
        if (k !== 'saving') {
          var ok = ui.draft.cat && (catById(ui.draft.cat) || {}).kind === k;
          if (!ok) ui.draft.cat = state.settings.lastCat[k] || (catsOf(k)[0] || {}).id || '';
        }
        repaintSheet();
        break;
      }
      case 'pick-cat': {
        if (!ui.draft) break;
        syncDraftFromInputs();
        ui.draft.cat = t.getAttribute('data-id');
        repaintSheet();
        break;
      }
      case 'pick-tag': {
        if (!ui.draft) break;
        syncDraftFromInputs();
        var id = t.getAttribute('data-id');
        var i = ui.draft.tags.indexOf(id);
        if (i === -1) ui.draft.tags.push(id); else ui.draft.tags.splice(i, 1);
        repaintSheet();
        break;
      }
      case 'set-direction': {
        if (!ui.draft) break;
        syncDraftFromInputs();
        ui.draft.direction = t.getAttribute('data-v');
        repaintSheet();
        break;
      }
      case 'add-category-inline':
        addCategory(t.getAttribute('data-kind'));
        break;
      case 'add-tag-inline':
        addTag();
        break;
      case 'paste-amount':
        pasteClipboardInSheet();
        break;
      case 'ocr-amount': {
        var f = $('#sheetOcrFile');
        if (!window.OcrEngine || !window.OcrEngine.available) {
          toast('识别组件未加载，可以先用「粘贴」');
          break;
        }
        if (f) f.click();
        break;
      }
      case 'dismiss-banner':
        state.settings.bannerDismissed = true;
        persist();
        render();
        break;
      case 'set-period':
        ui.summaryPeriod = t.getAttribute('data-v');
        ui.summaryAnchor = C.todayKey();
        render();
        break;
      case 'shift-period':
        ui.summaryAnchor = C.shiftPeriod(ui.summaryPeriod, ui.summaryAnchor, Number(t.getAttribute('data-delta')), state.settings.weekStart);
        render();
        break;
      case 'filter-type':
        ui.filter.type = t.getAttribute('data-v');
        render();
        break;
      case 'filter-untagged':
        ui.filter.untagged = !ui.filter.untagged;
        render();
        break;
      case 'add-category':
        addCategory(t.getAttribute('data-kind') || 'expense');
        break;
      case 'edit-category':
        editCategory(t.getAttribute('data-id'));
        break;
      case 'del-category':
        delCategory(t.getAttribute('data-id'));
        break;
      case 'add-tag':
        addTag();
        break;
      case 'edit-tag':
        editTag(t.getAttribute('data-id'));
        break;
      case 'del-tag':
        delTag(t.getAttribute('data-id'));
        break;
      case 'export-backup':
        exportBackup();
        break;
      case 'export-csv':
        exportCsv();
        break;
      case 'clear-data':
        clearData();
        break;
      case 'import-backup': {
        var inp = document.createElement('input');
        inp.type = 'file';
        inp.accept = '.json,application/json';
        inp.onchange = function () { if (inp.files && inp.files[0]) importBackup(inp.files[0]); };
        inp.click();
        break;
      }
      case 'toggle-import':
        break;
      case 'select-all':
        (ui.importItems || []).forEach(function (it) { if (!it.dup) it.selected = true; });
        renderImportPreview();
        break;
      case 'select-expense':
        (ui.importItems || []).forEach(function (it) { it.selected = !it.dup && it.rec.type === 'expense'; });
        renderImportPreview();
        break;
      case 'select-none':
        (ui.importItems || []).forEach(function (it) { it.selected = false; });
        renderImportPreview();
        break;
      case 'commit-import':
        commitImport();
        break;
      case 'parse-text': {
        var ta = $('#billText');
        if (!ta || !ta.value.trim()) { toast('先粘贴账单内容'); break; }
        var parsed = C.parseBillText(ta.value);
        if (parsed.error) { toast(parsed.error); break; }
        if (!parsed.records.length) { toast('没解析到有效记录'); break; }
        prepareImport(parsed.records);
        break;
      }
      case 'ocr-to-record': {
        var rr = ui.ocrResult;
        if (!rr || !rr.amount) break;
        var guess = C.guessCategory((rr.merchant || '') + ' ' + (rr.compactText || rr.text || ''), state.categories, state.settings.learned);
        go('/home');
        setTimeout(function () {
          openSheet({
            kind: 'expense', amountStr: C.fmtCents(rr.amount, { group: false }),
            merchant: rr.merchant || '', source: 'ocr', cat: guess.catId || ''
          });
        }, 90);
        break;
      }
      case 'paste-clipboard':
        pasteClipboard();
        break;
      default:
        break;
    }
  }

  function pasteClipboardInSheet() {    if (!navigator.clipboard || !navigator.clipboard.readText) { toast('这个浏览器不让读剪贴板'); return; }
    navigator.clipboard.readText().then(function (t) {
      var picked = C.pickAmountFromText(t);
      if (!picked.amount) { toast('剪贴板里没找到金额'); return; }
      if (ui.draft) { ui.draft.amountStr = C.fmtCents(picked.amount, { group: false }); paintAmount(); }
      toast('已读取 ' + money(picked.amount));
    }).catch(function () { toast('读取剪贴板被拒绝'); });
  }

  function onChange(e) {
    var t = e.target;
    if (!t) return;
    var act = t.getAttribute && t.getAttribute('data-act');
    if (act === 'toggle-import') {
      var idx = Number(t.getAttribute('data-idx'));
      if (ui.importItems && ui.importItems[idx]) ui.importItems[idx].selected = t.checked;
      renderImportPreview();
      return;
    }
    if (act === 'set-import-cat') {
      var i = Number(t.getAttribute('data-idx'));
      if (ui.importItems && ui.importItems[i]) ui.importItems[i].cat = t.value;
      return;
    }
    if (t.id === 'billFile') {
      handleBillFiles(t.files);
      t.value = '';
      return;
    }
    if (t.id === 'ocrFile') {
      if (t.files && t.files[0]) runOcr(t.files[0]);
      t.value = '';
      return;
    }
  }

  function onInput(e) {
    var t = e.target;
    if (!t) return;
    if (t.id === 'ledgerSearch') {
      ui.filter.q = t.value;
      renderLedger();
      return;
    }
    if (!ui.draft) return;
    if (t.id === 'draftNote') ui.draft.note = t.value;
    else if (t.id === 'draftMerchant') ui.draft.merchant = t.value;
    else if (t.id === 'draftAccount') ui.draft.account = t.value;
    else if (t.id === 'draftDate') ui.draft.date = t.value;
  }

  /* ------------------------------ 启动 ------------------------------ */
  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js').catch(function (e) { console.warn('SW 注册失败', e); });
    });
  }

  function boot() {
    load();
    document.addEventListener('click', onClick);
    document.addEventListener('change', onChange);
    document.addEventListener('input', onInput);
    document.addEventListener('ocr-ready', function () {
      if (ui.route === '/ocr' || ui.route === '/settings') render();
    });
    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('beforeunload', function () {
      clearTimeout(saveTimer);
      try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
    });

    var parsed = parseHash();
    if (parsed.path === '/add') {
      handleQuickLink(parsed.params);
      try { history.replaceState(null, '', '#/home'); } catch (e) { /* ignore */ }
      ui.route = '/home';
    } else {
      ui.route = parsed.path;
    }
    render();

    // 数据保护：请求持久化存储（支持的浏览器会尽量不清理）
    try {
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
    } catch (e) { /* ignore */ }

    registerSW();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  // 暴露少量接口，便于调试/测试
  window.LedgerApp = {
    getState: function () { return state; },
    openSheet: openSheet,
    render: render,
    go: go,
    exportBackup: exportBackup
  };
})();
