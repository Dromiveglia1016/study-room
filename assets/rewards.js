/* ============================================================
   study room · rewards page
   多选一起兑 · 兑完还能接着兑 · 券包里能把用掉的券收起来
   ============================================================ */

const RW_MAX = 9;
const sel = Object.create(null);        // { vid: qty }，只是本页挑的数量，不写进账本

const $ = (id) => document.getElementById(id);
const num = (n) => Number(n) || 0;
const voucherOf = (vid) => VOUCHERS.find(v => v.id === vid) || { name: vid, cost: 0 };
const fmtDate = (ts) => {
  const d = new Date(ts || Date.now());
  return `${d.getMonth() + 1}/${d.getDate()}`;
};

function selCount() { return Object.values(sel).reduce((s, n) => s + n, 0); }
function selTotal() {
  return Object.entries(sel).reduce((s, [id, n]) => s + num(voucherOf(id).cost) * n, 0);
}
function clearSel() { Object.keys(sel).forEach(k => delete sel[k]); }

/* ---------------------------------------------------------- 顶部积分 */
function renderBalance() {
  $('bal').textContent = Store.points();
  const pending = Store.vouchers().filter(w => !w.used).length;
  $('balSub').textContent = pending ? `券包里还有 ${pending} 张没用` : '攒够了就兑，别只学不玩';
}

/* ---------------------------------------------------------- 券卡：加减数量 */
function renderTickets() {
  const host = $('tickets');
  host.innerHTML = VOUCHERS.map(v => {
    const n = sel[v.id] || 0;
    return `
    <article class="ticket ${n ? 'is-picked' : ''}" data-id="${v.id}">
      <div class="ticket__l">
        <p class="ticket__en">${v.en}</p>
        <h3 class="ticket__nm">${v.name}</h3>
        <p class="ticket__desc">${v.desc}</p>
      </div>
      <div class="ticket__r">
        <div class="ticket__cost">${v.cost}<small>积分</small></div>
        <div class="ticket__qty">
          <button class="qbtn" type="button" data-act="minus" aria-label="减一张" ${n ? '' : 'disabled'}>−</button>
          <b>${n}</b>
          <button class="qbtn" type="button" data-act="plus" aria-label="加一张" ${n >= RW_MAX ? 'disabled' : ''}>＋</button>
        </div>
      </div>
    </article>`;
  }).join('');

  host.onclick = (e) => {
    const btn = e.target.closest('.qbtn');
    if (!btn || btn.disabled) return;
    const id = btn.closest('.ticket').dataset.id;
    const cur = sel[id] || 0;
    const next = btn.dataset.act === 'plus' ? Math.min(RW_MAX, cur + 1) : Math.max(0, cur - 1);
    if (next) sel[id] = next; else delete sel[id];
    renderTickets();
    renderBar();
  };
}

/* ---------------------------------------------------------- 一起兑换条 */
function renderBar() {
  const host = $('bar');
  const count = selCount(), total = selTotal(), pts = Store.points();
  const short = Math.max(0, total - pts);
  host.className = 'rw__bar' + (count ? ' is-on' : '');
  host.innerHTML = `
    <div class="rw__bar__l">
      <b>${count ? `已挑 ${count} 张` : '还没挑券'}</b>
      <span>${count
        ? `共 <b>${total}</b> 积分 · 兑完还剩 ${Math.max(0, pts - total)}`
        : '挑好之后点右边「一起兑换」'}</span>
    </div>
    <div class="rw__bar__r">
      <button class="rw__clear" type="button" ${count ? '' : 'disabled'}>清空</button>
      <button class="rw__go" type="button" ${count && !short ? '' : 'disabled'}>
        ${short ? `还差 ${short} 积分` : `一起兑换${count ? ' · ' + count + ' 张' : ''} →`}
      </button>
    </div>`;

  host.onclick = (e) => {
    if (e.target.closest('.rw__clear')) {
      clearSel(); renderTickets(); renderBar(); return;
    }
    const go = e.target.closest('.rw__go');
    if (!go || go.disabled) return;
    const lines = Object.entries(sel)
      .map(([id, qty]) => ({ v: VOUCHERS.find(v => v.id === id), qty }))
      .filter(l => l.v);
    const r = Store.redeemMany(lines);
    if (!r.ok) {
      toast(r.reason === 'short' ? `积分不够，还差 ${r.short}` : '先挑几张券');
      return;
    }
    clearSel();
    toast(`兑换成功 · ${r.count} 张券已放进券包`);
    renderAll();
    refreshNav();
  };
}

