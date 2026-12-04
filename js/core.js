/*!
 * 随手账 · core.js
 * 纯逻辑：金额、日期、周期汇总、账单 CSV 解析、截图取数、自动分类。
 * 浏览器挂到 window.LedgerCore；Node 里可 require（便于跑单元测试）。
 * 所有金额一律用「分」的整数存储，避免浮点误差。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LedgerCore = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* ------------------------------------------------------------------ *
   * 默认分类 / 标签
   * 分类只放真正高频的几项，保持界面简洁；用户可在设置里增删改。
   * ------------------------------------------------------------------ */
  var DEFAULT_CATEGORIES = [
    { id: 'c_daily', name: '日常必需', color: '#3B82F6', kind: 'expense' },
    { id: 'c_fun', name: '吃喝玩乐', color: '#F59E0B', kind: 'expense' },
    { id: 'c_salary', name: '工资', color: '#10B981', kind: 'income' },
    { id: 'c_other_in', name: '其他收入', color: '#14B8A6', kind: 'income' }
  ];

  var DEFAULT_TAGS = [
    { id: 't_impulse', name: '冲动消费', color: '#EF4444' },
    { id: 't_need', name: '必需', color: '#6B7280' }
  ];

  /* 关键词 → 分类名。用于账单导入/截图识别时猜类。 */
  var KEYWORDS = {
    '吃喝玩乐': [
      '美团', '饿了么', '外卖', '餐厅', '餐饮', '饭店', '咖啡', '星巴克', '瑞幸', '奶茶', '喜茶',
      '蜜雪', '肯德基', '麦当劳', '汉堡', '海底捞', '火锅', '烧烤', '串', '面馆', '小吃', '食堂',
      '电影', '影院', '游戏', 'KTV', 'ktv', '酒吧', '酒类', '旅游', '酒店', '民宿', '门票', '景区',
      '健身', '球馆', '剧本杀', '密室', '桌游', '网咖', '面包', '蛋糕', '甜品', '披萨', '寿司',
      '便利店', '果切', '零食', '饮料', '烧烤', '乐园', '音乐', '演出', '会员'
    ],
    '日常必需': [
      '超市', '沃尔玛', '永辉', '盒马', '华润', '菜市场', '生鲜', '买菜', '京东', '淘宝', '天猫',
      '拼多多', '日用', '洗衣', '纸巾', '牙膏', '洗发', '话费', '充值', '水费', '电费', '燃气',
      '物业', '房租', '租金', '地铁', '公交', '打车', '滴滴', '高铁', '火车', '机票', '加油',
      '停车', '充电', '药', '医院', '挂号', '体检', '快递', '顺丰', '学费', '文具', '打印',
      '维修', '理发', '剪发', '家政', '保洁', '社保', '医保', '税', '学费', '日用百货'
    ],
    '工资': ['工资', '薪资', '薪', '代发', '劳务', '薪金'],
    '其他收入': ['奖金', '红包', '转账', '退款', '报销', '利息', '分红', '收益', '结算', '返现']
  };

  /* ------------------------------------------------------------------ *
   * 1. 金额
   * ------------------------------------------------------------------ */
  function toCents(input) {
    if (input === null || input === undefined || input === '') return 0;
    if (typeof input === 'number') {
      return isFinite(input) ? Math.round(input * 100) : 0;
    }
    var s = String(input);
    var neg = /-/.test(s.replace(/[^\d.\-]/g, '').charAt(0)) || /^[^0-9]*-\s*\d/.test(s) || /^\s*\(.*\)\s*$/.test(s);
    s = s.replace(/[^\d.]/g, '');
    if (!s) return 0;
    var parts = s.split('.');
    var intPart = parts[0] || '0';
    var fracPart = parts.length > 1 ? parts[1] : '';
    var frac = (fracPart + '00').slice(0, 2);
    var carry = fracPart.length > 2 && parseInt(fracPart.charAt(2), 10) >= 5 ? 1 : 0;
    var cents = parseInt(intPart, 10) * 100 + parseInt(frac, 10) + carry;
    if (!isFinite(cents)) return 0;
    return neg ? -cents : cents;
  }

  function fmtCents(cents, opts) {
    opts = opts || {};
    var n = Math.round(Number(cents) || 0);
    var neg = n < 0;
    var abs = Math.abs(n);
    var yuan = Math.floor(abs / 100);
    var frac = abs % 100;
    var s = String(yuan);
    if (opts.group !== false) s = s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    if (!(opts.trim && frac === 0)) s = s + '.' + (frac < 10 ? '0' + frac : String(frac));
    if (neg) return '-' + s;
    return (opts.plus ? '+' : '') + s;
  }

  function fmtMoney(cents, opts) {
    return '¥' + fmtCents(Math.abs(Math.round(Number(cents) || 0)), opts);
  }

  /* 金额输入串 → 规范化显示（千分位，最多两位小数）*/
  function fmtAmountInput(str) {
    str = String(str || '').replace(/[^\d.]/g, '');
    if (!str) return '';
    var dot = str.indexOf('.');
    var intPart = dot === -1 ? str : str.slice(0, dot);
    var frac = dot === -1 ? '' : str.slice(dot + 1).replace(/\./g, '').slice(0, 2);
    intPart = intPart.replace(/^0+(?=\d)/, '');
    var grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return dot === -1 ? grouped : grouped + '.' + frac;
  }

  /* ------------------------------------------------------------------ *
   * 2. 日期（全部按本地时区，日期键统一 YYYY-MM-DD）
   * ------------------------------------------------------------------ */
  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function toDateKey(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function todayKey(now) {
    return toDateKey(now ? new Date(now) : new Date());
  }

  function parseDateKey(s) {
    if (s instanceof Date) return new Date(s.getFullYear(), s.getMonth(), s.getDate());
    var m = String(s || '').match(/(\d{4})\s*[-/年.]\s*(\d{1,2})\s*[-/月.]\s*(\d{1,2})/);
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return isNaN(d.getTime()) ? null : d;
  }

  function parseDateTime(s) {
    var d = parseDateKey(s);
    if (!d) return null;
    var m = String(s).match(/(\d{1,2}):(\d{2})(:(\d{2}))?/);
    if (m) d.setHours(Number(m[1]), Number(m[2]), m[4] ? Number(m[4]) : 0, 0);
    return d;
  }

  function addDays(d, n) {
    var x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    x.setDate(x.getDate() + n);
    return x;
  }

  function addMonths(d, n) {
    var x = new Date(d.getFullYear(), d.getMonth(), 1);
    x.setMonth(x.getMonth() + n);
    return x;
  }

  function startOfWeek(d, weekStart) {
    weekStart = weekStart === undefined ? 1 : weekStart;
    var x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    var diff = (x.getDay() - weekStart + 7) % 7;
    return addDays(x, -diff);
  }

  function startOfMonth(d) { return new Date(d.getFullYear(), d.getMonth(), 1); }
  function startOfYear(d) { return new Date(d.getFullYear(), 0, 1); }

  function inRange(key, range) {
    if (!key) return false;
    if (range.startKey && key < range.startKey) return false;
    if (range.endKey && key > range.endKey) return false;
    return true;
  }

  var WEEKDAY = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  function humanDay(key, nowKey) {
    nowKey = nowKey || todayKey();
    var t = parseDateKey(nowKey);
    if (key === nowKey) return '今天';
    if (key === toDateKey(addDays(t, -1))) return '昨天';
    if (key === toDateKey(addDays(t, -2))) return '前天';
    var d = parseDateKey(key);
    if (!d) return key;
    var sameYear = d.getFullYear() === t.getFullYear();
    return (sameYear ? '' : d.getFullYear() + '年') + (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }

  /* 周期区间：周 / 月 / 年，end 为闭区间键 */
  function periodRange(period, anchor, weekStart) {
    var d = parseDateKey(anchor) || parseDateKey(todayKey());
    var start, end, label, shortLabel;
    if (period === 'week') {
      start = startOfWeek(d, weekStart);
      end = addDays(start, 6);
      var e1 = addDays(start, 6);
      var sameMonth = start.getMonth() === e1.getMonth();
      label = (start.getFullYear() !== e1.getFullYear() ? start.getFullYear() + '年' : '') +
        (start.getMonth() + 1) + '月' + start.getDate() + '日 – ' +
        (sameMonth ? '' : (e1.getMonth() + 1) + '月') + e1.getDate() + '日';
      shortLabel = (start.getMonth() + 1) + '/' + start.getDate();
    } else if (period === 'year') {
      start = startOfYear(d);
      end = new Date(d.getFullYear(), 11, 31);
      label = d.getFullYear() + '年';
      shortLabel = String(d.getFullYear()).slice(2) + '年';
    } else {
      start = startOfMonth(d);
      end = new Date(d.getFullYear(), d.getMonth() + 1, 0);
      label = d.getFullYear() + '年' + (d.getMonth() + 1) + '月';
      shortLabel = (d.getMonth() + 1) + '月';
    }
    return {
      period: period,
      start: start,
      end: end,
      anchor: toDateKey(start),
      startKey: toDateKey(start),
      endKey: toDateKey(end),
      label: label,
      shortLabel: shortLabel
    };
  }

  function shiftPeriod(period, anchor, delta, weekStart) {
    var d = parseDateKey(anchor) || parseDateKey(todayKey());
    var next;
    if (period === 'week') next = addDays(startOfWeek(d, weekStart), delta * 7);
    else if (period === 'year') next = new Date(d.getFullYear() + delta, 0, 1);
    else next = addMonths(d, delta);
    return toDateKey(next);
  }

  /* ------------------------------------------------------------------ *
   * 3. 记录聚合
   * ------------------------------------------------------------------ */
  function sortDesc(list) {
    return list.slice().sort(function (a, b) {
      var ak = (a.date || '') + ' ' + (a.time || '');
      var bk = (b.date || '') + ' ' + (b.time || '');
      if (ak === bk) return (b.createdAt || 0) - (a.createdAt || 0);
      return ak < bk ? 1 : -1;
    });
  }

  function filterRecords(records, q) {
    q = q || {};
    var tags = q.tags || [];
    var out = [];
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (q.startKey && r.date < q.startKey) continue;
      if (q.endKey && r.date > q.endKey) continue;
      if (q.type && r.type !== q.type) continue;
      if (q.cat && r.cat !== q.cat) continue;
      if (q.catGroup === 'expense' && r.type !== 'expense') continue;
      if (tags.length) {
        var rt = r.tags || [];
        var hit = false;
        for (var j = 0; j < tags.length; j++) if (rt.indexOf(tags[j]) !== -1) { hit = true; break; }
        if (!hit) continue;
      }
      if (q.untagged && (r.tags || []).length) continue;
      if (q.q) {
        var hay = ((r.note || '') + ' ' + (r.merchant || '') + ' ' + (r.source || '')).toLowerCase();
        if (hay.indexOf(String(q.q).toLowerCase()) === -1) continue;
      }
      out.push(r);
    }
    return out;
  }

  function summarize(records, range) {
    var res = {
      expense: 0, income: 0, count: 0,
      byCat: {}, byTag: {}, byDay: {}, byMerchant: {}, merchants: []
    };
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (range && !inRange(r.date, range)) continue;
      if (r.type !== 'expense' && r.type !== 'income') continue;
      var amt = Math.abs(r.amount || 0);
      res.count++;
      if (r.type === 'expense') res.expense += amt; else res.income += amt;

      var c = res.byCat[r.cat] || (res.byCat[r.cat] = { expense: 0, income: 0, count: 0 });
      c[r.type] += amt;
      c.count++;

      var day = res.byDay[r.date] || (res.byDay[r.date] = { expense: 0, income: 0 });
      day[r.type] += amt;

      var tg = r.tags || [];
      for (var j = 0; j < tg.length; j++) res.byTag[tg[j]] = (res.byTag[tg[j]] || 0) + amt;

      if (r.merchant) {
        var mKey = r.merchant;
        res.byMerchant[mKey] = (res.byMerchant[mKey] || 0) + amt;
      }
    }
    res.net = res.income - res.expense;
    return res;
  }

  function seriesByPeriod(records, period, anchor, count, weekStart) {
    var out = [];
    var cur = anchor;
    for (var i = count - 1; i >= 0; i--) {
      var range = periodRange(period, cur, weekStart);
      var s = summarize(records, range);
      out.push({
        startKey: range.startKey,
        endKey: range.endKey,
        label: range.shortLabel,
        fullLabel: range.label,
        expense: s.expense,
        income: s.income,
        count: s.count
      });
      cur = shiftPeriod(period, range.anchor, -1, weekStart);
    }
    out.reverse(); // 收集时是由近及远，展示要按时间正序
    return out;
  }

  function groupByDay(records, nowKey) {
    var map = {}, order = [];
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (!map[r.date]) { map[r.date] = { date: r.date, items: [], expense: 0, income: 0 }; order.push(r.date); }
      map[r.date].items.push(r);
      if (r.type === 'expense') map[r.date].expense += Math.abs(r.amount || 0);
      else if (r.type === 'income') map[r.date].income += Math.abs(r.amount || 0);
    }
    order.sort(function (a, b) { return a < b ? 1 : -1; });
    return order.map(function (k) {
      var g = map[k];
      g.items = sortDesc(g.items);
      g.label = humanDay(k, nowKey);
      return g;
    });
  }

  /* ------------------------------------------------------------------ *
   * 4. 储蓄（与支出完全分开的独立账本）
   *   entry: { id, date, time, direction: 'in'|'out', amount(分,正数), account, note }
   *   net = 存入 - 取出；跨月/跨年的「增加」即净额。
   * ------------------------------------------------------------------ */
  function savingsSummary(savings, range) {
    var res = { in: 0, out: 0, net: 0, count: 0 };
    for (var i = 0; i < savings.length; i++) {
      var s = savings[i];
      if (range && !inRange(s.date, range)) continue;
      var amt = Math.abs(s.amount || 0);
      if (s.direction === 'out') res.out += amt; else res.in += amt;
      res.count++;
    }
    res.net = res.in - res.out;
    return res;
  }

  function savingsTotal(savings) {
    var t = 0;
    for (var i = 0; i < savings.length; i++) {
      var s = savings[i];
      t += (s.direction === 'out' ? -1 : 1) * Math.abs(s.amount || 0);
    }
    return t;
  }

  /* 最近 months 个月的储蓄序列（含累计），endAnchor 为所在月 */
  function savingsSeries(savings, months, anchor, weekStart) {
    var anchorKey = anchor || todayKey();
    var list = [];
    var cur = anchorKey;
    for (var i = months - 1; i >= 0; i--) {
      var r = periodRange('month', cur, weekStart);
      var s = savingsSummary(savings, r);
      list.push({ key: r.startKey.slice(0, 7), label: r.shortLabel, fullLabel: r.label, in: s.in, out: s.out, net: s.net });
      cur = shiftPeriod('month', r.anchor, -1, weekStart);
    }
    list.reverse(); // 由近及远收集 → 正序
    // 累计：窗口之前的历史先累加
    var base = 0;
    var firstKey = list.length ? list[0].key : '9999-12';
    for (var k = 0; k < savings.length; k++) {
      var sv = savings[k];
      if (String(sv.date).slice(0, 7) < firstKey) {
        base += (sv.direction === 'out' ? -1 : 1) * Math.abs(sv.amount || 0);
      }
    }
    var run = base;
    for (var m = 0; m < list.length; m++) {
      run += list[m].net;
      list[m].cumulative = run;
    }
    return list;
  }

  /* ------------------------------------------------------------------ *
   * 5. CSV / 账单解析
   * ------------------------------------------------------------------ */
  function splitCsv(text, delim) {
    var rows = [];
    var row = [];
    var field = '';
    var inQuotes = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      if (inQuotes) {
        if (ch === '"') {
          if (text.charAt(i + 1) === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else field += ch;
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === delim) {
        row.push(field); field = '';
      } else if (ch === '\n') {
        row.push(field); field = '';
        rows.push(row); row = [];
      } else if (ch === '\r') {
        // 忽略，等 \n
      } else {
        field += ch;
      }
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows;
  }

  function normHeader(h) {
    return String(h || '')
      .replace(/[\s\u00a0]/g, '')
      .replace(/[（）()]/g, '')
      .replace(/["']/g, '')
      .trim();
  }

  function findIdx(headers, names) {
    for (var i = 0; i < headers.length; i++) {
      for (var j = 0; j < names.length; j++) {
        if (headers[i] === names[j]) return i;
      }
    }
    for (var k = 0; k < headers.length; k++) {
      for (var m = 0; m < names.length; m++) {
        if (headers[k].indexOf(names[m]) !== -1) return k;
      }
    }
    return -1;
  }

  var SKIP_STATUS = /关闭|已退款|退款成功|全额退款|交易失败|已撤销|失败|待付款|已关闭/;

  /**
   * 解析微信 / 支付宝导出的账单文本。
   * 返回 { platform, records, skipped, meta }
   * record: { date, time, amount(分), type:'expense'|'income', merchant, goods,
   *           status, tradeNo, payMethod, note, importKey }
   */
  function parseBillText(text) {
    var raw = String(text || '').replace(/^\uFEFF/, '');
    var lines = raw.split(/\r?\n/);
    var headerIdx = -1;
    for (var i = 0; i < Math.min(lines.length, 60); i++) {
      if (lines[i].indexOf('收/支') !== -1) { headerIdx = i; break; }
    }
    if (headerIdx === -1) {
      return { platform: 'unknown', records: [], skipped: 0, error: '没找到账单表头（需要含「收/支」列）' };
    }
    var delim = (lines[headerIdx].split('\t').length > lines[headerIdx].split(',').length) ? '\t' : ',';
    var rows = splitCsv(lines.slice(headerIdx).join('\n'), delim);
    if (!rows.length) return { platform: 'unknown', records: [], skipped: 0, error: '表头解析失败' };

    var headers = rows[0].map(normHeader);
    var idx = {
      time: findIdx(headers, ['交易时间', '付款时间', '交易创建时间', '创建时间']),
      type: findIdx(headers, ['收/支', '收支']),
      amount: findIdx(headers, ['金额元', '金额', '发生金额']),
      merchant: findIdx(headers, ['交易对方', '商家名称', '对方']),
      goods: findIdx(headers, ['商品', '商品名称', '商品说明']),
      status: findIdx(headers, ['当前状态', '交易状态', '状态']),
      tradeNo: findIdx(headers, ['交易单号', '交易号', '订单号']),
      payMethod: findIdx(headers, ['支付方式', '收/付款方式', '付款方式']),
      note: findIdx(headers, ['备注'])
    };
    if (idx.time === -1 || idx.amount === -1 || idx.type === -1) {
      return { platform: 'unknown', records: [], skipped: 0, error: '缺少必要列（交易时间 / 收/支 / 金额）' };
    }

    var platform = headers.indexOf('交易单号') !== -1 ? 'wechat' : (headers.indexOf('交易号') !== -1 ? 'alipay' : 'bill');
    var records = [];
    var skipped = 0;

    for (var r = 1; r < rows.length; r++) {
      var cells = rows[r];
      if (!cells || cells.length < 4) continue;
      var joined = cells.join('');
      if (/^-{3,}/.test(joined) || /^共\d+笔/.test(joined) || joined.indexOf('明细列表') !== -1) continue;

      var timeStr = String(cells[idx.time] || '').trim();
      if (!/^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(timeStr)) continue;

      var typeStr = String(cells[idx.type] || '').trim();
      var type = typeStr === '支出' ? 'expense' : typeStr === '收入' ? 'income' : '';
      if (!type) { skipped++; continue; }

      var amountRaw = String(cells[idx.amount] || '').replace(/[¥￥,\s]/g, '');
      var amount = Math.abs(toCents(amountRaw));
      if (!amount) { skipped++; continue; }

      var status = idx.status !== -1 ? String(cells[idx.status] || '').trim() : '';
      if (status && SKIP_STATUS.test(status)) { skipped++; continue; }

      var tradeNo = idx.tradeNo !== -1 ? String(cells[idx.tradeNo] || '').trim().replace(/^["']|["']$/g, '') : '';
      var merchant = idx.merchant !== -1 ? String(cells[idx.merchant] || '').trim() : '';
      var goods = idx.goods !== -1 ? String(cells[idx.goods] || '').trim() : '';
      var note = idx.note !== -1 ? String(cells[idx.note] || '').trim() : '';
      if (note === '/') note = '';

      var dt = parseDateTime(timeStr) || parseDateKey(timeStr);
      var date = toDateKey(dt);
      var time = pad2(dt.getHours()) + ':' + pad2(dt.getMinutes());

      records.push({
        date: date,
        time: time,
        amount: amount,
        type: type,
        merchant: merchant && merchant !== '/' ? merchant : '',
        goods: goods && goods !== '/' ? goods : '',
        status: status,
        tradeNo: tradeNo,
        payMethod: idx.payMethod !== -1 ? String(cells[idx.payMethod] || '').trim() : '',
        note: note,
        importKey: platform + ':' + (tradeNo || hashKey([date, time, amount, merchant].join('|')))
      });
    }

    var meta = { account: '', period: '' };
    var head = lines.slice(0, headerIdx).join('\n');
    var acc = head.match(/(?:微信昵称|账号|账户)\s*[:：]\s*\[?([^\]\n]+)\]?/);
    if (acc) meta.account = acc[1].trim();
    var per = head.match(/(?:起始时间|起始日期)\s*[:：]?\s*\[?([\d\-: ]+)\]?/);
    if (per) meta.period = per[1].trim();

    return { platform: platform, records: records, skipped: skipped, meta: meta };
  }

  /* 浏览器里从 ArrayBuffer 解码：优先 UTF-8，失败回退 GBK（支付宝账单是 GBK） */
  function decodeBillBuffer(buffer) {
    var bytes = new Uint8Array(buffer);
    if (bytes.length > 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
      return new TextDecoder('utf-8').decode(bytes.subarray(3));
    }
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (e) {
      try { return new TextDecoder('gbk').decode(bytes); } catch (e2) { return new TextDecoder('utf-8').decode(bytes); }
    }
  }

  /* ------------------------------------------------------------------ *
   * 6. 截图取数（给 OCR 结果排序，挑出「金额」）
   *   words: [{ text, x0, y0, x1, y1, conf }]（Tesseract 的 word 级结果）
   * ------------------------------------------------------------------ */
  var AMOUNT_RE = /-?\d{1,7}(?:[.,]\d{1,2})?/g;

  function groupLines(words) {
    var sorted = words.slice().sort(function (a, b) { return (a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2; });
    var lines = [];
    for (var i = 0; i < sorted.length; i++) {
      var w = sorted[i];
      var cy = (w.y0 + w.y1) / 2;
      var h = Math.max(1, w.y1 - w.y0);
      var last = lines[lines.length - 1];
      if (last && Math.abs(cy - last.cy) < h * 0.65) {
        last.words.push(w);
        last.cy = (last.cy * (last.words.length - 1) + cy) / last.words.length;
      } else {
        lines.push({ cy: cy, words: [w] });
      }
    }
    lines.forEach(function (l) {
      l.words.sort(function (a, b) { return a.x0 - b.x0; });
      l.text = l.words.map(function (w) { return w.text; }).join('');
      l.height = Math.max.apply(null, l.words.map(function (w) { return w.y1 - w.y0; }));
      l.x0 = Math.min.apply(null, l.words.map(function (w) { return w.x0; }));
      l.x1 = Math.max.apply(null, l.words.map(function (w) { return w.x1; }));
    });
    return lines;
  }

  function hasCurrency(s) { return /[¥￥$]/.test(s) || /元/.test(s); }

  function scoreNumber(num, word, line, maxH) {
    var score = 0;
    var h = Math.max(1, word.y1 - word.y0);
    score += (h / maxH) * 5;                       // 字号越大越可能是主金额
    if (hasCurrency(word.text)) score += 3.2;
    else if (line && /[¥￥]/.test(line.text)) score += 1.6;
    if (line && /(支付金额|实付|付款|收款|合计|金额|总计|订单金额)/.test(line.text)) score += 1.5;
    var digits = num.replace(/[^\d]/g, '');
    if (digits.length >= 9) score -= 6;            // 订单号 / 流水号
    if (digits.length > 7) score -= 3;
    if (/^\d{4}[-/年]\d{1,2}[-/月]\d{1,2}$/.test(num)) score -= 5;
    if (line && /\d{1,2}:\d{2}/.test(line.text)) score -= 2.5;
    if (line && /(余额|积分|优惠|折扣|立减|红包|手续费)/.test(line.text)) score -= 1.2;
    if (num.indexOf('.') === -1) score -= 0.9;     // 支付金额一般带两位小数
    var v = Math.abs(toCents(num));
    if (v <= 0 || v > 100000000) score -= 8;       // 超过 100 万元基本不是
    return score;
  }

  function pickAmount(words, opts) {
    opts = opts || {};
    if (!words || !words.length) return { amount: 0, raw: '', score: 0, lines: [] };
    var lines = groupLines(words);
    var maxH = 1;
    lines.forEach(function (l) { if (l.height > maxH) maxH = l.height; });

    var best = null;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      for (var j = 0; j < line.words.length; j++) {
        var w = line.words[j];
        var m;
        AMOUNT_RE.lastIndex = 0;
        while ((m = AMOUNT_RE.exec(w.text)) !== null) {
          var num = m[0];
          if (!/\d/.test(num)) continue;
          // 夹在长数字/字母串里的不要（如 4200001AB2024...）
          if (/[0-9A-Za-z]{12,}/.test(w.text)) continue;
          var sc = scoreNumber(num, w, line, maxH);
          if (!best || sc > best.score) {
            best = { amount: Math.abs(toCents(num)), raw: num, score: sc, text: w.text, line: line.text };
          }
        }
      }
    }
    if (!best) return { amount: 0, raw: '', score: 0, lines: lines, merchant: guessMerchant(lines) };
    return {
      amount: best.amount,
      raw: best.raw,
      score: best.score,
      text: best.text,
      line: best.line,
      lines: lines,
      merchant: guessMerchant(lines)
    };
  }

  function guessMerchant(lines) {
    var i, l;
    for (i = 0; i < lines.length; i++) {
      l = lines[i];
      var m = l.text.match(/(?:收款方|收款人|商户全称|商户名称|付款给|对方)\s*[:：]?\s*([^\s:：]{2,20})/);
      if (m) return m[1].replace(/[，,。]$/, '');
    }
    // 退一步：找一行只有中文/字母、不含数字、不是常见按钮文案的短行
    var black = /(微信支付|支付宝|支付成功|付款成功|完成|确定|返回|账单|详情|零钱|余额|银行卡|信用卡|花呗|立即|查看|订单|评价)/;
    var cands = [];
    for (i = 0; i < lines.length; i++) {
      l = lines[i];
      var t = (l.text || '').trim();
      if (t.length < 2 || t.length > 18) continue;
      if (/\d/.test(t)) continue;
      if (black.test(t)) continue;
      cands.push({ t: t, h: l.height });
    }
    cands.sort(function (a, b) { return b.h - a.h; });
    return cands.length ? cands[0].t : '';
  }

  /* 只有纯文本（没有坐标）时的兜底取数 */
  function pickAmountFromText(text) {
    var lines = String(text || '').split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
    var best = null;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var m = line.match(/[¥￥]\s*(-?\d{1,7}(?:[.,]\d{1,2})?)/);
      if (m) {
        var sc = 6 + (/元/.test(line) ? 0.5 : 0);
        if (!best || sc > best.score) best = { amount: Math.abs(toCents(m[1])), raw: m[1], score: sc, line: line };
      }
    }
    if (best) return best;
    for (var k = 0; k < lines.length; k++) {
      var l2 = lines[k];
      if (/(余额|积分|优惠|订单|单号|时间)/.test(l2)) continue;
      var m2 = l2.match(/(?:支付金额|实付|合计|金额)\D{0,4}(\d{1,7}(?:[.,]\d{1,2})?)/);
      if (m2) return { amount: Math.abs(toCents(m2[1])), raw: m2[1], score: 3, line: l2 };
    }
    return { amount: 0, raw: '', score: 0 };
  }

  /* ------------------------------------------------------------------ *
   * 7. 自动分类
   * ------------------------------------------------------------------ */
  function guessCategory(text, categories, learned) {
    text = String(text || '');
    categories = categories || DEFAULT_CATEGORIES;
    learned = learned || {};
    var compact = text.replace(/[\s\u00a0]+/g, ''); // OCR 常把「美团」识别成「美 团」
    function has(w) { return !!w && (text.indexOf(w) !== -1 || compact.indexOf(w) !== -1); }
    var i, name;

    for (var key in learned) {
      if (!Object.prototype.hasOwnProperty.call(learned, key)) continue;
      if (has(key)) {
        var cid = learned[key];
        for (i = 0; i < categories.length; i++) if (categories[i].id === cid) return { catId: cid, why: 'learned', keyword: key };
      }
    }

    var scores = {};
    for (name in KEYWORDS) {
      if (!Object.prototype.hasOwnProperty.call(KEYWORDS, name)) continue;
      var words = KEYWORDS[name];
      for (i = 0; i < words.length; i++) {
        if (has(words[i])) scores[name] = (scores[name] || 0) + words[i].length;
      }
    }
    var bestName = null, bestScore = 0;
    for (name in scores) {
      if (scores[name] > bestScore) { bestScore = scores[name]; bestName = name; }
    }
    if (bestName) {
      for (i = 0; i < categories.length; i++) {
        if (categories[i].name === bestName) return { catId: categories[i].id, why: 'keyword', keyword: bestName };
      }
    }
    var fallback = null;
    for (i = 0; i < categories.length; i++) {
      if (categories[i].kind === 'expense') { fallback = categories[i]; break; }
    }
    return { catId: fallback ? fallback.id : null, why: 'default' };
  }

  function guessIncomeCategory(text, categories) {
    categories = categories || DEFAULT_CATEGORIES;
    var salary = null, other = null, first = null;
    for (var i = 0; i < categories.length; i++) {
      var c = categories[i];
      if (c.kind !== 'income') continue;
      if (!first) first = c;
      if (c.name === '工资') salary = c;
      if (c.name === '其他收入') other = c;
    }
    var t = String(text || '');
    if (salary && /(工资|薪|代发|劳务)/.test(t)) return salary.id;
    if (other) return other.id;
    return first ? first.id : null;
  }

  /* ------------------------------------------------------------------ *
   * 8. 导入去重 / 杂项
   * ------------------------------------------------------------------ */
  function hashKey(str) {
    var h = 5381;
    str = String(str);
    for (var i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) & 0x7fffffff;
    return h.toString(36);
  }

  function uid(prefix) {
    var r;
    try {
      if (typeof crypto !== 'undefined' && crypto.randomUUID) r = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
    } catch (e) { /* ignore */ }
    if (!r) r = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    return (prefix || 'r') + '_' + r;
  }

  function sum(arr, fn) {
    var t = 0;
    for (var i = 0; i < arr.length; i++) t += fn ? fn(arr[i]) : arr[i];
    return t;
  }

  /* 导出 CSV（Excel / Numbers 可直接打开） */
  function recordsToCsv(records, categories, tags) {
    var catMap = {}, tagMap = {};
    (categories || []).forEach(function (c) { catMap[c.id] = c.name; });
    (tags || []).forEach(function (t) { tagMap[t.id] = t.name; });
    var head = ['日期', '时间', '类型', '金额', '分类', '标签', '商户', '备注', '来源'];
    var lines = [head.join(',')];
    sortDesc(records).forEach(function (r) {
      var row = [
        r.date, r.time || '', r.type === 'income' ? '收入' : '支出',
        fmtCents(Math.abs(r.amount || 0), { trim: false }),
        catMap[r.cat] || '',
        (r.tags || []).map(function (t) { return tagMap[t] || t; }).join('|'),
        r.merchant || '', (r.note || '').replace(/[\r\n,]/g, ' '), r.source || ''
      ];
      lines.push(row.map(function (v) {
        var s = String(v);
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(','));
    });
    return '\uFEFF' + lines.join('\r\n');
  }

  return {
    DEFAULT_CATEGORIES: DEFAULT_CATEGORIES,
    DEFAULT_TAGS: DEFAULT_TAGS,
    KEYWORDS: KEYWORDS,
    toCents: toCents,
    fmtCents: fmtCents,
    fmtMoney: fmtMoney,
    fmtAmountInput: fmtAmountInput,
    toDateKey: toDateKey,
    todayKey: todayKey,
    parseDateKey: parseDateKey,
    parseDateTime: parseDateTime,
    addDays: addDays,
    addMonths: addMonths,
    startOfWeek: startOfWeek,
    startOfMonth: startOfMonth,
    startOfYear: startOfYear,
    inRange: inRange,
    humanDay: humanDay,
    weekday: function (key) { var d = parseDateKey(key); return d ? WEEKDAY[d.getDay()] : ''; },
    periodRange: periodRange,
    shiftPeriod: shiftPeriod,
    sortDesc: sortDesc,
    filterRecords: filterRecords,
    summarize: summarize,
    seriesByPeriod: seriesByPeriod,
    groupByDay: groupByDay,
    savingsSummary: savingsSummary,
    savingsTotal: savingsTotal,
    savingsSeries: savingsSeries,
    splitCsv: splitCsv,
    parseBillText: parseBillText,
    decodeBillBuffer: decodeBillBuffer,
    groupLines: groupLines,
    pickAmount: pickAmount,
    pickAmountFromText: pickAmountFromText,
    guessCategory: guessCategory,
    guessIncomeCategory: guessIncomeCategory,
    hashKey: hashKey,
    uid: uid,
    sum: sum,
    recordsToCsv: recordsToCsv
  };
});
