'use strict';
// Optional Windows help for more FPS, only while the game runs and only after the person turned it on (FPS Boost):
//  1. the "High performance" power plan (the old plan comes back when the game closes, also after a crash of the launcher)
//  2. tell Windows to run Minecraft's Java on the strong GPU (per-user setting, no admin rights; can be removed again)
// It never restarts the PC, never installs or changes drivers and never touches services or the registry outside that one key.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const HIGH = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c';
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GPU_KEY = 'HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences';
const DRIVER_PAGES = {
  nvidia: 'https://www.nvidia.com/Download/index.aspx',
  amd: 'https://www.amd.com/en/support/download/drivers.html',
  intel: 'https://www.intel.com/content/www/us/en/download-center/home.html',
};

const run = (file, args) => new Promise((resolve) => execFile(file, args, { windowsHide: true, timeout: 15000 }, (err, stdout) => resolve({ ok: !err, out: String(stdout || ''), error: err ? err.message : '' })));

function create({ file, exec = run, platform = process.platform, log = () => {} }) {
  const win = platform === 'win32';
  const load = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; } };
  const save = (o) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(o)); };
  const gpuTarget = (javaPath) => { const w = path.join(path.dirname(javaPath), 'javaw.exe'); return fs.existsSync(w) ? w : javaPath; };

  async function start(javaPath) {
    if (!win) return { applied: [] };
    const applied = [];
    const st = load();
    const cur = await exec('powercfg', ['/getactivescheme']);
    const m = cur.ok && cur.out.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    if (m && m[0].toLowerCase() !== HIGH) {
      const set = await exec('powercfg', ['/setactive', HIGH]);
      if (set.ok) { save({ ...st, prevScheme: st.prevScheme || m[0] }); applied.push('power'); } else log(`sysboost: high performance plan not available (${set.error})`);
    }
    if (javaPath && path.isAbsolute(javaPath)) {
      const target = gpuTarget(javaPath);
      const r = await exec('reg', ['add', GPU_KEY, '/v', target, '/t', 'REG_SZ', '/d', 'GpuPreference=2;', '/f']);
      if (r.ok) { const s2 = load(); save({ ...s2, gpu: [...new Set([...(s2.gpu || []), target])] }); applied.push('gpu'); } else log(`sysboost: gpu preference failed (${r.error})`);
    }
    return { applied };
  }

  async function restorePower() {
    if (!win) return false;
    const st = load();
    if (!st.prevScheme || !GUID.test(st.prevScheme)) return false;
    const r = await exec('powercfg', ['/setactive', st.prevScheme]);
    if (r.ok) { const { prevScheme, ...rest } = st; save(rest); }
    return r.ok;
  }

  async function removeGpu() {
    if (!win) return false;
    const st = load();
    for (const t of st.gpu || []) await exec('reg', ['delete', GPU_KEY, '/v', t, '/f']);
    const { gpu, ...rest } = st; save(rest);
    return true;
  }

  return { start, restorePower, removeGpu, supported: () => win, pending: () => Boolean(load().prevScheme) };
}

module.exports = { create, HIGH, GPU_KEY, DRIVER_PAGES };
