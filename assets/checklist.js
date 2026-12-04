/* ============================================================
   study room · 学习打卡表页面
   两张表 → 章节分组 → 每集打卡，完成后记下时间戳
   ============================================================ */

(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let sheet = CHECK_SHEETS[0];
  let needle = '';
  let onlyUndone = false;

  const flatOf = (s) => checkFlat(s);
  const doneOf = (key) => {
    const v = Store.checklist()[key];
    return v !== undefined;
  };

  /* 完成时间：12月4日 14:32（title 里带完整年份） */
  function fmtStamp(ts) {
    const d = new Date(ts);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getMonth() + 1}月${d.getDate()}日 ${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  function fmtFull(ts) {
    const d = new Date(ts);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  /* 标题里的「第X章」前缀淡化，正文保持清晰；政治表不拆 */
  function titleHTML(t, chapter) {
    if (chapter && t.startsWith(chapter)) {
      return `<span class="ck__pre">${esc(chapter)}</span>${esc(t.slice(chapter.length).replace(/^\s+/, ''))}`;
    }
    return esc(t);
  }

  const TICK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5 9.5 18 20 6.5"/></svg>';

  function sheetFromHash() {
    const h = location.hash.replace('#', '');
    return CHECK_SHEETS.find(s => s.id === h) || CHECK_SHEETS[0];
  }

  /* ---------------------------------------------------------- 顶部两表切换 */
  function renderTabs() {
    $('tabs').innerHTML = CHECK_SHEETS.map(s => {
      const flat = flatOf(s);
      const done = flat.filter(it => doneOf(it.key)).length;
      return `<button class="ck__tab ${s.id === sheet.id ? 'is-on' : ''}" data-id="${s.id}" type="button">
        <span><b>${esc(s.tab)}</b><small>${esc(s.sub)}</small></span>
        <em>${done} / ${s.total}</em>
      </button>`;
    }).join('');
  }

  /* ---------------------------------------------------------- 统计与进度 */
  function renderStats() {
    const flat = flatOf(sheet);
    const total = flat.length;
    const done = flat.filter(it => doneOf(it.key)).length;
    const pct = total ? (done / total * 100) : 0;
    $('stTotal').textContent = total;
    $('stDone').textContent = done;
    $('stLeft').textContent = total - done;
    $('stPct').textContent = (pct < 10 && pct > 0) ? pct.toFixed(1) + '%' : Math.round(pct) + '%';
    $('stBar').style.width = pct + '%';
  }

  /* ---------------------------------------------------------- 章节快捷跳转 */
  function renderJump() {
    const flat = flatOf(sheet);
    $('jump').innerHTML = sheet.groups.map((g, i) => {
      const items = flat.filter(it => it.group === i);
      const done = items.filter(it => doneOf(it.key)).length;
      const label = g.chapter || g.label;
      return `<button class="ck__chip ${done === items.length ? 'is-full' : ''}" data-g="${i}" type="button">
        ${esc(label)} <b>${done}/${items.length}</b>
      </button>`;
    }).join('');
  }

  /* ---------------------------------------------------------- 单条课程行 */
  function rowHTML(it, g) {
    const cl = Store.checklist();
    const ts = cl[it.key];
    const done = ts !== undefined;
    const legacy = done && !ts;   // 0 = 原表导入，没有具体时间

    const right = done
      ? `${legacy
          ? `<span class="ckr__when is-legacy">${TICK}已完成 · 原表</span>`
          : `<span class="ckr__when" title="${esc(fmtFull(ts))}">${TICK}${esc(fmtStamp(ts))}</span>`}
        <button class="ckr__undo" type="button" data-act="undo" title="取消这次打卡">撤销</button>`
      : `<button class="ckr__btn" type="button" data-act="done"><span class="ckr__ring"></span>打卡</button>`;

    return `<div class="ckr ${done ? 'is-done' : ''}" data-key="${it.key}">
      <span class="ckr__n">${String(it.n).padStart(2, '0')}</span>
      <div class="ckr__main">
        <p class="ckr__t">${titleHTML(it.title, g.chapter)}</p>
        ${sheet.hasDuration && it.duration ? `<span class="ckr__d">${esc(it.duration)}</span>` : ''}
      </div>
      <div class="ckr__act">${right}</div>
    </div>`;
  }

  /* ---------------------------------------------------------- 章节列表 */
  function renderList() {
    const flat = flatOf(sheet);
    const q = needle.trim().toLowerCase();
    let shown = 0;

    const html = sheet.groups.map((g, gi) => {
      const items = flat.filter(it => it.group === gi);
      const done = items.filter(it => doneOf(it.key)).length;
      const rows = items.filter(it => {
        if (onlyUndone && doneOf(it.key)) return false;
        if (q) {
          const hay = (it.title + ' ' + it.duration + ' ' + it.n + ' ' + g.label).toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      if (!rows.length) return '';
      shown += rows.length;
      return `<section class="ckg" data-g="${gi}">
        <div class="ckg__head">
          <h2>${esc(g.label)}</h2>
          <span>${done} / ${items.length}</span>
        </div>
        <div class="ckg__rows">${rows.map(it => rowHTML(it, g)).join('')}</div>
      </section>`;
    }).join('');

    $('list').innerHTML = html || `<div class="ck__empty">
      <p>没有匹配的集。</p>
      <button type="button" id="ckReset">清除筛选</button>
    </div>`;

    const hint = $('ckHint');
    if (hint) hint.textContent = (q || onlyUndone)
      ? `筛选后显示 ${shown} / ${flat.length} 集`
      : `共 ${flat.length} 集`;
  }

  function renderAll() {
    renderTabs();
    renderStats();
    renderJump();
    renderList();
  }

  /* ---------------------------------------------------------- 交互 */
  function clearFilters() {
    needle = ''; onlyUndone = false;
    $('q').value = '';
    $('onlyUndone').checked = false;
  }

  function bind() {
    $('tabs').addEventListener('click', e => {
      const b = e.target.closest('.ck__tab');
      if (!b) return;
      location.hash = b.dataset.id;   // hashchange 里统一处理
    });

    $('list').addEventListener('click', e => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const row = btn.closest('.ckr');
      if (!row) return;
      const key = row.dataset.key;
      if (btn.dataset.act === 'done') {
        Store.checkSet(key, true);
        toast('✓ 已打卡 · ' + fmtStamp(Store.checklist()[key]));
      } else {
        Store.checkSet(key, false);
        toast('已取消打卡，随时可以再打');
      }
      renderAll();
    });

    $('list').addEventListener('click', e => {
      if (e.target.id === 'ckReset') { clearFilters(); renderList(); }
    });

    $('q').addEventListener('input', e => { needle = e.target.value; renderList(); });
    $('onlyUndone').addEventListener('change', e => { onlyUndone = e.target.checked; renderList(); });

    $('jump').addEventListener('click', e => {
      const b = e.target.closest('.ck__chip');
      if (!b) return;
      const gi = b.dataset.g;
      let target = document.querySelector(`.ckg[data-g="${gi}"]`);
      if (!target) {                  // 被筛选藏起来了 → 先恢复全部
        clearFilters(); renderAll();
        target = document.querySelector(`.ckg[data-g="${gi}"]`);
      }
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    addEventListener('hashchange', () => {
      sheet = sheetFromHash();
      clearFilters();
      renderAll();
    });

    // 云端 / 别的标签页把数据换进来时，整页跟着刷新
    addEventListener('store:change', e => {
      if (e.detail && e.detail.source === 'local') return;
      renderAll();
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    mountNav('checklist');
    sheet = sheetFromHash();
    // 搜索提示挂到工具条上
    const tools = document.querySelector('.ck__tools');
    const hint = document.createElement('span');
    hint.className = 'ck__hint';
    hint.id = 'ckHint';
    tools.appendChild(hint);
    renderAll();
    bind();
  });
})();
