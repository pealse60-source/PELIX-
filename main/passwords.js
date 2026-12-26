'use strict';
// Password vault: scrypt (N=32768, r=8, p=1) + AES-256-GCM. Only ciphertext, salt, IV and auth tag touch the disk.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const { atomicWriteJson, readJson } = require('./store');

const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
const KEY_LEN = 32;

function deriveKey(password, salt, params = SCRYPT) {
  return crypto.scryptSync(String(password), salt, KEY_LEN, { N: params.N, r: params.r, p: params.p, maxmem: params.maxmem || SCRYPT.maxmem });
}

function encryptVault(vault, key) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(vault), 'utf8');
  const data = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return { iv: iv.toString('base64'), tag: tag.toString('base64'), data: data.toString('base64') };
}

function decryptVault(blob, key) {
  const iv = Buffer.from(blob.iv, 'base64');
  const tag = Buffer.from(blob.tag, 'base64');
  const data = Buffer.from(blob.data, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(data), decipher.final()]);
  return JSON.parse(plain.toString('utf8'));
}

class PasswordVault extends EventEmitter {
  constructor(file, options = {}) {
    super();
    this.file = file;
    this.autoLockMinutes = options.autoLockMinutes === undefined ? 10 : Math.max(0, Number(options.autoLockMinutes) || 0);
    this.record = readJson(file, null);
    if (this.record && !this.record.version) this.record = null;
    this._key = null;
    this._vault = null;
    this._lockTimer = null;
  }

  get initialized() { return !!(this.record && this.record.version === 1); }
  get locked() { return !this._vault || !this._key; }
  status() {
    return { initialized: this.initialized, locked: this.locked, autoLockMinutes: this.autoLockMinutes, count: this.locked ? (this.record && this.record.count) || 0 : this._vault.entries.length };
  }

  _setKey(key, vault) {
    this._key = key; this._vault = vault;
    this._resetTimer();
    this.emit('status');
  }

  _resetTimer() {
    if (this._lockTimer) { clearTimeout(this._lockTimer); this._lockTimer = null; }
    if (this.autoLockMinutes > 0 && !this.locked) {
      this._lockTimer = setTimeout(() => this.lock(), this.autoLockMinutes * 60 * 1000);
      if (this._lockTimer.unref) this._lockTimer.unref();
    }
  }

  touch() { if (!this.locked) this._resetTimer(); }

  lock() {
    this._key = null; this._vault = null;
    if (this._lockTimer) { clearTimeout(this._lockTimer); this._lockTimer = null; }
    this.emit('status');
  }

  setup(masterPassword) {
    if (this.initialized) throw new Error('Хранилище уже создано');
    if (typeof masterPassword !== 'string' || masterPassword.length < 8) throw new Error('Мастер-пароль должен содержать минимум 8 символов');
    const salt = crypto.randomBytes(16);
    const key = deriveKey(masterPassword, salt);
    const vault = { version: 1, entries: [] };
    const blob = encryptVault(vault, key);
    this.record = { version: 1, kdf: 'scrypt', salt: salt.toString('base64'), params: { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p }, ...blob, count: 0 };
    atomicWriteJson(this.file, this.record);
    this._setKey(key, vault);
    return this.status();
  }

  unlock(masterPassword) {
    if (!this.initialized) throw new Error('Хранилище ещё не создано');
    const salt = Buffer.from(this.record.salt, 'base64');
    const key = deriveKey(masterPassword, salt, this.record.params);
    try {
      const vault = decryptVault(this.record, key);
      if (!vault || !Array.isArray(vault.entries)) throw new Error('bad vault');
      this._setKey(key, vault);
      return true;
    } catch (_) {
      throw new Error('Неверный мастер-пароль');
    }
  }

  _persist() {
    if (this.locked) throw new Error('Хранилище заблокировано');
    const blob = encryptVault(this._vault, this._key);
    this.record = { version: 1, kdf: 'scrypt', salt: this.record.salt, params: this.record.params, ...blob, count: this._vault.entries.length };
    atomicWriteJson(this.file, this.record);
    this.emit('changed');
  }

  _requireUnlocked() { if (this.locked) throw new Error('Хранилище заблокировано'); this.touch(); }

  list() {
    this._requireUnlocked();
    return this._vault.entries.map((e) => ({ id: e.id, origin: e.origin, name: e.name || '', username: e.username, password: e.password, createdAt: e.createdAt, updatedAt: e.updatedAt }));
  }

  summary() {
    // Metadata for locked UI: count only (no usernames/sites leaked while locked).
    if (this.locked) return { locked: true, count: (this.record && this.record.count) || 0, initialized: this.initialized };
    this.touch();
    return { locked: false, count: this._vault.entries.length, initialized: true };
  }

  findForOrigin(origin) {
    if (this.locked) return [];
    this.touch();
    return this._vault.entries.filter((e) => e.origin === origin).map((e) => ({ ...e }));
  }

  findByOriginAndUsername(origin, username) {
    if (this.locked) return null;
    const e = this._vault.entries.find((x) => x.origin === origin && x.username === username);
    return e ? { ...e } : null;
  }

  add({ origin, username, password, name }) {
    this._requireUnlocked();
    if (!origin || !username || !password) throw new Error('Заполните сайт, логин и пароль');
    let entry = this._vault.entries.find((e) => e.origin === origin && e.username === username);
    const now = Date.now();
    if (entry) {
      entry.password = password; entry.updatedAt = now; if (name) entry.name = name;
    } else {
      entry = { id: `pw-${crypto.randomBytes(6).toString('hex')}`, origin, username, password, name: name || '', createdAt: now, updatedAt: now };
      this._vault.entries.push(entry);
    }
    this._persist();
    return { ...entry };
  }

  update(id, patch) {
    this._requireUnlocked();
    const e = this._vault.entries.find((x) => x.id === id);
    if (!e) throw new Error('Запись не найдена');
    if (patch.origin !== undefined) e.origin = String(patch.origin);
    if (patch.username !== undefined) e.username = String(patch.username);
    if (patch.password !== undefined && patch.password !== '') e.password = String(patch.password);
    if (patch.name !== undefined) e.name = String(patch.name).slice(0, 120);
    e.updatedAt = Date.now();
    this._persist();
    return { ...e };
  }

  remove(id) {
    this._requireUnlocked();
    const idx = this._vault.entries.findIndex((x) => x.id === id);
    if (idx < 0) return false;
    this._vault.entries.splice(idx, 1);
    this._persist();
    return true;
  }

  reset() {
    this.lock();
    try { if (fs.existsSync(this.file)) fs.unlinkSync(this.file); } catch (_) { /* ignore */ }
    this.record = null;
    this.emit('status');
  }

  setAutoLockMinutes(min) {
    const n = Math.max(0, Math.min(240, Number(min) || 0));
    this.autoLockMinutes = n;
    this._resetTimer();
  }
}

module.exports = { PasswordVault, deriveKey, encryptVault, decryptVault, SCRYPT };
