'use strict';
// Small profile services: translation, screenshots, weather (Open-Meteo) and app updates (HTTPS feed + SHA-256).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app, shell } = require('electron');
const { atomicWriteJson, readJson } = require('./store');
const { VERSION } = require('./constants');
const { log } = require('./logger');

const WEATHER_TTL_MS = 30 * 60 * 1000;
const TRANSLATE_ENDPOINT = 'https://translate.googleapis.com/translate_a/t';
// Google often answers 429 on the gtx endpoint; the Chrome extension endpoint accepts GET and still works.
const TRANSLATE_FALLBACK_ENDPOINT = 'https://clients5.google.com/translate_a/t';
const TRANSLATE_TIMEOUT_MS = 20000;
const TRANSLATE_PRIMARY_COOLDOWN_MS = 10 * 60 * 1000;
const MAX_BATCH_ITEMS = 30;
const MAX_BATCH_CHARS = 1400;

function delay(ms) { return new Promise((r) => setTimeout(r, ms)); }

// ───────────────────────────── Translator ─────────────────────────────
class Translator {
  constructor(ctx) {
    this.ctx = ctx;
    this.inflight = new Map(); // tabId → Promise
    this.primaryBlockedUntil = 0;
  }

  async _fetchJson(url, init) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TRANSLATE_TIMEOUT_MS);
    try {
      const res = await fetch(url, { ...init, signal: controller.signal, headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) PELIX/1.0', ...(init && init.headers) } });
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }
      return await res.json();
    } catch (err) {
      if (err.name === 'AbortError') throw new Error('Сервис перевода не ответил вовремя');
      throw err;
    } finally { clearTimeout(timer); }
  }

  async _requestBatch(texts, target) {
    const useFallback = Date.now() < this.primaryBlockedUntil;
    if (!useFallback) {
      try {
        const params = new URLSearchParams();
        params.append('client', 'gtx');
        params.append('sl', 'auto');
        params.append('tl', target);
        for (const text of texts) params.append('q', text);
        const data = await this._fetchJson(TRANSLATE_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
          body: params.toString()
        });
        return this._parseBatch(data, texts.length);
      } catch (err) {
        // 429 (too many requests) or a broken answer: remember it and use the working endpoint.
        if (err.status === 429 || err.status === 403 || err.status === 503) this.primaryBlockedUntil = Date.now() + TRANSLATE_PRIMARY_COOLDOWN_MS;
        else throw err;
      }
    }
    const params = new URLSearchParams();
    params.append('client', 'dict-chrome-ex');
    params.append('sl', 'auto');
    params.append('tl', target);
    for (const text of texts) params.append('q', text);
    const data = await this._fetchJson(`${TRANSLATE_FALLBACK_ENDPOINT}?${params.toString()}`, { method: 'GET' });
    return this._parseBatch(data, texts.length);
  }

  _parseBatch(data, expected) {
    const list = Array.isArray(data) ? data : [data];
    const out = list.map((item) => {
      if (Array.isArray(item)) return String(item[0] === undefined ? '' : item[0]);
      if (typeof item === 'string') return item;
      if (item && typeof item === 'object' && item.trans) return String(item.trans);
      return '';
    });
    if (out.length !== expected) throw new Error('unexpected response shape');
    return out;
  }

  /** Translate an array of strings in batches. Returns array of translated strings. */
  async translateTexts(texts, target = 'ru') {
    const result = new Array(texts.length).fill('');
    const batches = [];
    let cur = [], chars = 0;
    texts.forEach((text, idx) => {
      const t = String(text || '');
      if (cur.length >= MAX_BATCH_ITEMS || (cur.length > 0 && chars + t.length > MAX_BATCH_CHARS)) {
        batches.push(cur); cur = []; chars = 0;
      }
      cur.push({ text: t, idx }); chars += t.length;
    });
    if (cur.length) batches.push(cur);
    let failed = 0, lastError = null;
    for (const batch of batches) {
      try {
        let translated = null;
        for (let attempt = 0; attempt < 3 && !translated; attempt++) {
          try { translated = await this._requestBatch(batch.map((b) => b.text), target); }
          catch (err) { lastError = err; if (attempt < 2) await delay(500 * (attempt + 1)); }
        }
        if (batches.length > 1) await delay(120);
        if (!translated) { failed += batch.length; continue; }
        batch.forEach((b, i) => { result[b.idx] = translated[i]; });
      } catch (err) { failed += batch.length; lastError = err; }
    }
    if (failed === texts.length && texts.length > 0) throw (lastError || new Error('Перевод недоступен'));
    return { translations: result, failed };
  }

  async translateText(text, target = 'ru') {
    const clean = String(text || '').trim();
    if (!clean) throw new Error('Нет текста для перевода');
    if (clean.length > 5000) throw new Error('Текст слишком длинный (максимум 5000 символов)');
    const { translations } = await this.translateTexts([clean], target);
    return translations[0];
  }

  _collectScript() {
    return `(function(){
      var w = window;
      try { if (w.__pelixTr && w.__pelixTr.active && typeof w.__pelixTr.restore === 'function') w.__pelixTr.restore(); } catch (e) {}
      if (!document.body) return [];
      var skip = { SCRIPT:1, STYLE:1, NOSCRIPT:1, TEXTAREA:1, CODE:1, PRE:1, OPTION:1, SVG:1, CANVAS:1, IFRAME:1, MATH:1, KBD:1, SAMP:1 };
      var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: function(n) {
        if (!n.nodeValue || !n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        var p = n.parentNode; if (!p) return NodeFilter.FILTER_REJECT;
        if (skip[p.nodeName]) return NodeFilter.FILTER_REJECT;
        if (p.isContentEditable) return NodeFilter.FILTER_REJECT;
        try { var st = w.getComputedStyle(p); if (st && (st.display === 'none' || st.visibility === 'hidden')) return NodeFilter.FILTER_REJECT; } catch (e) {}
        try { if (p.closest && p.closest('[translate="no"], .notranslate, [contenteditable="true"]')) return NodeFilter.FILTER_REJECT; } catch (e) {}
        return NodeFilter.FILTER_ACCEPT;
      }});
      var nodes = [], texts = [], n, total = 0;
      while ((n = walker.nextNode()) && nodes.length < 1200) {
        var t = n.nodeValue; var m = t.match(/^(\\s*)([\\s\\S]*?)(\\s*)$/); if (!m || !m[2]) continue;
        nodes.push({ node: n, orig: t, lead: m[1], trail: m[3] }); texts.push(m[2]);
        total += m[2].length; if (total > 80000) break;
      }
      w.__pelixTr = {
        active: true, nodes: nodes,
        restore: function(){ for (var i = 0; i < nodes.length; i++) { try { nodes[i].node.nodeValue = nodes[i].orig; } catch (e) {} } this.active = false; }
      };
      return texts;
    })()`;
  }

  _applyScript(translations) {
    return `(function(list){
      var s = window.__pelixTr; if (!s || !s.active) return 0;
      var n = 0;
      for (var i = 0; i < s.nodes.length && i < list.length; i++) {
        var it = s.nodes[i]; var tr = list[i];
        if (!tr) continue;
        try { it.node.nodeValue = it.lead + tr + it.trail; n++; } catch (e) {}
      }
      return n;
    })(${JSON.stringify(translations)})`;
  }

  async translatePage(tab, target) {
    if (!tab || !tab.wc || tab.wc.isDestroyed()) throw new Error('Вкладка недоступна');
    if (this.inflight.has(tab.id)) return this.inflight.get(tab.id);
    const task = (async () => {
      const texts = await tab.wc.executeJavaScript(this._collectScript(), true);
      if (!Array.isArray(texts) || texts.length === 0) {
        await tab.wc.executeJavaScript(`(function(){ try { if (window.__pelixTr) window.__pelixTr.restore(); } catch(e){} })()`, true);
        return { ok: true, nodes: 0, message: 'text_not_found' };
      }
      const { translations, failed } = await this.translateTexts(texts, target);
      const applied = await tab.wc.executeJavaScript(this._applyScript(translations), true);
      return { ok: true, nodes: applied, failed, total: texts.length };
    })();
    this.inflight.set(tab.id, task);
    try { return await task; } finally { this.inflight.delete(tab.id); }
  }

  async restorePage(tabId) {
    const ctrl = this.ctx.windowManager.getControllerForContext(this.ctx);
    const tab = ctrl && ctrl.tabs.get(tabId);
    if (!tab || !tab.wc || tab.wc.isDestroyed()) return { ok: false, error: 'Вкладка недоступна' };
    const changed = await tab.wc.executeJavaScript(`(function(){ try { if (window.__pelixTr && window.__pelixTr.active) { var n = window.__pelixTr.nodes.length; window.__pelixTr.restore(); return n; } } catch(e){} return 0; })()`, true);
    return { ok: true, restored: changed };
  }
}

