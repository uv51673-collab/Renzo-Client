'use strict';
// Launcher settings: memory for Minecraft and which Java to use. Stored in settings.json.
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const java = require('./java');

const STEP = 256;
const file = () => path.join(app.getPath('userData'), 'settings.json');

// Leave plenty for the OS and the launcher: never more than 75% of RAM, default about 40% (min 1 GB, max 2 GB).
function limits(totalMB = Math.round(os.totalmem() / 1048576)) {
  const minMB = 512;
  const maxMB = Math.max(minMB, Math.floor((totalMB * 0.75) / STEP) * STEP);
  const defaultMB = Math.min(maxMB, Math.min(2048, Math.max(1024, Math.round((totalMB * 0.4) / STEP) * STEP)));
  return { totalMB, minMB, maxMB, defaultMB };
}

function read() {
  const lim = limits();
  let raw = {};
  try { raw = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { /* first run */ }
  const mem = Number.isInteger(raw.memoryMB) && raw.memoryMB >= lim.minMB && raw.memoryMB <= lim.maxMB ? raw.memoryMB : lim.defaultMB;
  const javaPath = typeof raw.javaPath === 'string' && path.isAbsolute(raw.javaPath) ? raw.javaPath : null;
  return { memoryMB: mem, javaPath, fastFlags: raw.fastFlags !== false, sysBoost: raw.sysBoost === true, limits: lim };
}

function write(s) {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  const tmp = `${file()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ memoryMB: s.memoryMB, javaPath: s.javaPath, fastFlags: s.fastFlags, sysBoost: s.sysBoost === true }, null, 2));
  fs.renameSync(tmp, file());
}

async function set(patch) {
  const cur = read();
  if (patch && 'memoryMB' in patch) {
    const m = patch.memoryMB;
    if (!Number.isInteger(m) || m < cur.limits.minMB || m > cur.limits.maxMB) {
      return { ok: false, error: `Memory must be between ${cur.limits.minMB} MB and ${cur.limits.maxMB} MB on this PC.` };
    }
    cur.memoryMB = m;
  }
  if (patch && 'fastFlags' in patch) {
    if (typeof patch.fastFlags !== 'boolean') return { ok: false, error: 'Invalid value for fast mode.' };
    cur.fastFlags = patch.fastFlags;
  }
  if (patch && 'sysBoost' in patch) {
    if (typeof patch.sysBoost !== 'boolean') return { ok: false, error: 'Invalid value.' };
    cur.sysBoost = patch.sysBoost;
  }
  if (patch && 'javaPath' in patch) {
    if (patch.javaPath === null) cur.javaPath = null;
    else {
      const known = (await java.detect(false)).some((r) => r.path === patch.javaPath) || (await java.detect(true)).some((r) => r.path === patch.javaPath);
      if (!known) return { ok: false, error: 'That Java was not found on this PC. Press Rescan and pick it from the list.' };
      cur.javaPath = patch.javaPath;
    }
  }
  try { write(cur); } catch (err) { console.error('settings error:', err.message); return { ok: false, error: 'Could not save settings. Check disk space and permissions.' }; }
  return { ok: true, settings: read() };
}

function register(ipcMain) {
  ipcMain.handle('settings:get', () => read());
  ipcMain.handle('settings:set', (_e, patch) => set(patch));
}

module.exports = { register, limits, read, set };
