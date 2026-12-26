/* PELIX — account chooser: profile cards, guest (private mode), remember choice, create-account dialog. */
(function () {
  'use strict';
  const api = window.pelixAccounts;
  const icon = (n, s) => window.PGIcons.get(n, s || 16);
  const $ = (id) => document.getElementById(id);
  const S = { info: null, profiles: [], selected: { kind: 'profile', id: '' }, color: '', busy: false, modal: false };

  function t(key, vars) {
    const d = (S.info && S.info.dict) || {};
    let v = d[key];
    if (v === undefined) return String(key).replace(/^accounts\./, '').replace(/^dialog\./, '');
    if (typeof v === 'string' && vars) v = v.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? String(vars[k]) : m));
    return v;
  }
  function el(tag, props, ...kids) {
    const node = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v === undefined || v === null || v === false) continue;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'html') node.innerHTML = v;
        else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
        else node.setAttribute(k, v === true ? '' : String(v));
      }
    }
    for (const c of kids.flat()) if (c !== null && c !== undefined) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    return node;
  }
  function initial(name) { const s = String(name || '').trim(); return s ? Array.from(s)[0].toUpperCase() : '?'; }

  function applyI18n() {
    document.querySelectorAll('[data-i18n]').forEach((n) => { const k = n.getAttribute('data-i18n'); const v = t(k); if (typeof v === 'string') n.textContent = v; });
    document.querySelectorAll('[data-i18n-placeholder]').forEach((n) => { n.setAttribute('placeholder', t(n.getAttribute('data-i18n-placeholder'))); });
    document.title = t('accounts.pageTitle');
    const acc = $('acc'); if (acc) acc.setAttribute('aria-label', t('accounts.aria'));
  }
  function fillIcons(root) {
    (root || document).querySelectorAll('[data-icon]').forEach((n) => { n.innerHTML = icon(n.getAttribute('data-icon'), Number(n.getAttribute('data-size')) || 16); });
  }

  function isGuest() { return S.selected.kind === 'guest'; }
  function selectedProfile() { return S.profiles.find((p) => p.id === S.selected.id) || null; }
  function select(sel) {
    S.selected = sel; renderCards(); syncRemember();
    const host = $('accCards'); if (!host) return;
    const node = sel.kind === 'guest' ? host.querySelector('[data-kind="guest"]') : host.querySelector(`[data-kind="profile"][data-id="${String(sel.id).replace(/"/g, '')}"]`);
    if (node) { try { node.focus(); } catch (_) {} }
  }

  function renderCards() {
    const host = $('accCards'); if (!host) return;
    host.textContent = '';
    for (const p of S.profiles) {
      const selected = S.selected.kind === 'profile' && S.selected.id === p.id;
      const active = S.info && p.id === S.info.activeId;
      const card = el('button', {
        class: `acc-card${selected ? ' selected' : ''}`, type: 'button', 'data-kind': 'profile', 'data-id': p.id,
        'aria-pressed': selected ? 'true' : 'false', title: p.name,
        onClick: () => select({ kind: 'profile', id: p.id })
      },
        el('span', { class: 'acc-avatar', style: `--pc:${p.color || '#ff2a3d'}`, 'aria-hidden': 'true', text: initial(p.name) }),
        el('span', { class: 'acc-card-txt' },
          el('span', { class: 'acc-name', text: p.name }),
          active ? el('span', { class: 'acc-pill', text: t('accounts.activeBadge') }) : null
        ),
        el('span', { class: 'acc-crown', 'aria-hidden': 'true', html: icon('crown', 15) })
      );
      host.appendChild(card);
    }
    // Guest = the existing private mode; never remembered.
    const gsel = isGuest();
    host.appendChild(el('button', {
      class: `acc-card${gsel ? ' selected' : ''}`, type: 'button', 'data-kind': 'guest', 'aria-pressed': gsel ? 'true' : 'false',
      onClick: () => select({ kind: 'guest', id: '' })
    },
      el('span', { class: 'acc-avatar', 'aria-hidden': 'true', html: icon('incognito', 22) }),
      el('span', { class: 'acc-card-txt' },
        el('span', { class: 'acc-name', text: t('accounts.guest') }),
        el('span', { class: 'acc-meta', text: t('accounts.guestDesc') })
      ),
      el('span', { class: 'acc-crown', 'aria-hidden': 'true', html: icon('crown', 15) })
    ));
    // Create account card
    host.appendChild(el('button', {
      class: 'acc-card acc-card-add', type: 'button', 'data-kind': 'create',
      onClick: () => openModal()
    },
      el('span', { class: 'acc-avatar', 'aria-hidden': 'true', html: icon('plus', 20) }),
      el('span', { class: 'acc-card-txt' },
        el('span', { class: 'acc-name', text: t('accounts.create') }),
        el('span', { class: 'acc-meta', text: t('accounts.createHint') })
      )
    ));
  }

  function syncRemember() {
    const cb = $('accRemember'), wrap = $('accRememberWrap');
    if (!cb || !wrap) return;
    const g = isGuest();
    wrap.classList.toggle('disabled', g);
    cb.disabled = g;
    if (g) cb.checked = false;
  }

  function showError(msg) {
    const box = $('accErr'); if (!box) return;
    box.textContent = msg || '';
    box.hidden = !msg;
  }

  function openModal() {
    S.modal = true;
    showError('');
    const modal = $('accModal'); if (modal) modal.hidden = false;
    const colors = (S.info && S.info.colors) || ['#ff2a3d'];
    if (!S.color || !colors.includes(S.color)) S.color = colors[0];
    const host = $('accColors'); host.textContent = '';
    for (const c of colors) {
      host.appendChild(el('button', {
        class: `acc-swatch${c === S.color ? ' selected' : ''}`, type: 'button', style: `--sw:${c}`, 'aria-label': c, 'aria-pressed': c === S.color ? 'true' : 'false',
        onClick: () => { S.color = c; openModal(); }
      }));
    }
    const input = $('accName'); if (input) { input.value = ''; setTimeout(() => { try { input.focus(); } catch (_) {} }, 30); }
  }
  function closeModal() {
    S.modal = false;
    const modal = $('accModal'); if (modal) modal.hidden = true;
    const cards = $('accCards'); if (cards) { const sel = cards.querySelector('.acc-card.selected'); if (sel) { try { sel.focus(); } catch (_) {} } }
  }

  async function submitCreate(e) {
    if (e) e.preventDefault();
    const input = $('accName');
    const name = input ? input.value.trim() : '';
    if (!name) { showError(t('accounts.errorEmpty')); if (input) input.focus(); return; }
    if (S.busy) return;
    S.busy = true;
    const btn = $('accCreateSubmit'); if (btn) btn.disabled = true;
    try {
      const r = await api.create({ name, color: S.color });
      if (!r || !r.ok) { showError(t((r && r.errorKey) || 'accounts.errorCreate')); return; }
      S.profiles = r.profiles || S.profiles;
      if (r.profile) S.selected = { kind: 'profile', id: r.profile.id };
      closeModal();
      renderCards();
      syncRemember();
      if (input) input.value = '';
    } finally {
      S.busy = false;
      if (btn) btn.disabled = false;
    }
  }

  async function submitContinue() {
    if (S.busy || !S.info) return;
    const guest = isGuest();
    let payload;
    if (guest) payload = { guest: true, remember: false };
    else {
      const p = selectedProfile();
      if (!p) { showError(t('accounts.errorCreate')); return; }
      payload = { id: p.id, guest: false, remember: !!($('accRemember') && $('accRemember').checked) };
    }
    S.busy = true;
    const btn = $('accContinue'); if (btn) btn.disabled = true;
    try {
      const r = await api.choose(payload);
      if (!r || !r.ok) showError(t((r && r.errorKey) || 'accounts.error'));
    } finally {
      S.busy = false;
      if (btn) btn.disabled = false;
    }
  }

  async function boot() {
    if (window.PGBrand) window.PGBrand.mount($('accBrand'), { delay: 80 });
    fillIcons();
    if (!api) return;
    const info = await api.getInfo();
    if (!info || !info.ok) return;
    S.info = info;
    S.profiles = info.profiles || [];
    S.selected = { kind: 'profile', id: info.activeId || (S.profiles[0] && S.profiles[0].id) || '' };
    S.color = (info.colors && info.colors[0]) || '#ff2a3d';
    document.documentElement.lang = info.lang || 'ru';
    document.body.classList.toggle('no-anim', !!info.reduceMotion);
    applyI18n();
    renderCards();
    const cb = $('accRemember'); if (cb) cb.checked = !!info.remember;
    syncRemember();
    fillIcons();

    $('accWin').addEventListener('click', (e) => {
      const b = e.target.closest('[data-win]'); if (!b) return;
      api.window(b.getAttribute('data-win'));
    });
    $('accContinue').addEventListener('click', submitContinue);
    $('accCancel').addEventListener('click', closeModal);
    $('accForm').addEventListener('submit', submitCreate);
    $('accModal').addEventListener('mousedown', (e) => { if (e.target === $('accModal')) closeModal(); });
    $('accRemember').addEventListener('change', syncRemember);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && S.modal) { e.preventDefault(); closeModal(); return; }
      if (e.key === 'Enter' && !S.modal) {
        const ae = document.activeElement;
        if (ae && ae.closest && (ae.closest('#accCards') || ae.closest('.acc-remember'))) return; // let focused controls handle Enter
        e.preventDefault(); submitContinue();
      }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
