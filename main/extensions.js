'use strict';
// Extension manager. Electron supports only unpacked extensions and a subset of chrome.* APIs.
// Every install gets an honest compatibility report; nothing is promised that the engine cannot do.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const { JsonStore, atomicWriteJson } = require('./store');
const { extractZip, crxToZip, readManifestFromCrx } = require('./zip');
const { log } = require('./logger');

const SUPPORTED_PERMISSIONS = new Set(['storage', 'unlimitedStorage', 'tabs', 'webRequest', 'webRequestBlocking', 'scripting', 'management', 'system.storage']);
const SUPPORTED_APIS_NOTE = ['devtools', 'extension', 'management', 'runtime', 'scripting', 'storage', 'system.storage', 'tabs', 'webRequest'];
const CWS_ID_RE = /^[a-p]{32}$/;
const CWS_VERSION = '146.0.0.0';
const MAX_EXTENSION_BYTES = 150 * 1024 * 1024;

function analyzeManifest(manifest) {
  const warnings = [];
  const unsupported = [];
  const permissions = [];
  const addPerm = (p) => { if (typeof p === 'string' && !permissions.includes(p)) permissions.push(p); };
  for (const p of Array.isArray(manifest.permissions) ? manifest.permissions : []) {
    addPerm(p);
    if (!SUPPORTED_PERMISSIONS.has(p)) unsupported.push(p);
  }
  if (Array.isArray(manifest.optional_permissions)) for (const p of manifest.optional_permissions) addPerm(p);
  // API access implied by host permissions is supported.
  if (manifest.action || manifest.browser_action || manifest.page_action) {
    warnings.push('Панель расширения (action/browser_action) не поддерживается: кнопка и попап не появятся. Доступ к настройкам — через «Открыть страницу настроек».');
  }
  if (manifest.side_panel) warnings.push('Side Panel не поддерживается Electron.');
  if (manifest.declarative_net_request) warnings.push('declarativeNetRequest (блокировка MV3) не поддерживается Electron.');
  if (manifest.native_messaging_hosts) warnings.push('Native messaging не поддерживается.');
  if (manifest.manifest_version === 3) warnings.push('Manifest V3 поддерживается частично: service worker, scripting и storage могут работать, action/alarms/cookies/declarativeNetRequest — нет.');
  if (Array.isArray(manifest.permissions) && manifest.permissions.includes('proxy')) warnings.push('chrome.proxy не поддерживается Electron: VPN/прокси-расширения, использующие его, не смогут устанавливать соединение.');
  for (const p of unsupported) warnings.push(`Неподдерживаемое разрешение/API: ${p}`);
  if (manifest.options_ui || manifest.options_page) warnings.push('Страница настроек расширения может не открываться штатно; PELIX попробует открыть её напрямую.');
  const hasUnsupported = unsupported.length > 0 || !!(manifest.action || manifest.browser_action || manifest.page_action || manifest.declarative_net_request || manifest.side_panel);
  return {
    permissions,
    hostPermissions: Array.isArray(manifest.host_permissions) ? manifest.host_permissions : [],
    warnings: [...new Set(warnings)],
    unsupported: [...new Set(unsupported)],
    compatible: !hasUnsupported && manifest.manifest_version !== 3,
    partial: manifest.manifest_version === 3 && unsupported.length === 0,
    supportedApis: SUPPORTED_APIS_NOTE
  };
}

function validateManifest(manifest) {
  if (!manifest || typeof manifest !== 'object') throw new Error('manifest.json не является объектом');
  if (!manifest.name) throw new Error('В manifest.json отсутствует name');
  if (!manifest.version) throw new Error('В manifest.json отсутствует version');
  const mv = Number(manifest.manifest_version);
  if (mv !== 2 && mv !== 3) throw new Error(`Неподдерживаемая manifest_version: ${manifest.manifest_version}`);
  return manifest;
}

function readManifestDir(dir) {
  const file = path.join(dir, 'manifest.json');
  if (!fs.existsSync(file)) throw new Error('В папке нет manifest.json');
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch (err) { throw new Error(`manifest.json повреждён: ${err.message}`); }
  return validateManifest(manifest);
}

