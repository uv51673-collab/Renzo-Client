'use strict';
// Local profiles and skin storage (main process). Nothing here talks to the network.
const { app, dialog, BrowserWindow } = require('electron');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const NAME_RE = /^[A-Za-z0-9_]{3,16}$/;
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const ID_RE = new RegExp(`^${UUID}$`);
const SKIN_RE = new RegExp(`^${UUID}\\.png$`);
const CAPE_RE = SKIN_RE;
const CAPE_WIDTHS = [64, 128, 256, 512];   // a cape frame is width x width/2; animated capes stack the frames top to bottom
const MAX_FRAMES = 64;
const MAX_CAPE_BYTES = 4 * 1024 * 1024;
const MS_MIN = 40, MS_MAX = 1000, MS_DEFAULT = 100;
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_PROFILES = 12;
const MAX_SKIN_BYTES = 1024 * 1024;

class UserError extends Error {}

const root = () => app.getPath('userData');
const dbFile = () => path.join(root(), 'profiles.json');
const skinDir = () => path.join(root(), 'skins');
const capeDir = () => path.join(root(), 'capes');

const clampMs = (v) => (Number.isFinite(v) ? Math.min(MS_MAX, Math.max(MS_MIN, Math.round(v))) : MS_DEFAULT);

function sanitize(raw) {
  const list = Array.isArray(raw && raw.profiles) ? raw.profiles : [];
  const profiles = [];
  for (const p of list) {
    if (!p || typeof p.id !== 'string' || !ID_RE.test(p.id) || typeof p.name !== 'string' || !NAME_RE.test(p.name)) continue;
    const s = p.skin;
    const skin = s && typeof s.file === 'string' && SKIN_RE.test(s.file) && s.w === 64 && (s.h === 64 || s.h === 32)
      ? { file: s.file, w: 64, h: s.h } : null;
    const c = p.cape;
    const cape = c && typeof c.file === 'string' && CAPE_RE.test(c.file) && CAPE_WIDTHS.includes(c.w) && Number.isInteger(c.frames) && c.frames >= 1 && c.frames <= MAX_FRAMES && c.h === c.frames * (c.w / 2)
      ? { file: c.file, w: c.w, h: c.h, frames: c.frames, ms: clampMs(c.ms) } : null;
    profiles.push({ id: p.id, name: p.name, model: p.model === 'slim' ? 'slim' : 'classic', skin, cape });
  }
  const kept = profiles.slice(0, MAX_PROFILES);
  const wanted = raw && raw.selectedId;
  const selectedId = kept.some((p) => p.id === wanted) ? wanted : (kept[0] ? kept[0].id : null);
  return { profiles: kept, selectedId };
}

function readDb() {
  try { return sanitize(JSON.parse(fs.readFileSync(dbFile(), 'utf8'))); } catch { return { profiles: [], selectedId: null }; }
}

