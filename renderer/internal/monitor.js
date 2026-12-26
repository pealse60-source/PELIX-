/* PELIX — system monitor page: live CPU/RAM/GPU/network, browser metrics, charts, performance profiles, game mode. */
(function () {
  'use strict';
  const { h, t, esc, icon, clear, call, btn, toast } = window.PU;
  const PG = window.PG;
  const $ = (id) => document.getElementById(id);
  const MAX_POINTS = 60;
  const PROFILES = ['max', 'balanced', 'normal', 'custom'];
  const S = {
    state: null, sample: null, timer: null, hist: { cpu: [], ram: [], brMem: [], brCpu: [], rx: [], tx: [] },
    subscribed: false, sampleBusy: false, cards: null, legends: null, body: null, lang: '', lastSampleAt: 0
  };

  function historyReset() { for (const k of Object.keys(S.hist)) S.hist[k] = []; }
  function pushHist(k, v) { const a = S.hist[k]; a.push(Number.isFinite(v) ? v : 0); if (a.length > MAX_POINTS) a.shift(); }
  function fmtMb(mb) {
    const v = Number(mb) || 0;
    return v >= 1024 ? `${(v / 1024).toFixed(2)} GB` : `${Math.round(v)} MB`;
  }
  function pct(v) { return `${Math.round(Number(v) || 0)}%`; }

  // ── Charts ────────────────────────────────────────────────────
  function setupCanvas(cv) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(50, cv.clientWidth || 300), hgt = Math.max(40, cv.clientHeight || 120);
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(hgt * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(hgt * dpr); }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h: hgt };
  }
  function cssVar(name, fallback) {
    try { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback; } catch (_) { return fallback; }
  }
  function drawChart(cv, series, maxVal) {
    if (!cv) return;
    const { ctx, w, h: hgt } = setupCanvas(cv);
    ctx.clearRect(0, 0, w, hgt);
    const grid = cssVar('--border', 'rgba(255,255,255,.12)');
    ctx.strokeStyle = grid; ctx.globalAlpha = 0.5; ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) { const y = Math.round((hgt * i) / 4) + 0.5; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    ctx.globalAlpha = 1;
    const n = MAX_POINTS;
    const max = Math.max(1e-6, maxVal);
    const pad = 4;
    for (const s of series) {
      const arr = s.values || [];
      if (arr.length < 1) continue;
      const px = (i) => pad + ((n - arr.length + i) / (n - 1)) * (w - pad * 2);
      ctx.beginPath();
      arr.forEach((v, i) => {
        const y = hgt - pad - Math.max(0, Math.min(1, (v || 0) / max)) * (hgt - pad * 2);
        const x = arr.length === 1 ? w - pad : px(i);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = s.color; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.stroke();
      if (s.fill) {
        ctx.lineTo(arr.length === 1 ? w - pad : px(arr.length - 1), hgt - pad);
        ctx.lineTo(arr.length === 1 ? w - pad : px(0), hgt - pad);
        ctx.closePath();
        ctx.fillStyle = PG.hexToRgba(s.color, 0.14);
        ctx.fill();
      }
    }
  }
  function legendHTML(items) {
    return items.map((x) => `<span><i style="background:${x.color}"></i>${esc(x.label)}</span>`).join(' ');
  }
  function drawAll() {
    const c1 = cssVar('--accent', '#ff2a3d'), c2 = cssVar('--accent2', '#ff6372');
    const H = S.hist;
    const smp = S.sample || {};
    const sys = smp.system || {};
    const br = smp.browser || {};
    const cpuMax = Math.max(10, ...H.cpu, ...H.brCpu);
    drawChart($('chCpu'), [{ color: c1, values: H.cpu, fill: true }, { color: c2, values: H.brCpu }], cpuMax);
    const ramMax = Math.max(10, ...H.ram);
    drawChart($('chRam'), [{ color: c1, values: H.ram, fill: true }], ramMax);
    const netMax = Math.max(1024, ...H.rx, ...H.tx);
    drawChart($('chNet'), [{ color: c1, values: H.rx, fill: true }, { color: c2, values: H.tx }], netMax);
    const memMax = Math.max(50, ...H.brMem);
    drawChart($('chBrw'), [{ color: c1, values: H.brMem, fill: true }], memMax);
    if (S.legends) {
      $('legCpu').innerHTML = legendHTML([{ color: c1, label: `${t('monitor.legendSystem')} ${pct(sys.cpuPercent)}` }, { color: c2, label: `${t('monitor.legendBrowser')} ${pct(br.cpuPercent)}` }]);
      $('legRam').innerHTML = legendHTML([{ color: c1, label: `${t('monitor.legendUsed')} ${pct(sys.ramPercent)}` }]);
      $('legNet').innerHTML = legendHTML([{ color: c1, label: `↓ ${PG.formatSpeed(sys.netRxBps || 0)}` }, { color: c2, label: `↑ ${PG.formatSpeed(sys.netTxBps || 0)}` }]);
      $('legBrw').innerHTML = legendHTML([{ color: c1, label: `${t('monitor.legendMemory')} ${fmtMb(br.memoryMb)}` }]);
    }
  }

  // ── Metric cards ──────────────────────────────────────────────
  function metricCard(label, iconName, value, unit, sub, pctVal, meterCls) {
    const p = Math.max(0, Math.min(100, Number(pctVal) || 0));
    return h('div', { class: 'metric-card' },
      h('div', { class: 'label' }, icon(iconName, 14), h('span', { text: label })),
      h('div', { class: 'value' }, `${value}`, unit ? h('small', { text: unit }) : null),
      h('div', { class: `meter ${meterCls || ''}`.trim() }, h('i', { style: { width: `${p}%` } })),
      h('div', { class: 'sub', text: sub || '', title: sub || '' })
    );
  }
  function renderCards() {
    if (!S.cards) return;
    clear(S.cards);
    const smp = S.sample || {};
    const sys = smp.system || null;
    const gpu = smp.gpu || (sys && sys.gpu) || null;
    const br = smp.browser || {};
    const na = t('monitor.na');
    if (!sys) {
      S.cards.appendChild(metricCard(t('monitor.cpu'), 'cpu', '—', '', smp.enabled === false ? t('monitor.moduleOff') : t('hud.waiting'), 0));
      S.cards.appendChild(metricCard(t('monitor.ram'), 'memory', '—', '', smp.enabled === false ? t('monitor.moduleOff') : t('hud.waiting'), 0));
      S.cards.appendChild(metricCard(t('monitor.gpu'), 'sparkles', '—', '', t('hud.waiting'), 0));
      S.cards.appendChild(metricCard(t('monitor.net'), 'wifi', '—', '', t('hud.waiting'), 0));
      return;
    }
    const cpu = Number(sys.cpuPercent) || 0;
    S.cards.appendChild(metricCard(t('monitor.cpu'), 'cpu', pct(cpu), '', `${t('monitor.browserCpu')}: ${pct(br.cpuPercent)}`, cpu));
    const ramUsed = Number(sys.ramUsedMb) || 0, ramTotal = Number(sys.ramTotalMb) || 0;
    S.cards.appendChild(metricCard(t('monitor.ram'), 'memory', `${ramUsed >= 1024 ? (ramUsed / 1024).toFixed(1) : Math.round(ramUsed)}`, ramUsed >= 1024 ? `/ ${(ramTotal / 1024).toFixed(1)} GB` : `/ ${Math.round(ramTotal)} MB`, `${t('monitor.ramUsed')}: ${pct(sys.ramPercent)}`, sys.ramPercent, 'blue'));
    const gpuHas = gpu && gpu.name;
    if (gpuHas) {
      const parts = [];
      if (gpu.tempC !== null && gpu.tempC !== undefined && gpu.tempC >= 0) parts.push(`${Math.round(gpu.tempC)}°C`);
      if (gpu.memUsedMb !== null && gpu.memUsedMb !== undefined && gpu.memTotalMb) parts.push(`${t('monitor.vram')}: ${Math.round(gpu.memUsedMb)} / ${Math.round(gpu.memTotalMb)} MB`);
      S.cards.appendChild(metricCard(t('monitor.gpu'), 'sparkles', gpu.utilPercent !== null && gpu.utilPercent !== undefined ? pct(gpu.utilPercent) : na, '', `${gpu.name}${parts.length ? ` · ${parts.join(' · ')}` : ''}`, gpu.utilPercent, 'violet'));
    } else {
      S.cards.appendChild(metricCard(t('monitor.gpu'), 'sparkles', na, '', gpu && gpu.source ? `${t('hud.gpuUnavailable')} · ${gpu.source}` : t('hud.gpuUnavailable'), 0));
    }
    const rx = Number(sys.netRxBps) || 0, tx = Number(sys.netTxBps) || 0;
    S.cards.appendChild(metricCard(t('monitor.net'), 'wifi', `↓ ${PG.formatSpeed(rx)}`, '', `↑ ${PG.formatSpeed(tx)}`, Math.min(100, (rx + tx) / (1024 * 1024) * 20), 'green'));
  }

  // ── Profiles & game mode ─────────────────────────────────────
  async function setProfile(id) {
    const r = await call('perf.setProfile', { id });
    if (!r || !r.ok) { toast((r && r.error) || t('toast.actionFailed'), 'error'); return; }
    toast(t('monitor.profileSet', { name: t(`perf.${id}`) }), 'ok');
    await refreshSample();
  }
  async function updateCustom(patch) {
    const r = await call('perf.updateCustom', { patch });
    if (!r || !r.ok) { toast((r && r.error) || t('toast.actionFailed'), 'error'); return; }
    await refreshSample();
  }
  function profileDesc(id, p) {
    const parts = [];
    parts.push(p.sleepAfterMinutes > 0 ? t('monitor.profSleep', { n: p.sleepAfterMinutes }) : t('monitor.profNoSleep'));
    parts.push(p.backgroundThrottling ? t('monitor.profThrottleOn') : t('monitor.profThrottleOff'));
    if (p.sleepOnMemoryPercent > 0) parts.push(t('monitor.profMem', { n: p.sleepOnMemoryPercent }));
    if (p.maxBackgroundTabs > 0) parts.push(t('monitor.profBgTabs', { n: p.maxBackgroundTabs }));
    if (p.gameExtraSleep) parts.push(t('monitor.profGameSleep'));
    return parts.join(' · ');
  }
  function renderProfiles(st) {
    const perf = st.perf; if (!perf) return null;
    const wrap = h('section', { class: 'card' });
    wrap.appendChild(h('h2', null, icon('layers', 17), h('span', { text: t('monitor.profilesTitle') })));
    wrap.appendChild(h('div', { class: 'desc', text: t('monitor.profilesDesc') }));
    const grid = h('div', { class: 'prof-cards' });
    for (const id of PROFILES) {
      const p = (perf.profiles && perf.profiles[id]) || {};
      const active = perf.activeProfile === id;
      const ic = id === 'max' ? 'zap' : id === 'balanced' ? 'activity' : id === 'custom' ? 'settings' : 'shield';
      grid.appendChild(h('div', { class: `prof-card${active ? ' active' : ''}` },
        h('div', { class: 'prof-title' }, icon(ic === 'zap' ? 'activity' : ic, 15), h('span', { text: t(`perf.${id}`) })),
        h('div', { class: 'prof-alt', text: t(`perf.${id}.desc`) }),
        h('div', { class: 'note', text: profileDesc(id, p) }),
        active
          ? h('span', { class: 'badge accent', text: t('monitor.profileActive') })
          : btn(t('monitor.profileUse'), 'sm', () => setProfile(id), 'check')
      ));
    }
    wrap.appendChild(grid);
    wrap.appendChild(PU.toggleRow(t('monitor.memoryGuard'), t('monitor.memoryGuardDesc'), perf.memoryGuard !== false, async (v) => {
      const r = await PG.setting('performance.memoryGuard', !!v);
      if (!r || !r.ok) toast(t('toast.actionFailed'), 'error');
    }));
    return wrap;
  }
  function renderCustomCard(st) {
    const perf = st.perf; if (!perf) return null;
    const c = (perf.profiles && perf.profiles.custom) || {};
    const wrap = h('section', { class: 'card' });
    wrap.appendChild(h('h2', null, icon('settings', 17), h('span', { text: t('monitor.customTitle') })));
    wrap.appendChild(h('div', { class: 'desc', text: t('monitor.customDesc') }));
    const numRow = (name, sub, value, min, max, key) => {
      const input = h('input', { class: 'input', type: 'number', min: String(min), max: String(max), step: '1', value: String(Number(value) || 0), style: { width: '110px' } });
      input.addEventListener('change', () => { const n = Math.max(min, Math.min(max, Math.round(Number(input.value) || 0))); input.value = String(n); updateCustom({ [key]: n }); });
      return PU.setting(name, sub, input);
    };
    wrap.appendChild(numRow(t('monitor.customSleepAfter'), t('monitor.customSleepAfterDesc'), c.sleepAfterMinutes || 0, 0, 1440, 'sleepAfterMinutes'));
    wrap.appendChild(numRow(t('monitor.customSleepMem'), t('monitor.customSleepMemDesc'), c.sleepOnMemoryPercent || 0, 0, 99, 'sleepOnMemoryPercent'));
    wrap.appendChild(numRow(t('monitor.customMaxBgTabs'), t('monitor.customMaxBgTabsDesc'), c.maxBackgroundTabs || 0, 0, 100, 'maxBackgroundTabs'));
    wrap.appendChild(PU.toggleRow(t('monitor.customThrottle'), t('monitor.customThrottleDesc'), c.backgroundThrottling !== false, (v) => updateCustom({ backgroundThrottling: !!v })));
    wrap.appendChild(PU.toggleRow(t('monitor.customGameSleep'), t('monitor.customGameSleepDesc'), !!c.gameExtraSleep, (v) => updateCustom({ gameExtraSleep: !!v })));
    return wrap;
  }
  async function gameCmd(method, payload) {
    const r = await call(method, payload);
    if (!r || !r.ok) { toast((r && r.error) || t('toast.actionFailed'), 'error'); return; }
    await refreshSample();
  }
  function renderGameCard(st) {
    const g = st.game; if (!g) return null;
    const wrap = h('section', { class: 'card' });
    wrap.appendChild(h('h2', null, icon('game', 17), h('span', { text: t('monitor.gameTitle') }),
      h('span', { class: `badge ${g.active ? 'ok' : ''}`, style: { marginLeft: 'auto' }, text: g.active ? t('monitor.gameActive') : t('monitor.gameInactive') })));
    wrap.appendChild(h('div', { class: 'desc', text: t('monitor.gameDesc') }));
    if (!g.enabled) {
      wrap.appendChild(h('div', { class: 'banner warn', html: `${PG.icon('info', 16)}<span class="grow">${esc(t('game.disabled'))}</span>` }));
      return wrap;
    }
    const statusBits = [];
    if (g.manual) statusBits.push(t('monitor.gameManualOn'));
    if (g.detected) statusBits.push(t('monitor.gameDetected', { name: g.detected.name || t('monitor.gameUnknown') }));
    if (g.watcherRunning) statusBits.push(t('monitor.gameWatcherOn'));
    if (!g.autoDetect) statusBits.push(t('monitor.gameAutoOff'));
    if (g.minimizedWindows > 0) statusBits.push(t('monitor.gameMinimized', { n: g.minimizedWindows }));
    wrap.appendChild(h('div', { class: 'setting-actions' },
      btn(g.manual ? t('game.turnOff') : t('game.turnOn'), g.manual ? 'danger' : 'primary', () => gameCmd('game.setManual', { active: !g.manual }), 'game'),
      btn(t('monitor.gameHud'), '', async () => { await PG.action('gameHud'); }, 'activity')
    ));
    const target = g.manualProfile || g.boundProfile || g.defaultProfile || 'max';
    const sel = h('select', { class: 'input' }, ...PROFILES.map((id) => h('option', { value: id, selected: id === target, text: t(`perf.${id}`) })));
    sel.addEventListener('change', () => gameCmd('game.setManualProfile', { profileId: sel.value }));
    wrap.appendChild(PU.setting(t('game.profileLabel'), t('monitor.gameProfileDesc'), sel));
    wrap.appendChild(PU.toggleRow(t('monitor.gameAutoDetect'), t('monitor.gameAutoDetectDesc'), g.autoDetect, async (v) => { await PG.setting('gameMode.autoDetect', !!v); }));
    wrap.appendChild(PU.toggleRow(t('monitor.gameExtraSleep'), t('monitor.gameExtraSleepDesc'), g.extraSleep, async (v) => { await PG.setting('gameMode.extraSleep', !!v); }));
    wrap.appendChild(PU.toggleRow(t('monitor.gamePauseWallpaper'), t('monitor.gamePauseWallpaperDesc'), st.settings.gameMode.pauseWallpaper !== false, async (v) => { await PG.setting('gameMode.pauseWallpaper', !!v); }));
    wrap.appendChild(PU.toggleRow(t('monitor.gameSuspendNotif'), t('monitor.gameSuspendNotifDesc'), st.settings.gameMode.suspendNotifications !== false, async (v) => { await PG.setting('gameMode.suspendNotifications', !!v); }));
    wrap.appendChild(PU.selectRow(t('monitor.gameBehavior'), t('monitor.gameBehaviorDesc'), g.behavior || 'minimize', [
      { value: 'minimize', label: t('monitor.gameBehaviorMinimize') }, { value: 'background', label: t('monitor.gameBehaviorBackground') }, { value: 'none', label: t('monitor.gameBehaviorNone') }
    ], async (v) => { await PG.setting('gameMode.behavior', v); }));
    if (g.watcherError) wrap.appendChild(h('div', { class: 'banner warn mt8', html: `${PG.icon('alert', 16)}<span class="grow">${esc(t('monitor.gameWatcherError', { error: g.watcherError }))}</span>` }));
    // Bindings
    wrap.appendChild(h('div', { class: 'hk-group-title', text: t('monitor.gameBindings') }));
    const bindings = Array.isArray(g.bindings) ? g.bindings : [];
    const pillList = h('div', { class: 'pill-list' });
    if (!bindings.length) pillList.appendChild(h('div', { class: 'note', text: t('monitor.gameBindingsEmpty') }));
    bindings.forEach((b, idx) => {
      pillList.appendChild(h('div', { class: 'pill-row' },
        icon('game', 14),
        h('span', { class: 'grow mono', text: b.process }),
        h('span', { class: 'badge accent', text: t(`perf.${b.profile}`) }),
        h('button', { class: 'icon-btn danger', type: 'button', title: t('monitor.gameBindingRemove'), 'aria-label': t('monitor.gameBindingRemove'), html: PG.icon('trash', 15), onClick: async () => { const list = bindings.slice(); list.splice(idx, 1); await PG.setting('performance.gameBindings', list); } })
      ));
    });
    wrap.appendChild(pillList);
    const proc = h('input', { class: 'input', type: 'text', placeholder: t('monitor.gameProcessPlaceholder'), spellcheck: 'false', style: { width: '180px' } });
    const psel = h('select', { class: 'input' }, ...PROFILES.map((id) => h('option', { value: id, selected: id === 'max', text: t(`perf.${id}`) })));
    const addBtn = btn(t('monitor.gameBindingAdd'), 'sm', async () => {
      const name = String(proc.value || '').trim().replace(/\.exe$/i, '').toLowerCase();
      if (!name) { proc.focus(); return; }
      let list = bindings.filter((b) => b.process !== name);
      list.push({ process: name, profile: psel.value });
      if (list.length > 60) list = list.slice(-60);
      const r = await PG.setting('performance.gameBindings', list);
      if (!r || !r.ok) { toast(t('toast.actionFailed'), 'error'); return; }
      proc.value = '';
      await refreshSample();
    }, 'plus');
    wrap.appendChild(h('div', { class: 'row mt8', style: { marginTop: '8px' } }, proc, psel, addBtn));
    wrap.appendChild(h('div', { class: 'note mt8', text: t('monitor.gameBindingsHint') }));
    return wrap;
  }

  // ── Browser processes & tabs ────────────────────────────────
  function renderBody(st) {
    if (!S.body) return;
    clear(S.body);
    const smp = S.sample || {};
    const br = smp.browser || {};
    const sys = smp.system || {};
    // Browser card
    const brCard = h('section', { class: 'card' });
    brCard.appendChild(h('h2', null, icon('window', 17), h('span', { text: t('monitor.browserTitle') })));
    brCard.appendChild(h('div', { class: 'kv-inline' },
      h('span', null, h('b', { text: t('monitor.browserMemory') }), fmtMb(br.memoryMb)),
      h('span', null, h('b', { text: t('hud.cpu') }), pct(br.cpuPercent)),
      h('span', null, h('b', { text: t('hud.processes') }), String(br.processes || 0)),
      h('span', null, h('b', { text: t('monitor.tabsTotal') }), String((br.tabs && br.tabs.total) || 0)),
      h('span', null, h('b', { text: t('tabs.asleep') }), String((br.tabs && br.tabs.sleeping) || 0))
    ));
    const bars = h('div', { class: 'proc-bars' });
    const perType = br.perType || {};
    const entries = Object.entries(perType).sort((a, b) => (b[1].memoryMb || 0) - (a[1].memoryMb || 0));
    const totalMem = Math.max(1, Number(br.memoryMb) || 1);
    for (const [type, info] of entries) {
      const procPct = Math.max(0, Math.min(100, ((info.memoryMb || 0) / totalMem) * 100));
      bars.appendChild(h('div', { class: 'proc-row' },
        h('span', { class: 'nm', text: t(`monitor.process.${type.toLowerCase()}`) }),
        h('div', { class: 'meter' }, h('i', { style: { width: `${procPct}%` } })),
        h('span', { class: 'val', text: `${fmtMb(info.memoryMb)} · ${info.count}` })
      ));
    }
    if (entries.length) brCard.appendChild(bars);
    brCard.appendChild(h('div', { class: 'mon-status' },
      h('span', null, t('monitor.helper') + ': ', h('b', { text: smp.enabled === false ? t('monitor.moduleOff') : smp.helperRunning ? t('monitor.helperRunning') : t('monitor.helperStopped') })),
      h('span', null, t('monitor.updated') + ': ', h('b', { text: smp.timestamp ? PG.formatDate(smp.timestamp, { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—' }))
    ));
    S.body.appendChild(brCard);

    // Tabs list
    const tabs = (st.tabs || []).slice();
    const tabCard = h('section', { class: 'card' });
    tabCard.appendChild(h('h2', null, icon('layers', 17), h('span', { text: t('monitor.tabsSection') }), h('span', { class: 'badge', style: { marginLeft: 'auto' }, text: String(tabs.length) })));
    if (!tabs.length) tabCard.appendChild(h('div', { class: 'note', text: t('tabs.empty') }));
    else {
      const list = h('div', { class: 'list' });
      for (const tab of tabs) {
        const bits = [];
        if (tab.isActive) bits.push(t('monitor.tabActive'));
        if (tab.asleep) bits.push(t('tabs.asleep'));
        if (tab.audible) bits.push(t('tabs.audible'));
        if (tab.pinned) bits.push(t('monitor.tabPinned'));
        const canSleep = !tab.asleep && !tab.isPane && /^https?:/i.test(tab.url || '');
        list.appendChild(h('div', { class: 'list-item' },
          h('div', { class: 'ic-box', html: PG.icon(tab.asleep ? 'moon' : 'window', 16) }),
          h('div', { class: 'title-wrap', style: { flex: '1 1 auto', minWidth: 0 } },
            h('div', { class: 't', text: tab.title || t('tabs.untitled') }),
            h('div', { class: 's', text: `${tab.url || ''}${bits.length ? ` · ${bits.join(' · ')}` : ''}` })
          ),
          canSleep ? btn(t('tabs.sleep'), 'sm', async () => {
            const r = await call('perf.sleepTab', { windowId: st.windowId, id: tab.id });
            if (!r || !r.ok) toast((r && r.error) || t('toast.actionFailed'), 'error');
            await refreshSample();
          }, 'moon') : null
        ));
      }
      tabCard.appendChild(list);
    }
    S.body.appendChild(tabCard);

    // Profiles + custom + game
    const prof = renderProfiles(st); if (prof) S.body.appendChild(prof);
    const cus = renderCustomCard(st); if (cus) S.body.appendChild(cus);
    const game = renderGameCard(st); if (game) S.body.appendChild(game);
  }

  function renderBanner() {
    const host = clear($('monBanner'));
    const st = S.state;
    const smp = S.sample || {};
    if (st && st.perf && st.settings && st.settings.modules && st.settings.modules.monitor === false) {
      host.appendChild(h('div', { class: 'banner warn', html: `${PG.icon('info', 16)}<span class="grow">${esc(t('monitor.moduleOffDesc'))}</span>` }));
    }
    if (st && st.app && st.app.isPrivate) {
      host.appendChild(h('div', { class: 'banner', html: `${PG.icon('incognito', 16)}<span class="grow">${esc(t('monitor.privateNote'))}</span>` }));
    }
    if (smp.error) {
      const msg = smp.error === 'helper_missing' ? t('monitor.helperMissing') : t('monitor.helperError', { error: smp.error });
      host.appendChild(h('div', { class: 'banner err', html: `${PG.icon('alert', 16)}<span class="grow">${esc(msg)}</span>` }));
    }
  }

  function applySample(smp) {
    if (!smp) return;
    // Detect helper restart / big time gap -> reset charts.
    if (S.lastSampleAt && smp.timestamp && smp.timestamp - S.lastSampleAt > 6000) historyReset();
    S.sample = smp;
    S.lastSampleAt = smp.timestamp || Date.now();
    const sys = smp.system || null;
    const br = smp.browser || {};
    pushHist('cpu', sys ? sys.cpuPercent : 0);
    pushHist('ram', sys ? sys.ramPercent : 0);
    pushHist('brMem', br.memoryMb || 0);
    pushHist('brCpu', br.cpuPercent || 0);
    pushHist('rx', sys ? sys.netRxBps : 0);
    pushHist('tx', sys ? sys.netTxBps : 0);
    renderBanner();
    renderCards();
    drawAll();
  }

  async function refreshSample() {
    if (S.sampleBusy) return;
    S.sampleBusy = true;
    try {
      const r = await call('monitor.sample', {});
      if (r && r.ok && r.sample) applySample(r.sample);
    } catch (_) { /* ignore */ }
    S.sampleBusy = false;
  }
  async function refreshState() {
    const r = await PG.call('state.get', {});
    if (r && r.ok && r.state) { S.state = r.state; PG.state = r.state; renderBody(S.state); renderBanner(); }
  }

  function renderAll() {
    if (!S.state) return;
    renderBanner();
    renderCards();
    renderBody(S.state);
    drawAll();
  }

  (async function main() {
    const st = await PG.init({ active: 'monitor', titleKey: 'monitor.title' });
    S.state = st;
    S.cards = $('monCards');
    S.legends = true;
    S.body = $('monBody');
    $('monRefresh').innerHTML = PG.icon('refresh', 16);
    $('monRefresh').addEventListener('click', async () => { await refreshState(); await refreshSample(); });
    $('monHud').innerHTML = `${PG.icon('activity', 15)}<span>${esc(t('monitor.hudToggle'))}</span>`;
    $('monHud').addEventListener('click', () => { PG.action('gameHud'); });
    PG.onState = (state) => {
      S.state = state;
      renderBanner();
      renderBody(state);
    };
    PG.onLang = () => {
      $('monHud').innerHTML = `${PG.icon('activity', 15)}<span>${esc(t('monitor.hudToggle'))}</span>`;
      renderAll();
    };
    renderAll();
    const sub = await call('monitor.subscribe', {});
    S.subscribed = !!(sub && sub.ok);
    await refreshSample();
    S.timer = setInterval(() => { if (!document.hidden) refreshSample(); }, 1500);
    window.addEventListener('resize', PG.debounce(() => drawAll(), 120));
    window.addEventListener('pagehide', () => { try { if (S.subscribed) call('monitor.unsubscribe', {}); } catch (_) {} });
    window.addEventListener('beforeunload', () => { try { if (S.subscribed) call('monitor.unsubscribe', {}); } catch (_) {} });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshSample(); });
  })();
})();