/* ---------------------------------------------------------- 券包 */
function renderWallet() {
  const host = $('wallet');
  const list = Store.vouchers();
  const pending = list.filter(w => !w.used);
  const used = list.filter(w => w.used);
  $('walletCount').textContent = list.length
    ? `待用 ${pending.length} 张 · 已用 ${used.length} 张` : '';

  if (!list.length) {
    host.innerHTML = `<p class="wallet__empty">还没有券。学够了再来兑。</p>`;
    return;
  }

  const card = (w, isUsed) => {
    const v = voucherOf(w.vid);
    const when = isUsed
      ? `${fmtDate(w.usedAt)} 用过`
      : `${fmtDate(w.at)} 兑 · ${num(w.cost) || num(v.cost)} 积分`;
    return `
      <div class="vch ${isUsed ? 'is-used' : ''}" data-id="${w.id}">
        <div class="vch__main">
          <div class="vch__info"><b>${v.name}</b><i>${when}</i></div>
          <div class="vch__acts">
            ${isUsed
              ? `<button class="vch__mini" type="button" data-act="restore">恢复</button>`
              : `<button class="vch__use" type="button" data-act="use">去使用</button>`}
            <button class="vch__mini is-danger" type="button" data-act="delete">删掉</button>
          </div>
        </div>
        ${isUsed ? '' : `
        <div class="vch__ask" hidden>
          <p>这张券用掉了吗？</p>
          <div>
            <button class="vch__yes" type="button" data-act="used">用了，收起来</button>
            <button class="vch__no" type="button" data-act="keep">还没用，留着</button>
          </div>
        </div>`}
      </div>`;
  };

  host.innerHTML = `
    <div class="vch__group">
      <p class="vch__label">待使用 <b>${pending.length}</b></p>
      ${pending.length
        ? pending.map(w => card(w, false)).join('')
        : '<p class="vch__none">都用过啦，去兑新的吧。</p>'}
    </div>
    ${used.length ? `
      <details class="vch__used">
        <summary>已使用 ${used.length} 张 · 点开看</summary>
        <div class="vch__usedList">${used.map(w => card(w, true)).join('')}</div>
      </details>` : ''}`;

  host.onclick = (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const row = btn.closest('.vch');
    if (!row) return;
    const id = row.dataset.id;
    const act = btn.dataset.act;

    if (act === 'use') {
      const ask = row.querySelector('.vch__ask');
      host.querySelectorAll('.vch__ask').forEach(a => { if (a !== ask) a.hidden = true; });
      ask.hidden = !ask.hidden;
      return;
    }
    if (act === 'keep') { row.querySelector('.vch__ask').hidden = true; return; }
    if (act === 'used') {
      Store.setVoucherUsed(id, true);
      toast('收好了 · 在下方「已使用」里能找到');
      renderAll(); refreshNav(); return;
    }
    if (act === 'restore') {
      Store.setVoucherUsed(id, false);
      toast('放回待使用了');
      renderAll(); refreshNav(); return;
    }
    if (act === 'delete') {
      if (!confirm('确定删掉这张券？积分不会退回。')) return;
      Store.removeVoucher(id);
      toast('已删掉');
      renderAll(); refreshNav();
    }
  };
}

function renderAll() { renderBalance(); renderTickets(); renderBar(); renderWallet(); }

document.addEventListener('DOMContentLoaded', () => {
  mountNav('rewards');
  renderAll();
  addEventListener('store:change', e => {
    if (e.detail && e.detail.source === 'local') return;
    renderAll();
    refreshNav();
  });
});