async function fetchCwsCrx(cwsId) {
  if (!CWS_ID_RE.test(cwsId)) throw new Error('ID расширения Chrome Web Store должен состоять из 32 символов a–p');
  const url = `https://clients2.google.com/service/update2/crx?response=redirect&prodversion=${CWS_VERSION}&acceptformat=crx2,crx3&x=${encodeURIComponent(`id=${cwsId}&uc`)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  try {
    const res = await fetch(url, {
      signal: controller.signal, redirect: 'follow',
      headers: {
        'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CWS_VERSION} Safari/537.36 PELIX/1.0`,
        'Accept': 'application/x-chrome-extension,*/*'
      }
    });
    if (!res.ok) throw new Error(`Chrome Web Store вернул HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_EXTENSION_BYTES) throw new Error('CRX превышает допустимый размер');
    if (buf.length < 64 || buf.readUInt32LE(0) !== 0x34327243) throw new Error('Chrome Web Store не вернул CRX (расширение не найдено или сервис недоступен)');
    return buf;
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('Chrome Web Store не ответил вовремя');
    throw err;
  } finally { clearTimeout(timer); }
}

function copyDirRecursive(src, dest, budget = { bytes: 0 }) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isSymbolicLink()) continue; // never follow symlinks from untrusted extension folders
    if (entry.isDirectory()) copyDirRecursive(s, d, budget);
    else if (entry.isFile()) {
      const st = fs.statSync(s);
      budget.bytes += st.size;
      if (budget.bytes > MAX_EXTENSION_BYTES) throw new Error('Размер расширения превышает 150 МБ');
      fs.copyFileSync(s, d);
    }
  }
}

class ExtensionManager extends EventEmitter {
  constructor(ctx) {
    super();
    this.ctx = ctx;
    this.dir = path.join(ctx.dir, 'extensions');
    fs.mkdirSync(this.dir, { recursive: true });
    this.store = new JsonStore(path.join(ctx.dir, 'extensions.json'), { installed: [] }, { autosaveMs: 0 });
    this.store.on('error', () => {});
    this.runtime = new Map(); // record id → Electron.Extension
    this.loadErrors = new Map();
    this.busy = false;
  }

  get installed() { return this.store.data.installed; }
  _save() { this.store.save(); this.emit('changed'); }

  list() {
    const records = this.installed.map((r) => {
      const rt = this.runtime.get(r.id) || null;
      return {
        id: r.id, cwsId: r.cwsId || '', name: rt ? rt.name : r.name, version: rt ? rt.version : r.version,
        description: r.description || '', runtimeId: rt ? rt.id : '', enabled: !!r.enabled, loaded: !!rt,
        loadError: this.loadErrors.get(r.id) || '', privateAllowed: !!r.privateAllowed, source: r.source,
        permissions: r.permissions || [], hostPermissions: r.hostPermissions || [], warnings: r.warnings || [],
        compatible: !!r.compatible, partial: !!r.partial, optionsPage: r.optionsPage || '', homepageUrl: r.homepageUrl || '',
        installedAt: r.installedAt || 0, updatedAt: r.updatedAt || r.installedAt || 0, path: r.path
      };
    });
    return { items: records, supportedApis: SUPPORTED_APIS_NOTE, runtimeLoaded: this.runtime.size };
  }

  async loadRecord(record, ses = this.ctx.session) {
    try {
      const ext = await ses.extensions.loadExtension(record.path, { allowFileAccess: false });
      this.runtime.set(record.id, ext);
      this.loadErrors.delete(record.id);
      record.name = ext.name || record.name; record.version = ext.version || record.version;
      log().info('Extension loaded', record.name, record.version, ext.id);
      return { ok: true, extension: ext };
    } catch (err) {
      const msg = String(err && err.message ? err.message : err).replace(/^Error invoking remote method.*?: /, '');
      this.loadErrors.set(record.id, msg);
      log().warn('Extension load failed', record.name, msg);
      return { ok: false, error: msg };
    }
  }

  async loadEnabled() {
    for (const record of this.installed) {
      if (record.enabled) await this.loadRecord(record);
    }
    this.emit('changed');
  }

  _makeRecord({ id, cwsId, manifest, dir, source }) {
    const analysis = analyzeManifest(manifest);
    const optionsPage = (manifest.options_ui && manifest.options_ui.page) || manifest.options_page || '';
    return {
      id: id || '', cwsId: cwsId || '', name: manifest.name, version: manifest.version,
      description: manifest.description || '', path: dir, source, enabled: true, privateAllowed: false,
      permissions: analysis.permissions, hostPermissions: analysis.hostPermissions, warnings: analysis.warnings,
      compatible: analysis.compatible, partial: analysis.partial, optionsPage,
      homepageUrl: manifest.homepage_url || '', installedAt: Date.now(), updatedAt: Date.now()
    };
  }

  _uniqueExtDir(prefix) {
    return path.join(this.dir, `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`);
  }

  async _finishInstall(record) {
    const res = await this.loadRecord(record);
    if (!res.ok) record.enabled = false;
    this.store.data.installed.push(record);
    this._save();
    return { ok: true, record: { ...record, loaded: res.ok, loadError: res.error || '' } };
  }

  async installFromFolder(folderPath) {
    const src = path.resolve(folderPath);
    if (!fs.existsSync(src) || !fs.statSync(src).isDirectory()) throw new Error('Папка расширения не найдена');
    const manifest = readManifestDir(src);
    const target = this._uniqueExtDir(`ext-${String(manifest.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24) || 'ext'}`);
    copyDirRecursive(src, target);
    try {
      const record = this._makeRecord({ manifest, dir: target, source: 'folder' });
      return await this._finishInstall(record);
    } catch (err) { fs.rmSync(target, { recursive: true, force: true }); throw err; }
  }

  async _installFromBuffer(buf, { cwsId = '', source = 'crx', targetPrefix = 'ext' } = {}) {
    let manifest;
    try { manifest = validateManifest(readManifestFromCrx(buf)); }
    catch (err) { throw new Error(`Не удалось прочитать расширение: ${err.message}`); }
    const target = this._uniqueExtDir(cwsId ? `cws-${cwsId}` : targetPrefix);
    try {
      const zip = crxToZip(buf);
      extractZip(zip, target);
      const extractedManifest = readManifestDir(target);
      const record = this._makeRecord({ manifest: extractedManifest, cwsId, dir: target, source });
      return await this._finishInstall(record);
    } catch (err) { fs.rmSync(target, { recursive: true, force: true }); throw err; }
  }

  async installFromCrxFile(filePath) {
    const ext = path.extname(filePath).toLowerCase();
    if (!['.crx', '.zip'].includes(ext)) throw new Error('Поддерживаются файлы .crx и .zip');
    const st = fs.statSync(filePath);
    if (st.size > MAX_EXTENSION_BYTES) throw new Error('Файл расширения слишком большой');
    const buf = fs.readFileSync(filePath);
    if (buf.readUInt32LE(0) === 0x34327243) return this._installFromBuffer(buf, { source: 'crx', targetPrefix: 'crx' });
    // Unpacked ZIP (manifest.json at archive root).
    const target = this._uniqueExtDir('zip');
    try {
      extractZip(buf, target);
      const manifest = readManifestDir(target);
      const record = this._makeRecord({ manifest, dir: target, source: 'zip' });
      return await this._finishInstall(record);
    } catch (err) { fs.rmSync(target, { recursive: true, force: true }); throw new Error(`Не удалось установить архив: ${err.message}`); }
  }

  async installFromCws(cwsId) {
    const id = String(cwsId || '').trim().toLowerCase();
    if (!CWS_ID_RE.test(id)) throw new Error('ID расширения Chrome Web Store должен состоять из 32 символов a–p');
    if (this.installed.some((r) => r.cwsId === id)) throw new Error('Расширение с таким ID уже установлено');
    const buf = await fetchCwsCrx(id);
    return this._installFromBuffer(buf, { cwsId: id, source: 'cws', targetPrefix: `cws-${id}` });
  }

  async enable(id) {
    const record = this.installed.find((r) => r.id === id);
    if (!record) throw new Error('Расширение не найдено');
    record.enabled = true;
    const res = await this.loadRecord(record);
    this._save();
    return { ok: true, loaded: res.ok, error: res.error || '' };
  }

  async disable(id) {
    const record = this.installed.find((r) => r.id === id);
    if (!record) throw new Error('Расширение не найдено');
    record.enabled = false;
    const rt = this.runtime.get(id);
    if (rt) { try { this.ctx.session.extensions.removeExtension(rt.id); } catch (_) {} this.runtime.delete(id); }
    this.loadErrors.delete(id);
    this._save();
    return { ok: true };
  }

  async remove(id) {
    const idx = this.installed.findIndex((r) => r.id === id);
    if (idx < 0) throw new Error('Расширение не найдено');
    const record = this.installed[idx];
    const rt = this.runtime.get(id);
    if (rt) { try { this.ctx.session.extensions.removeExtension(rt.id); } catch (_) {} }
    this.runtime.delete(id); this.loadErrors.delete(id);
    this.installed.splice(idx, 1);
    try { fs.rmSync(record.path, { recursive: true, force: true, maxRetries: 2 }); } catch (_) { /* leftover folder is harmless */ }
    this._save();
    return { ok: true };
  }

  setPrivateAllowed(id, allowed) {
    const record = this.installed.find((r) => r.id === id);
    if (!record) throw new Error('Расширение не найдено');
    record.privateAllowed = !!allowed;
    const list = this.ctx.settings.get('extensions.privateAllowed', []).filter((x) => x !== id);
    if (allowed) list.push(id);
    this.ctx.settings.set('extensions.privateAllowed', list, { immediate: true });
    this._save();
    return { ok: true, privateAllowed: !!allowed };
  }

  async update(id) {
    const record = this.installed.find((r) => r.id === id);
    if (!record) throw new Error('Расширение не найдено');
    if (record.source === 'cws' && record.cwsId) {
      const buf = await fetchCwsCrx(record.cwsId);
      const manifest = validateManifest(readManifestFromCrx(buf));
      if (String(manifest.version) === String(record.version)) return { ok: true, updated: false, version: record.version };
      const rt = this.runtime.get(id);
      if (rt) { try { this.ctx.session.extensions.removeExtension(rt.id); } catch (_) {} this.runtime.delete(id); }
      // Extract into a new directory then swap the manifest contents.
      const fresh = await this._installFromBuffer(buf, { cwsId: record.cwsId, source: 'cws', targetPrefix: `cws-${record.cwsId}` });
      if (!fresh.ok) throw new Error('Не удалось загрузить обновление');
      // _installFromBuffer pushed a new record; merge into original and remove duplicate.
      const newRec = this.installed.pop();
      record.path = newRec.path; record.version = newRec.version; record.name = newRec.name; record.description = newRec.description;
      record.permissions = newRec.permissions; record.hostPermissions = newRec.hostPermissions; record.warnings = newRec.warnings;
      record.compatible = newRec.compatible; record.partial = newRec.partial; record.optionsPage = newRec.optionsPage;
      record.updatedAt = Date.now(); record.enabled = true;
      const rt2 = this.runtime.get(newRec.id); if (rt2) { this.runtime.delete(newRec.id); this.runtime.set(record.id, rt2); }
      this._save();
      return { ok: true, updated: true, version: record.version, record };
    }
    // Folder/CRX installs: reload from disk (picks up edits made in the stored copy).
    const rt = this.runtime.get(id);
    if (rt) { try { this.ctx.session.extensions.removeExtension(rt.id); } catch (_) {} this.runtime.delete(id); }
    const manifest = readManifestDir(record.path);
    const analysis = analyzeManifest(manifest);
    record.version = manifest.version; record.name = manifest.name; record.warnings = analysis.warnings;
    record.compatible = analysis.compatible; record.partial = analysis.partial; record.updatedAt = Date.now();
    const res = await this.loadRecord(record);
    this._save();
    return { ok: res.ok, updated: true, version: record.version, error: res.error || '' };
  }

  openOptionsUrl(id) {
    const record = this.installed.find((r) => r.id === id);
    if (!record) return null;
    const rt = this.runtime.get(id);
    if (!rt) return null;
    if (record.optionsPage) return `chrome-extension://${rt.id}/${String(record.optionsPage).replace(/^\/+/, '')}`;
    return null;
  }

  getPrivateAllowedRecords() {
    return this.installed.filter((r) => r.enabled && r.privateAllowed && this.runtime.has(r.id));
  }

  async loadIntoSession(record, ses) {
    try {
      return await ses.extensions.loadExtension(record.path, { allowFileAccess: false });
    } catch (err) { log().warn('Private extension load failed', record.name, err.message); return null; }
  }
}

module.exports = { ExtensionManager, analyzeManifest, validateManifest, fetchCwsCrx, SUPPORTED_PERMISSIONS, CWS_ID_RE };
