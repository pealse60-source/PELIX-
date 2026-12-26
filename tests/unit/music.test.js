'use strict';
// Music panel backend: the scripts injected into service tabs and the MusicService state machine.
// The injected scripts are executed in a Node vm with a tiny fake DOM so the real selectors/fallbacks run.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('vm');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const { MusicService, MUSIC_SERVICES, MUSIC_PROBE, detectService, buildControlScript, buildProbeScript, buildVkSeekGeometryScript, buildVkSeekCheckScript } = require(path.join(ROOT, 'main', 'music.js'));

function el(opts = {}) {
  const attrs = Object.assign({}, opts.attrs || {});
  let text = opts.text || '';
  const node = {
    tagName: String(opts.tag || 'BUTTON').toUpperCase(),
    id: opts.id || '',
    className: opts.className || '',
    get textContent() { return text; },
    set textContent(v) { text = String(v); },
    src: opts.src || '',
    style: {},
    hidden: false,
    _visible: opts.visible !== false,
    _clicked: 0,
    getAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name) ? String(attrs[name]) : null; },
    setAttribute(name, v) { attrs[name] = String(v); },
    getBoundingClientRect() {
      if (!this._visible) return { width: 0, height: 0, left: 0, top: 0 };
      return opts.rect || { width: 40, height: 24, left: 0, top: 0 };
    },
    querySelector(sel) { return (opts.children && opts.children[sel]) || null; },
    addEventListener() {},
    dispatchEvent() { return true; },
    click() { this._clicked++; if (opts.onClick) opts.onClick(this); }
  };
  return node;
}

/** VK-style slider: reacts to the full pointer + mouse drag sequence like the real VKUI slider. */
function slider(opts = {}) {
  const attrs = Object.assign({
    'aria-valuemin': '0', 'aria-valuemax': '100',
    'aria-valuenow': String(opts.value === undefined ? 100 : opts.value)
  }, opts.attrs || {});
  const events = [];
  let down = false;
  let x = 0;
  const node = {
    _events: events,
    getAttribute(n) { return Object.prototype.hasOwnProperty.call(attrs, n) ? String(attrs[n]) : null; },
    setAttribute(n, v) { attrs[n] = String(v); },
    getBoundingClientRect() { return { left: opts.left || 0, top: opts.top || 0, width: opts.width === undefined ? 400 : opts.width, height: opts.height === undefined ? 16 : opts.height }; },
    dispatchEvent(ev) {
      events.push(ev.type);
      if (ev.type === 'pointerdown' || ev.type === 'mousedown') { down = true; x = ev.clientX; }
      else if (ev.type === 'pointermove' || ev.type === 'mousemove') { if (down) x = ev.clientX; }
      else if (ev.type === 'pointerup' || ev.type === 'mouseup' || ev.type === 'click') {
        if (down) {
          const r = this.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (x - r.left) / r.width));
          attrs['aria-valuenow'] = String(ratio * 100);
          if (opts.onChange) opts.onChange(ratio);
          down = false;
        }
      }
      return true;
    }
  };
  return node;
}

function media(opts = {}) {
  const m = {
    tagName: 'AUDIO', readyState: 4, currentSrc: opts.currentSrc || 'https://cdn.example/stream', src: '',
    paused: opts.paused !== false, ended: !!opts.ended, currentTime: opts.currentTime || 0, duration: opts.duration === undefined ? 200 : opts.duration,
    volume: opts.volume === undefined ? 1 : opts.volume, muted: false, _plays: 0, _pauses: 0,
    play() { this._plays++; this.paused = false; return Promise.resolve(); },
    pause() { this._pauses++; this.paused = true; }
  };
  return m;
}

const plain = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

/** Run an injected script in a fake page. `map` maps CSS selectors to elements; `all` lists buttons/media. */
async function runInPage(script, { host = 'open.spotify.com', map = {}, all = [], sliders = [], spans = [], mediaSession = null, win = {} } = {}) {
  const buttons = all.slice();
  const document = {
    querySelector(sel) { return Object.prototype.hasOwnProperty.call(map, sel) ? map[sel] : null; },
    querySelectorAll(sel) {
      if (/role="slider"/.test(sel)) return sliders;
      if (/span|time/.test(sel)) return spans;
      if (/(audio|video)/.test(sel)) return all.filter((x) => x.tagName === 'AUDIO' || x.tagName === 'VIDEO');
      if (/button/.test(sel)) return buttons;
      return [];
    }
  };
  const navigator = {};
  if (mediaSession) navigator.mediaSession = mediaSession;
  function MouseEvent(type, init) { this.type = type; Object.assign(this, init || {}); }
  const windowObj = Object.assign({}, win);
  const ctx = {
    document, navigator, location: { hostname: host, href: `https://${host}/` },
    window: windowObj, getComputedStyle: () => ({ display: 'block', visibility: 'visible', pointerEvents: 'auto' }),
    MouseEvent, setTimeout: (fn) => setTimeout(fn, 0),
    console, isFinite, Number, String, Array, Math, JSON, Promise, URL, Object, RegExp
  };
  const out = vm.runInNewContext(script, ctx, { timeout: 4000 });
  if (out && typeof out.then === 'function') return plain(await out);
  return plain(out);
}