// ───────────────────────────── Screenshot ─────────────────────────────
class ScreenshotService {
  constructor(ctx) { this.ctx = ctx; }

  get directory() {
    const configured = this.ctx.settings.get('screenshot.directory', '');
    if (configured) { try { fs.mkdirSync(configured, { recursive: true }); return configured; } catch (_) { /* fall back */ } }
    const dir = path.join(app.getPath('pictures'), 'PELIX');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  async capture(tab) {
    if (!tab || !tab.wc || tab.wc.isDestroyed()) throw new Error('Вкладка недоступна');
    if (!/^https?:/i.test(tab.url || '') && !tab.url.startsWith('pelix://')) throw new Error('Скриншот доступен только для открытой страницы');
    const wc = tab.wc;
    const dbg = wc.debugger;
    let attachedHere = false;
    try {
      if (!dbg.isAttached()) { dbg.attach('1.3'); attachedHere = true; }
      await dbg.sendCommand('Page.enable');
      const metrics = await dbg.sendCommand('Page.getLayoutMetrics');
      const size = metrics.cssContentSize || metrics.contentSize || {};
      let width = Math.max(1, Math.ceil(size.width || 1280));
      let height = Math.max(1, Math.ceil(size.height || 720));
      const MAX_DIM = 12000;
      let scaled = false;
      if (height > MAX_DIM) { width = Math.max(1, Math.round(width * (MAX_DIM / height))); height = MAX_DIM; scaled = true; }
      const result = await dbg.sendCommand('Page.captureScreenshot', {
        format: 'png', captureBeyondViewport: true, fromSurface: true,
        clip: { x: 0, y: 0, width, height, scale: 1 }
      });
      const buf = Buffer.from(result.data, 'base64');
      const host = (() => { try { return new URL(tab.url).hostname.replace(/[^a-z0-9.-]/gi, '_') || 'page'; } catch (_) { return 'page'; } })();
      const d = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
      const file = path.join(this.directory, `PELIX_${host}_${stamp}.png`);
      fs.writeFileSync(file, buf);
      return { ok: true, path: file, width, height, scaled, bytes: buf.length };
    } catch (err) {
      throw new Error(`Не удалось создать скриншот: ${err.message}`);
    } finally {
      if (attachedHere) { try { dbg.detach(); } catch (_) { /* ignore */ } }
    }
  }
}

// ───────────────────────────── Weather ─────────────────────────────
class WeatherService {
  constructor(ctx) {
    this.ctx = ctx;
    this.cacheFile = path.join(ctx.dir, 'weather-cache.json');
    this.inflight = null;
  }

