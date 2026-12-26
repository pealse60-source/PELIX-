'use strict';
// PELIX performance baseline benchmark: old Electron PELIX 1.0.0 vs PELIX Chromium prototype (CEF 158) vs installed Google Chrome.
// Measures, for identical local pages: startup time to first page target, process count, total working set,
// total private bytes, idle CPU (average % of one core over the sample window), for two scenarios:
//   idle   — one window with one local page
//   tabs10 — the same plus 9 more tabs opened through real window.open() calls (same local site, distinct URLs)
//
// Usage: node tests/perf/bench.js [--rounds=3] [--apps=electron,proto,chrome] [--scenarios=idle,tabs10]
// Results: test-results/perf/bench-<timestamp>.json + printed summary.
const { spawn, execFileSync } = require('child_process');
const http = require('http');
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const NODE_DIR = path.join(ROOT, '.tools', 'node', 'node-v26.15.1-win-x64');
const OUT_DIR = path.join(ROOT, 'test-results', 'perf');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROTO = path.join(ROOT, 'prototype', 'Pelix.ChromiumProto', 'bin', 'Release', 'net462', 'win-x64', 'Pelix.ChromiumProto.exe');
const CHROME = process.env.PELIX_CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PS = (name) => path.join(__dirname, name);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const arg = (name, def) => { const a = process.argv.find((x) => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : def; };
const ROUNDS = parseInt(arg('rounds', '3'), 10);
const APPS = arg('apps', 'electron,proto,chrome').split(',').filter(Boolean);
const SCENARIOS = arg('scenarios', 'idle,tabs10').split(',').filter(Boolean);

function ps(script, args, timeout = 30000) {
  return execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, ...args], { encoding: 'utf8', timeout }).trim();
}
function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

