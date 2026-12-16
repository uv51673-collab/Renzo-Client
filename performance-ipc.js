'use strict';
// IPC glue for the Performance page: validates what the window sends, finds the right instance, refuses while the game runs.
const path = require('path');
const fs = require('fs');
const perf = require('./performance');
const { checkId } = require('./install');

function register(d) {
  const { ipcMain, getInstaller, getMr, instancesRoot, isGameRunning, logLine, describeError } = d;
  const LOADERS = new Set(['vanilla', 'fabric']);
  const catalogIds = new Set(perf.PERF_MODS.map((m) => m.id));
  const call = async (fn) => {
    try { return { ok: true, ...(await fn()) }; } catch (err) { logLine(`performance: ${describeError(err)}`); return { ok: false, error: describeError(err) }; }
  };
  const dirFor = (loader, mc) => path.join(instancesRoot(), `${loader}-${String(mc).replace(/[^A-Za-z0-9._-]/g, '_')}`);
  function instance(o, { needInstalled = true } = {}) {
    if (!o || !LOADERS.has(o.loader)) throw new Error('Unknown loader.');
    checkId(String(o.mc));
    const inst = getInstaller();
    const there = o.loader === 'fabric' ? inst.findLoaderInstall(o.mc, 'fabric') : inst.installed(o.mc);
    if (needInstalled && !there) throw new Error(`${o.loader === 'fabric' ? 'Fabric' : 'Minecraft'} is not installed for ${o.mc} yet. Install it on the Versions page first.`);
    return dirFor(o.loader, o.mc);
  }
  const profile = (o) => { if (!o || !perf.PROFILES[o.profile]) throw new Error('Unknown profile.'); return o.profile; };
  const closed = () => { if (isGameRunning()) throw new Error('Close Minecraft first. It rewrites its settings file when it closes.'); };

  ipcMain.handle('perf:mods', (_e, o) => call(async () => {
    checkId(String(o && o.mc));
    let have = new Set();
    try { have = await getMr().installedIds(dirFor('fabric', o.mc)); } catch { /* no instance folder yet */ }
    const mods = await perf.modStatus({ mc: o.mc, installedIds: have, getProject: ({ id, mc }) => getMr().project({ id, type: 'mod', mc, loader: 'fabric', light: true }) });
    return { mods, profiles: Object.fromEntries(Object.entries(perf.PROFILES).map(([k, p]) => [k, { name: p.name, about: p.about }])) };
  }));

  ipcMain.handle('perf:plan', (_e, o) => call(async () => {
    const ids = Array.isArray(o && o.ids) ? [...new Set(o.ids.map(String))] : [];
    if (!ids.length || ids.some((i) => !catalogIds.has(i))) throw new Error('Choose at least one mod from the list.');
    const instDir = instance({ mc: o.mc, loader: 'fabric' });
    return { plan: await getMr().plan({ type: 'mod', projectIds: ids, mc: o.mc, loader: 'fabric', instDir }, new AbortController().signal) };
  }));

  ipcMain.handle('perf:preview', (_e, o) => call(async () => ({ preview: await perf.preview(instance(o), profile(o)) })));
  ipcMain.handle('perf:apply', (_e, o) => call(async () => {
    closed();
    const dir = instance(o), res = await perf.apply(dir, profile(o));
    if (o.profile === 'performance') {   // remember when FPS Boost was applied, so the graph can show before and after
      try { fs.mkdirSync(path.join(dir, 'renzo'), { recursive: true }); fs.writeFileSync(path.join(dir, 'renzo', 'boost.json'), JSON.stringify({ at: Math.floor(Date.now() / 1000) })); } catch { /* the graph just has no marker */ }
    }
    return { result: res };
  }));
  // The FPS graph: only real numbers written by the Renzo mod while playing (renzo/fps.csv); nothing is estimated.
  ipcMain.handle('perf:fps', (_e, o) => call(async () => {
    const dir = instance(o, { needInstalled: false });
    const points = [];
    try {
      const lines = fs.readFileSync(path.join(dir, 'renzo', 'fps.csv'), 'utf8').split('\n');
      for (const ln of lines.slice(-600)) {
        const [t, a, m] = ln.split(',').map(Number);
        if (Number.isFinite(t) && Number.isFinite(a) && a > 0 && a < 2000) points.push({ t, avg: a, low: Number.isFinite(m) ? m : a });
      }
    } catch { /* no file yet */ }
    let boostAt = null;
    try { const b = JSON.parse(fs.readFileSync(path.join(dir, 'renzo', 'boost.json'), 'utf8')); if (Number.isFinite(b.at)) boostAt = b.at; } catch { /* never boosted */ }
    return { points, boostAt };
  }));
  ipcMain.handle('perf:undo', (_e, o) => call(async () => { closed(); return { result: await perf.undo(instance(o)) }; }));
}

module.exports = { register };