test('detectService maps known music hosts and rejects everything else', () => {
  assert.equal(detectService('https://open.spotify.com/playlist/1'), 'spotify');
  assert.equal(detectService('https://music.youtube.com/watch?v=x'), 'ytmusic');
  assert.equal(detectService('https://vk.com/music'), 'vk');
  assert.equal(detectService('https://vk.ru/music'), 'vk');
  assert.equal(detectService('https://music.yandex.ru/home'), 'yandex');
  assert.equal(detectService('https://example.com/'), '');
  assert.equal(detectService('not a url'), '');
  assert.equal(MUSIC_SERVICES.length, 4);
  for (const s of MUSIC_SERVICES) assert.match(s.url, /^https:\/\//);
});

test('injected scripts parse, every action is known, probe script is stable', () => {
  for (const action of ['playpause', 'next', 'prev', 'volume', 'seek', 'bogus']) {
    const src = buildControlScript(action, 0.5);
    assert.doesNotThrow(() => new vm.Script(src), `control script for ${action}`);
  }
  assert.doesNotThrow(() => new vm.Script(buildProbeScript()));
  assert.equal(MUSIC_PROBE, buildProbeScript());
});

test('control script: play/pause clicks the site button and reports the real state change', async () => {
  const m = media({ paused: true });
  const btn = el({ attrs: { 'data-testid': 'control-button-playpause', 'aria-label': 'Play' }, onClick: () => { m.paused = !m.paused; } });
  const res = await runInPage(buildControlScript('playpause'), {
    map: { '[data-testid="control-button-playpause"]': btn },
    all: [m, btn]
  });
  assert.deepEqual(res, { ok: true, via: 'button' });
  assert.equal(btn._clicked, 1);
  assert.equal(m.paused, false);
});

test('control script: play/pause falls back to the media element when no button responds', async () => {
  const m = media({ paused: true });
  const res = await runInPage(buildControlScript('playpause'), { host: 'example.org', all: [m] });
  assert.deepEqual(res, { ok: true, via: 'media' });
  assert.equal(m._plays, 1);
  assert.equal(m.paused, false);
  const res2 = await runInPage(buildControlScript('playpause'), { host: 'example.org', all: [m] });
  assert.deepEqual(res2, { ok: true, via: 'media' });
  assert.equal(m._pauses, 1);
  assert.equal(m.paused, true);
});

test('control script: VK play/pause presses the state button and verifies the icon/text flip', async () => {
  const svg = el({ tag: 'SVG', attrs: { class: 'vkit-5GBuVB vkuiIcon vkuiIcon--28 vkuiIcon--pause_circle_28' } });
  const btn = el({
    text: 'Пауза', attrs: { 'data-testid': 'audio-player-controls-state-button' }, children: { svg },
    onClick: () => {
      const playing = /pause_circle/.test(svg.getAttribute('class'));
      svg.setAttribute('class', `vkuiIcon vkuiIcon--28 vkuiIcon--${playing ? 'play' : 'pause'}_circle_28`);
      btn.textContent = playing ? 'Слушать' : 'Пауза';
    }
  });
  const map = { '[data-testid="audio-player-controls-state-button"]': btn };
  const res = await runInPage(buildControlScript('playpause'), { host: 'vk.ru', map, all: [] });
  assert.deepEqual(res, { ok: true, via: 'vk-button' });
  assert.equal(btn._clicked, 1);
  assert.match(svg.getAttribute('class'), /play_circle_28/);
  const res2 = await runInPage(buildControlScript('playpause'), { host: 'vk.ru', map, all: [] });
  assert.deepEqual(res2, { ok: true, via: 'vk-button' });
  assert.equal(btn._clicked, 2);
  assert.match(svg.getAttribute('class'), /pause_circle_28/);
});

test('control script: VK volume drags its slider with the full pointer/mouse sequence', async () => {
  const vol = slider({ left: 100, top: 40, width: 70, value: 100, attrs: { 'data-testid': 'audioplayervolumeslider-bar-slider' } });
  const map = { '[data-testid="audioplayervolumeslider-bar-slider"]': vol };
  const res = await runInPage(buildControlScript('volume', 0.35), { host: 'vk.ru', map, all: [] });
  assert.deepEqual(res, { ok: true, via: 'vk-slider' });
  assert.ok(Math.abs(Number(vol.getAttribute('aria-valuenow')) - 35) < 0.001);
  assert.deepEqual(vol._events, ['pointerdown', 'mousedown', 'pointermove', 'mousemove', 'pointerup', 'mouseup', 'click']);
  // Volume 0 lands on the very start of the track, which is a valid value.
  const resZero = await runInPage(buildControlScript('volume', 0), { host: 'vk.ru', map, all: [] });
  assert.equal(resZero.ok, true);
  assert.equal(Number(vol.getAttribute('aria-valuenow')), 0);
  const resLow = await runInPage(buildControlScript('volume', 0.02), { host: 'vk.ru', map, all: [] });
  assert.equal(resLow.ok, true);
  assert.ok(Number(vol.getAttribute('aria-valuenow')) < 3);
  assert.equal((await runInPage(buildControlScript('volume', 'loud'), { host: 'vk.ru', map, all: [] })).ok, false);
});

test('control script: VK seek drags the interactive progress slider (duration hint or timer estimate)', async () => {
  const buffer = el({ tag: 'DIV', attrs: { class: 'vkit-yeJH45 vkit-KvsSlA', role: 'slider', 'aria-valuenow': '100', 'aria-label': 'Прогресс буфферизации' } });
  const visual = el({ tag: 'DIV', attrs: { class: 'vkit-yeJH45 vkit-KvsSlA', role: 'slider', 'aria-valuenow': '25', 'aria-label': 'Прогресс воспроизведения' } });
  const seek = slider({ left: 100, top: 103, width: 400, value: 30, attrs: { class: 'vkit-yeJH45 vkit-o1yFxU', role: 'slider', 'aria-label': 'Прогресс воспроизведения' } });
  const timer = el({ tag: 'SPAN', text: '1:00', attrs: { 'data-testid': 'AudioPlayerBlock_ProgressTimer' } });
  const map = { '[data-testid="AudioPlayerBlock_ProgressTimer"]': timer };
  const sliders = [buffer, visual, seek];
  const res = await runInPage(buildControlScript('seek', { t: 120, d: 0 }), { host: 'vk.ru', map, sliders, all: [] });
  assert.deepEqual(res, { ok: true, via: 'vk-slider' });
  assert.ok(Math.abs(Number(seek.getAttribute('aria-valuenow')) - 50) < 0.001, '120 s of an estimated 240 s track lands at 50%');
  assert.deepEqual(seek._events, ['pointerdown', 'mousedown', 'pointermove', 'mousemove', 'pointerup', 'mouseup', 'click']);
  const res2 = await runInPage(buildControlScript('seek', { t: 60, d: 240 }), { host: 'vk.ru', map, sliders, all: [] });
  assert.equal(res2.ok, true);
  assert.ok(Math.abs(Number(seek.getAttribute('aria-valuenow')) - 25) < 0.001);
});

test('control script: next clicks the selector button and verifies the track changed', async () => {
  const m = media({ paused: false, currentTime: 10 });
  const ms = { metadata: { title: 'Track One', artist: 'Artist' }, playbackState: 'playing' };
  const next = el({ attrs: { 'data-testid': 'control-button-skip-forward', 'aria-label': 'Next' }, onClick: () => { ms.metadata = { title: 'Track Two', artist: 'Artist' }; m.currentTime = 0; } });
  const res = await runInPage(buildControlScript('next'), { map: { '[data-testid="control-button-skip-forward"]': next }, all: [m, next], mediaSession: ms });
  assert.deepEqual(res, { ok: true, via: 'selector' });
  assert.equal(next._clicked, 1);
});

test('control script: VK next/prev press the forward/backward buttons', async () => {
  let title = 'Track One';
  const titleEl = el({ tag: 'DIV', attrs: { 'data-testid': 'audioplayeraudioinfo-title' } });
  Object.defineProperty(titleEl, 'textContent', { get: () => title, set: (v) => { title = String(v); } });
  const fwd = el({ attrs: { 'data-testid': 'audio-player-controls-forward-button' }, onClick: () => { titleEl.textContent = 'Track Two'; } });
  const back = el({ attrs: { 'data-testid': 'audio-player-controls-backward-button' }, onClick: () => { titleEl.textContent = 'Track Zero'; } });
  const map = {
    '[data-testid="audioplayeraudioinfo-title"]': titleEl,
    '[data-testid="audio-player-controls-forward-button"]': fwd,
    '[data-testid="audio-player-controls-backward-button"]': back
  };
  assert.deepEqual(await runInPage(buildControlScript('next'), { host: 'vk.ru', map, all: [] }), { ok: true, via: 'selector' });
  assert.equal(fwd._clicked, 1);
  assert.deepEqual(await runInPage(buildControlScript('prev'), { host: 'vk.ru', map, all: [] }), { ok: true, via: 'selector' });
  assert.equal(back._clicked, 1);
});

test('control script: previous/next can be found by aria-label on any site', async () => {
  const m = media({ paused: false, currentTime: 50 });
  const ms = { metadata: { title: 'A', artist: 'B' }, playbackState: 'playing' };
  const prev = el({ attrs: { 'aria-label': 'Предыдущий трек' }, onClick: () => { ms.metadata = { title: 'Prev', artist: 'B' }; m.currentTime = 0; } });
  const res = await runInPage(buildControlScript('prev'), { host: 'music.youtube.com', all: [m, prev], mediaSession: ms });
  assert.deepEqual(res, { ok: true, via: 'label' });
  assert.equal(prev._clicked, 1);
});

test('control script: volume and seek drive the media element, clamping values', async () => {
  const m = media({ duration: 120, currentTime: 5 });
  const vol = await runInPage(buildControlScript('volume', 0.35), { all: [m] });
  assert.deepEqual(vol, { ok: true, via: 'media' });
  assert.equal(m.volume, 0.35);
  assert.equal(m.muted, false);
  await runInPage(buildControlScript('volume', 0), { all: [m] });
  assert.equal(m.volume, 0);
  assert.equal(m.muted, true);
  await runInPage(buildControlScript('volume', 9), { all: [m] });
  assert.equal(m.volume, 1);
  assert.equal(m.muted, false);

  const seek = await runInPage(buildControlScript('seek', 42.5), { all: [m] });
  assert.deepEqual(seek, { ok: true, via: 'media' });
  assert.equal(m.currentTime, 42.5);
  await runInPage(buildControlScript('seek', 9999), { all: [m] });
  assert.equal(m.currentTime, 119.9, 'seek is clamped just before the end');
  const bad = await runInPage(buildControlScript('volume', 'loud'), { all: [m] });
  assert.equal(bad.ok, false);
  const noMedia = await runInPage(buildControlScript('seek', 10), { all: [] });
  assert.equal(noMedia.ok, false);
});

test('control script: unknown action and missing controls fail cleanly', async () => {
  assert.deepEqual(await runInPage(buildControlScript('dance'), { all: [media()] }), { ok: false, error: 'unknown_action' });
  const res = await runInPage(buildControlScript('next'), { host: 'open.spotify.com', all: [media({ duration: -1 })] });
  assert.equal(res.ok, false);
});

test('probe script: DOM fallbacks extract title/artist/artwork and playback position', async () => {
  const m = media({ paused: false, currentTime: 61.5, duration: 210 });
  const map = {
    'ytmusic-player-bar yt-formatted-string.title': el({ tag: 'SPAN', text: '  Ночной эфир  ' }),
    'ytmusic-player-bar .byline a': el({ tag: 'A', text: 'PELIX Sound' }),
    'ytmusic-player-bar #song-image img': el({ tag: 'IMG', src: 'https://lh3.googleusercontent.com/cover=w120-h120' })
  };
  const p = await runInPage(buildProbeScript(), { host: 'music.youtube.com', map, all: [m] });
  assert.equal(p.title, 'Ночной эфир');
  assert.equal(p.artist, 'PELIX Sound');
  assert.equal(p.album, '');
  assert.equal(p.artworkSrc, 'https://lh3.googleusercontent.com/cover=w120-h120');
  assert.equal(p.playing, true);
  assert.equal(p.position, 61.5);
  assert.equal(p.duration, 210);
  assert.equal(p.mediaFound, true);
});

test('probe script: VK Music reads the DOM player (no <audio>/<video>) including timer-derived duration', async () => {
  const svg = el({ tag: 'SVG', attrs: { class: 'vkit-5GBuVB vkuiIcon vkuiIcon--28 vkuiIcon--pause_circle_28' } });
  const btn = el({ text: 'Пауза', attrs: { 'data-testid': 'audio-player-controls-state-button' }, children: { svg } });
  const buffer = el({ tag: 'DIV', attrs: { class: 'vkit-yeJH45 vkit-KvsSlA', role: 'slider', 'aria-valuenow': '99.999', 'aria-label': 'Прогресс буфферизации' } });
  const visual = el({ tag: 'DIV', attrs: { class: 'vkit-yeJH45 vkit-KvsSlA', role: 'slider', 'aria-valuenow': '25', 'aria-label': 'Прогресс воспроизведения' } });
  const map = {
    '[data-testid="audio-player-controls-state-button"]': btn,
    '[data-testid="audioplayeraudioinfo-title"]': el({ tag: 'DIV', text: ' Ночной трек ' }),
    '[data-testid="AudioPlayerBlock_Authors"]': el({ tag: 'DIV', text: 'VK Артист' }),
    '[data-testid="audioplayerplaybackbody-cover"] img': el({ tag: 'IMG', src: 'https://sun9-1.vkuserphoto.ru/cover.jpg?size=300x300' }),
    '[data-testid="AudioPlayerBlock_ProgressTimer"]': el({ tag: 'SPAN', text: '0:24' })
  };
  const p = await runInPage(buildProbeScript(), { host: 'vk.ru', map, sliders: [buffer, visual], all: [] });
  assert.equal(p.title, 'Ночной трек');
  assert.equal(p.artist, 'VK Артист');
  assert.equal(p.artworkSrc, 'https://sun9-1.vkuserphoto.ru/cover.jpg?size=300x300');
  assert.equal(p.playing, true);
  assert.equal(p.position, 24);
  assert.ok(Math.abs(p.duration - 96) < 0.01, '24 s at 25% → 96 s');
  assert.equal(p.mediaFound, true);
  // Paused icon + label flip the playing flag.
  svg.setAttribute('class', 'vkuiIcon vkuiIcon--play_circle_28');
  btn.textContent = 'Слушать';
  const p2 = await runInPage(buildProbeScript(), { host: 'vk.ru', map, sliders: [buffer, visual], all: [] });
  assert.equal(p2.playing, false);
});

test('probe script: remembered volume is re-applied to new media elements', async () => {
  const m = media({ paused: true, volume: 1 });
  const p = await runInPage(buildProbeScript(), { host: 'open.spotify.com', all: [m], win: { __pelixVol: 0.4 } });
  assert.equal(p.title, '');
  assert.equal(m.volume, 0.4);
  assert.equal(m.muted, false);
  const v = await runInPage(buildProbeScript(), { host: 'vk.ru', map: {}, all: [], win: { __pelixVol: 0 } });
  assert.equal(v, null);
});

test('probe script: mediaSession metadata wins, artwork picks the largest entry, paused video is reported', async () => {
  const m = media({ paused: true, currentTime: 12, duration: 300 });
  const ms = {
    metadata: { title: 'Session Song', artist: 'Session Artist', album: 'Album X', artwork: [{ src: '/small.jpg' }, { src: 'https://i.scdn.co/large.jpg' }] },
    playbackState: 'paused'
  };
  const p = await runInPage(buildProbeScript(), { host: 'open.spotify.com', all: [m], mediaSession: ms });
  assert.equal(p.title, 'Session Song');
  assert.equal(p.artist, 'Session Artist');
  assert.equal(p.album, 'Album X');
  assert.equal(p.artworkSrc, 'https://i.scdn.co/large.jpg');
  assert.equal(p.playing, false);
  assert.equal(p.position, 12);
  assert.equal(p.duration, 300);
});

test('probe script: og:title fallback strips the service suffix; empty pages return null', async () => {
  const map = { 'meta[property="og:title"]': el({ tag: 'META', attrs: { content: 'Midnight Drive - Spotify Web Player' } }) };
  const p = await runInPage(buildProbeScript(), { host: 'open.spotify.com', map, mediaSession: { metadata: { title: '', artist: '' }, playbackState: 'none' }, all: [] });
  assert.equal(p.title, 'Midnight Drive');
  assert.equal(p.position, 0);
  assert.equal(p.duration, -1);
  assert.equal(await runInPage(buildProbeScript(), { host: 'open.spotify.com', all: [] }), null);
});

function fakeCtx({ music = true, tabs: initialTabs = null } = {}) {
  const wc = {
    executeJavaScript: async () => ({ ok: true, via: 'button' }),
    isDestroyed: () => false
  };
  const tab = { id: 'tab-1', url: 'https://open.spotify.com/', asleep: false, loading: false, wc, _view: false, ensureView() { this._view = true; } };
  const tabs = initialTabs || [tab];
  const created = [];
  const controller = {
    tabs: {
      all: () => tabs.filter((t) => t && t._closed !== true),
      create: (opts) => {
        const t = {
          id: `new-${created.length + 1}`, url: opts.url, asleep: false, loading: false,
          wc: { executeJavaScript: async () => ({ ok: true, via: 'button' }), isDestroyed: () => false },
          ensureView() { this._view = true; }
        };
        t.opts = opts;
        t._view = false;
        t.ensureView = function () { this._view = true; };
        created.push(t);
        tabs.push(t);
        return t;
      },
      wake: (id) => { const t = tabs.find((x) => x.id === id); if (t) t.asleep = false; return !!t; },
      close: (id) => { const t = tabs.find((x) => x.id === id); if (t) t._closed = true; }
    }
  };
  const store = { 'modules.music': music };
  const settings = {
    get: (k, d) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : d),
    set: (k, v) => { store[k] = v; }
  };
  const ctx = {
    tab, tabs, created, controller, settings, store,
    t: (k) => k,
    session: null,
    windowManager: { getControllerForContext: () => controller }
  };
  return ctx;
}

