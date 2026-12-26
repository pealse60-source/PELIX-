/* PELIX — built-in live wallpapers: four animated Canvas scenes shared by the new tab
   (full-screen player) and the settings gallery (small LIVE previews). No network, no assets. */
(function () {
  'use strict';

  const SCENES = ['eclipse', 'mist', 'grid', 'ash'];
  const SEED = { eclipse: 0x51f15e, mist: 0x33aa77, grid: 0x1234abcd, ash: 0x77c0ffee };
  const seedsCache = new Map();

  function makeRng(seed) {
    let s = seed >>> 0;
    return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  }
  function arr(r, n, fn) { const out = []; for (let i = 0; i < n; i++) out.push(fn(r, i)); return out; }
  function pick(r, list) { return list[Math.floor(r() * list.length) % list.length]; }
  const TAU = Math.PI * 2;

  // ── Tint helpers: recolour the (originally crimson) scenes to any accent hue ──
  function _hexToRgb(hex) {
    if (typeof hex !== 'string') return null;
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
    if (!m) return null;
    let h = m[1].toLowerCase();
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
  }
  function _rgbToHue(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    if (max === min) return 0;
    let hue;
    const d = max - min;
    if (max === r) hue = ((g - b) / d) % 6;
    else if (max === g) hue = (b - r) / d + 2;
    else hue = (r - g) / d + 4;
    hue *= 60;
    if (hue < 0) hue += 360;
    return hue;
  }
  function tintHueDeg(tint) {
    const rgb = _hexToRgb(tint);
    if (!rgb) return 0;
    const base = _hexToRgb('#ff2a3d');
    return _rgbToHue(rgb.r, rgb.g, rgb.b) - _rgbToHue(base.r, base.g, base.b);
  }
  function tintFilter(tint) {
    const deg = tintHueDeg(tint);
    if (!deg && tint && String(tint).toLowerCase() === '#ff2a3d') return '';
    return `hue-rotate(${deg.toFixed(1)}deg)`;
  }

  function seedsFor(scene) {
    if (seedsCache.has(scene)) return seedsCache.get(scene);
    const r = makeRng(SEED[scene] || 1);
    let s;
    if (scene === 'eclipse') {
      s = {
        clouds: arr(r, 7, () => ({ x: 0.05 + r() * 0.9, y: 0.05 + r() * 0.9, r: 0.16 + r() * 0.24, a: 0.07 + r() * 0.1, sp: 0.1 + r() * 0.16, ph: r() * TAU, col: pick(r, [[190, 30, 50], [150, 20, 60], [220, 40, 70]]) })),
        stars: arr(r, 70, () => ({ x: r(), y: r(), s: 0.7 + r() * 1.2, a: 0.2 + r() * 0.5, sp: 0.5 + r() * 1.6, ph: r() * TAU })),
        rays: arr(r, 30, (_r, i) => ({ a: (i / 30) * TAU + (r() - 0.5) * 0.22, len: 0.4 + r() * 0.95, ph: r() * TAU, sp: 0.45 + r() * 0.9, al: 0.16 + r() * 0.26 })),
        bristles: arr(r, 72, (_r, i) => ({ a: (i / 72) * TAU + (r() - 0.5) * 0.1, len: 0.1 + r() * 0.42, w: 0.5 + r() * 0.9, ph: r() * TAU, sp: 1 + r() * 2, al: 0.34 + r() * 0.44 })),
        arcs: [
          { r: 1.7, a0: r() * TAU, len: 0.9 + r() * 0.8, sp: 0.12, al: 0.4 },
          { r: 2.3, a0: r() * TAU, len: 0.7 + r() * 0.9, sp: -0.09, al: 0.3 },
          { r: 2.9, a0: r() * TAU, len: 1 + r() * 1.1, sp: 0.06, al: 0.22 }
        ],
        embers: arr(r, 56, () => ({ x: 0.04 + r() * 0.92, y: r(), sp: 0.012 + r() * 0.03, s: 0.8 + r() * 1.7, ph: r() * TAU, sw: 0.006 + r() * 0.02, a: 0.25 + r() * 0.5 }))
      };
    } else if (scene === 'mist') {
      s = {
        orbs: arr(r, 26, () => {
          const rx = 0.16 + r() * 0.26;
          return {
            x: r(), y: 0.1 + r() * 0.88, rx, ry: rx * (0.32 + r() * 0.3), a: 0.055 + r() * 0.075,
            sp: (r() < 0.5 ? -1 : 1) * (0.35 + r() * 0.95), ph: r() * TAU,
            col: pick(r, [[255, 60, 84], [220, 40, 110], [190, 30, 52], [255, 96, 110]])
          };
        }),
        motes: arr(r, 64, () => ({ x: r(), y: r(), sp: (r() - 0.5) * 0.8, sy: 0.2 + r() * 0.7, s: 0.7 + r() * 1.4, a: 0.2 + r() * 0.5, ph: r() * TAU }))
      };
    } else if (scene === 'grid') {
      s = { stars: arr(r, 90, () => ({ x: r(), y: r() * 0.52, s: 0.7 + r() * 1.4, a: 0.25 + r() * 0.6, sp: 0.5 + r() * 1.8, ph: r() * TAU })) };
    } else {
      s = {
        smoke: arr(r, 8, () => ({ x: r(), y: 0.15 + r() * 0.8, r: 0.18 + r() * 0.24, a: 0.06 + r() * 0.08, sp: (r() < 0.5 ? -1 : 1) * (0.3 + r() * 0.7), ph: r() * TAU, col: pick(r, [[180, 40, 56], [140, 26, 44], [210, 60, 70]]) })),
        ash: arr(r, 74, () => ({ x: r(), y: r(), sp: 0.25 + r() * 0.8, wind: (r() - 0.3) * 0.9, s: 0.7 + r() * 1.5, rot: (r() - 0.5) * 2.4, ph: r() * TAU, sw: 0.5 + r(), a: 0.2 + r() * 0.45, tone: r() })),
        sparks: arr(r, 40, () => ({ x: r(), y: r(), sp: 0.4 + r() * 1.2, wind: (r() - 0.3) * 1.2, s: 0.8 + r() * 1.5, ph: r() * TAU, sw: 0.6 + r(), a: 0.35 + r() * 0.55 }))
      };
    }
    seedsCache.set(scene, s);
    return s;
  }

  // ── Scene: eclipse — crimson eclipse off to the right, nebula clouds, rings, embers ──
  function drawEclipseScene(ctx, w, h, t) {
    const S = seedsFor('eclipse');
    const m = Math.min(w, h);
    const cx = w * 0.8, cy = h * 0.3, R = m * 0.125;
    let g = ctx.createRadialGradient(cx, cy, R * 0.3, cx, cy, Math.hypot(w, h) * 0.72);
    g.addColorStop(0, '#4a0d1c'); g.addColorStop(0.28, '#250814'); g.addColorStop(0.6, '#11040a'); g.addColorStop(1, '#050205');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    // stars
    ctx.fillStyle = '#ffd9df';
    for (const st of S.stars) {
      ctx.globalAlpha = st.a * (0.35 + 0.65 * Math.abs(Math.sin(t * st.sp + st.ph)));
      ctx.fillRect(st.x * w, st.y * h, st.s, st.s);
    }
    ctx.globalAlpha = 1;
    // nebula clouds
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const c of S.clouds) {
      const x = (c.x + Math.sin(t * c.sp + c.ph) * 0.06) * w;
      const y = (c.y + Math.cos(t * c.sp * 0.8 + c.ph) * 0.04) * h;
      const rad = c.r * m * 1.3;
      const pu = 0.7 + 0.3 * Math.sin(t * c.sp * 1.4 + c.ph);
      const x0 = c.x * w, y0 = c.y * h; // keep gradient origin near the blob for stability
      const cg = ctx.createRadialGradient(x0, y0, 0, x0, y0, rad);
      cg.addColorStop(0, `rgba(${c.col[0]},${c.col[1]},${c.col[2]},${(c.a * pu).toFixed(3)})`);
      cg.addColorStop(0.5, `rgba(120,14,36,${(c.a * 0.4 * pu).toFixed(3)})`);
      cg.addColorStop(1, 'rgba(20,4,8,0)');
      ctx.save(); ctx.translate(x - x0, y - y0);
      ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(x0, y0, rad, 0, TAU); ctx.fill(); ctx.restore();
    }
    ctx.restore();
    const pulse = 0.88 + 0.12 * Math.sin(t * 1.4);
    // orbit rings
    ctx.save(); ctx.translate(cx, cy);
    ctx.strokeStyle = `rgba(255,70,92,${(0.13 * pulse).toFixed(3)})`; ctx.lineWidth = 1.2;
    for (const rr of [1.7, 2.3, 2.9]) { ctx.beginPath(); ctx.arc(0, 0, R * rr, 0, TAU); ctx.stroke(); }
    for (const a of S.arcs) {
      ctx.save(); ctx.rotate(a.a0 + t * a.sp);
      ctx.strokeStyle = `rgba(255, 116, 132, ${(a.al * pulse).toFixed(3)})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, R * a.r, 0, a.len); ctx.stroke(); ctx.restore();
    }
    ctx.restore();
    // light cross + corona
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const hx = Math.min(w * 0.26, cx - 4);
    const hg = ctx.createLinearGradient(cx - hx, 0, cx + hx, 0);
    hg.addColorStop(0, 'rgba(255,46,70,0)'); hg.addColorStop(0.5, `rgba(255,150,164,${(0.5 * pulse).toFixed(3)})`); hg.addColorStop(1, 'rgba(255,46,70,0)');
    ctx.fillStyle = hg; ctx.fillRect(cx - hx, cy - 1, hx * 2, 2);
    const vg = ctx.createLinearGradient(0, 0, 0, cy + R * 2.2);
    vg.addColorStop(0, 'rgba(255,46,70,0)'); vg.addColorStop(0.72, 'rgba(255,90,110,.16)'); vg.addColorStop(1, 'rgba(255,46,70,0)');
    ctx.fillStyle = vg; ctx.fillRect(cx - 0.7, 0, 1.4, cy + R * 2.2);
    for (const r of S.rays) {
      const f = 0.55 + 0.45 * Math.sin(t * r.sp + r.ph);
      const a = r.a + Math.sin(t * 0.14 + r.ph) * 0.08;
      const cs = Math.cos(a), sn = Math.sin(a), nx = -sn, ny = cs;
      const len = R * (1.75 + r.len * 1.35 * (0.7 + 0.3 * f));
      const sx = cx + cs * R * 1.02, sy = cy + sn * R * 1.02, ex = cx + cs * len, ey = cy + sn * len;
      const w0 = R * 0.035, w1 = R * (0.008 + 0.02 * r.len);
      const rg = ctx.createLinearGradient(sx, sy, ex, ey);
      rg.addColorStop(0, `rgba(255,80,100,${(r.al * (0.5 + 0.5 * f)).toFixed(3)})`); rg.addColorStop(1, 'rgba(255,30,50,0)');
      ctx.fillStyle = rg; ctx.beginPath();
      ctx.moveTo(sx + nx * w0, sy + ny * w0); ctx.lineTo(ex + nx * w1, ey + ny * w1); ctx.lineTo(ex - nx * w1, ey - ny * w1); ctx.lineTo(sx - nx * w0, sy - ny * w0); ctx.closePath(); ctx.fill();
    }
    for (const b of S.bristles) {
      const f = 0.55 + 0.45 * Math.sin(t * b.sp + b.ph);
      const a = b.a + Math.sin(t * 0.22 + b.ph) * 0.03;
      const cs = Math.cos(a), sn = Math.sin(a), nx = -sn, ny = cs;
      const len = R * (1 + b.len * (0.6 + 0.5 * f));
      const sx = cx + cs * R * 0.985, sy = cy + sn * R * 0.985, ex = cx + cs * len, ey = cy + sn * len;
      const w0 = R * 0.026 * b.w, w1 = R * 0.003;
      const rg = ctx.createLinearGradient(sx, sy, ex, ey);
      rg.addColorStop(0, `rgba(255,150,162,${(b.al * (0.55 + 0.45 * f)).toFixed(3)})`); rg.addColorStop(1, 'rgba(255,36,60,0)');
      ctx.fillStyle = rg; ctx.beginPath();
      ctx.moveTo(sx + nx * w0, sy + ny * w0); ctx.lineTo(ex + nx * w1, ey + ny * w1); ctx.lineTo(ex - nx * w1, ey - ny * w1); ctx.lineTo(sx - nx * w0, sy - ny * w0); ctx.closePath(); ctx.fill();
    }
    const halo = ctx.createRadialGradient(cx, cy, R * 0.9, cx, cy, R * 5.5);
    halo.addColorStop(0, `rgba(255,58,84,${(0.32 * pulse).toFixed(3)})`); halo.addColorStop(0.35, 'rgba(214,28,56,.12)'); halo.addColorStop(1, 'rgba(60,5,16,0)');
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(cx, cy, R * 5.5, 0, TAU); ctx.fill();
    const cor = ctx.createRadialGradient(cx, cy, R * 0.96, cx, cy, R * 2.2);
    cor.addColorStop(0, `rgba(255,226,230,${(0.92 * pulse).toFixed(3)})`); cor.addColorStop(0.1, `rgba(255,108,126,${(0.9 * pulse).toFixed(3)})`);
    cor.addColorStop(0.34, 'rgba(255,44,70,.56)'); cor.addColorStop(0.7, 'rgba(190,20,48,.2)'); cor.addColorStop(1, 'rgba(70,8,20,0)');
    ctx.fillStyle = cor; ctx.beginPath(); ctx.arc(cx, cy, R * 2.2, 0, TAU); ctx.fill();
    for (const e of S.embers) {
      const y = (((e.y - t * e.sp) % 1) + 1) % 1;
      const x = (e.x + Math.sin(t * 0.45 + e.ph) * e.sw) * w;
      const al = e.a * (0.35 + 0.65 * Math.abs(Math.sin(t * 1.6 + e.ph)));
      ctx.fillStyle = `rgba(255,120,132,${al.toFixed(3)})`; ctx.beginPath(); ctx.arc(x, y * h, e.s, 0, TAU); ctx.fill();
    }
    ctx.restore();
    // dark occulting disc with crisp rim
    const dg = ctx.createRadialGradient(cx - R * 0.15, cy - R * 0.14, R * 0.05, cx, cy, R);
    dg.addColorStop(0, '#0b0508'); dg.addColorStop(0.6, '#060205'); dg.addColorStop(1, '#040102');
    ctx.fillStyle = dg; ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill();
    ctx.save(); ctx.strokeStyle = `rgba(255,190,198,${(0.85 * pulse).toFixed(3)})`; ctx.lineWidth = Math.max(1.2, m * 0.0022); ctx.shadowColor = 'rgba(255,70,92,.9)'; ctx.shadowBlur = m * 0.02;
    ctx.beginPath(); ctx.arc(cx, cy, R + 0.5, 0, TAU); ctx.stroke(); ctx.restore();
  }

  // ── Scene: mist — slow scarlet fog banks drifting over a dark crimson glow ──
  function drawMistScene(ctx, w, h, t) {
    const S = seedsFor('mist');
    let g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#18040c'); g.addColorStop(0.45, '#2c0813'); g.addColorStop(1, '#070206');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    const gl = ctx.createRadialGradient(w * 0.5, h * 1.05, 0, w * 0.5, h * 1.05, w * 0.72);
    gl.addColorStop(0, 'rgba(255, 42, 70, .34)'); gl.addColorStop(0.5, 'rgba(150, 16, 44, .14)'); gl.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gl; ctx.fillRect(0, 0, w, h);
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const o of S.orbs) {
      const x = ((((o.x + t * o.sp * 0.018) % 1.3) + 1.3) % 1.3 - 0.15) * w;
      const y = (o.y + Math.sin(t * 0.12 + o.ph) * 0.035) * h;
      const rx = o.rx * w, ry = Math.max(20, o.ry * h);
      ctx.save(); ctx.translate(x, y); ctx.scale(1, ry / rx);
      const og = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
      const pu = 0.72 + 0.28 * Math.sin(t * o.sp * 2 + o.ph);
      og.addColorStop(0, `rgba(${o.col[0]},${o.col[1]},${o.col[2]},${(o.a * pu).toFixed(3)})`);
      og.addColorStop(0.45, `rgba(${o.col[0]},${Math.round(o.col[1] * 0.5)},${o.col[2]},${(o.a * 0.45 * pu).toFixed(3)})`);
      og.addColorStop(1, 'rgba(30,4,10,0)');
      ctx.fillStyle = og; ctx.beginPath(); ctx.arc(0, 0, rx, 0, TAU); ctx.fill(); ctx.restore();
    }
    for (const mo of S.motes) {
      const x = (((mo.x + t * mo.sp * 0.02) % 1) + 1) % 1 * w;
      const y = (((mo.y - t * mo.sy * 0.03) % 1) + 1) % 1 * h;
      const a = mo.a * (0.35 + 0.65 * Math.abs(Math.sin(t * 1.3 + mo.ph)));
      ctx.fillStyle = `rgba(255, 150, 160, ${a.toFixed(3)})`; ctx.beginPath(); ctx.arc(x, y, mo.s, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  // ── Scene: grid — neon synthwave horizon, striped sun, perspective grid floor ──
  function drawGridScene(ctx, w, h, t) {
    const S = seedsFor('grid');
    const m = Math.min(w, h);
    const hy = Math.round(h * 0.56);
    let g = ctx.createLinearGradient(0, 0, 0, hy);
    g.addColorStop(0, '#07020c'); g.addColorStop(0.55, '#1d0616'); g.addColorStop(1, '#4a0c22');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ffd7de';
    for (const st of S.stars) {
      ctx.globalAlpha = st.a * (0.4 + 0.6 * Math.abs(Math.sin(t * st.sp + st.ph)));
      ctx.fillRect(st.x * w, st.y * hy, st.s, st.s);
    }
    ctx.globalAlpha = 1;
    // striped sun
    const sx = w * 0.5, sy = hy - m * 0.13, sr = m * 0.17;
    ctx.save();
    const sg = ctx.createLinearGradient(0, sy - sr, 0, sy + sr);
    sg.addColorStop(0, '#ffe1e6'); sg.addColorStop(0.35, '#ff6a80'); sg.addColorStop(0.75, '#ff2a3d'); sg.addColorStop(1, '#7a0a1c');
    ctx.shadowColor = 'rgba(255,42,61,.85)'; ctx.shadowBlur = m * 0.05;
    ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(sx, sy, sr, Math.PI, 0); ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.fillStyle = 'rgba(14, 3, 10, .92)';
    for (let i = 0; i < 6; i++) {
      const yy = sy - sr * 0.1 + i * (sr * 0.14) + ((t * sr * 0.06) % (sr * 0.14));
      ctx.fillRect(sx - sr - 2, yy, sr * 2 + 4, Math.max(1.5, sr * 0.028 + i * sr * 0.014));
    }
    // horizon glow
    const hg = ctx.createLinearGradient(0, hy - m * 0.05, 0, hy + m * 0.06);
    hg.addColorStop(0, 'rgba(255,60,86,0)'); hg.addColorStop(0.45, 'rgba(255,60,86,.5)'); hg.addColorStop(1, 'rgba(255,60,86,0)');
    ctx.fillStyle = hg; ctx.fillRect(0, hy - m * 0.05, w, m * 0.11);
    // ground
    const gg = ctx.createLinearGradient(0, hy, 0, h);
    gg.addColorStop(0, '#1b0410'); gg.addColorStop(0.35, '#0c0208'); gg.addColorStop(1, '#050103');
    ctx.fillStyle = gg; ctx.fillRect(0, hy, w, h - hy);
    // perspective grid
    const gh = h - hy, vpx = w * 0.5;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(255,58,86,.42)'; ctx.lineWidth = Math.max(1, m * 0.0013);
    const cols = 14;
    for (let i = -cols; i <= cols; i++) {
      const bx = vpx + i * (w / cols) * 1.6;
      ctx.beginPath(); ctx.moveTo(vpx, hy); ctx.lineTo(bx, h + 2); ctx.stroke();
    }
    const phase = (t * 0.24) % 1;
    for (let i = 0; i < 16; i++) {
      const depth = i + phase;
      const fz = Math.pow(depth / 16, 2.1);
      const y = hy + gh * fz;
      ctx.strokeStyle = `rgba(255, 70, 98, ${(0.16 + 0.62 * fz).toFixed(3)})`;
      ctx.lineWidth = 1 + fz * 1.4;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    ctx.restore();
    // horizon line
    ctx.fillStyle = 'rgba(255, 120, 138, .8)';
    ctx.fillRect(0, hy - 1, w, 2);
  }

  // ── Scene: ash — embers and pale ash flakes drifting up from a glowing bed ──
  function drawAshScene(ctx, w, h, t) {
    const S = seedsFor('ash');
    let g = ctx.createRadialGradient(w * 0.5, h * 1.08, 0, w * 0.5, h * 1.08, Math.max(w, h) * 0.95);
    g.addColorStop(0, '#5a1420'); g.addColorStop(0.3, '#2a0812'); g.addColorStop(0.65, '#12050a'); g.addColorStop(1, '#050203');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const c of S.smoke) {
      const x = ((((c.x + t * c.sp * 0.01) % 1.3) + 1.3) % 1.3 - 0.15) * w;
      const y = (c.y + Math.sin(t * 0.1 + c.ph) * 0.04) * h;
      const rad = c.r * Math.max(w, h);
      const cg = ctx.createRadialGradient(x, y, 0, x, y, rad);
      const pu = 0.7 + 0.3 * Math.sin(t * 0.3 + c.ph);
      cg.addColorStop(0, `rgba(${c.col[0]},${c.col[1]},${c.col[2]},${(c.a * pu).toFixed(3)})`); cg.addColorStop(1, 'rgba(20,4,8,0)');
      ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(x, y, rad, 0, TAU); ctx.fill();
    }
    const gl = ctx.createRadialGradient(w * 0.5, h * 1.02, 0, w * 0.5, h * 1.02, w * 0.58);
    const gp = 0.8 + 0.2 * Math.sin(t * 0.9);
    gl.addColorStop(0, `rgba(255, 70, 80, ${(0.34 * gp).toFixed(3)})`); gl.addColorStop(0.45, 'rgba(190, 30, 44, .13)'); gl.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gl; ctx.fillRect(0, 0, w, h);
    for (const a of S.ash) {
      const x = ((((a.x + Math.sin(t * a.sw + a.ph) * 0.05 + t * a.wind * 0.01) % 1.1) + 1.1) % 1.1 - 0.05) * w;
      const y = ((((a.y - t * a.sp * 0.035) % 1.05) + 1.05) % 1.05 - 0.02) * h;
      ctx.save(); ctx.translate(x, y); ctx.rotate(t * a.rot + a.ph);
      ctx.fillStyle = `rgba(255, ${170 + Math.round(a.tone * 60)}, ${170 + Math.round(a.tone * 50)}, ${(a.a * (0.5 + 0.5 * Math.abs(Math.sin(t * 0.9 + a.ph)))).toFixed(3)})`;
      ctx.fillRect(-a.s, -a.s * 0.45, a.s * 2, a.s * 0.9);
      ctx.restore();
    }
    for (const s of S.sparks) {
      const x = ((((s.x + Math.sin(t * s.sw + s.ph) * 0.06 + t * s.wind * 0.015) % 1.1) + 1.1) % 1.1 - 0.05) * w;
      const y = ((((s.y - t * s.sp * 0.06) % 1.08) + 1.08) % 1.08 - 0.04) * h;
      const a = s.a * (0.3 + 0.7 * Math.abs(Math.sin(t * 2.1 + s.ph)));
      ctx.fillStyle = `rgba(255, ${110 + Math.round(a * 80)}, 120, ${a.toFixed(3)})`;
      ctx.beginPath(); ctx.arc(x, y, s.s, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  /** Draw one live-wallpaper frame. The caller owns ctx transform (CSS pixel space w × h). */
  function drawScene(ctx, scene, w, h, t, tint) {
    if (!(w > 0 && h > 0)) return;
    const prevFilter = ctx.filter;
    if (tint) { const f = tintFilter(tint); if (f) ctx.filter = f; }
    if (scene === 'mist') drawMistScene(ctx, w, h, t);
    else if (scene === 'grid') drawGridScene(ctx, w, h, t);
    else if (scene === 'ash') drawAshScene(ctx, w, h, t);
    else drawEclipseScene(ctx, w, h, t);
    if (tint) ctx.filter = prevFilter || 'none';
  }

  /** Small self-contained animated player (gallery previews). Returns a controller. */
  function player(canvas, scene, opts) {
    const o = opts || {};
    let tint = o.tint || o.color || o.accent || o.hue || '';
    let raf = 0, running = false, t = Number(o.start) || 2.4, last = 0, w = 0, h = 0, dpr = 1, drawn = 0;
    let vis = true;
    let fps = o.fps === 60 ? 60 : 30;
    function resize() {
      const r = canvas.getBoundingClientRect();
      if (!r.width || !r.height) return false;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = r.width; h = r.height;
      // Cap the backing store so 4K windows and high-DPI screens do not pay for millions of extra
      // pixels every frame; visually the gradient scene is unchanged.
      const MAX_PX = 2.4e6;
      if (w * h * dpr * dpr > MAX_PX) dpr = Math.max(1, Math.sqrt(MAX_PX / (w * h)));
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      return true;
    }
    function paint() {
      const ctx = canvas.getContext('2d'); if (!ctx || !w) return;
      ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); drawScene(ctx, scene, w, h, t, tint); ctx.restore();
      drawn++;
    }
    function frame(now) {
      if (!running || vis === false) { raf = 0; return; }
      raf = requestAnimationFrame(frame);
      const iv = 1000 / (fps === 60 ? 60 : 30);
      if (last && now - last < iv - 1.5) return;
      const dt = last ? Math.min(0.12, (now - last) / 1000) : iv / 1000;
      last = now; t += dt; paint();
    }
    return {
      canvas,
      start() { if (running || o.enabled === false) return; if (!w && !resize()) return; running = true; last = 0; if (!raf) raf = requestAnimationFrame(frame); },
      stop() { running = false; if (raf) { cancelAnimationFrame(raf); raf = 0; } },
      resize() { if (resize()) { if (!running) paint(); } },
      setFps(n) { fps = n === 60 ? 60 : 30; },
      setTint(v) { tint = v || ''; if (!running) { try { if (w) paint(); } catch (_) {} } },
      setVisible(v) { vis = !!v; if (vis) { if (running && !raf) { last = 0; raf = requestAnimationFrame(frame); } } else { if (raf) { cancelAnimationFrame(raf); raf = 0; } } },
      draw() { if (!w) resize(); paint(); },
      get running() { return running; },
      get state() { return { scene, fps, running, visible: vis, w, h, dpr, t, frames: drawn }; }
    };
  }

  window.PGLiveWall = { SCENES, drawScene, player, tintFilter, tintHueDeg };
})();