  get enabled() {
    return !!(this.ctx.settings.get('modules.weather', true) && this.ctx.settings.get('startPage.showWeather', true));
  }

  _cacheKey() {
    const s = this.ctx.settings;
    return `${s.get('startPage.weatherLat')},${s.get('startPage.weatherLon')},${s.get('startPage.weatherUnit', 'celsius')}`;
  }

  async get(force = false) {
    if (!this.enabled) return { ok: false, disabled: true };
    const key = this._cacheKey();
    const cache = readJson(this.cacheFile, null);
    if (!force && cache && cache.key === key && Date.now() - cache.fetchedAt < WEATHER_TTL_MS) {
      return { ok: true, cached: true, ...cache.data, fetchedAt: cache.fetchedAt };
    }
    if (this.inflight) return this.inflight;
    this.inflight = (async () => {
      const lat = Number(this.ctx.settings.get('startPage.weatherLat', 55.7558));
      const lon = Number(this.ctx.settings.get('startPage.weatherLon', 37.6173));
      const unit = this.ctx.settings.get('startPage.weatherUnit', 'celsius') === 'fahrenheit' ? 'fahrenheit' : 'celsius';
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m&wind_speed_unit=ms&temperature_unit=${unit}&timezone=auto`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      try {
        const res = await fetch(url, { signal: controller.signal, headers: { 'User-Agent': 'PELIX/1.0' } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const c = data.current || {};
        const payload = {
          temp: c.temperature_2m, feels: c.apparent_temperature, humidity: c.relative_humidity_2m,
          wind: c.wind_speed_10m, code: c.weather_code, unit, isDay: c.is_day === undefined ? null : !!c.is_day
        };
        if (payload.temp === undefined || payload.temp === null) throw new Error('пустой ответ');
        atomicWriteJson(this.cacheFile, { key, fetchedAt: Date.now(), data: payload });
        return { ok: true, cached: false, ...payload, fetchedAt: Date.now() };
      } catch (err) {
        if (cache && cache.key === key && cache.data) return { ok: true, cached: true, stale: true, ...cache.data, fetchedAt: cache.fetchedAt };
        return { ok: false, error: err.name === 'AbortError' ? 'Сервис погоды не ответил вовремя' : err.message };
      } finally { clearTimeout(timer); }
    })();
    try { return await this.inflight; } finally { this.inflight = null; }
  }

  async searchCity(query) {
    const q = String(query || '').trim();
    if (q.length < 2) return { ok: true, items: [] };
    const lang = this.ctx.language === 'en' ? 'en' : 'ru';
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=${lang}&format=json`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(url, { signal: controller.signal, headers: { 'User-Agent': 'PELIX/1.0' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const items = (data.results || []).map((r) => ({
        id: r.id, name: r.name, country: r.country || '', admin1: r.admin1 || '', latitude: r.latitude, longitude: r.longitude, timezone: r.timezone || ''
      }));
      return { ok: true, items };
    } catch (err) {
      return { ok: false, items: [], error: err.name === 'AbortError' ? 'Сервис геокодинга не ответил вовремя' : err.message };
    } finally { clearTimeout(timer); }
  }
}

// ───────────────────────────── Updater ─────────────────────────────
function parseVersion(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/.exec(String(v || '').trim());
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), pre: m[4] || '' };
}

function compareVersions(a, b) {
  const pa = parseVersion(a), pb = parseVersion(b);
  if (!pa || !pb) return 0;
  for (const k of ['major', 'minor', 'patch']) {
    if (pa[k] !== pb[k]) return pa[k] > pb[k] ? 1 : -1;
  }
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  return pa.pre > pb.pre ? 1 : -1;
}

class Updater {
  constructor(appCtx) {
    this.app = appCtx;
    this.latest = null; // { version, url, sha256, notes, size, publishedAt }
    this.downloaded = null; // { path, sha256, version }
  }

  get settings() { return this.app.ctx.settings; }
  get feedUrl() { return String(this.settings.get('updates.feedUrl', '') || '').trim(); }

  state() {
    return {
      currentVersion: VERSION, feedUrl: this.feedUrl, feedConfigured: /^https:\/\//i.test(this.feedUrl),
      autoCheck: !!this.settings.get('updates.autoCheck', false), lastCheck: this.settings.get('updates.lastCheck', 0),
      latest: this.latest, downloaded: this.downloaded, skippedVersion: this.settings.get('updates.skippedVersion', '')
    };
  }

  async check({ manual = false } = {}) {
    const url = this.feedUrl;
    if (!url) return { ok: false, notConfigured: true, error: 'Канал обновлений не настроен' };
    let parsed;
    try { parsed = new URL(url); } catch (_) { return { ok: false, error: 'Некорректный URL канала обновлений' }; }
    if (parsed.protocol !== 'https:') return { ok: false, error: 'Канал обновлений должен использовать HTTPS' };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(url, { signal: controller.signal, headers: { 'User-Agent': `PELIX/${VERSION}`, 'Cache-Control': 'no-cache' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (text.length > 512 * 1024) throw new Error('Манифест слишком большой');
      const data = JSON.parse(text);
      const version = String(data.version || '').trim();
      if (!parseVersion(version)) throw new Error('В манифесте некорректная версия');
      const fileUrl = String(data.url || '').trim();
      if (fileUrl && !/^https:\/\//i.test(fileUrl)) throw new Error('Ссылка на установщик должна использовать HTTPS');
      const sha256 = String(data.sha256 || '').trim().toLowerCase();
      this.latest = {
        version, url: fileUrl, sha256: /^[a-f0-9]{64}$/.test(sha256) ? sha256 : '', notes: String(data.notes || '').slice(0, 8000),
        size: Number(data.size) || 0, publishedAt: data.publishedAt || ''
      };
      this.settings.set('updates.lastCheck', Date.now(), { immediate: true });
      const cmp = compareVersions(version, VERSION);
      const updateAvailable = cmp > 0;
      const skipped = this.settings.get('updates.skippedVersion', '') === version;
      this.app.windows.broadcastState(true);
      return { ok: true, updateAvailable, skipped, currentVersion: VERSION, latest: this.latest };
    } catch (err) {
      return { ok: false, error: err.name === 'AbortError' ? 'Сервер обновлений не ответил вовремя' : `Не удалось проверить обновления: ${err.message}` };
    } finally { clearTimeout(timer); }
  }

  async download() {
    const info = this.latest;
    if (!info || !info.url) return { ok: false, error: 'Сначала проверьте обновления (в манифесте нет ссылки на файл)' };
    if (!/^https:\/\//i.test(info.url)) return { ok: false, error: 'Ссылка на установщик должна использовать HTTPS' };
    const dir = path.join(app.getPath('temp'), 'PELIX-updates');
    fs.mkdirSync(dir, { recursive: true });
    const safeName = path.basename(new URL(info.url).pathname) || `PELIX-Setup-${info.version}.exe`;
    const fileName = /\.(exe|msi|zip)$/i.test(safeName) ? safeName : `PELIX-Setup-${info.version}.exe`;
    const target = path.join(dir, `${info.version}-${fileName}`);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10 * 60 * 1000);
    try {
      const res = await fetch(info.url, { signal: controller.signal, headers: { 'User-Agent': `PELIX/${VERSION}` } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (info.size && Math.abs(buf.length - info.size) > 1024) throw new Error(`Размер файла не совпадает с манифестом (${buf.length} ≠ ${info.size})`);
      const hash = crypto.createHash('sha256').update(buf).digest('hex');
      if (!info.sha256) throw new Error('В манифесте не указан SHA-256 — файл отклонён');
      if (hash !== info.sha256) throw new Error('SHA-256 загруженного файла не совпадает с манифестом');
      fs.writeFileSync(target, buf);
      this.downloaded = { path: target, sha256: hash, version: info.version, size: buf.length };
      this.app.windows.broadcastState(true);
      return { ok: true, path: target, sha256: hash, size: buf.length };
    } catch (err) {
      return { ok: false, error: err.name === 'AbortError' ? 'Загрузка обновления прервана по таймауту' : `Не удалось скачать обновление: ${err.message}` };
    } finally { clearTimeout(timer); }
  }

  async runInstaller() {
    const d = this.downloaded;
    if (!d || !fs.existsSync(d.path)) return { ok: false, error: 'Обновление ещё не загружено' };
    const err = await shell.openPath(d.path);
    if (err) return { ok: false, error: err };
    return { ok: true };
  }

  skip(version) {
    this.settings.set('updates.skippedVersion', String(version || ''), { immediate: true });
    this.app.windows.broadcastState(true);
  }
}

module.exports = { Translator, ScreenshotService, WeatherService, Updater, parseVersion, compareVersions, WEATHER_TTL_MS };
