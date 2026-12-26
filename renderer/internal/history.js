/* PELIX — history page: search, day grouping, open, remove, clear. */
(function () {
  'use strict';
  const { h, t, esc, icon, clear, call, toast } = window.PU;
  const PG = window.PG;
  const $ = (id) => document.getElementById(id);
  const S = { items: [], query: '', loading: false, seq: 0 };

  function dayKey(ts) {
    const d = new Date(ts);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function dayLabel(key) {
    const today = dayKey(Date.now());
    const yest = dayKey(Date.now() - 24 * 60 * 60 * 1000);
    if (key === today) return t('history.today');
    if (key === yest) return t('history.yesterday');
    try {
      const [y, m, d] = key.split('-').map(Number);
      const dt = new Date(y, m - 1, d);
      const txt = new Intl.DateTimeFormat(PG.lang === 'en' ? 'en-GB' : 'ru-RU', { weekday: 'long', day: 'numeric', month: 'long', year: dt.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined }).format(dt);
      return txt.charAt(0).toUpperCase() + txt.slice(1);
    } catch (_) { return key; }
  }
  function timeLabel(ts) {
    try { return new Intl.DateTimeFormat(PG.lang === 'en' ? 'en-GB' : 'ru-RU', { hour: '2-digit', minute: '2-digit' }).format(new Date(ts)); }
    catch (_) { return ''; }
  }
  function hostOf(url) {
    try { return new URL(url).hostname.replace(/^www\./, ''); } catch (_) { return String(url || ''); }
  }

  function render() {
    const host = clear($('histBody'));
    if (!S.items.length) {
      host.appendChild(h('div', { class: 'empty' },
        h('div', { class: 'big', html: PG.icon('history', 34) }),
        h('div', { text: t(S.query ? 'history.noResults' : 'history.empty') }),
        h('div', { class: 'hint', text: t(S.query ? 'history.noResultsHint' : 'history.emptyHint') })
      ));
      return;
    }
    const groups = [];
    for (const it of S.items) {
      const k = dayKey(it.visitedAt);
      let g = groups[groups.length - 1];
      if (!g || g.key !== k) { g = { key: k, items: [] }; groups.push(g); }
      g.items.push(it);
    }
    const card = h('div', { class: 'card' });
    for (const g of groups) {
      card.appendChild(h('div', { class: 'day-title' }, h('span', { text: dayLabel(g.key) }), h('span', { class: 'cnt', text: String(g.items.length) })));
      const list = h('div', { class: 'list' });
      for (const it of g.items) {
        const row = h('div', { class: 'list-item clickable', title: it.url, onClick: (e) => { if (e.target.closest('[data-remove]')) return; PG.go(it.url); } },
          h('div', { class: 'ic-box', html: PG.icon('globe', 16) }),
          h('div', { class: 'title-wrap' }, h('div', { class: 't', text: it.title || it.url }), h('div', { class: 's', text: `${hostOf(it.url)}${it.visitCount > 1 ? ` · ${t('history.visits', { count: it.visitCount })}` : ''}` })),
          h('span', { class: 'time', text: timeLabel(it.visitedAt) }),
          h('div', { class: 'row-actions' }, h('button', { class: 'icon-btn danger', type: 'button', title: t('history.remove'), 'aria-label': t('history.remove'), html: PG.icon('x', 15), 'data-remove': '1', onClick: async (e) => { e.stopPropagation(); await call('history.remove', { id: it.id }); await load(); } }))
        );
        list.appendChild(row);
      }
      card.appendChild(list);
    }
    host.appendChild(card);
  }

  async function load() {
    if (S.loading) return;
    S.loading = true;
    const seq = ++S.seq;
    const r = await call('history.list', { query: S.query, limit: 500 });
    S.loading = false;
    if (seq !== S.seq) return;
    if (r && r.ok) { S.items = r.items || []; } else {
      S.items = [];
      if (r && r.error) toast(r.error, 'error');
    }
    render();
  }

  (async function main() {
    await PG.init({ active: 'history', titleKey: 'history.title' });
    $('histClear').innerHTML = `${PG.icon('trash', 15)}<span>${PG.esc(t('history.clear'))}</span>`;
    $('histClear').addEventListener('click', async () => {
      const ok = await PG.confirmDialog({ title: t('history.clear'), message: t('history.clearConfirm'), confirmLabel: t('history.clear'), danger: true });
      if (!ok) return;
      const r = await call('history.clear', {});
      if (!r || !r.ok) toast((r && r.error) || t('toast.actionFailed'), 'error');
      await load();
    });
    let timer = null;
    $('histSearch').addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => { S.query = $('histSearch').value; load(); }, 180);
    });
    PG.onLang = () => { $('histClear').innerHTML = `${PG.icon('trash', 15)}<span>${PG.esc(t('history.clear'))}</span>`; render(); };
    const reload = PG.debounce(() => { if (!S.loading) load(); }, 350);
    PG.onState = () => { reload(); };
    await load();
  })();
})();
