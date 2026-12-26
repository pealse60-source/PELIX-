/* PELIX — error page (failed navigation). */
(function () {
  'use strict';
  const { h, t, icon, call } = window.PU;
  const PG = window.PG;
  const $ = (id) => document.getElementById(id);

  function reasonKey(code, desc) {
    const text = `${code || ''} ${desc || ''}`.toUpperCase();
    if (text.includes('-106') || text.includes('INTERNET_DISCONNECTED')) return 'error.reason.offline';
    if (text.includes('-105') || text.includes('NAME_NOT_RESOLVED')) return 'error.reason.dns';
    if (text.includes('-102') || text.includes('CONNECTION_REFUSED')) return 'error.reason.refused';
    if (text.includes('-7') || text.includes('TIMED_OUT') || text.includes('-118')) return 'error.reason.timeout';
    if (text.includes('-200') || text.includes('-201') || text.includes('-202') || text.includes('CERT_')) return 'error.reason.cert';
    if (text.includes('CRASHED') || text.includes('-20')) return 'error.reason.crash';
    return 'error.reason.other';
  }

  function render() {
    const q = PG.parseQuery();
    const url = q.url || '';
    const code = q.code || '';
    const desc = q.desc || '';
    const card = $('errorCard');
    if (!card) return;
    card.innerHTML = '';
    card.appendChild(h('div', { class: 'msg-ic err', html: PG.icon('alert', 32) }));
    card.appendChild(h('h1', { text: t('error.title') }));
    card.appendChild(h('p', { text: t(reasonKey(code, desc)) }));
    if (url) card.appendChild(h('div', { class: 'msg-url', text: url }));
    card.appendChild(h('div', { class: 'msg-actions' },
      h('button', { class: 'btn', type: 'button', onClick: () => call('action', { id: 'back' }) }, icon('back', 15), h('span', { text: t('error.back') })),
      h('button', { class: 'btn primary', type: 'button', onClick: () => call('action', { id: 'reload' }) }, icon('refresh', 15), h('span', { text: t('error.retry') })),
      h('button', { class: 'btn', type: 'button', onClick: () => call('action', { id: 'home' }) }, icon('home', 15), h('span', { text: t('error.home') }))
    ));
    const detail = [code ? `ERR ${code}` : '', desc ? String(desc).slice(0, 160) : ''].filter(Boolean).join(' · ');
    if (detail) card.appendChild(h('div', { class: 'msg-code', text: detail }));
  }

  (async function main() {
    await PG.init({ active: '', titleKey: 'error.title', header: false });
    PG.onLang = render;
    render();
  })();
})();