const payload = (over = {}) => Object.assign({ title: 'Song A', artist: 'Artist A', album: 'Album A', artworkSrc: '', playing: true, position: 10, duration: 240, url: 'https://open.spotify.com/', mediaFound: true }, over);

test('MusicService.updateFromPage: emits on real changes, stays silent while only the clock moves', () => {
  const ctx = fakeCtx();
  const svc = new MusicService(ctx);
  let events = 0; svc.on('changed', () => events++);
  svc.updateFromPage(ctx.tab.wc, payload(), ctx.tab);
  assert.equal(events, 1);
  assert.equal(svc.current.title, 'Song A');
  assert.equal(svc.current.service, 'spotify');
  assert.equal(svc.state().current.tabId, 'tab-1');
  // Same payload, position moved: silent in-place sync.
  svc.updateFromPage(ctx.tab.wc, payload({ position: 12.5 }), ctx.tab);
  assert.equal(events, 1, 'position-only poll must not emit');
  assert.equal(svc.current.position, 12.5);
  svc.syncPosition('tab-1', { position: 20, duration: 240 });
  assert.equal(svc.current.position, 20);
  assert.equal(events, 1);
  // Playing state flips: emit.
  svc.updateFromPage(ctx.tab.wc, payload({ position: 21, playing: false }), ctx.tab);
  assert.equal(events, 2);
  assert.equal(svc.current.playing, false);
  // Non-service URLs are ignored.
  svc.updateFromPage(ctx.tab.wc, payload({ url: 'https://example.com/' }), { id: 'tab-2', url: 'https://example.com/' });
  assert.equal(svc.current.tabId, 'tab-1');
  svc.tabClosed('tab-1');
  assert.equal(svc.current, null);
  assert.equal(events, 3);
  // The last track is remembered for the "Continue" card even though the tab is gone.
  assert.equal(svc.state().last.title, 'Song A');
  assert.equal(svc.state().lastService, 'spotify');
  svc.dispose();
});

