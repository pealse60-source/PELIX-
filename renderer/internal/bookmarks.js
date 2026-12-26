/* PELIX — bookmarks manager: add, open, open in new tab, edit, remove. */
(function () {
  'use strict';
  const { h, t, icon, clear, call, toast, promptForm } = window.PU;
  const PG = window.PG;
  const $ = (id) => document.getElementById(id);
  const S = { items: [], query: '' };

  function normalizeWebUrl(raw) {
    let s = String(raw || '').trim();
    if (!s) return '';
    if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s}`;
    try {
      const u = new URL(s);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
      if (!u.hostname || !u.hostname.includes('.')) return '';
      return u.toString();
    } catch (_) { return ''; }
  }
  function defaultTitle(url) {
    try { return new URL(url).hostname.replace(/^www\./, ''); } catch (_) { return url; }
  }
  function hostOf(url) { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (_) { return url; } }

  function render() {
    const banner = clear($('bmBanner'));
    if (PG.private) {
      banner.appendChild(h('div', { class: 'banner', html: `${PG.icon('incognito', 16)}<span class="grow">${PG.esc(t('bookmark.privateHint'))}</span>` }));
    }
    $('bmAddBtn').disabled = !!PG.private;
    $('bmUrl').disabled = !!PG.private;
    $('bmTitle').disabled = !!PG.private;
    const host = clear($('bmList'));
    if (!S.items.length) {
      host.appendChild(h('div', { class: 'empty' },
        h('div', { class: 'big', html: PG.icon('bookmark', 34) }),
        h('div', { text: t('bookmarks.empty') }),
        h('div', { class: 'hint', text: t('bookmarks.emptyHint') })
      ));
      return;
    }
    const card = h('div', { class: 'card' });
    const list = h('div', { class: 'list' });
    for (const b of S.items) {
      const row = h('div', { class: 'list-item clickable', title: b.url, onClick: (e) => { if (e.target.closest('[data-op]')) return; PG.go(b.url); } },
        h('div', { class: 'ic-box', html: PG.icon('bookmark', 16) }),
        h('div', { class: 'title-wrap' }, h('div', { class: 't', text: b.title || b.url }), h('div', { class: 's', text: hostOf(b.url) })),
        h('div', { class: 'row-actions' },
          h('button', { class: 'icon-btn link', type: 'button', title: t('bookmarks.openNewTab'), 'aria-label': t('bookmarks.openNewTab'), 'data-op': 'open-new', html: PG.icon('external', 15), onClick: (e) => { e.stopPropagation(); PG.go(b.url, true); } }),
          h('button', { class: 'icon-btn', type: 'button', title: t('bookmarks.edit'), 'aria-label': t('bookmarks.edit'), 'data-op': 'edit', html: PG.icon('edit', 15), onClick: (e) => { e.stopPropagation(); edit(b); } }),
          h('button', { class: 'icon-btn danger', type: 'button', title: t('bookmarks.remove'), 'aria-label': t('bookmarks.remove'), 'data-op': 'remove', html: PG.icon('trash', 15), onClick: (e) => { e.stopPropagation(); remove(b); } })
        )
      );
      list.appendChild(row);
    }
    card.appendChild(list);
    host.appendChild(card);
  }

  async function add(e) {
    if (e) e.preventDefault();
    if (PG.private) { toast(t('bookmark.privateHint'), 'error'); return; }
    const url = normalizeWebUrl($('bmUrl').value);
    if (!url) { toast(t('bookmarks.invalidUrl'), 'error'); $('bmUrl').focus(); return; }
    const title = String($('bmTitle').value || '').trim() || defaultTitle(url);
    const r = await call('bookmarks.add', { url, title });
    if (!r || !r.ok) { toast((r && r.error) || t('toast.actionFailed'), 'error'); return; }
    $('bmUrl').value = ''; $('bmTitle').value = '';
    toast(t('toast.bookmarkAdded'), 'ok');
    await load();
  }
  async function edit(b) {
    const res = await promptForm({
      title: t('bookmarks.edit'), submitLabel: t('bookmarks.save'),
      fields: [
        { name: 'title', label: t('bookmarks.titleLabel'), value: b.title || '', maxLength: 300 },
        { name: 'url', label: t('bookmarks.urlLabel'), value: b.url }
      ]
    });
    if (!res) return;
    const url = normalizeWebUrl(res.url);
    if (!url) { toast(t('bookmarks.invalidUrl'), 'error'); return; }
    const r = await call('bookmarks.update', { id: b.id, patch: { title: String(res.title || '').trim() || defaultTitle(url), url } });
    if (!r || !r.ok) { toast((r && r.error) || t('toast.actionFailed'), 'error'); return; }
    await load();
  }
  async function remove(b) {
    const ok = await PG.confirmDialog({ title: t('bookmarks.remove'), message: t('bookmarks.removeConfirm', { title: b.title || b.url }), confirmLabel: t('bookmarks.remove'), danger: true });
    if (!ok) return;
    const r = await call('bookmarks.remove', { id: b.id });
    if (!r || !r.ok) { toast((r && r.error) || t('toast.actionFailed'), 'error'); return; }
    await load();
  }
  async function load() {
    const r = await call('bookmarks.list', {});
    if (r && r.ok) S.items = r.items || [];
    render();
  }

  (async function main() {
    await PG.init({ active: 'bookmarks', titleKey: 'bookmarks.title' });
    if (PG.state && Array.isArray(PG.state.bookmarks)) S.items = PG.state.bookmarks;
    $('bmAddBtn').innerHTML = `${PG.icon('plus', 15)}<span>${PG.esc(t('bookmarks.add'))}</span>`;
    $('bmAdd').addEventListener('submit', add);
    PG.onLang = () => { $('bmAddBtn').innerHTML = `${PG.icon('plus', 15)}<span>${PG.esc(t('bookmarks.add'))}</span>`; render(); };
    PG.onState = (st) => { if (st && Array.isArray(st.bookmarks)) { S.items = st.bookmarks; render(); } };
    render();
    await load();
  })();
})();
