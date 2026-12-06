'use strict';
// Read-only views of one instance folder for the instance page (worlds, screenshots, mods/resource packs, files),
// plus switching a mod/pack on or off (rename to .disabled) and removing one after a confirmation.
// Every path is built from a validated instance key and a plain file name, never from free text.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const zlib = require('zlib');

const KEY_RE = /^(vanilla|fabric)-([A-Za-z0-9._-]{1,64})$/;
const KINDS = { mods: { dir: 'mods', re: /\.jar(\.disabled)?$/i }, resourcepacks: { dir: 'resourcepacks', re: /\.(zip|zip\.disabled)$/i } };
const GAME_MODES = ['Survival', 'Creative', 'Adventure', 'Spectator'];
const SHOT_MAX = 24;
const SHOT_BYTES = 6 * 1024 * 1024;
const FILES_MAX = 500;

// Minimal NBT reader: finds one int/byte tag by name (used for GameType in level.dat). Returns null if not found.
function nbtFindInt(buf, wanted) {
  let o = 0;
  const need = (n) => { if (o + n > buf.length) throw new Error('short'); };
  const u8 = () => { need(1); return buf[o++]; };
  const i16 = () => { need(2); const v = buf.readUInt16BE(o); o += 2; return v; };
  const i32 = () => { need(4); const v = buf.readInt32BE(o); o += 4; return v; };
  const str = () => { const n = i16(); need(n); const s = buf.toString('utf8', o, o + n); o += n; return s; };
  let found = null;
  const payload = (t, name, depth) => {
    if (depth > 24) throw new Error('deep');
    switch (t) {
      case 1: { const v = u8(); if (name === wanted && found === null) found = v; return; }
      case 2: o += 2; need(0); return;
      case 3: { const v = i32(); if (name === wanted && found === null) found = v; return; }
      case 4: case 6: o += 8; need(0); return;
      case 5: o += 4; need(0); return;
      case 7: { const n = i32(); o += n; need(0); return; }
      case 8: str(); return;
      case 9: { const it = u8(); const n = i32(); for (let k = 0; k < n; k++) payload(it, '', depth + 1); return; }
      case 10: for (;;) { const tt = u8(); if (tt === 0) return; const nm = str(); payload(tt, nm, depth + 1); if (found !== null && depth > 0) { /* keep scanning for the root Data compound */ } } // eslint-disable-line no-constant-condition
      case 11: { const n = i32(); o += n * 4; need(0); return; }
      case 12: { const n = i32(); o += n * 8; need(0); return; }
      default: throw new Error('bad tag');
    }
  };
  try { const t = u8(); if (t !== 10) return null; str(); payload(10, '', 0); } catch { return found; }
  return found;
}

async function folderSize(dir, cap = 200000) {
  let total = 0, seen = 0;
  const stack = [dir];
  while (stack.length && seen < cap) {
    const d = stack.pop();
    let es = [];
    try { es = await fsp.readdir(d, { withFileTypes: true }); } catch { continue; }
    for (const e of es) {
      seen++;
      const p = path.join(d, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) stack.push(p);
      else if (e.isFile()) { try { total += (await fsp.stat(p)).size; } catch { /* vanished */ } }
    }
  }
  return total;
}

