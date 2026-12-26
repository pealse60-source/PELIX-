/* PELIX — password vault page: setup master password, unlock, manage saved logins. */
(function () {
  'use strict';
  const { h, t, esc, icon, clear, call, btn, toast } = window.PU;
  const PG = window.PG;
  const $ = (id) => document.getElementById(id);
  const S = { status: { initialized: false, locked: true, autoLockMinutes: 10, count: 0 }, items: [], query: '', revealed: new Set(), key: '', busy: false, error: '', autoSel: null };
  const LOCK_OPTIONS = [0, 1, 5, 10, 15, 30, 60, 240];

  function statusKey() {
    const s = S.status || {};
    return `${s.initialized ? 1 : 0}|${s.locked ? 1 : 0}|${s.count || 0}|${s.autoLockMinutes || 0}`;
  }
  function hostOf(origin) {
    try { return new URL(origin).hostname; } catch (_) { return String(origin || ''); }
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return true; }
    } catch (_) { /* fall back */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (_) { return false; }
  }

  // ── Setup / unlock cards ─────────────────────────────────────
  function renderGate(kind, status) {
    const host = clear($('app'));
    const card = h('div', { class: 'vault-card' });
    const wrap = h('div', { class: 'card' });
    const errBox = h('div', { class: 'banner err', hidden: true, style: { marginTop: '10px' } });
    const setErr = (msg) => { if (!msg) { errBox.hidden = true; errBox.textContent = ''; } else { errBox.hidden = false; errBox.textContent = msg; } };

    if (kind === 'setup') {
      wrap.appendChild(h('div', { class: 'vault-ic', html: PG.icon('key', 24) }));
      wrap.appendChild(h('h2', { text: t('password.setupTitle') }));
      wrap.appendChild(h('div', { class: 'desc', text: t('password.setupDesc') }));
      const form = h('form', { class: 'gap8 mt12', autocomplete: 'off' });
      const m1 = h('input', { class: 'input', type: 'password', placeholder: t('password.masterNew'), 'aria-label': t('password.masterNew'), autocomplete: 'new-password', maxlength: '200' });
      const m2 = h('input', { class: 'input', type: 'password', placeholder: t('password.masterConfirmPlaceholder'), 'aria-label': t('password.masterConfirm'), autocomplete: 'new-password', maxlength: '200' });
      const submit = h('button', { class: 'btn primary', type: 'submit', html: `${PG.icon('lock', 15)}<span>${esc(t('password.setupSubmit'))}</span>` });
      form.appendChild(m1); form.appendChild(m2); form.appendChild(errBox); form.appendChild(submit);
      form.addEventListener('submit', async (e) => {
        e.preventDefault(); setErr('');
        const a = m1.value, b = m2.value;
        if (a.length < 8) { setErr(t('password.errorShort')); m1.focus(); return; }
        if (a !== b) { setErr(t('password.errorMismatch')); m2.focus(); return; }
        if (S.busy) return;
        S.busy = true; submit.disabled = true;
        const r = await call('passwords.setup', { master: a });
        S.busy = false; submit.disabled = false;
        m1.value = ''; m2.value = '';
        if (!r || !r.ok) { setErr((r && r.error) || t('toast.actionFailed')); return; }
        S.status = r.status || { ...S.status, initialized: true, locked: false };
        S.items = r.items || [];
        toast(t('password.setupDone'), 'ok');
        S.key = statusKey(); render();
      });
      wrap.appendChild(form);
      wrap.appendChild(h('div', { class: 'note mt12', text: t('password.setupHint') }));
    } else {
      wrap.appendChild(h('div', { class: 'vault-ic', html: PG.icon('lock', 24) }));
      wrap.appendChild(h('h2', { text: t('password.unlockTitle') }));
      wrap.appendChild(h('div', { class: 'desc', text: t('password.unlockDesc', { count: status.count || 0 }) }));
      const form = h('form', { class: 'gap8 mt12', autocomplete: 'off' });
      const m1 = h('input', { class: 'input', type: 'password', placeholder: t('password.masterPlaceholder'), 'aria-label': t('password.master'), autocomplete: 'current-password', maxlength: '200' });
      const submit = h('button', { class: 'btn primary', type: 'submit', html: `${PG.icon('unlock', 15)}<span>${esc(t('password.unlockSubmit'))}</span>` });
      form.appendChild(m1); form.appendChild(errBox); form.appendChild(submit);
      form.addEventListener('submit', async (e) => {
        e.preventDefault(); setErr('');
        if (!m1.value) { setErr(t('password.errorEmpty')); return; }
        if (S.busy) return;
        S.busy = true; submit.disabled = true;
        const r = await call('passwords.unlock', { master: m1.value });
        S.busy = false; submit.disabled = false;
        m1.value = '';
        if (!r || !r.ok) { setErr((r && r.error) || t('password.errorWrong')); m1.focus(); return; }
        S.status = r.status || { ...S.status, locked: false };
        S.items = r.items || [];
        S.revealed.clear();
        S.key = statusKey(); render();
      });
      form.addEventListener('input', () => setErr(''));
      wrap.appendChild(form);
      const resetRow = h('div', { class: 'note mt12' });
      resetRow.appendChild(document.createTextNode(`${t('password.forgot')} `));
      const link = h('button', { class: 'link-btn', type: 'button', text: t('password.resetLink'), onClick: async () => {
        const ok = await PG.confirmDialog({ title: t('password.resetTitle'), message: t('password.resetConfirm'), confirmLabel: t('password.resetConfirmBtn'), danger: true });
        if (!ok) return;
        const rr = await call('passwords.reset', {});
        if (!rr || !rr.ok) { toast((rr && rr.error) || t('toast.actionFailed'), 'error'); return; }
        S.status = rr.status || { initialized: false, locked: true, autoLockMinutes: S.status.autoLockMinutes, count: 0 };
        S.items = []; S.revealed.clear(); S.key = statusKey(); render();
        toast(t('password.resetDone'), 'ok');
      } });
      resetRow.appendChild(link);
      wrap.appendChild(resetRow);
    }
    card.appendChild(wrap);
    host.appendChild(card);
    setTimeout(() => { try { const first = wrap.querySelector('input'); if (first) first.focus(); } catch (_) {} }, 30);
  }

  // ── Vault list ───────────────────────────────────────────────
  async function addEntry() {
    const res = await PU.promptForm({
      title: t('passwords.addTitle'), submitLabel: t('password.save'),
      fields: [
        { name: 'name', label: t('passwords.fieldName'), placeholder: t('passwords.fieldNamePlaceholder'), maxLength: 120 },
        { name: 'origin', label: t('passwords.fieldOrigin'), placeholder: 'https://example.com', maxLength: 300 },
        { name: 'username', label: t('passwords.fieldUsername'), maxLength: 200 },
        { name: 'password', label: t('passwords.fieldPassword'), type: 'password', maxLength: 400 }
      ]
    });
    if (!res) return;
    if (!String(res.origin || '').trim() || !String(res.username || '').trim() || !res.password) { toast(t('password.errorFields'), 'error'); return; }
    const r = await call('passwords.add', { name: res.name, origin: String(res.origin).trim(), username: String(res.username).trim(), password: res.password });
    if (!r || !r.ok) { toast((r && r.error) || t('toast.actionFailed'), 'error'); return; }
    toast(t('password.savedToast'), 'ok');
    await reload();
  }
  async function editEntry(it) {
    const res = await PU.promptForm({
      title: t('passwords.editTitle'), submitLabel: t('password.save'),
      fields: [
        { name: 'name', label: t('passwords.fieldName'), value: it.name || '', maxLength: 120 },
        { name: 'origin', label: t('passwords.fieldOrigin'), value: it.origin, maxLength: 300 },
        { name: 'username', label: t('passwords.fieldUsername'), value: it.username, maxLength: 200 },
        { name: 'password', label: t('passwords.fieldPasswordNew'), type: 'password', placeholder: t('passwords.fieldPasswordKeep'), maxLength: 400 }
      ]
    });
    if (!res) return;
    const patch = { name: res.name, origin: String(res.origin || '').trim(), username: String(res.username || '').trim() };
    if (res.password) patch.password = res.password;
    const r = await call('passwords.update', { id: it.id, patch });
    if (!r || !r.ok) { toast((r && r.error) || t('toast.actionFailed'), 'error'); return; }
    toast(t('password.updatedToast'), 'ok');
    await reload();
  }
  async function removeEntry(it) {
    const ok = await PG.confirmDialog({ title: t('passwords.removeTitle'), message: t('passwords.removeConfirm', { name: it.name || hostOf(it.origin) }), confirmLabel: t('password.removeBtn'), danger: true });
    if (!ok) return;
    const r = await call('passwords.remove', { id: it.id });
    if (!r || !r.ok) { toast((r && r.error) || t('toast.actionFailed'), 'error'); return; }
    S.revealed.delete(it.id);
    toast(t('password.removedToast'), 'ok');
    await reload();
  }
  async function lockNow() {
    const r = await call('passwords.lock', {});
    S.items = []; S.revealed.clear();
    if (r && r.status) S.status = r.status;
    S.key = statusKey(); render();
  }
  async function setAutoLock(value) {
    const n = Math.max(0, Math.min(240, Number(value) || 0));
    await PG.setting('passwords.autoLockMinutes', n);
    S.status = { ...S.status, autoLockMinutes: n };
    S.key = statusKey();
    toast(n === 0 ? t('passwords.autoLockNeverToast') : t('passwords.autoLockToast', { minutes: n }), 'ok');
  }

  function filtered() {
    const q = S.query.trim().toLowerCase();
    if (!q) return S.items;
    return S.items.filter((it) => `${it.name || ''} ${it.origin || ''} ${it.username || ''}`.toLowerCase().includes(q));
  }

  function renderVault() {
    const st = S.status;
    const host = clear($('app'));
    host.appendChild(h('div', { class: 'page-head' },
      h('div', { class: 'grow' }, h('h1', { text: t('passwords.title') }), h('div', { class: 'sub', text: t('passwords.subtitle') })),
      btn(t('passwords.addTitle'), 'primary', addEntry, 'plus'),
      btn(t('passwords.lockNow'), '', lockNow, 'lock')
    ));
    host.appendChild(h('div', { class: 'banner', html: `${PG.icon('shield', 16)}<span class="grow">${esc(t('passwords.encryptedNote'))}</span>` }));

    const autoSel = h('select', { class: 'input', 'aria-label': t('passwords.autoLock') },
      ...LOCK_OPTIONS.map((m) => h('option', { value: String(m), selected: Number(st.autoLockMinutes) === m || (m === 0 && !LOCK_OPTIONS.includes(Number(st.autoLockMinutes))), text: m === 0 ? t('password.never') : t('passwords.minutes', { n: m }) }))
    );
    autoSel.addEventListener('change', () => setAutoLock(autoSel.value));
    S.autoSel = autoSel;

    const search = h('input', { class: 'input', type: 'search', placeholder: t('passwords.searchPlaceholder'), 'aria-label': t('passwords.searchPlaceholder'), value: S.query, autocomplete: 'off', spellcheck: 'false' });
    let stimer = null;
    search.addEventListener('input', () => { clearTimeout(stimer); stimer = setTimeout(() => { S.query = search.value; renderList(); }, 120); });

    const listHost = h('div', { id: 'pwList' });
    host.appendChild(h('div', { class: 'toolbar-row' },
      search,
      h('span', { class: 'spacer', style: { flex: '1 1 auto' } }),
      h('span', { class: 'note', text: `${t('passwords.autoLock')}:` }),
      autoSel
    ));
    host.appendChild(listHost);
    renderList();
  }

  function renderList() {
    const host = $('pwList'); if (!host) return;
    clear(host);
    const items = filtered();
    if (!items.length) {
      host.appendChild(h('div', { class: 'empty' },
        h('div', { class: 'big', html: PG.icon('key', 34) }),
        h('div', { text: t(S.items.length ? 'passwords.noResults' : 'passwords.empty') }),
        h('div', { class: 'hint', text: t(S.items.length ? 'passwords.noResultsHint' : 'passwords.emptyHint') })
      ));
      return;
    }
    const card = h('div', { class: 'card' });
    const list = h('div');
    for (const it of items) {
      const shown = S.revealed.has(it.id);
      const secretText = shown ? it.password : '•'.repeat(Math.min(16, Math.max(8, String(it.password || '').length)));
      const row = h('div', { class: 'pw-item' },
        h('div', { class: 'ic-box', html: PG.icon('globe', 17) }),
        h('div', { class: 'pw-main' },
          h('div', { class: 'pw-name', text: it.name || hostOf(it.origin), title: it.origin }),
          h('div', { class: 'pw-sub' }, h('span', { text: it.username || t('password.noUsername') }), h('span', { text: ' · ' }), h('span', { text: hostOf(it.origin) })),
          h('div', { class: 'pw-secret' }, h('span', { class: 'dot', text: secretText, title: shown ? '' : t('passwords.hiddenHint') }))
        ),
        h('div', { class: 'row-actions', style: { opacity: '1' } },
          h('button', { class: 'icon-btn', type: 'button', title: shown ? t('passwords.hide') : t('passwords.reveal'), 'aria-label': shown ? t('passwords.hide') : t('passwords.reveal'), html: PG.icon(shown ? 'eyeOff' : 'eye', 16), onClick: () => { if (S.revealed.has(it.id)) S.revealed.delete(it.id); else S.revealed.add(it.id); renderList(); } }),
          h('button', { class: 'icon-btn', type: 'button', title: t('passwords.copyPassword'), 'aria-label': t('passwords.copyPassword'), html: PG.icon('copy', 15), onClick: async () => { const ok = await copyText(it.password); toast(ok ? t('toast.copied') : t('toast.copyFailed'), ok ? 'ok' : 'error'); } }),
          h('button', { class: 'icon-btn', type: 'button', title: t('passwords.copyLogin'), 'aria-label': t('passwords.copyLogin'), html: PG.icon('user', 15), onClick: async () => { const ok = await copyText(it.username || ''); toast(ok ? t('toast.copied') : t('toast.copyFailed'), ok ? 'ok' : 'error'); } }),
          h('button', { class: 'icon-btn', type: 'button', title: t('bookmarks.edit'), 'aria-label': t('bookmarks.edit'), html: PG.icon('edit', 15), onClick: () => editEntry(it) }),
          h('button', { class: 'icon-btn danger', type: 'button', title: t('passwords.removeTitle'), 'aria-label': t('passwords.removeTitle'), html: PG.icon('trash', 15), onClick: () => removeEntry(it) })
        )
      );
      list.appendChild(row);
    }
    card.appendChild(list);
    host.appendChild(card);
  }

  function render() {
    const st = S.status || {};
    if (!st.initialized) renderGate('setup', st);
    else if (st.locked) renderGate('locked', st);
    else renderVault();
  }

  async function reload() {
    const r = await call('passwords.list', {});
    if (r && r.status) S.status = r.status;
    if (r && r.ok) S.items = r.items || [];
    else if (r && r.locked) S.items = [];
    S.key = statusKey();
    render();
  }

  (async function main() {
    const st = await PG.init({ active: 'passwords', titleKey: 'passwords.title' });
    if (st) {
      const r0 = await call('passwords.status', {});
      if (r0 && r0.ok && r0.status) S.status = r0.status;
      else if (st.passwords) S.status = st.passwords;
    }
    S.key = statusKey();
    if (S.status.initialized && !S.status.locked) await reload(); else render();
    // Vault statuses are pushed via state; re-render only when the gate state changes (so typing isn't disturbed).
    PG.onState = (state) => {
      if (!state || !state.passwords) return;
      const incoming = { ...S.status, ...state.passwords };
      const k = `${incoming.initialized ? 1 : 0}|${incoming.locked ? 1 : 0}|${incoming.count || 0}|${incoming.autoLockMinutes || 0}`;
      const gateChanged = k.split('|').slice(0, 2).join('|') !== S.key.split('|').slice(0, 2).join('|');
      const prevCount = Number(S.status.count) || 0;
      const autoChanged = Number(S.status.autoLockMinutes) !== Number(incoming.autoLockMinutes);
      S.status = incoming;
      if (gateChanged) {
        S.key = k;
        if (incoming.initialized && !incoming.locked) { reload(); } else { S.items = []; S.revealed.clear(); render(); }
      } else if (incoming.initialized && !incoming.locked) {
        if (autoChanged && S.autoSel) S.autoSel.value = String(incoming.autoLockMinutes);
        if ((Number(incoming.count) || 0) !== (S.items.length || prevCount)) { reload(); }
      }
    };
    PG.onLang = () => { if (S.status.initialized && !S.status.locked) { const q = S.query; render(); S.query = q; const inp = document.querySelector('input[type=search]'); if (inp) inp.value = q; renderList(); } else render(); };
  })();
})();
