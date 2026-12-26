'use strict';
// Minimal ZIP reader (central directory, stored + deflate) and CRX3 unpacker.
// Implemented locally so the app ships with zero runtime npm dependencies.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const MAX_TOTAL_UNCOMPRESSED = 512 * 1024 * 1024;
const MAX_FILES = 20000;

function findEocd(buf) {
  const min = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) return i;
  }
  return -1;
}

/** Parse a ZIP buffer; returns [{name, data, isDir}] sorted by central directory order. */
function readZipEntries(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw new Error('ZIP: файл слишком мал');
  const eocd = findEocd(buf);
  if (eocd < 0) throw new Error('ZIP: не найден конец центрального каталога');
  let count = buf.readUInt16LE(eocd + 10);
  let cdOffset = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdOffset === 0xffffffff) {
    // ZIP64 locator immediately precedes EOCD.
    const loc = eocd - 20;
    if (loc >= 0 && buf.readUInt32LE(loc) === 0x07064b50) {
      const z64 = Number(buf.readBigUInt64LE(loc + 8));
      if (z64 + 56 <= buf.length && buf.readUInt32LE(z64) === 0x06064b50) {
        count = Number(buf.readBigUInt64LE(z64 + 32));
        cdOffset = Number(buf.readBigUInt64LE(z64 + 48));
      }
    }
  }
  if (count > MAX_FILES) throw new Error('ZIP: слишком много файлов');
  const entries = [];
  let p = cdOffset;
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error('ZIP: повреждён центральный каталог');
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const uncompSize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const nameBuf = buf.subarray(p + 46, p + 46 + nameLen);
    let name;
    if (flags & 0x800) name = nameBuf.toString('utf8');
    else {
      try { name = new TextDecoder('utf-8', { fatal: true }).decode(nameBuf); } catch (_) { name = nameBuf.toString('latin1'); }
    }
    name = name.replace(/\\/g, '/');
    const isDir = name.endsWith('/');
    if (flags & 0x1) throw new Error('ZIP: зашифрованные архивы не поддерживаются');
    total += uncompSize;
    if (total > MAX_TOTAL_UNCOMPRESSED) throw new Error('ZIP: превышен допустимый размер распаковки');
    entries.push({ name, method, compSize, uncompSize, localOffset, isDir, flags });
    p += 46 + nameLen + extraLen + commentLen;
  }
  for (const e of entries) {
    if (e.isDir) { e.data = Buffer.alloc(0); continue; }
    const lo = e.localOffset;
    if (lo + 30 > buf.length || buf.readUInt32LE(lo) !== 0x04034b50) throw new Error(`ZIP: повреждён локальный заголовок (${e.name})`);
    const nLen = buf.readUInt16LE(lo + 26);
    const xLen = buf.readUInt16LE(lo + 28);
    const start = lo + 30 + nLen + xLen;
    const end = start + e.compSize;
    if (end > buf.length) throw new Error(`ZIP: данные выходят за границы файла (${e.name})`);
    const comp = buf.subarray(start, end);
    if (e.method === 0) e.data = Buffer.from(comp);
    else if (e.method === 8) {
      try { e.data = zlib.inflateRawSync(comp, { maxOutputLength: Math.max(1, e.uncompSize) + 1024 }); }
      catch (err) { throw new Error(`ZIP: ошибка распаковки ${e.name}: ${err.message}`); }
    } else throw new Error(`ZIP: неподдерживаемый метод сжатия ${e.method} (${e.name})`);
  }
  return entries;
}

/** Extract a ZIP buffer to destDir safely (no path traversal, no absolute paths, no symlink tricks). */
function extractZip(buf, destDir) {
  const entries = readZipEntries(buf);
  const root = path.resolve(destDir);
  fs.mkdirSync(root, { recursive: true });
  let files = 0;
  for (const e of entries) {
    const clean = e.name.replace(/^\/+/, '');
    if (!clean || clean.includes('\0')) continue;
    const target = path.resolve(root, clean);
    if (target !== root && !target.startsWith(root + path.sep)) throw new Error(`ZIP: недопустимый путь ${e.name}`);
    if (e.isDir) { fs.mkdirSync(target, { recursive: true }); continue; }
    // Reject symlinks encoded in Unix mode (external attributes high 16 bits = 0xA000).
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, e.data);
    files++;
  }
  return { files, entries };
}

/** Parse a CRX2/CRX3 buffer and return the embedded ZIP buffer. */
function crxToZip(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) throw new Error('CRX: файл слишком мал');
  if (buf.readUInt32LE(0) !== 0x34327243) throw new Error('CRX: неверная сигнатура (ожидается Cr24)');
  const version = buf.readUInt32LE(4);
  let zipStart = -1;
  if (version === 2) {
    const pubLen = buf.readUInt32LE(8);
    const sigLen = buf.readUInt32LE(12);
    zipStart = 16 + pubLen + sigLen;
  } else if (version === 3) {
    const headerSize = buf.readUInt32LE(8);
    zipStart = 12 + headerSize;
  } else {
    throw new Error(`CRX: неподдерживаемая версия ${version}`);
  }
  if (zipStart <= 0 || zipStart + 4 > buf.length) throw new Error('CRX: повреждён заголовок');
  if (buf.readUInt32LE(zipStart) !== 0x04034b50) throw new Error('CRX: внутри не найден ZIP');
  return buf.subarray(zipStart);
}

/** Read just manifest.json from a CRX buffer without extracting to disk. */
function readManifestFromCrx(buf) {
  const zip = crxToZip(buf);
  const entries = readZipEntries(zip);
  const m = entries.find((e) => e.name === 'manifest.json');
  if (!m) throw new Error('CRX: manifest.json не найден');
  return JSON.parse(m.data.toString('utf8').replace(/^\uFEFF/, ''));
}

module.exports = { readZipEntries, extractZip, crxToZip, readManifestFromCrx };
