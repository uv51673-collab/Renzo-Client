'use strict';
// Instance backup and restore. Backups are ordinary .zip files (open them with any zip tool).
// Written as a stream, so a big world never has to fit in memory. Restores are checked first (names, sizes, CRC)
// and swapped in only after everything extracted correctly; the old files are kept, never overwritten.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const zlib = require('zlib');
const { once } = require('events');
const streams = require('./streams');
const { Readable } = require('stream');

const CATS = {
  worlds: ['saves'],
  mods: ['mods', 'frost-installed.json'],
  resourcepacks: ['resourcepacks'],
  shaders: ['shaderpacks'],
  settings: ['config', 'options.txt'],
};
const ALLOWED_TOP = new Set(Object.values(CATS).flat());
const META = 'frost-backup.json';
const MAX_TOTAL = 20 * 1024 * 1024 * 1024;
const MAX_ENTRY = 0xFFFFFFF0;

class BackupError extends Error {}
class Cancelled extends Error {}

/* ---------- CRC-32 ---------- */
const TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf, prev = 0) {
  let c = (prev ^ 0xFFFFFFFF) >>> 0;
  for (let i = 0; i < buf.length; i++) c = TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

const dosParts = (d) => ({
  time: ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xFFFF,
  date: ((Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xFFFF,
});

/* ---------- names ---------- */
function checkName(name) {
  if (typeof name !== 'string' || !name || name.length > 240 || /[\\:\u0000-\u001f]/.test(name) || name.startsWith('/')) throw new BackupError('The backup contains an unsafe file name, so it was refused.');
  for (const seg of name.split('/')) if (seg === '' || seg === '.' || seg === '..') throw new BackupError('The backup contains an unsafe file name, so it was refused.');
  return name;
}

/* ---------- writing ---------- */
async function walk(dir, rel, out, limit) {
  let entries;
  try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (e.name.startsWith('.frost-') || e.name === 'session.lock') continue;
    const abs = path.join(dir, e.name);
    const name = rel ? `${rel}/${e.name}` : e.name;
    if (e.isSymbolicLink()) continue;                     // never follow links out of the instance
    if (e.isDirectory()) await walk(abs, name, out, limit);
    else if (e.isFile()) { out.push({ name, file: abs }); if (out.length > limit) throw new BackupError('Too many files for one backup. Back up fewer categories.'); }
  }
}

async function listFiles(instDir, categories, limit) {
  const out = [];
  for (const c of categories) {
    if (!CATS[c]) throw new BackupError('Unknown backup category.');
    for (const top of CATS[c]) {
      const abs = path.join(instDir, top);
      let st; try { st = await fsp.lstat(abs); } catch { continue; }
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) await walk(abs, top, out, limit);
      else if (st.isFile()) out.push({ name: top, file: abs });
    }
  }
  return out;
}

async function createBackup({ instDir, categories, outFile, meta = {}, signal = new AbortController().signal, onProgress = () => {}, maxEntries = 65000 }) {
  if (!Array.isArray(categories) || !categories.length) throw new BackupError('Choose what to back up.');
  const files = await listFiles(instDir, categories, maxEntries);
  if (!files.length) throw new BackupError('There is nothing to back up in the chosen categories.');
  let bytesTotal = 0;
  for (const f of files) { try { f.size = (await fsp.stat(f.file)).size; } catch { f.size = 0; } bytesTotal += f.size; }
  const metaBuf = Buffer.from(JSON.stringify({ format: 1, app: 'FrostClient', ...meta, categories, fileCount: files.length, createdAt: new Date().toISOString() }, null, 2));
  await fsp.mkdir(path.dirname(outFile), { recursive: true });
  const tmp = `${outFile}.part`;
  const out = streams.guard(fs.createWriteStream(tmp));
  let pos = 0;
  const state = { phase: 'Backing up', filesDone: 0, filesTotal: files.length, bytesDone: 0, bytesTotal: bytesTotal + metaBuf.length };
  let last = 0;
  const send = (force) => { const t = Date.now(); if (force || t - last > 150) { last = t; onProgress({ ...state }); } };
  const write = async (buf) => {
    await streams.write(out, buf);
    pos += buf.length;
    if (pos > MAX_ENTRY) throw new BackupError('This backup would be over 4 GB. Back up fewer categories (for example worlds on their own).');
  };
  const central = [];
  const addEntry = async (name, source, mtime) => {
    if (signal.aborted) throw new Cancelled('Cancelled');
    const nameBuf = Buffer.from(name, 'utf8');
    const { time, date } = dosParts(mtime || new Date());
    const offset = pos;
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0808, 6); h.writeUInt16LE(8, 8);
    h.writeUInt16LE(time, 10); h.writeUInt16LE(date, 12); h.writeUInt16LE(nameBuf.length, 26);
    await write(h); await write(nameBuf);
    const deflate = zlib.createDeflateRaw({ level: 6 });
    let crc = 0; let size = 0; let comp = 0;
    source.on('data', (c) => { crc = crc32(c, crc); size += c.length; state.bytesDone += c.length; send(false); if (signal.aborted) source.destroy(new Cancelled('Cancelled')); });
    source.on('error', (e) => deflate.destroy(e));
    source.pipe(deflate);
    for await (const chunk of deflate) { await write(chunk); comp += chunk.length; }
    if (signal.aborted) throw new Cancelled('Cancelled');
    const dd = Buffer.alloc(16);
    dd.writeUInt32LE(0x08074b50, 0); dd.writeUInt32LE(crc, 4); dd.writeUInt32LE(comp, 8); dd.writeUInt32LE(size >>> 0, 12);
    await write(dd);
    central.push({ nameBuf, crc, comp, size, offset, time, date });
  };
  try {
    send(true);
    await addEntry(META, Readable.from([metaBuf]), new Date());
    for (const f of files) {
      await addEntry(f.name, fs.createReadStream(f.file), (await fsp.stat(f.file).catch(() => null))?.mtime);
      state.filesDone++; send(false);
    }
    const cdStart = pos;
    for (const e of central) {
      const c = Buffer.alloc(46);
      c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0808, 8); c.writeUInt16LE(8, 10);
      c.writeUInt16LE(e.time, 12); c.writeUInt16LE(e.date, 14); c.writeUInt32LE(e.crc, 16); c.writeUInt32LE(e.comp, 20); c.writeUInt32LE(e.size >>> 0, 24);
      c.writeUInt16LE(e.nameBuf.length, 28); c.writeUInt32LE(e.offset, 42);
      await write(c); await write(e.nameBuf);
    }
    const cdSize = pos - cdStart;
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length, 8); end.writeUInt16LE(central.length, 10); end.writeUInt32LE(cdSize, 12); end.writeUInt32LE(cdStart, 16);
    await write(end);
    await streams.end(out);
    await fsp.rename(tmp, outFile);
  } catch (err) {
    out.destroy();
    // wait until the stream has really closed: a file whose open was still pending would otherwise appear after the delete below
    await new Promise((res) => { if (out.closed) res(); else { out.once('close', res); setTimeout(res, 3000).unref(); } });
    await fsp.rm(tmp, { force: true });
    if (signal.aborted || err instanceof Cancelled) throw new Cancelled('Cancelled');
    throw err;
  }
  state.phase = 'Done'; send(true);
  return { file: outFile, size: pos, fileCount: files.length };
}