function saveDb(db) {
  fs.mkdirSync(root(), { recursive: true });
  const tmp = `${dbFile()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, dbFile()); // atomic replace, so a crash never leaves half a file
}

function checkName(name, db, exceptId) {
  if (typeof name !== 'string') throw new UserError('Enter a profile name.');
  const n = name.trim();
  if (!NAME_RE.test(n)) throw new UserError('Use 3 to 16 letters, numbers or underscores (no spaces).');
  if (db.profiles.some((p) => p.id !== exceptId && p.name.toLowerCase() === n.toLowerCase())) throw new UserError('A profile with this name already exists.');
  return n;
}

function pngInfo(buf) {
  if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIG)) throw new UserError('This file is not a PNG image.');
  if (buf.readUInt32BE(8) !== 13 || buf.toString('ascii', 12, 16) !== 'IHDR') throw new UserError('This PNG file is damaged.');
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  if (w !== 64 || (h !== 64 && h !== 32)) throw new UserError(`A skin must be 64x64 or 64x32 pixels. This image is ${w}x${h}.`);
  return { w, h };
}

// Cape sheet: width 64/128/256/512, height = N frames of (width / 2). One frame = a normal cape, more = animated.
function capeInfo(buf) {
  if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIG)) throw new UserError('This file is not a PNG image.');
  if (buf.readUInt32BE(8) !== 13 || buf.toString('ascii', 12, 16) !== 'IHDR') throw new UserError('This PNG file is damaged.');
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  if (!CAPE_WIDTHS.includes(w)) throw new UserError(`A cape must be 64, 128, 256 or 512 pixels wide. This image is ${w} wide.`);
  const fh = w / 2;
  if (h < fh || h % fh !== 0) throw new UserError(`A cape frame is ${w}x${fh}. For an animated cape, stack the frames top to bottom, so the height is a multiple of ${fh}. This image is ${w}x${h}.`);
  const frames = h / fh;
  if (frames > MAX_FRAMES) throw new UserError(`An animated cape can have up to ${MAX_FRAMES} frames. This image has ${frames}.`);
  return { w, h, frames };
}

async function removeCapeFile(cape) {
  if (!cape || !CAPE_RE.test(cape.file)) return;
  try { await fsp.unlink(path.join(capeDir(), cape.file)); } catch { /* already gone */ }
}

async function removeSkinFile(skin) {
  if (!skin || !SKIN_RE.test(skin.file)) return;
  try { await fsp.unlink(path.join(skinDir(), skin.file)); } catch { /* already gone */ }
}

const fail = (error) => ({ ok: false, error });
async function guard(fn) {
  try { return await fn(); } catch (err) {
    if (err instanceof UserError) return fail(err.message);
    console.error('profiles error:', err && err.message);
    return fail('Something went wrong while saving. Check disk space and permissions, then try again.');
  }
}
const done = (extra) => ({ ok: true, db: readDb(), ...extra });
const find = (db, id) => db.profiles.find((p) => p.id === id);

function register(ipcMain) {
  ipcMain.handle('profiles:list', () => readDb());

  ipcMain.handle('profiles:create', (_e, name) => guard(() => {
    const db = readDb();
    if (db.profiles.length >= MAX_PROFILES) throw new UserError(`You can have up to ${MAX_PROFILES} profiles.`);
    const profile = { id: crypto.randomUUID(), name: checkName(name, db), model: 'classic', skin: null, cape: null };
    db.profiles.push(profile);
    db.selectedId = profile.id;
    saveDb(db);
    return done();
  }));

  ipcMain.handle('profiles:rename', (_e, id, name) => guard(() => {
    const db = readDb();
    const p = find(db, id);
    if (!p) throw new UserError('Profile not found.');
    p.name = checkName(name, db, id);
    saveDb(db);
    return done();
  }));

  ipcMain.handle('profiles:select', (_e, id) => guard(() => {
    const db = readDb();
    if (!find(db, id)) throw new UserError('Profile not found.');
    db.selectedId = id;
    saveDb(db);
    return done();
  }));

  ipcMain.handle('profiles:setModel', (_e, id, model) => guard(() => {
    const db = readDb();
    const p = find(db, id);
    if (!p || (model !== 'classic' && model !== 'slim')) throw new UserError('Invalid request.');
    p.model = model;
    saveDb(db);
    return done();
  }));

  ipcMain.handle('profiles:remove', (e, id) => guard(async () => {
    const db = readDb();
    const p = find(db, id);
    if (!p) throw new UserError('Profile not found.');
    const win = BrowserWindow.fromWebContents(e.sender);
    const res = await dialog.showMessageBox(win, {
      type: 'warning', buttons: ['Delete profile', 'Cancel'], defaultId: 1, cancelId: 1, title: 'Delete profile',
      message: `Delete the profile "${p.name}"?`,
      detail: 'Its saved skin and cape files are deleted too. Your Minecraft worlds are not affected.',
    });
    if (res.response !== 0) return done({ cancelled: true });
    await removeSkinFile(p.skin);
    await removeCapeFile(p.cape);
    db.profiles = db.profiles.filter((x) => x.id !== id);
    if (db.selectedId === id) db.selectedId = db.profiles[0] ? db.profiles[0].id : null;
    saveDb(db);
    return done();
  }));

  ipcMain.handle('skins:import', (e, id) => guard(async () => {
    const db = readDb();
    const p = find(db, id);
    if (!p) throw new UserError('Profile not found.');
    const win = BrowserWindow.fromWebContents(e.sender);
    const pick = await dialog.showOpenDialog(win, {
      title: 'Choose a skin (PNG)', properties: ['openFile'], filters: [{ name: 'PNG image', extensions: ['png'] }],
    });
    if (pick.canceled || !pick.filePaths[0]) return done({ cancelled: true });
    const st = await fsp.stat(pick.filePaths[0]);
    if (!st.isFile()) throw new UserError('That is not a file.');
    if (st.size > MAX_SKIN_BYTES) throw new UserError('This file is larger than 1 MB, so it is not a normal skin.');
    const buf = await fsp.readFile(pick.filePaths[0]);
    const { w, h } = pngInfo(buf);
    await fsp.mkdir(skinDir(), { recursive: true });
    const file = `${crypto.randomUUID()}.png`;
    await fsp.writeFile(path.join(skinDir(), file), buf, { flag: 'wx' });
    const old = p.skin;
    p.skin = { file, w, h };
    saveDb(db);
    await removeSkinFile(old);
    return done();
  }));

  ipcMain.handle('skins:remove', (_e, id) => guard(async () => {
    const db = readDb();
    const p = find(db, id);
    if (!p) throw new UserError('Profile not found.');
    const old = p.skin;
    p.skin = null;
    saveDb(db);
    await removeSkinFile(old);
    return done();
  }));

  ipcMain.handle('capes:import', (e, id) => guard(async () => {
    const db = readDb();
    const p = find(db, id);
    if (!p) throw new UserError('Profile not found.');
    const win = BrowserWindow.fromWebContents(e.sender);
    const pick = await dialog.showOpenDialog(win, {
      title: 'Choose a cape (PNG, animated capes have the frames stacked top to bottom)', properties: ['openFile'], filters: [{ name: 'PNG image', extensions: ['png'] }],
    });
    if (pick.canceled || !pick.filePaths[0]) return done({ cancelled: true });
    const st = await fsp.stat(pick.filePaths[0]);
    if (!st.isFile()) throw new UserError('That is not a file.');
    if (st.size > MAX_CAPE_BYTES) throw new UserError('This file is larger than 4 MB, so it is not a normal cape.');
    const buf = await fsp.readFile(pick.filePaths[0]);
    const { w, h, frames } = capeInfo(buf);
    await fsp.mkdir(capeDir(), { recursive: true });
    const file = `${crypto.randomUUID()}.png`;
    await fsp.writeFile(path.join(capeDir(), file), buf, { flag: 'wx' });
    const old = p.cape;
    p.cape = { file, w, h, frames, ms: old ? old.ms : MS_DEFAULT };
    saveDb(db);
    await removeCapeFile(old);
    return done();
  }));

  ipcMain.handle('capes:remove', (_e, id) => guard(async () => {
    const db = readDb();
    const p = find(db, id);
    if (!p) throw new UserError('Profile not found.');
    const old = p.cape;
    p.cape = null;
    saveDb(db);
    await removeCapeFile(old);
    return done();
  }));

  ipcMain.handle('capes:setSpeed', (_e, id, ms) => guard(() => {
    const db = readDb();
    const p = find(db, id);
    if (!p || !p.cape || !Number.isFinite(ms)) throw new UserError('Invalid request.');
    p.cape.ms = clampMs(ms);
    saveDb(db);
    return done();
  }));

  ipcMain.handle('capes:data', (_e, id) => guard(async () => {
    const p = find(readDb(), id);
    if (!p || !p.cape) throw new UserError('No cape saved for this profile.');
    const buf = await fsp.readFile(path.join(capeDir(), p.cape.file));
    capeInfo(buf);
    return { ok: true, file: p.cape.file, w: p.cape.w, h: p.cape.h, frames: p.cape.frames, ms: p.cape.ms, url: `data:image/png;base64,${buf.toString('base64')}` };
  }));

  ipcMain.handle('skins:data', (_e, id) => guard(async () => {
    const p = find(readDb(), id);
    if (!p || !p.skin) throw new UserError('No skin saved for this profile.');
    const buf = await fsp.readFile(path.join(skinDir(), p.skin.file));
    pngInfo(buf);
    return { ok: true, file: p.skin.file, w: p.skin.w, h: p.skin.h, url: `data:image/png;base64,${buf.toString('base64')}` };
  }));
}

const getProfile = (id) => readDb().profiles.find((p) => p.id === id) || null;

module.exports = { register, getProfile, capeInfo };