// ── Identical local test site ────────────────────────────────────────────────
function startServer() {
  const para = 'PELIX benchmark paragraph: the quick crimson eclipse jumps over the lazy abyss. '.repeat(6);
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const m = /^\/p\/(\d+)$/.exec(req.url || '');
      const n = m ? parseInt(m[1], 10) : 0;
      if (!m) { res.writeHead(302, { Location: '/p/0' }); res.end(); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      let body = `<!doctype html><html><head><meta charset="utf-8"><title>PELIX Bench Page ${n}</title><style>body{margin:0;background:#0c0a0e;color:#eee;font-family:Segoe UI,sans-serif}header{height:56px;background:linear-gradient(90deg,#1a0d12,#2a121a);display:flex;align-items:center;padding:0 20px;color:#ff5064;font-weight:700}main{padding:24px 32px;columns:2;column-gap:36px}p{margin:0 0 12px;line-height:1.5}</style></head><body><header>PELIX BENCH · page ${n}</header><main><h1>Benchmark page ${n}</h1>`;
      for (let i = 0; i < 40; i++) body += `<p id="p${i}">${para} [${i}]</p>`;
      body += '</main></body></html>';
      res.end(body);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

// ── CDP helpers ───────────────────────────────────────────────────────────────
async function targets(port) {
  try { const r = await fetch(`http://127.0.0.1:${port}/json/list`); return (await r.json()).filter((t) => t.type === 'page'); } catch (_) { return []; }
}
function cdpEval(t, expression, userGesture) {
  return new Promise((resolve, reject) => {
    let ws;
    const timer = setTimeout(() => { try { ws && ws.close(); } catch (_) {} reject(new Error('CDP timeout')); }, 10000);
    try { ws = new WebSocket(t.webSocketDebuggerUrl); } catch (e) { clearTimeout(timer); reject(e); return; }
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true, userGesture: !!userGesture } }));
    ws.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch (_) { return; }
      if (m.id !== 1) return;
      clearTimeout(timer); try { ws.close(); } catch (_) {}
      if (m.error) reject(new Error(JSON.stringify(m.error))); else resolve(m.result && m.result.result ? m.result.result.value : undefined);
    };
    ws.onerror = () => { clearTimeout(timer); reject(new Error('CDP ws error')); };
  });
}
async function waitFor(fn, timeoutMs, interval = 60) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try { const v = await fn(); if (v) return v; } catch (_) {}
    await sleep(interval);
  }
  return null;
}
function procStats(rootPid) {
  try { return JSON.parse(ps(PS('proc-stats.ps1'), ['-RootPid', String(rootPid)])); } catch (e) { return null; }
}
function killTree(pid) {
  try { execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', timeout: 15000 }); } catch (_) {}
}
function isAlive(pid) { try { process.kill(pid, 0); return true; } catch (_) { return false; } }

const APP_DEFS = {
  electron: { label: 'PELIX 1.0.0 (Electron 45.8.2)', exe: ELECTRON },
  proto: { label: 'PELIX Chromium prototype (CEF 158)', exe: PROTO },
  chrome: { label: 'Google Chrome (installed stable)', exe: CHROME },
};

function launchArgs(app, ud, port, webBase) {
  // Extra Chromium switches for experiments (e.g. PELIX_BENCH_ELECTRON_ARGS="--process-per-site --renderer-process-limit=6").
  const extra = String(process.env.PELIX_BENCH_ELECTRON_ARGS || '').split(/\s+/).filter(Boolean);
  if (app === 'electron') return { exe: ELECTRON, args: ['.', `--pelix-userdata=${ud}`, '--e2e', `--url=${webBase}/p/0`, `--remote-debugging-port=${port}`, ...extra], cwd: ROOT };
  if (app === 'proto') return { exe: PROTO, args: [`--userdata=${ud}`, '--no-restore', `--url=${webBase}/p/0`, `--remote-debugging-port=${port}`], cwd: path.dirname(PROTO) };
  return { exe: CHROME, args: [`--user-data-dir=${ud}`, '--no-first-run', '--no-default-browser-check', '--disable-default-apps', '--window-size=1280,800', `--remote-debugging-port=${port}`, `${webBase}/p/0`], cwd: path.dirname(CHROME) };
}

async function runOne(app, scenario, webBase) {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), `pelix-bench-${app}-`));
  const port = await freePort();
  const spec = launchArgs(app, ud, port, webBase);
  const child = spawn(spec.exe, spec.args, { cwd: spec.cwd, stdio: 'ignore' });
  const rootPid = child.pid;
  const res = { app, scenario, rootPid, startedAt: new Date().toISOString() };
  try {
    const t0 = Date.now();
    const first = await waitFor(async () => (await targets(port)).length >= 1, 40000, 50);
    res.startupMs = first ? Date.now() - t0 : null;
    if (!first) throw new Error('no CDP page target within 40 s');
    // Let the first page finish loading before sampling.
    await waitFor(async () => { const t = (await targets(port))[0]; return t && (await cdpEval(t, 'document.readyState')) === 'complete'; }, 20000, 150);
    await sleep(1200);
    res.pages = (await targets(port)).length;

    if (scenario === 'tabs10') {
      const want = 10;
      for (let i = 1; i < want; i++) {
        const before = (await targets(port)).length;
        const list = await targets(port);
        // Open from the benchmark page itself (old PELIX also has internal UI page targets in its window).
        const t = list.find((x) => (x.url || '').startsWith(webBase)) || list[0];
        await cdpEval(t, `(() => { window.open(${JSON.stringify(webBase + '/p/' + i)}, '_blank'); return true; })()`, true);
        const ok = await waitFor(async () => (await targets(port)).length > before, 10000, 80);
        if (!ok) { res.tabsOpened = (await targets(port)).length; throw new Error(`tab ${i} did not open (pages=${before})`); }
      }
      // Wait until every benchmark page reports complete.
      await waitFor(async () => {
        const list = (await targets(port)).filter((x) => (x.url || '').startsWith(webBase));
        if (list.length < want) return false;
        for (const t of list) { try { if ((await cdpEval(t, 'document.readyState')) !== 'complete') return false; } catch (_) { return false; } }
        return true;
      }, 20000, 200);
      res.tabsOpened = want;
    }

    await sleep(1500);
    const s1 = procStats(rootPid);
    const endTargets = await targets(port);
    res.pages = endTargets.length;
    res.benchPages = endTargets.filter((x) => (x.url || '').startsWith(webBase)).length;
    const SAMPLE_MS = 5000;
    await sleep(SAMPLE_MS);
    const s2 = procStats(rootPid);
    res.pagesAtEnd = (await targets(port)).length;
    if (!s1 || !s2) throw new Error('proc stats failed');
    res.processes = s2.count;
    res.wsMB = s2.wsMB;
    res.privMB = s2.privMB;
    res.cpuIdlePct = Math.round(((s2.cpuSec - s1.cpuSec) / (SAMPLE_MS / 1000)) * 1000) / 10;
    res.cpuTotalSec = s2.cpuSec;
    res.procList = s2.procs;

    // Graceful close where the app supports the window's X button; Chrome is closed through CDP Browser.close.
    if (app === 'electron' || app === 'proto') ps(PS('close-window.ps1'), ['-RootPid', String(rootPid)], 15000);
    else {
      try {
        const ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
        await new Promise((resolve) => {
          let ws; const timer = setTimeout(() => { try { ws && ws.close(); } catch (_) {} resolve(); }, 6000);
          try { ws = new WebSocket(ver.webSocketDebuggerUrl); } catch (_) { clearTimeout(timer); resolve(); return; }
          ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
          ws.onmessage = () => { clearTimeout(timer); try { ws.close(); } catch (_) {} resolve(); };
          ws.onerror = () => { clearTimeout(timer); resolve(); };
        });
      } catch (_) {}
    }
    const dead = await waitFor(() => !isAlive(rootPid), 12000, 200);
    res.gracefulExit = !!dead;
    if (!dead) { killTree(rootPid); await waitFor(() => !isAlive(rootPid), 5000, 150); }
  } catch (e) {
    res.error = String(e && e.message ? e.message : e);
    killTree(rootPid);
    await sleep(600);
  } finally {
    try { child.kill(); } catch (_) {}
  }
  // Remove temp profile (Chrome/CEF children may hold files briefly).
  for (let i = 0; i < 6; i++) { try { fs.rmSync(ud, { recursive: true, force: true }); if (!fs.existsSync(ud)) break; } catch (_) {} await sleep(400); }
  return res;
}