test('MusicService.updateFromPage: VK duration estimation jitter does not re-broadcast the same track', () => {
  const ctx = fakeCtx();
  const vk = { id: 'vk-1', url: 'https://vk.ru/music', asleep: false, wc: ctx.tab.wc };
  ctx.tabs.push(vk);
  const svc = new MusicService(ctx);
  let events = 0; svc.on('changed', () => events++);
  const vkPayload = (over = {}) => payload(Object.assign({ title: 'VK Track', artist: 'VK Artist', url: 'https://vk.ru/music', pageUrl: 'https://vk.ru/music?z=abc', position: 24, duration: 96 }, over));
  svc.updateFromPage(vk.wc, vkPayload(), vk);
  assert.equal(events, 1);
  assert.equal(svc.current.service, 'vk');
  // Next poll: timer rounded to 25 s and percent moved → raw estimate 100 s, within 12% → keep 96 s, no emit.
  svc.updateFromPage(vk.wc, vkPayload({ position: 25, duration: 100 }), vk);
  assert.equal(events, 1);
  assert.equal(svc.current.duration, 96);
  assert.equal(svc.current.position, 25);
  // A different track accepts its own duration estimate.
  svc.updateFromPage(vk.wc, vkPayload({ title: 'Next Track', position: 0, duration: 180 }), vk);
  assert.equal(events, 2);
  assert.equal(svc.current.duration, 180);
  svc.dispose();
});