/* ---------- reading ---------- */
async function readIndex(file) {
  const fh = await fsp.open(file, 'r');
  try {
    const { size } = await fh.stat();
    const tail = Math.min(size, 65557);
    const buf = Buffer.alloc(tail);
    await fh.read(buf, 0, tail, size - tail);
    let i = tail - 22;
    while (i >= 0 && buf.readUInt32LE(i) !== 0x06054b50) i--;
    if (i < 0) throw new BackupError('This file is not a valid backup (.zip).');
    const count = buf.readUInt16LE(i + 10); const cdSize = buf.readUInt32LE(i + 12); const cdOff = buf.readUInt32LE(i + 16);
    if (cdSize === 0xFFFFFFFF || cdOff === 0xFFFFFFFF || count === 0xFFFF) throw new BackupError('Backups over 4 GB are not supported.');
    if (cdOff + cdSize > size || cdSize > 64 * 1024 * 1024) throw new BackupError('This backup is damaged.');
    const cd = Buffer.alloc(cdSize);
    await fh.read(cd, 0, cdSize, cdOff);
    const entries = [];
    let p = 0;
    for (let n = 0; n < count; n++) {
      if (p + 46 > cd.length || cd.readUInt32LE(p) !== 0x02014b50) throw new BackupError('This backup is damaged.');
      const nl = cd.readUInt16LE(p + 28); const el = cd.readUInt16LE(p + 30); const cl = cd.readUInt16LE(p + 32);
      entries.push({ method: cd.readUInt16LE(p + 10), crc: cd.readUInt32LE(p + 16), comp: cd.readUInt32LE(p + 20), size: cd.readUInt32LE(p + 24), offset: cd.readUInt32LE(p + 42), name: cd.toString('utf8', p + 46, p + 46 + nl) });
      p += 46 + nl + el + cl;
    }
    return { entries, fileSize: size };
  } finally { await fh.close(); }
}