function median(a) { const b = a.filter((x) => typeof x === 'number').sort((x, y) => x - y); if (!b.length) return null; const m = Math.floor(b.length / 2); return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; }
function agg(rows) {
  const ok = rows.filter((r) => !r.error);
  return {
    runs: rows.length, ok: ok.length,
    startupMs: median(ok.map((r) => r.startupMs)),
    processes: median(ok.map((r) => r.processes)),
    wsMB: median(ok.map((r) => r.wsMB)),
    privMB: median(ok.map((r) => r.privMB)),
    cpuIdlePct: median(ok.map((r) => r.cpuIdlePct)),
    errors: rows.filter((r) => r.error).map((r) => r.error),
  };
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  if (!fs.existsSync(ELECTRON)) throw new Error('Electron binary missing: ' + ELECTRON);
  if (!fs.existsSync(PROTO)) throw new Error('Prototype binary missing: ' + PROTO);
  if (!fs.existsSync(CHROME)) throw new Error('Chrome binary missing: ' + CHROME);
  const { server, port: webPort } = await startServer();
  const webBase = `http://127.0.0.1:${webPort}`;
  console.log('PELIX benchmark · web=' + webBase + ' · rounds=' + ROUNDS + ' · apps=' + APPS.join(',') + ' · scenarios=' + SCENARIOS.join(','));
  const all = [];
  for (let r = 1; r <= ROUNDS; r++) {
    for (const sc of SCENARIOS) {
      // Alternate app order between rounds to spread thermal/cache drift.
      const order = r % 2 ? APPS : APPS.slice().reverse();
      for (const app of order) {
        const res = await runOne(app, sc, webBase);
        all.push({ round: r, ...res });
        console.log(`  r${r} ${sc.padEnd(6)} ${app.padEnd(8)} ` + (res.error ? 'ERROR ' + res.error : `startup=${res.startupMs}ms pages=${res.benchPages}/${res.pages} procs=${res.processes} ws=${res.wsMB}MB priv=${res.privMB}MB idleCPU=${res.cpuIdlePct}% gracefulExit=${res.gracefulExit}`));
      }
    }
  }
  server.close();
  const outFile = path.join(OUT_DIR, `bench-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  const summary = {};
  for (const sc of SCENARIOS) { summary[sc] = {}; for (const app of APPS) summary[sc][app] = agg(all.filter((x) => x.scenario === sc && x.app === app)); }
  fs.writeFileSync(outFile, JSON.stringify({ generatedAt: new Date().toISOString(), host: os.hostname(), cpus: os.cpus().length, totalMemGB: Math.round(os.totalmem() / 1073741824 * 10) / 10, webBase, rounds: ROUNDS, summary, runs: all }, null, 2));
  console.log('\n=== MEDIANS ===');
  for (const sc of SCENARIOS) {
    console.log(`\n[${sc}]`);
    for (const app of APPS) {
      const s = summary[sc][app];
      console.log(`  ${APP_DEFS[app].label.padEnd(38)} startup ${String(s.startupMs).padStart(6)} ms | ${String(s.processes).padStart(2)} proc | WS ${String(s.wsMB).padStart(7)} MB | private ${String(s.privMB).padStart(7)} MB | idle CPU ${String(s.cpuIdlePct).padStart(4)} %${s.errors.length ? ' | errors: ' + s.errors.join('; ') : ''}`);
    }
  }
  console.log('\nJSON: ' + outFile);
  process.exit(0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