test('MusicService.updateFromPage: empty pages without a previous track are ignored', () => {
  const ctx = fakeCtx();
  const svc = new MusicService(ctx);
  let events = 0; svc.on('changed', () => events++);
  svc.updateFromPage(ctx.tab.wc, payload({ title: '', artist: '', playing: false, position: 0, duration: -1 }), ctx.tab);
  assert.equal(svc.current, null);
  assert.equal(events, 0);
  svc.dispose();
});

test('MusicService: https artwork is fetched once, validated and attached as a data URL', async () => {
  const ctx = fakeCtx();
  let fetches = 0;
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  ctx.session = {
    fetch: async () => {
      fetches++;
      return { ok: true, headers: { get: (h) => (h === 'content-type' ? 'image/png' : null) }, arrayBuffer: async () => png.buffer };
    }
  };
  const svc = new MusicService(ctx);
  let events = 0; svc.on('changed', () => events++);
  svc.updateFromPage(ctx.tab.wc, payload({ artworkSrc: 'https://i.scdn.co/image/abc' }), ctx.tab);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fetches, 1);
  assert.match(svc.current.artwork, /^data:image\/png;base64,/);
  assert.equal(svc.current.artwork_src, 'https://i.scdn.co/image/abc');
  assert.ok(events >= 2, 'artwork arrival emits an update');
  assert.match(svc.state().last.artwork, /^data:image\/png;base64,/);
  // Same track on the next poll: cached, no second fetch.
  svc.updateFromPage(ctx.tab.wc, payload({ artworkSrc: 'https://i.scdn.co/image/abc', position: 11 }), ctx.tab);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(fetches, 1);
  // data: URLs are used directly without fetching.
  svc.updateFromPage(ctx.tab.wc, payload({ title: 'Song B', artworkSrc: 'data:image/jpeg;base64,AAAA' }), ctx.tab);
  assert.equal(svc.current.artwork, 'data:image/jpeg;base64,AAAA');
  assert.equal(fetches, 1);
  svc.dispose();
});

test('MusicService: non-image or oversized artwork responses are ignored without breaking state', async () => {
  const ctx = fakeCtx();
  ctx.session = {
    fetch: async () => ({ ok: true, headers: { get: (h) => (h === 'content-type' ? 'text/html' : null) }, arrayBuffer: async () => new ArrayBuffer(8) })
  };
  const svc = new MusicService(ctx);
  svc.updateFromPage(ctx.tab.wc, payload({ artworkSrc: 'https://evil.example/cover.png' }), ctx.tab);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(svc.current.artwork, '');
  assert.equal(svc.current.title, 'Song A');
  svc.dispose();
});

test('MusicService.command: playpause toggles optimistically, wrong action/disabled/no tab fail with localized keys', async () => {
  const ctx = fakeCtx();
  const svc = new MusicService(ctx);
  svc.updateFromPage(ctx.tab.wc, payload(), ctx.tab);
  assert.equal(svc.current.playing, true);
  const r = await svc.command('playpause');
  assert.deepEqual(r, { ok: true, via: 'button' });
  assert.equal(svc.current.playing, false, 'optimistic toggle until the probe confirms');
  const bad = await svc.command('dance');
  assert.deepEqual(bad, { ok: false, error: 'music.errorUnknown' });
  ctx.tab.wc.executeJavaScript = async () => ({ ok: false });
  const failed = await svc.command('next');
  assert.deepEqual(failed, { ok: false, error: 'music.errorNoControl' });
  // Volume without a usable player is still stored (no error toast while dragging the slider).
  const volStored = await svc.command('volume', { value: 0.5 });
  assert.deepEqual(volStored, { ok: true, via: '', applied: false, stored: true });
  assert.equal(svc.volume, 0.5);
  // No service tab at all and no remembered service: playpause fails with errorNoTab.
  const emptyCtx = fakeCtx({ tabs: [] });
  const empty = new MusicService(emptyCtx);
  assert.deepEqual(await empty.command('playpause'), { ok: false, error: 'music.errorNoTab' });
  assert.deepEqual(await empty.command('volume', { value: 0.25 }), { ok: true, via: '', applied: false, stored: true });
  assert.equal(empty.volume, 0.25);
  const offCtx = fakeCtx({ music: false });
  const off = new MusicService(offCtx);
  assert.deepEqual(await off.command('playpause'), { ok: false, error: 'music.errorDisabled' });
  svc.dispose(); empty.dispose();
});

test('MusicService.command: volume and seek update the shared state and emit; scheduled refresh calls probe', async () => {
  const ctx = fakeCtx();
  const svc = new MusicService(ctx);
  svc.updateFromPage(ctx.tab.wc, payload({ position: 30, duration: 200 }), ctx.tab);
  let events = 0; svc.on('changed', () => events++);
  svc.ctx.tab.wc.executeJavaScript = async () => ({ ok: true, via: 'media' });
  const vr = await svc.command('volume', { value: 0.42 });
  assert.equal(vr.ok, true);
  assert.equal(vr.applied, true);
  assert.equal(svc.volume, 0.42);
  assert.equal(svc.state().volume, 0.42);
  const sr = await svc.command('seek', { value: 75.5 });
  assert.equal(sr.ok, true);
  assert.equal(svc.current.position, 75.5);
  assert.equal(events, 2);
  // _targetTab prefers the tab owning the current track, then any tab of the requested service.
  ctx.tab.wc.executeJavaScript = async () => { throw new Error('boom'); };
  const crashed = await svc.command('next');
  assert.equal(crashed.ok, false);
  assert.match(crashed.error, /^music\.errorPage/);
  svc.dispose();
});

