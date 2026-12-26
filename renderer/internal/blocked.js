/* PELIX — blocked page (malicious site warning). */
(function () {
  'use strict';
  const { h, t, icon, call } = window.PU;
  const PG = window.PG;
  const $ = (id) => document.getElementById(id);

  function render() {
    const q = PG.parseQuery();
    const url = q.url || '';
    const card = $('blockedCard');
    if (!card) return;
    card.innerHTML = '';
    card.appendChild(h('div', { class: 'msg-ic', html: PG.icon('shield', 32) }));
    card.appendChild(h('h1', { text: t('blocked.title') }));
    card.appendChild(h('p', { text: t('blocked.desc') }));
    if (url) card.appendChild(h('div', { class: 'msg-url', text: url }));
    card.appendChild(h('div', { class: 'msg-actions' },
      h('button', { class: 'btn', type: 'button', onClick: () => call('action', { id: 'back' }) }, icon('back', 15), h('span', { text: t('blocked.back') })),
      h('button', { class: 'btn primary', type: 'button', onClick: () => call('action', { id: 'home' }) }, icon('home', 15), h('span', { text: t('blocked.home') })),
      h('a', { class: 'btn', href: 'pelix://settings/#privacy', onClick: (e) => { e.preventDefault(); PG.go('pelix://settings/#privacy'); } }, icon('settings', 15), h('span', { text: t('blocked.settings') }))
    ));
    card.appendChild(h('div', { class: 'msg-code', text: t('blocked.reasonLabel') }));
  }

  (async function main() {
    await PG.init({ active: '', titleKey: 'blocked.title', header: false });
    PG.onLang = render;
    render();
  })();
})();