function register(d) {
  const { ipcMain, dialog, BrowserWindow, shell, instancesRoot, isGameRunning, logLine, describeError } = d;
  const call = async (fn) => {
    try { return { ok: true, ...(await fn()) }; } catch (err) {
      if (err && err.userMessage) return { ok: false, error: err.userMessage };
      logLine(`instance-files: ${describeError(err)}`);
      return { ok: false, error: describeError(err) };
    }
  };
  const bad = (m) => Object.assign(new Error(m), { userMessage: m });
  const dirOf = (key) => {
    const m = KEY_RE.exec(String(key));
    if (!m || m[2].includes('..')) throw bad('Unknown instance.');
    const root = instancesRoot();
    const dir = path.join(root, String(key));
    if (!dir.startsWith(root + path.sep)) throw bad('Unknown instance.');
    return dir;
  };
  const plainName = (n) => {
    if (typeof n !== 'string' || !n || n.length > 200 || n !== path.basename(n) || n.startsWith('.') || /[\\/\0]/.test(n)) throw bad('Invalid file name.');
    return n;
  };
  const kindOf = (k) => { const x = KINDS[k]; if (!x) throw bad('Unknown content type.'); return x; };
  const iso = (st) => (st && st.mtime ? st.mtime.toISOString() : null);

  ipcMain.handle('instfiles:content', (_e, o) => call(async () => {
    const k = kindOf(o && o.kind);
    const dir = path.join(dirOf(o.key), k.dir);
    let es = [];
    try { es = await fsp.readdir(dir, { withFileTypes: true }); } catch { /* none yet */ }
    const items = [];
    for (const e of es) {
      if (!e.isFile() || !k.re.test(e.name)) continue;
      const st = await fsp.stat(path.join(dir, e.name)).catch(() => null);
      if (!st) continue;
      const enabled = !/\.disabled$/i.test(e.name);
      const base = e.name.replace(/\.disabled$/i, '').replace(/\.(jar|zip)$/i, '');
      items.push({ file: e.name, name: base, enabled, size: st.size, modified: iso(st) });
    }
    items.sort((a, b) => a.name.localeCompare(b.name));
    return { items };
  }));

  ipcMain.handle('instfiles:toggle', (_e, o) => call(async () => {
    if (isGameRunning()) throw bad('Close Minecraft first.');
    const k = kindOf(o && o.kind);
    const dir = path.join(dirOf(o.key), k.dir);
    const file = plainName(o.file);
    if (!k.re.test(file)) throw bad('Not a mod or pack file.');
    const on = /\.disabled$/i.test(file);
    const to = on ? file.replace(/\.disabled$/i, '') : `${file}.disabled`;
    if (fs.existsSync(path.join(dir, to))) throw bad('A file with the new name already exists.');
    await fsp.rename(path.join(dir, file), path.join(dir, to));
    return { file: to, enabled: on };
  }));

  ipcMain.handle('instfiles:remove', (e, o) => call(async () => {
    if (isGameRunning()) throw bad('Close Minecraft first.');
    const k = kindOf(o && o.kind);
    const dir = path.join(dirOf(o.key), k.dir);
    const file = plainName(o.file);
    if (!k.re.test(file)) throw bad('Not a mod or pack file.');
    const res = await dialog.showMessageBox(BrowserWindow.fromWebContents(e.sender), {
      type: 'warning', buttons: ['Delete', 'Cancel'], defaultId: 1, cancelId: 1, title: 'Delete file',
      message: `Delete ${file}?`, detail: 'The file is removed from this instance. You can install it again later.',
    });
    if (res.response !== 0) return { cancelled: true };
    await fsp.unlink(path.join(dir, file));
    return {};
  }));

  ipcMain.handle('instfiles:worlds', (_e, key) => call(async () => {
    const saves = path.join(dirOf(key), 'saves');
    let es = [];
    try { es = await fsp.readdir(saves, { withFileTypes: true }); } catch { /* none yet */ }
    const items = [];
    for (const e of es) {
      if (!e.isDirectory() || e.isSymbolicLink() || e.name.startsWith('.')) continue;
      const wd = path.join(saves, e.name);
      const lv = path.join(wd, 'level.dat');
      const st = await fsp.stat(lv).catch(() => null);
      let mode = null;
      if (st) { try { const gt = nbtFindInt(zlib.gunzipSync(await fsp.readFile(lv)), 'GameType'); mode = GAME_MODES[gt] || null; } catch { /* unreadable level.dat */ } }
      items.push({ name: e.name, mode, size: await folderSize(wd), lastPlayed: iso(st || await fsp.stat(wd).catch(() => null)) });
    }
    items.sort((a, b) => String(b.lastPlayed || '').localeCompare(String(a.lastPlayed || '')));
    return { items };
  }));

  ipcMain.handle('instfiles:screenshots', (_e, key) => call(async () => {
    const dir = path.join(dirOf(key), 'screenshots');
    let es = [];
    try { es = await fsp.readdir(dir, { withFileTypes: true }); } catch { /* none yet */ }
    const shots = [];
    for (const e of es) {
      if (!e.isFile() || !/\.png$/i.test(e.name)) continue;
      const st = await fsp.stat(path.join(dir, e.name)).catch(() => null);
      if (st) shots.push({ name: e.name, size: st.size, modified: iso(st), t: st.mtimeMs });
    }
    shots.sort((a, b) => b.t - a.t);
    const items = [];
    for (const s of shots.slice(0, SHOT_MAX)) {
      let url = null;
      if (s.size <= SHOT_BYTES) { try { url = `data:image/png;base64,${(await fsp.readFile(path.join(dir, s.name))).toString('base64')}`; } catch { /* skip */ } }
      items.push({ name: s.name, size: s.size, modified: s.modified, url });
    }
    return { items, total: shots.length };
  }));

  ipcMain.handle('instfiles:files', (_e, o) => call(async () => {
    const root = dirOf(o && o.key);
    const parts = String((o && o.sub) || '').split('/').filter(Boolean);
    if (parts.some((p) => p === '..' || p === '.' || /[\\\0]/.test(p))) throw bad('Invalid folder.');
    const dir = path.join(root, ...parts);
    if (dir !== root && !dir.startsWith(root + path.sep)) throw bad('Invalid folder.');
    let es = [];
    try { es = await fsp.readdir(dir, { withFileTypes: true }); } catch { /* missing folder */ }
    const items = [];
    for (const e of es.slice(0, FILES_MAX)) {
      if (e.isSymbolicLink()) continue;
      const st = await fsp.stat(path.join(dir, e.name)).catch(() => null);
      if (!st) continue;
      items.push({ name: e.name, dir: e.isDirectory(), size: e.isDirectory() ? null : st.size, modified: iso(st) });
    }
    items.sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name));
    return { items, sub: parts.join('/'), truncated: es.length > FILES_MAX };
  }));

  ipcMain.handle('instfiles:openFolder', (_e, o) => call(async () => {
    const root = dirOf(o && o.key);
    const sub = o && o.sub ? String(o.sub) : '';
    if (sub && !/^(saves|mods|resourcepacks|screenshots|shaderpacks|config)$/.test(sub)) throw bad('Unknown folder.');
    const dir = sub ? path.join(root, sub) : root;
    await fsp.mkdir(dir, { recursive: true });
    const err = await shell.openPath(dir);
    if (err) throw new Error(`Could not open the folder: ${err}`);
    return {};
  }));
}

module.exports = { register, nbtFindInt, folderSize };