test('MusicService.command: after the service tab closes, playpause reopens the remembered URL in the background, retries and applies saved volume', async () => {
  const ctx = fakeCtx();
  const svc = new MusicService(ctx);
  const vk = { id: 'vk-old', url: 'https://vk.ru/music', asleep: false, wc: ctx.tab.wc };
  ctx.tabs.push(vk);
  svc.updateFromPage(vk.wc, payload({ title: 'VK Song', artist: 'VK Artist', url: 'https://vk.ru/music', pageUrl: 'https://vk.ru/music?z=track-1', position: 40, duration: 150 }), vk);
  assert.equal(svc.current.service, 'vk');
  await svc.command('volume', { value: 0.35 });
  assert.equal(svc.volume, 0.35);
  // Close the VK tab: the track is gone from the panel, but remembered.
  ctx.tabs.splice(ctx.tabs.indexOf(vk), 1);
  ctx.tabs.splice(ctx.tabs.indexOf(ctx.tab), 1); // no other tabs either
  svc.tabClosed('vk-old');
  assert.equal(svc.current, null);
  assert.equal(svc.state().last.title, 'VK Song');
  assert.equal(svc.state().lastService, 'vk');

  // The SPA player is not ready on the first attempt: the volume + playpause calls fail once, then succeed.
  const origCreate = ctx.controller.tabs.create;
  let createdTab = null, calls = [];
  ctx.controller.tabs.create = (opts) => {
    createdTab = origCreate(opts);
    createdTab.wc.executeJavaScript = async (src) => {
      calls.push(/var action="([^"]+)"/.exec(src)?.[1] || '?');
      return calls.length <= 2 ? { ok: false } : { ok: true, via: 'vk-button' };
    };
    return createdTab;
  };
  const t0 = Date.now();
  const res = await svc.command('playpause', { service: 'vk' });
  assert.deepEqual(res, { ok: true, via: 'vk-button' });
  assert.ok(Date.now() - t0 >= 400, 'retry waited for the SPA player to mount');
  assert.equal(createdTab.url, 'https://vk.ru/music?z=track-1');
  assert.deepEqual(createdTab.opts, { url: 'https://vk.ru/music?z=track-1', active: false, background: true });
  assert.equal(calls[0], 'volume');
  assert.equal(calls[1], 'playpause');
  assert.equal(calls[2], 'volume');
  assert.equal(calls[3], 'playpause');
  assert.equal(createdTab._view, true, 'the background tab view was created');
  svc.dispose();
});

test('MusicService.command: a sleeping service tab is woken instead of reopening a new one', async () => {
  const ctx = fakeCtx();
  const svc = new MusicService(ctx);
  const vk = { id: 'vk-sleep', url: 'https://vk.ru/music', asleep: true, loading: false, wc: null, ensureView() { this._view = true; } };
  // Fake wake recreates the view/webContents, like TabManager.wake + Tab.ensureView.
  ctx.controller.tabs.wake = (id) => {
    if (vk.id !== id || !vk.asleep) return false;
    vk.asleep = false;
    vk.wc = { executeJavaScript: async () => ({ ok: true, via: 'vk-button' }), isDestroyed: () => false };
    return true;
  };
  ctx.tabs.push(vk);
  const res = await svc.command('playpause', { service: 'vk' });
  assert.deepEqual(res, { ok: true, via: 'vk-button' });
  assert.equal(vk.asleep, false);
  assert.equal(vk._view, true);
  assert.equal(ctx.created.length, 0, 'no new tab was created');
  svc.dispose();
});

test('vk seek geometry/check scripts: compute the press point from the interactive slider and verify it', async () => {
  const buffer = el({ tag: 'DIV', attrs: { class: 'vkit-yeJH45 vkit-KvsSlA', role: 'slider', 'aria-valuenow': '99.9', 'aria-label': 'Прогресс буфферизации' } });
  const visual = el({ tag: 'DIV', attrs: { class: 'vkit-yeJH45 vkit-KvsSlA', role: 'slider', 'aria-valuenow': '40', 'aria-label': 'Прогресс воспроизведения' } });
  const seek = slider({ left: 100, top: 103, width: 400, value: 40, attrs: { class: 'vkit-yeJH45 vkit-o1yFxU', role: 'slider', 'aria-label': 'Прогресс воспроизведения' } });
  const timer = el({ tag: 'SPAN', text: '1:00', attrs: { 'data-testid': 'AudioPlayerBlock_ProgressTimer' } });
  const map = { '[data-testid="AudioPlayerBlock_ProgressTimer"]': timer };
  const opts = { host: 'vk.ru', map, sliders: [buffer, visual, seek], all: [] };
  const g = await runInPage(buildVkSeekGeometryScript(100, 250), opts);
  assert.equal(g.ok, true);
  assert.ok(Math.abs(g.ratio - 0.4) < 1e-9);
  assert.ok(Math.abs(g.x - (100 + 0.4 * 400)) < 1e-9);
  assert.equal(g.y, 111);
  // Without a hint the duration is estimated from the visual progress + timer (1:00 at 40% → 150 s).
  const g2 = await runInPage(buildVkSeekGeometryScript(60, 0), opts);
  assert.ok(Math.abs(g2.ratio - 0.4) < 1e-6, '60 s of estimated 150 s');
  // Check accepts the value written by the drag, and rejects an unchanged slider with a far timer.
  const c1 = await runInPage(buildVkSeekCheckScript(0.4, 100), opts);
  assert.equal(c1.ok, true);
  const c2 = await runInPage(buildVkSeekCheckScript(0.9, 200), opts);
  assert.equal(c2.ok, false);
  const c3 = await runInPage(buildVkSeekCheckScript(0.9, 61), opts);
  assert.equal(c3.ok, true, 'timer near the target confirms the seek even before the slider updates');
  // Missing sliders fail cleanly.
  const none = await runInPage(buildVkSeekGeometryScript(10, 100), { host: 'vk.ru', map, sliders: [], all: [] });
  assert.equal(none.ok, false);
  assert.equal((await runInPage(buildVkSeekCheckScript(0.4, 10), { host: 'vk.ru', map, sliders: [], all: [] })).ok, false);
});

test('MusicService.command: VK seek uses trusted mouse input on the interactive slider', async () => {
  const ctx = fakeCtx();
  const sent = [];
  const timer = el({ tag: 'SPAN', text: '0:20', attrs: { 'data-testid': 'AudioPlayerBlock_ProgressTimer' } });
  const vk = {
    id: 'vk-native', url: 'https://vk.ru/music', asleep: false, loading: false, ensureView() {},
    wc: {
      isDestroyed: () => false,
      sendInputEvent: (ev) => { sent.push(ev); if (ev.type === 'mouseDown') timer.textContent = '1:00'; },
      executeJavaScript: async (src) => {
        if (src.includes('pelix:vk-seek-geom')) return { ok: true, ratio: 60 / 148, x: 840 + (60 / 148) * 430, y: 111, left: 840, width: 430 };
        if (src.includes('pelix:vk-seek-check')) return { ok: true, by: 'slider' };
        return { ok: true, via: 'vk-slider' };
      }
    }
  };
  ctx.tabs.push(vk);
  const svc = new MusicService(ctx);
  svc.updateFromPage(vk.wc, payload({ title: 'VK Song', artist: 'VK Artist', url: 'https://vk.ru/music', position: 20, duration: 148 }), vk);
  let events = 0; svc.on('changed', () => events++);
  const res = await svc.command('seek', { value: 60 });
  assert.deepEqual(res, { ok: true, via: 'vk-seek' });
  assert.deepEqual(sent.map((e) => e.type), ['mouseMove', 'mouseDown', 'mouseMove', 'mouseUp']);
  const down = sent[1];
  assert.equal(down.x, Math.round(840 + (60 / 148) * 430));
  assert.equal(down.y, 111);
  assert.equal(down.button, 'left');
  assert.equal(svc.current.position, 60);
  assert.equal(events, 1);
  svc.dispose();
});

