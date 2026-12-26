/* PELIX — splash window: localized texts, first/quick variant, live eclipse canvas scene, real progress, skip. */
(function () {
  'use strict';
  const api = window.pelixSplash;
  const body = document.body;
  const $ = (id) => document.getElementById(id);
  const dict = {};
  let reduce = false;
  let info0 = null;

  // ── Vector wordmark ──────────────────────────────────────────
  if (window.PGBrand) window.PGBrand.mount($('spBrand'), { delay: 140 });

  // ── Canvas scene: crimson clouds, small occulting disc with a bristling corona, rings, light cross, embers ──
  const scene = (() => {
    const cv = $('spCanvas');
    if (!cv || !cv.getContext) return { setOptions() {}, resize() {} };
    const ctx = cv.getContext('2d');
    let W = 0, H = 0, DPR = 1, raf = 0, running = false, lastNow = 0;
    let clouds = [], rays = [], bristles = [], arcs = [], embers = [];
    let eye = { cx: 0, cy: 0, R: 24 };
    let ready = false;

    function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
    function seed() {
      const r = rng(0x9e3779b1);
      clouds = Array.from({ length: 7 }, () => ({
        x: r(), y: 0.08 + r() * 0.84, r: 0.26 + r() * 0.36, hue: r(), a: 0.07 + r() * 0.1,
        ph: r() * 6.283, sp: 0.12 + r() * 0.2, ax: 0.03 + r() * 0.04, ay: 0.015 + r() * 0.025
      }));
      rays = Array.from({ length: 28 }, (_, i) => ({
        a: (i / 28) * Math.PI * 2 + (r() - 0.5) * 0.22, len: 0.45 + r() * 0.95, w: 0.6 + r() * 1.1,
        ph: r() * 6.283, sp: 0.5 + r() * 1.0, al: 0.1 + r() * 0.18
      }));
      bristles = Array.from({ length: 84 }, (_, i) => ({
        a: (i / 84) * Math.PI * 2 + (r() - 0.5) * 0.09, len: 0.1 + r() * 0.42, w: 0.5 + r() * 0.9,
        ph: r() * 6.283, sp: 1.1 + r() * 2.2, al: 0.34 + r() * 0.48
      }));
      arcs = [
        { r: 1.58, a0: 0.2, len: 1.1, sp: 0.24, al: 0.34 },
        { r: 2.08, a0: 2.4, len: 0.85, sp: -0.17, al: 0.3 },
        { r: 2.36, a0: 4.1, len: 1.5, sp: 0.12, al: 0.24 },
        { r: 2.66, a0: 5.3, len: 0.9, sp: -0.09, al: 0.2 }
      ];
      embers = Array.from({ length: 52 }, () => ({
        x: 0.04 + r() * 0.92, y: r(), sp: 0.01 + r() * 0.026, size: 0.5 + r() * 1.3,
        ph: r() * 6.283, sw: 0.004 + r() * 0.016, al: 0.2 + r() * 0.45
      }));
      ready = true;
    }
    // The occulting disc is sized from the wordmark and placed completely above it:
    // ~1/5 of the wordmark width in diameter, matching the reference eclipse.
    function measure() {
      const brand = $('spBrand');
      let bw = W * 0.46, top = H * 0.42, cx = W / 2;
      if (brand) {
        const b = brand.getBoundingClientRect();
        if (b.width > 10) { bw = b.width; top = b.top; cx = b.left + b.width / 2; }
      }
      const R = Math.max(14, Math.min(bw * 0.105, (top - 6) / 4.75, H * 0.075));
      eye = { cx, cy: Math.max(R * 3, top - R * 2.05 - 2), R };
    }
    function resize() {
      DPR = Math.min(2, window.devicePixelRatio || 1);
      W = Math.max(1, window.innerWidth); H = Math.max(1, window.innerHeight);
      cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
      cv.style.width = `${W}px`; cv.style.height = `${H}px`;
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      measure();
      if (!raf) draw(lastNow || 3600);
    }
    function draw(now) {
      if (!ready || !W || !H) return;
      const t = now / 1000;
      const { cx, cy, R } = eye;
      const pulse = 0.88 + 0.12 * Math.sin(t * 1.5);
      const flick = (ph, sp) => 0.55 + 0.45 * Math.sin(t * sp + ph);
      ctx.clearRect(0, 0, W, H);
      // Deep crimson backdrop
      let g = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, Math.hypot(W, H) * 0.66);
      g.addColorStop(0, '#4a0d1c'); g.addColorStop(0.26, '#260915'); g.addColorStop(0.58, '#11050b'); g.addColorStop(1, '#050205');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      // Dark-red drifting clouds
      for (const c of clouds) {
        const x = (c.x + Math.sin(t * c.sp + c.ph) * c.ax) * W;
        const y = (c.y + Math.cos(t * c.sp * 0.7 + c.ph) * c.ay) * H;
        const rad = c.r * Math.min(W, H) * 1.35;
        const cp = 0.72 + 0.28 * Math.sin(t * c.sp * 1.3 + c.ph);
        const cg = ctx.createRadialGradient(x, y, 0, x, y, rad);
        cg.addColorStop(0, `rgba(${150 + Math.round(c.hue * 62)}, ${20 + Math.round(c.hue * 16)}, ${36 + Math.round(c.hue * 16)}, ${(c.a * cp).toFixed(3)})`);
        cg.addColorStop(0.55, `rgba(96, 14, 28, ${(c.a * 0.45 * cp).toFixed(3)})`);
        cg.addColorStop(1, 'rgba(20, 4, 8, 0)');
        ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(x, y, rad, 0, 6.2832); ctx.fill();
      }
      ctx.restore();

      // Concentric orbit rings around the eclipse
      ctx.save();
      ctx.translate(cx, cy);
      ctx.strokeStyle = `rgba(255, 70, 92, ${(0.1 * pulse).toFixed(3)})`; ctx.lineWidth = 1;
      for (const rr of [1.58, 2.08, 2.36, 2.66]) { ctx.beginPath(); ctx.arc(0, 0, R * rr, 0, 6.2832); ctx.stroke(); }
      for (const a of arcs) {
        ctx.save(); ctx.rotate(a.a0 + t * a.sp);
        ctx.strokeStyle = `rgba(255, 86, 106, ${(a.al * pulse).toFixed(3)})`; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(0, 0, R * a.r, 0, 6.2832); ctx.stroke();
        ctx.strokeStyle = `rgba(255, 168, 180, ${Math.min(0.9, a.al * 1.5 * pulse).toFixed(3)})`; ctx.lineWidth = 1.7;
        ctx.beginPath(); ctx.arc(0, 0, R * a.r, 0, a.len); ctx.stroke();
        ctx.restore();
      }
      ctx.restore();

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      // Thin horizontal + vertical light cross through the eclipse
      const hx = Math.min(W * 0.44, W / 2 - 6);
      const hg = ctx.createLinearGradient(cx - hx, 0, cx + hx, 0);
      hg.addColorStop(0, 'rgba(255, 46, 70, 0)'); hg.addColorStop(0.3, 'rgba(255, 72, 94, .2)');
      hg.addColorStop(0.5, `rgba(255, 164, 176, ${(0.78 * pulse).toFixed(3)})`); hg.addColorStop(0.7, 'rgba(255, 72, 94, .2)'); hg.addColorStop(1, 'rgba(255, 46, 70, 0)');
      ctx.fillStyle = hg; ctx.fillRect(cx - hx, cy - 0.7, hx * 2, 1.4);
      const vt = Math.max(0, cy - H * 0.5), vb = Math.min(H, cy + R * 2.3);
      const vg = ctx.createLinearGradient(0, vt, 0, vb);
      vg.addColorStop(0, 'rgba(255, 46, 70, 0)'); vg.addColorStop(0.44, 'rgba(255, 88, 108, .24)');
      vg.addColorStop(0.7, `rgba(255, 156, 168, ${(0.46 * pulse).toFixed(3)})`); vg.addColorStop(1, 'rgba(255, 46, 70, 0)');
      ctx.fillStyle = vg; ctx.fillRect(cx - 0.5, vt, 1, vb - vt);

      // Long soft rays
      for (const r of rays) {
        const f = flick(r.ph, r.sp);
        const a = r.a + Math.sin(t * 0.16 + r.ph) * 0.1;
        const len = R * (1.66 + r.len * 1.25 * (0.7 + 0.3 * f));
        const cs = Math.cos(a), sn = Math.sin(a), nx = -sn, ny = cs;
        const sx = cx + cs * R * 1.02, sy = cy + sn * R * 1.02;
        const ex = cx + cs * len, ey = cy + sn * len;
        const w0 = R * 0.04, w1 = R * (0.01 + 0.026 * r.len);
        const rg = ctx.createLinearGradient(sx, sy, ex, ey);
        rg.addColorStop(0, `rgba(255, 74, 96, ${(r.al * (0.45 + 0.55 * f)).toFixed(3)})`);
        rg.addColorStop(0.45, `rgba(255, 36, 60, ${(r.al * 0.4 * f).toFixed(3)})`);
        rg.addColorStop(1, 'rgba(255, 30, 50, 0)');
        ctx.fillStyle = rg; ctx.beginPath();
        ctx.moveTo(sx + nx * w0, sy + ny * w0); ctx.lineTo(ex + nx * w1, ey + ny * w1);
        ctx.lineTo(ex - nx * w1, ey - ny * w1); ctx.lineTo(sx - nx * w0, sy - ny * w0); ctx.closePath(); ctx.fill();
      }
      // Warm outer halo
      const halo = ctx.createRadialGradient(cx, cy, R * 0.9, cx, cy, R * 5.4);
      halo.addColorStop(0, `rgba(255, 58, 84, ${(0.32 * pulse).toFixed(3)})`);
      halo.addColorStop(0.32, 'rgba(214, 28, 56, 0.12)');
      halo.addColorStop(0.68, 'rgba(140, 14, 36, 0.045)');
      halo.addColorStop(1, 'rgba(60, 5, 16, 0)');
      ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(cx, cy, R * 5.4, 0, 6.2832); ctx.fill();
      // Bright corona hugging the disc
      const cor = ctx.createRadialGradient(cx, cy, R * 0.96, cx, cy, R * 2.35);
      cor.addColorStop(0, `rgba(255, 226, 230, ${(0.95 * pulse).toFixed(3)})`);
      cor.addColorStop(0.09, `rgba(255, 108, 126, ${(0.92 * pulse).toFixed(3)})`);
      cor.addColorStop(0.3, `rgba(255, 44, 70, ${(0.6 * pulse).toFixed(3)})`);
      cor.addColorStop(0.62, 'rgba(190, 20, 48, 0.22)');
      cor.addColorStop(1, 'rgba(70, 8, 20, 0)');
      ctx.fillStyle = cor; ctx.beginPath(); ctx.arc(cx, cy, R * 2.35, 0, 6.2832); ctx.fill();
      // Bristling flares around the rim
      for (const b of bristles) {
        const f = flick(b.ph, b.sp);
        const a = b.a + Math.sin(t * 0.25 + b.ph) * 0.03;
        const cs = Math.cos(a), sn = Math.sin(a), nx = -sn, ny = cs;
        const sx = cx + cs * R * 0.985, sy = cy + sn * R * 0.985;
        const len = R * (1 + b.len * (0.6 + 0.55 * f));
        const ex = cx + cs * len, ey = cy + sn * len;
        const w0 = R * 0.03 * b.w, w1 = R * 0.004;
        const rg = ctx.createLinearGradient(sx, sy, ex, ey);
        rg.addColorStop(0, `rgba(255, 150, 162, ${(b.al * (0.55 + 0.45 * f)).toFixed(3)})`);
        rg.addColorStop(0.5, `rgba(255, 58, 82, ${(b.al * 0.5 * f).toFixed(3)})`);
        rg.addColorStop(1, 'rgba(255, 36, 60, 0)');
        ctx.fillStyle = rg; ctx.beginPath();
        ctx.moveTo(sx + nx * w0, sy + ny * w0); ctx.lineTo(ex + nx * w1, ey + ny * w1);
        ctx.lineTo(ex - nx * w1, ey - ny * w1); ctx.lineTo(sx - nx * w0, sy - ny * w0); ctx.closePath(); ctx.fill();
      }
      // Embers drifting upwards
      for (const e of embers) {
        const y = (((e.y - t * e.sp) % 1) + 1) % 1;
        const x = (e.x + Math.sin(t * 0.5 + e.ph) * e.sw) * W;
        const al = e.al * (0.4 + 0.6 * Math.abs(Math.sin(t * 1.7 + e.ph)));
        ctx.fillStyle = `rgba(255, ${112 + Math.round(50 * Math.abs(Math.sin(e.ph)))}, 122, ${al.toFixed(3)})`;
        ctx.beginPath(); ctx.arc(x, y * H, e.size, 0, 6.2832); ctx.fill();
      }
      ctx.restore();
      // Dark occulting disc: small, near-black with a crisp bright rim (no glowing pupil or glint)
      const disc = ctx.createRadialGradient(cx - R * 0.16, cy - R * 0.14, R * 0.05, cx, cy, R);
      disc.addColorStop(0, '#0b0508'); disc.addColorStop(0.6, '#060205'); disc.addColorStop(1, '#040102');
      ctx.fillStyle = disc; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.2832); ctx.fill();
      ctx.save();
      ctx.strokeStyle = `rgba(255, 190, 198, ${(0.88 * pulse).toFixed(3)})`;
      ctx.lineWidth = 1.3;
      ctx.shadowColor = 'rgba(255, 70, 92, .95)'; ctx.shadowBlur = 7;
      ctx.beginPath(); ctx.arc(cx, cy, R + 0.4, 0, 6.2832); ctx.stroke();
      ctx.restore();
    }
    function frame(now) {
      lastNow = now;
      draw(now);
      raf = running ? requestAnimationFrame(frame) : 0;
    }
    function sync() {
      const should = !reduce && document.visibilityState !== 'hidden';
      if (should && !running) {
        running = true;
        if (!raf) raf = requestAnimationFrame(frame);
      } else if (!should && running) {
        running = false;
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        if (reduce) { lastNow = 3600; draw(3600); }
      }
    }
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('resize', resize);
    return {
      setOptions() {
        if (!ready) seed();
        resize();
        sync();
        if (reduce) draw(3600);
      },
      resize() { if (ready) resize(); }
    };
  })();

  // ── Real progress bar ────────────────────────────────────────
  const pctEl = $('spPct'), fillEl = $('spFill'), barEl = $('spBar'), stageEl = $('spStage');
  let shown = 0, target = 0, pRaf = 0, stageKey = '';
  function paintProgress() {
    const v = Math.max(0, Math.min(100, shown));
    if (fillEl) fillEl.style.width = `${v.toFixed(1)}%`;
    if (pctEl) pctEl.textContent = `${Math.round(v)}%`;
    if (barEl) barEl.setAttribute('aria-valuenow', String(Math.round(v)));
  }
  function renderStage() {
    if (!stageEl) return;
    const txt = stageKey && typeof dict[`splash.stage.${stageKey}`] === 'string' ? dict[`splash.stage.${stageKey}`] : '';
    stageEl.textContent = txt;
    if (barEl) barEl.setAttribute('aria-valuetext', `${Math.round(shown)}%${txt ? ` — ${txt}` : ''}`);
  }
  function stepProgress() {
    const d = target - shown;
    if (Math.abs(d) < 0.3) { shown = target; paintProgress(); renderStage(); pRaf = 0; return; }
    shown += d * 0.16;
    paintProgress();
    pRaf = requestAnimationFrame(stepProgress);
  }
  function setProgress(percent, stage) {
    const p = Number(percent);
    if (Number.isFinite(p)) target = Math.max(0, Math.min(100, p));
    if (stage) stageKey = String(stage);
    if (reduce) { shown = target; if (pRaf) { cancelAnimationFrame(pRaf); pRaf = 0; } paintProgress(); renderStage(); return; }
    if (!pRaf) pRaf = requestAnimationFrame(stepProgress);
  }

  // ── Localized texts / variant ────────────────────────────────
  function apply(info) {
    info0 = info;
    if (!info || !info.ok) {
      body.classList.add('quick');
      setProgress(8, 'init');
      return;
    }
    document.documentElement.lang = info.lang || 'ru';
    Object.assign(dict, info.dict || {});
    document.querySelectorAll('[data-sp]').forEach((el) => {
      const key = el.getAttribute('data-sp');
      if (typeof dict[key] === 'string' && dict[key]) el.textContent = dict[key];
    });
    const root = $('sp');
    if (root && dict['splash.aria']) root.setAttribute('aria-label', dict['splash.aria']);
    const ver = $('spVer');
    if (ver && info.version) ver.textContent = `v${info.version}`;
    const welcome = $('spWelcome');
    if (welcome) welcome.hidden = !info.first;
    body.classList.toggle('first', !!info.first);
    body.classList.toggle('quick', !info.first);
    // Only the browser's own animation setting decides; the OS-level prefers-reduced-motion flag is
    // deliberately ignored (on Windows it is often enabled globally and would kill every animation).
    reduce = !!info.reduceMotion;
    body.classList.toggle('no-anim', reduce);
    scene.setOptions({ first: !!info.first });
    if (info.progress && Number.isFinite(Number(info.progress.percent))) setProgress(info.progress.percent, info.progress.stage || '');
    else setProgress(6, 'init');
    renderStage();
  }

  function skip() { try { if (api && api.skip) api.skip(); } catch (_) {} }

  document.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    skip();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); skip(); }
  });

  if (api && typeof api.onProgress === 'function') {
    api.onProgress((p) => { if (p && typeof p === 'object') setProgress(p.percent, p.stage || ''); });
  }
  if (api && typeof api.getInfo === 'function') {
    api.getInfo().then(apply).catch(() => apply(null));
  } else {
    apply(null);
  }
})();