async function extractEntry(file, entry, dest, signal, onBytes = () => {}) {
  const fh = await fsp.open(file, 'r');
  let start;
  try {
    const h = Buffer.alloc(30);
    await fh.read(h, 0, 30, entry.offset);
    if (h.readUInt32LE(0) !== 0x04034b50) throw new BackupError('This backup is damaged.');
    start = entry.offset + 30 + h.readUInt16LE(26) + h.readUInt16LE(28);
  } finally { await fh.close(); }
  if (entry.method !== 0 && entry.method !== 8) throw new BackupError('This backup uses an unsupported format.');
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const raw = fs.createReadStream(file, { start, end: start + Math.max(entry.comp, 1) - 1 });
  const inflate = entry.method === 8 ? zlib.createInflateRaw() : null;
  const out = streams.guard(fs.createWriteStream(dest));
  let crc = 0; let bytes = 0;
  try {
    const src = inflate ? raw.pipe(inflate) : raw;
    raw.on('error', (e) => src.destroy(e));
    for await (const chunk of src) {
      if (signal.aborted) throw new Cancelled('Cancelled');
      bytes += chunk.length;
      if (bytes > entry.size) throw new BackupError('A file in the backup is larger than it claims, so it was refused.');
      crc = crc32(chunk, crc); onBytes(chunk.length);
      await streams.write(out, chunk);
    }
    await streams.end(out);
    if (bytes !== entry.size || crc !== entry.crc) throw new BackupError('A file in the backup is damaged (checksum mismatch). Nothing was changed.');
  } catch (err) { out.destroy(); raw.destroy(); throw err; }
}

async function readMeta(file) {
  try {
    const { entries } = await readIndex(file);
    const m = entries.find((e) => e.name === META);
    if (!m || m.size > 65536) return null;
    const tmp = path.join(path.dirname(file), `.frost-meta-${process.pid}-${Date.now()}`);
    try { await extractEntry(file, m, tmp, new AbortController().signal); return JSON.parse(await fsp.readFile(tmp, 'utf8')); } finally { await fsp.rm(tmp, { force: true }); }
  } catch { return null; }
}

async function inspect(file) {
  const { entries } = await readIndex(file);
  const present = new Set(); let ignored = 0; let total = 0;
  for (const e of entries) {
    if (e.name === META) continue;
    checkName(e.name);
    const top = e.name.split('/')[0];
    if (!ALLOWED_TOP.has(top)) { ignored++; continue; }
    total += e.size;
    for (const [cat, tops] of Object.entries(CATS)) if (tops.includes(top)) present.add(cat);
  }
  if (total > MAX_TOTAL) throw new BackupError('This backup is unreasonably large, so it was refused.');
  return { categories: [...present], ignored, total, entries };
}

// Extract to a side folder, verify every file, then swap folders in. The folders being replaced are kept, not deleted.
async function restoreBackup({ file, instDir, categories, signal = new AbortController().signal, onProgress = () => {} }) {
  const info = await inspect(file);
  const want = categories.filter((c) => CATS[c] && info.categories.includes(c));
  if (!want.length) throw new BackupError('The chosen categories are not in this backup.');
  const tops = new Set(want.flatMap((c) => CATS[c]));
  const todo = info.entries.filter((e) => e.name !== META && tops.has(e.name.split('/')[0]));
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const tmpDir = path.join(instDir, `.frost-restore-tmp-${stamp}`);
  const oldDir = path.join(instDir, `.frost-before-restore-${stamp}`);
  const state = { phase: 'Restoring', filesDone: 0, filesTotal: todo.length, bytesDone: 0, bytesTotal: todo.reduce((s, e) => s + e.size, 0) };
  let last = 0;
  const send = (force) => { const t = Date.now(); if (force || t - last > 150) { last = t; onProgress({ ...state }); } };
  const moved = [];
  try {
    send(true);
    for (const e of todo) {
      const dest = path.join(tmpDir, ...e.name.split('/'));
      if (!dest.startsWith(tmpDir + path.sep)) throw new BackupError('The backup contains an unsafe file name, so it was refused.');
      await extractEntry(file, e, dest, signal, (n) => { state.bytesDone += n; send(false); });
      state.filesDone++; send(false);
    }
    if (signal.aborted) throw new Cancelled('Cancelled');
    state.phase = 'Putting files in place'; send(true);
    for (const top of tops) {
      const fresh = path.join(tmpDir, top);
      try { await fsp.lstat(fresh); } catch { continue; }            // this part is not in the backup
      const current = path.join(instDir, top);
      try { await fsp.lstat(current); await fsp.mkdir(oldDir, { recursive: true }); await fsp.rename(current, path.join(oldDir, top)); moved.push(top); } catch { /* nothing there to keep */ }
      await fsp.rename(fresh, current);
    }
  } catch (err) {
    for (const top of moved.reverse()) {                                // put things back as they were
      try { await fsp.rm(path.join(instDir, top), { recursive: true, force: true }); await fsp.rename(path.join(oldDir, top), path.join(instDir, top)); } catch { /* best effort */ }
    }
    await fsp.rm(tmpDir, { recursive: true, force: true });
    if (signal.aborted || err instanceof Cancelled) throw new Cancelled('Cancelled');
    throw err;
  }
  await fsp.rm(tmpDir, { recursive: true, force: true });
  state.phase = 'Done'; send(true);
  return { restored: want, keptOldIn: moved.length ? path.basename(oldDir) : null, ignored: info.ignored };
}

module.exports = { CATS, createBackup, restoreBackup, inspect, readMeta, readIndex, crc32, checkName, BackupError, Cancelled };