test('MusicService.command: VK seek falls back to the DOM drag when native input is not confirmed', async () => {
  const ctx = fakeCtx();
  const seen = [];
  const vk = {
    id: 'vk-fallback', url: 'https://vk.ru/music', asleep: false, ensureView() {},
    wc: {
      isDestroyed: () => false,
      sendInputEvent: () => {},
      executeJavaScript: async (src) => {
        if (src.includes('pelix:vk-seek-geom')) return { ok: true, ratio: 0.5, x: 1050, y: 111, left: 840, width: 430 };
        if (src.includes('pelix:vk-seek-check')) return { ok: false };
        seen.push(src.includes('var action="seek"') ? 'seek-script' : 'other');
        return { ok: true, via: 'vk-slider' };
      }
    }
  };
  ctx.tabs.push(vk);
  const svc = new MusicService(ctx);
  svc.updateFromPage(vk.wc, payload({ title: 'VK Song', url: 'https://vk.ru/music', duration: 148, position: 20 }), vk);
  const res = await svc.command('seek', { value: 74 });
  assert.deepEqual(res, { ok: true, via: 'vk-slider' });
  assert.deepEqual(seen, ['seek-script']);
  assert.equal(svc.current.position, 74);
  svc.dispose();
});

test('MusicService: last track is persisted to profile settings and restored after restart', () => {
  const ctx = fakeCtx();
  const svc = new MusicService(ctx);
  assert.equal(svc.state().last, null);
  const p = payload({ title: 'Saved Song', artist: 'Saved Artist', url: 'https://open.spotify.com/track/1', pageUrl: 'https://open.spotify.com/track/1', position: 5, duration: 180 });
  svc.updateFromPage(ctx.tab.wc, p, ctx.tab);
  assert.equal(ctx.store['music.last'].title, 'Saved Song');
  assert.equal(ctx.store['music.last'].service, 'spotify');
  assert.equal(ctx.store['music.last'].url, 'https://open.spotify.com/track/1');
  // Position ticks must not rewrite the stored record on every poll.
  let writes = 0; const origSet = ctx.settings.set;
  ctx.settings.set = (k, v) => { writes++; origSet(k, v); };
  svc.updateFromPage(ctx.tab.wc, payload({ title: 'Saved Song', artist: 'Saved Artist', url: 'https://open.spotify.com/track/1', pageUrl: 'https://open.spotify.com/track/1', position: 6, duration: 180 }), ctx.tab);
  assert.equal(writes, 0);
  // Next track: one write.
  svc.updateFromPage(ctx.tab.wc, payload({ title: 'Other Song', artist: 'Saved Artist', url: 'https://open.spotify.com/track/2', pageUrl: 'https://open.spotify.com/track/2', position: 0, duration: 200 }), ctx.tab);
  assert.equal(ctx.store['music.last'].title, 'Other Song');
  svc.dispose();
  // A new service instance (browser restart) offers the remembered track as "Continue" before any probe.
  const ctx2 = fakeCtx();
  ctx2.store['music.last'] = ctx.store['music.last'];
  const svc2 = new MusicService(ctx2);
  assert.equal(svc2.current, null);
  assert.equal(svc2.state().last.title, 'Other Song');
  assert.equal(svc2.state().lastService, 'spotify');
  assert.equal(svc2.lastUrl, 'https://open.spotify.com/track/2');
  // Malformed saved data is ignored.
  const ctx3 = fakeCtx();
  ctx3.store['music.last'] = { service: 'spotify', title: '' };
  assert.equal(new MusicService(ctx3).state().last, null);
  svc2.dispose();
});

// ── Current VK Music markup (no data-testid attributes) ─────────────────────────────────────────
// VK's desktop player now exposes only VKUI icon classes on buttons and unlabelled [role="slider"]
// elements for volume. These helpers mirror the live DOM shape (a .AudioPlayerBlock__root subtree).
function vkRootMock({ buttons = [], sliders = [], spans = [] } = {}) {
  return {
    querySelectorAll(sel) {
      if (/role="slider"/.test(sel)) return sliders;
      if (/span|time/.test(sel)) return spans;
      if (/button/.test(sel)) return buttons;
      return [];
    }
  };
}
function vkIconBtn(icon, extra = {}) {
  const svg = el({ tag: 'SVG', attrs: { class: `vkit-5GBuVB vkuiIcon vkuiIcon--28 vkuiIcon--${icon}` } });
  const btn = el(Object.assign({
    tag: 'BUTTON', text: '', children: { svg },
    onClick: () => {
      if (/pause_circle/.test(svg.getAttribute('class'))) {
        svg.setAttribute('class', 'vkit-5GBuVB vkuiIcon vkuiIcon--28 vkuiIcon--play_circle_28');
        btn.textContent = 'Слушать';
      } else {
        svg.setAttribute('class', 'vkit-5GBuVB vkuiIcon vkuiIcon--28 vkuiIcon--pause_circle_28');
        btn.textContent = 'Пауза';
      }
    }
  }, extra));
  btn.textContent = /play_circle/.test(icon) ? 'Слушать' : 'Пауза';
  return btn;
}

test('control script: current VK markup without testids (icon classes, anonymous volume slider)', async () => {
  const play = vkIconBtn('play_circle_28');
  const next = vkIconBtn('skip_forward_24');
  const prev = vkIconBtn('skip_back_24');
  const vol = slider({ left: 100, top: 40, width: 70, value: 100, attrs: { class: 'vkit-abc vkit-def', role: 'slider' } });
  const root = vkRootMock({ buttons: [play, next, prev], sliders: [vol] });
  const map = { '.AudioPlayerBlock__root': root };
  const pp = await runInPage(buildControlScript('playpause'), { host: 'vk.ru', map });
  assert.deepEqual(pp, { ok: true, via: 'vk-button' });
  assert.equal(play._clicked, 1);
  assert.match(play.querySelector('svg').getAttribute('class'), /pause_circle_28/);
  const pp2 = await runInPage(buildControlScript('playpause'), { host: 'vk.ru', map });
  assert.deepEqual(pp2, { ok: true, via: 'vk-button' });
  assert.equal(play._clicked, 2);
  assert.match(play.querySelector('svg').getAttribute('class'), /play_circle_28/);

  const v = await runInPage(buildControlScript('volume', 0.42), { host: 'vk.ru', map });
  assert.deepEqual(v, { ok: true, via: 'vk-slider' });
  assert.ok(Math.abs(Number(vol.getAttribute('aria-valuenow')) - 42) < 0.001);
  assert.deepEqual(vol._events, ['pointerdown', 'mousedown', 'pointermove', 'mousemove', 'pointerup', 'mouseup', 'click']);
});

