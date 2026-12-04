/* ============================================================
   study room · store
   时间就是货币：下单 = 承诺一段学习时长
   ============================================================ */

const KEY = 'studyroom.v2';

const Store = (() => {
  const MAX_QTY = 9;

  /* 学习打卡表：课程 id → 完成时间戳。
     值 0 = 从原表导入的「已完成」，没有具体时间；正常打卡写 Date.now()。
     跟着 snapshot/replace 一起走，所以打包带走和云同步会自动带上打卡进度。 */
  const SEED_CHECK = (() => {
    const s = {};
    for (let i = 1; i <= 9; i++) s['m' + i] = 0;   // 高数前 9 集，原表已打勾
    for (let i = 1; i <= 7; i++) s['p' + i] = 0;   // 政治前 7 集，原表已打勾
    return s;
  })();
  function cleanCheck(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...SEED_CHECK };
    const out = {};
    Object.keys(raw).forEach(k => {
      if (raw[k] === null || raw[k] === undefined || raw[k] === '') return;
      const v = +raw[k];
      if (Number.isFinite(v) && v >= 0) out[k] = v;
    });
    return out;
  }

  const blank = () => ({ v: 2, points: 0, orders: [], history: [], vouchers: [], cart: [], checklist: { ...SEED_CHECK }, updatedAt: 0 });
  const now = () => Date.now();
  const emit = (name, detail) => { try { dispatchEvent(new CustomEvent(name, { detail })); } catch (e) {} };

  /* 老数据、云端数据、其它标签页写进来的数据都从这里过一遍 */
  function normalize(raw) {
    const d = (raw && typeof raw === 'object') ? raw : {};
    return {
      v: 2,
      points: Number.isFinite(+d.points) ? Math.max(0, +d.points) : 0,
      orders: Array.isArray(d.orders) ? d.orders.filter(o => o && o.id && o.mid) : [],
      history: Array.isArray(d.history) ? d.history : [],
      vouchers: (Array.isArray(d.vouchers) ? d.vouchers : [])
        .filter(w => w && typeof w === 'object' && w.vid)
        .map((w, i) => ({
          // 老券没有 id / used 字段，这里补齐，保证能点「去使用」
          id: String(w.id || ('old' + (+w.at || 0) + '-' + i)),
          vid: String(w.vid),
          at: Number.isFinite(+w.at) ? +w.at : 0,
          cost: Number.isFinite(+w.cost) ? +w.cost : 0,
          used: !!w.used,
          usedAt: Number.isFinite(+w.usedAt) ? +w.usedAt : 0
        })),
      // 老数据是字符串数组，统一升级成 { id, qty }
      cart: (Array.isArray(d.cart) ? d.cart : [])
        .map(c => (typeof c === 'string' ? { id: c, qty: 1 } : c))
        .filter(c => c && c.id && MODULES.some(m => m.id === c.id))
        .map(c => ({ id: c.id, qty: Math.min(MAX_QTY, Math.max(1, parseInt(c.qty, 10) || 1)) })),
      checklist: cleanCheck(d.checklist),
      updatedAt: Number.isFinite(+d.updatedAt) ? +d.updatedAt : 0
    };
  }

  let db;
  try { db = normalize(JSON.parse(localStorage.getItem(KEY))); } catch (e) { db = blank(); }

  /* touch = 更新「最后修改时间」；notify = 通知 UI 和云同步 */
  function persist(touch = true, notify = true) {
    if (touch) db.updatedAt = now();
    try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) {}
    if (notify) {
      emit('store:change', { source: 'local' });
      emit('store:dirty', { source: 'local' });
    }
  }
  const save = () => persist(true, true);
  const snapshot = () => JSON.parse(JSON.stringify(db));
  const mark = (ts) => { db.updatedAt = ts; persist(false, false); };

  /* 云端/别的标签页的数据整包换进来，不再触发上传 */
  function replace(next, source = 'cloud') {
    db = normalize(next);
    persist(false, false);
    emit('store:change', { source });
  }

  /* 同一台设备开两个标签页时，数据保持一致 */
  addEventListener('storage', e => {
    if (e.key !== KEY || !e.newValue) return;
    try {
      const next = normalize(JSON.parse(e.newValue));
      if (JSON.stringify(next) === JSON.stringify(db)) return;
      db = next;
      emit('store:change', { source: 'storage' });
    } catch (err) {}
  });

  const line = (id) => db.cart.find(c => c.id === id) || null;
  const qty = (id) => { const l = line(id); return l ? l.qty : 0; };
  const inCart = (id) => qty(id) > 0;
  const cart = () => db.cart
    .map(c => { const m = MODULES.find(x => x.id === c.id); return m ? { ...m, qty: c.qty } : null; })
    .filter(Boolean);
  const cartCount = () => db.cart.reduce((s, c) => s + c.qty, 0);

  function add(id, n = 1) {
    if (!MODULES.some(m => m.id === id)) return 0;
    const l = line(id);
    if (l) l.qty = Math.min(MAX_QTY, l.qty + n);
    else db.cart.push({ id, qty: Math.min(MAX_QTY, Math.max(1, n)) });
    save();
    return qty(id);
  }
  function dec(id) {
    const l = line(id);
    if (!l) return 0;
    l.qty -= 1;
    if (l.qty <= 0) db.cart = db.cart.filter(c => c.id !== id);
    save();
    return qty(id);
  }
  function removeItem(id) { db.cart = db.cart.filter(c => c.id !== id); save(); }
  function toggleCart(id) { return inCart(id) ? (dec(id), 0) : add(id); }
  function clearCart() { db.cart = []; save(); }

  /* ---------- 订单 ---------- */
  const hasActive = (mid) => db.orders.some(o => o.mid === mid && !o.done);
  const activeOrders = () => db.orders.filter(o => !o.done);
  const runningOrder = () => db.orders.find(o => o.runningAt) || null;

  function checkout() {
    const list = cart();
    if (!list.length) return [];
    const made = [];
    // 每份都是一个独立的计时单：买两份就背两轮，各自结算
    list.forEach(m => {
      for (let i = 0; i < m.qty; i++) {
        made.push({
          id: 'o' + now().toString(36) + Math.random().toString(36).slice(2, 5),
          mid: m.id, target: m.min * 60, accum: 0, runningAt: null,
          done: false, createdAt: now(), settledAt: null, earned: 0, jumpAsks: 0,
          qty: m.qty, seq: i + 1
        });
      }
    });
    db.orders.push(...made);
    // 只有第一单自动开始计时，其余待命
    made[0].runningAt = now();
    db.cart = [];
    save();
    return made;
  }

  const elapsed = (o) => o.accum + (o.runningAt ? (now() - o.runningAt) / 1000 : 0);
  const reached = (o) => elapsed(o) >= o.target;

  function start(id) {
    const o = db.orders.find(x => x.id === id);
    if (!o || o.done) return;
    db.orders.forEach(x => { if (x.runningAt && x.id !== id) { x.accum += (now() - x.runningAt) / 1000; x.runningAt = null; } });
    if (!o.runningAt) o.runningAt = now();
    save();
  }
  function pause(id) {
    const o = db.orders.find(x => x.id === id);
    if (!o || !o.runningAt) return;
    o.accum += (now() - o.runningAt) / 1000;
    o.runningAt = null;
    save();
  }
  const isRunning = (id) => { const o = db.orders.find(x => x.id === id); return !!(o && o.runningAt); };

  function settle(id) {
    const o = db.orders.find(x => x.id === id);
    if (!o || o.done) return null;
    const spent = elapsed(o);
    if (spent < o.target) return null;
    if (o.runningAt) { o.accum = spent; o.runningAt = null; }
    // 一分钟一积分：按实际学了多久算，超出目标的部分也照样算
    const mins = Math.floor(spent / 60);
    o.earned = mins;
    o.done = true;
    o.settledAt = now();
    db.points += o.earned;
    const m = MODULES.find(x => x.id === o.mid) || { name: o.mid, catCn: '' };
    db.history.unshift({ mid: o.mid, name: m.name, cat: m.catCn, target: o.target, spent, pts: o.earned, at: now() });
    save();
    return { pts: o.earned, minutes: mins, spent };
  }

  function drop(id) {
    db.orders = db.orders.filter(o => o.id !== id);
    save();
  }

  /* 这一单已经问过几次「要不要看视频」，同一单最多打扰两次 */
  function noteJumpAsk(id) {
    const o = db.orders.find(x => x.id === id);
    if (!o) return 0;
    o.jumpAsks = Math.min(2, (o.jumpAsks || 0) + 1);
    save();
    return o.jumpAsks;
  }

  /* ---------- 学习打卡表 ---------- */
  const checklist = () => db.checklist;
  const isChecked = (id) => Object.prototype.hasOwnProperty.call(db.checklist, id);
  function checkSet(id, done) {
    if (!id) return false;
    if (done) db.checklist[id] = now();
    else delete db.checklist[id];
    save();
    return true;
  }
  function checkToggle(id) {
    const done = !isChecked(id);
    checkSet(id, done);
    return done;
  }

  /* ---------- 积分 / 券 ---------- */
  const points = () => db.points;
  const history = () => db.history;
  const vouchers = () => db.vouchers;

  /* 一次兑好几张：lines = [{ v, qty }]。
     只扣一次分、只写一次账本，生成 N 张各自独立的券（可以分别用掉/删掉）。 */
  function redeemMany(lines) {
    const items = (Array.isArray(lines) ? lines : [])
      .map(l => ({
        v: l && l.v,
        n: Math.max(1, Math.min(MAX_QTY * 3, Math.floor(+((l && l.qty) || 1)) || 1))
      }))
      .filter(l => l.v && Number.isFinite(+l.v.cost) && +l.v.cost >= 0);
    const count = items.reduce((s, l) => s + l.n, 0);
    const total = items.reduce((s, l) => s + (+l.v.cost) * l.n, 0);
    if (!count) return { ok: false, reason: 'empty', total: 0, short: 0 };
    if (db.points < total) return { ok: false, reason: 'short', total, short: total - db.points };

    db.points -= total;
    const t = now();
    const made = [];
    items.forEach(({ v, n }) => {
      for (let i = 0; i < n; i++) {
        made.push({
          id: 'w' + t.toString(36) + Math.random().toString(36).slice(2, 6),
          vid: v.id, at: t, cost: +v.cost, used: false, usedAt: 0
        });
      }
    });
    db.vouchers.unshift(...made);
    save();
    return { ok: true, count, total, made };
  }

  const redeem = (v) => redeemMany([{ v, qty: 1 }]).ok;

  /* 用掉 / 恢复 / 删掉一张券。标记「用了」只是把它收进已用区，不清数据。 */
  function setVoucherUsed(id, used) {
    const w = db.vouchers.find(x => x.id === id);
    if (!w) return false;
    w.used = !!used;
    w.usedAt = used ? now() : 0;
    save();
    return true;
  }
  function removeVoucher(id) {
    const before = db.vouchers.length;
    db.vouchers = db.vouchers.filter(x => x.id !== id);
    if (db.vouchers.length === before) return false;
    save();
    return true;
  }

  /* ---------- 统计 ---------- */
  function stats() {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const t0 = today.getTime();
    const doneToday = db.history.filter(h => h.at >= t0);
    const allMinutes = db.history.reduce((s, h) => s + h.spent, 0) / 60;
    const active = db.orders.filter(o => !o.done);
    // 今日学习 = 已结算 + 正在学的（和日历同一口径）
    const liveMin = active.reduce((s, o) => s + elapsed(o) / 60, 0);
    return {
      points: db.points,
      doneToday: doneToday.length,
      minToday: doneToday.reduce((s, h) => s + h.spent, 0) / 60 + liveMin,
      allMinutes,
      activeCount: active.length,
      streak: streakDays()
    };
  }

  function streakDays() {
    if (!db.history.length) return 0;
    const days = new Set(db.history.map(h => new Date(h.at).toDateString()));
    let n = 0; const d = new Date();
    for (;;) {
      if (days.has(d.toDateString())) { n++; d.setDate(d.getDate() - 1); }
      else break;
    }
    return n;
  }

  return {
    cart, cartCount, qty, inCart, add, dec, removeItem, toggleCart, clearCart, hasActive, MAX_QTY,
    activeOrders, runningOrder, checkout,
    elapsed, reached, start, pause, isRunning, settle, drop, noteJumpAsk,
    points, history, vouchers, redeem, redeemMany, setVoucherUsed, removeVoucher,
    checklist, isChecked, checkSet, checkToggle,
    stats, save,
    snapshot, replace, mark
  };
})();

/* ---------- 小工具 ---------- */
const fmtClock = (sec) => {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
  const mm = String(m).padStart(2, '0'), ss = String(s).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
};
const fmtMin = (sec) => {
  const m = Math.round(sec / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` : `${m}min`;
};
const hhmm = (ts) => {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
