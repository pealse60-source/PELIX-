/* PELIX — vector wordmark "P E L I X": widely tracked thin geometric letters, silver PELI + crimson X.
   One shared component for the splash, the account chooser and the new-tab hero. No fonts, no network. */
(function () {
  'use strict';
  let seq = 0;
  // Centerline geometry in a 464×100 viewBox (stroke based, so letters stay crisp at any size).
  const LETTERS = [
    { name: 'P', d: 'M26 18 V82 M26 18 H68 L80 30 V42 L68 54 H26' },
    { name: 'E', d: 'M132 18 V82 M132 18 H184 M132 50 H170 M132 82 H184' },
    { name: 'L', d: 'M236 18 V82 H288' },
    { name: 'I', d: 'M338 18 V82' },
    { name: 'X', d: 'M384 18 L438 82 M438 18 L384 82', red: true }
  ];

  function markup(opts) {
    const o = opts || {};
    const id = `pw${++seq}`;
    const pd = Number.isFinite(Number(o.delay)) ? `${Math.max(0, Number(o.delay))}ms` : '0ms';
    const cls = `pelix-word${o.cls ? ` ${String(o.cls)}` : ''}${o.animated === false ? ' pw-static' : ''}`;
    let inner = '';
    LETTERS.forEach((L, i) => {
      const stroke = L.red ? `url(#${id}r)` : `url(#${id}s)`;
      inner += `<g class="pw-l" style="--i:${i}">`
        + `<path class="pw-base" pathLength="100" d="${L.d}" stroke="${stroke}"/>`
        + `<path class="pw-shine" pathLength="100" d="${L.d}"/>`
        + '</g>';
    });
    return `<span class="${cls}" role="img" aria-label="PELIX" style="--pd:${pd}">`
      + '<svg viewBox="0 0 464 100" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">'
      + `<defs>`
      + `<linearGradient id="${id}s" gradientUnits="userSpaceOnUse" x1="0" y1="18" x2="0" y2="82"><stop offset="0" stop-color="#ffffff"/><stop offset=".34" stop-color="#e9ecf5"/><stop offset=".62" stop-color="#a9aebf"/><stop offset=".82" stop-color="#dfe3ee"/><stop offset="1" stop-color="#8e93a6"/></linearGradient>`
      + `<linearGradient id="${id}r" gradientUnits="userSpaceOnUse" x1="0" y1="18" x2="0" y2="82"><stop offset="0" stop-color="#ff99a5"/><stop offset=".3" stop-color="#ff4055"/><stop offset=".62" stop-color="#e3102c"/><stop offset=".84" stop-color="#ff2a3d"/><stop offset="1" stop-color="#9d0a20"/></linearGradient>`
      + `</defs><g class="pw-letters">${inner}</g></svg></span>`;
  }

  function mount(host, opts) {
    if (!host) return null;
    host.innerHTML = markup(opts);
    return host;
  }

  window.PGBrand = { markup, mount, label: 'PELIX' };
})();