test('control script: current VK markup next/prev are found by their icon classes', async () => {
  const ms = { metadata: { title: 'Track One', artist: 'Artist' }, playbackState: 'playing' };
  const fwd = vkIconBtn('skip_forward_24', { onClick: () => { ms.metadata = { title: 'Track Two', artist: 'Artist' }; } });
  const back = vkIconBtn('skip_back_24', { onClick: () => { ms.metadata = { title: 'Track Zero', artist: 'Artist' }; } });
  const map = { '.AudioPlayerBlock__root': vkRootMock({ buttons: [fwd, back] }) };
  assert.deepEqual(await runInPage(buildControlScript('next'), { host: 'vk.ru', map, mediaSession: ms }), { ok: true, via: 'vk-button' });
  assert.equal(fwd._clicked, 1);
  assert.deepEqual(await runInPage(buildControlScript('prev'), { host: 'vk.ru', map, mediaSession: ms }), { ok: true, via: 'vk-button' });
  assert.equal(back._clicked, 1);
});

test('probe script: current VK markup reads mediaSession metadata, timer span and labelled sliders', async () => {
  const play = vkIconBtn('pause_circle_28');
  const buffer = el({ tag: 'DIV', attrs: { class: 'vkit-yeJH45 vkit-KvsSlA', role: 'slider', 'aria-valuenow': '99.9', 'aria-label': 'Прогресс буферизации' } });
  const visual = el({ tag: 'DIV', attrs: { class: 'vkit-yeJH45 vkit-KvsSlA', role: 'slider', 'aria-valuenow': '50', 'aria-label': 'Прогресс воспроизведения' } });
  const seek = slider({ left: 100, top: 103, width: 400, value: 30, attrs: { class: 'vkit-yeJH45 vkit-o1yFxU', role: 'slider', 'aria-label': 'Прогресс воспроизведения' } });
  const vol = el({ tag: 'DIV', attrs: { class: 'vkit-xyz', role: 'slider', 'aria-valuenow': '80' } });
  const timer = el({ tag: 'SPAN', text: '1:30' });
  const ms = { metadata: { title: 'Я не хочу (sped up)', artist: 'Дно', album: '', artwork: [{ src: 'https://sun9-9.vkuserphoto.ru/art.jpg' }] }, playbackState: 'playing' };
  const root = vkRootMock({ buttons: [play], sliders: [buffer, visual, seek, vol], spans: [timer] });
  const p = await runInPage(buildProbeScript(), { host: 'vk.ru', map: { '.AudioPlayerBlock__root': root }, mediaSession: ms });
  assert.equal(p.title, 'Я не хочу (sped up)');
  assert.equal(p.artist, 'Дно');
  assert.equal(p.artworkSrc, 'https://sun9-9.vkuserphoto.ru/art.jpg');
  assert.equal(p.playing, true);
  assert.equal(p.position, 90);
  assert.ok(Math.abs(p.duration - 180) < 0.01, '1:30 at 50% → 180 s');
  assert.equal(p.mediaFound, true);
  // Paused icon flips playing.
  play.querySelector('svg').setAttribute('class', 'vkuiIcon vkuiIcon--28 vkuiIcon--play_circle_28');
  play.textContent = 'Слушать';
  const p2 = await runInPage(buildProbeScript(), { host: 'vk.ru', map: { '.AudioPlayerBlock__root': root }, mediaSession: ms });
  assert.equal(p2.playing, false);
});

test('vk seek geometry/check scripts: current VK markup without testids', async () => {
  const buffer = el({ tag: 'DIV', attrs: { class: 'vkit-yeJH45 vkit-KvsSlA', role: 'slider', 'aria-valuenow': '100', 'aria-label': 'Прогресс буферизации' } });
  const visual = el({ tag: 'DIV', attrs: { class: 'vkit-yeJH45 vkit-KvsSlA', role: 'slider', 'aria-valuenow': '50', 'aria-label': 'Прогресс воспроизведения' } });
  const seek = slider({ left: 100, top: 103, width: 400, value: 30, attrs: { class: 'vkit-yeJH45 vkit-o1yFxU', role: 'slider', 'aria-label': 'Прогресс воспроизведения' } });
  const timer = el({ tag: 'SPAN', text: '1:30' });
  const root = vkRootMock({ sliders: [buffer, visual, seek], spans: [timer] });
  const opts = { host: 'vk.ru', map: { '.AudioPlayerBlock__root': root }, spans: [timer] };
  const g = await runInPage(buildVkSeekGeometryScript(60, 0), opts);
  assert.equal(g.ok, true);
  assert.ok(Math.abs(g.ratio - 1 / 3) < 1e-9, '60 s of an estimated 180 s');
  assert.ok(Math.abs(g.x - (100 + 400 / 3)) < 1e-9);
  assert.equal(g.y, 111);
  const c1 = await runInPage(buildVkSeekCheckScript(1 / 3, 60), opts);
  assert.equal(c1.ok, false, 'progress is still at 50%');
  visual.setAttribute('aria-valuenow', String(100 / 3));
  const c2 = await runInPage(buildVkSeekCheckScript(1 / 3, 60), opts);
  assert.equal(c2.ok, true);
  assert.equal(c2.by, 'slider');
});

test('MusicService.command: scheduled refresh fires the probe without ReferenceError and clears timers', async () => {
  const ctx = fakeCtx();
  const svc = new MusicService(ctx);
  svc.updateFromPage(ctx.tab.wc, payload(), ctx.tab);
  let probed = 0;
  svc.probe = async () => { probed++; };
  ctx.tab.wc.executeJavaScript = async () => ({ ok: true, via: 'button' });
  const res = await svc.command('playpause');
  assert.equal(res.ok, true);
  assert.equal(svc._timers.size, 4);
  await new Promise((r) => setTimeout(r, 520));
  assert.ok(probed >= 1, 'the 380 ms refresh timer called probe');
  assert.equal(svc._timers.size, 3, 'the fired timer removed itself');
  svc.dispose();
  assert.equal(svc._timers.size, 0);
});
