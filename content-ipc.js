'use strict';
// IPC for the Content Browser. The window sends plain choices (source, type, instance key, ids); this file validates them,
// keeps the CurseForge key on the main-process side only, and runs one install at a time.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { createCurseForge, CurseForgeError } = require('./curseforge');
const { createContent } = require('./content');
const { createExporter } = require('./modpack-export');

const KEY_OK = /^[A-Za-z0-9$./+=_-]{20,200}$/;
const VERSION_OK = /^[A-Za-z0-9._ -]{1,64}$/;
const ID_OK = /^[A-Za-z0-9._:-]{1,64}$/;

function register(d) {
  const { ipcMain, app, getInstaller, getMr, instancesRoot, getJob, setJob, isGameRunning, logLine, describeError, Cancelled, BrowserWindow, dialog, AbortController: AC = AbortController } = d;
  const keyFile = () => path.join(app.getPath('userData'), 'curseforge.json');
  let keyCache;
  const readKey = async () => {
    if (keyCache !== undefined) return keyCache;
    let k = (process.env.CURSEFORGE_API_KEY || '').trim();
    try { const j = JSON.parse(await fsp.readFile(keyFile(), 'utf8')); if (j && typeof j.key === 'string' && KEY_OK.test(j.key)) k = j.key; } catch { /* none saved */ }
    keyCache = KEY_OK.test(k) ? k : '';
    return keyCache;
  };
  const cf = createCurseForge({ getKey: readKey });
  let content = null;
  const get = () => content || (content = createContent({ mr: getMr(), cf, installer: getInstaller(), instancesRoot }));

  const call = async (fn) => {
    try { return { ok: true, ...(await fn()) }; } catch (err) {
      if (Cancelled && err instanceof Cancelled) return { ok: false, cancelled: true };
      const code = err instanceof CurseForgeError ? err.code : undefined;
      if (code !== 'nokey') logLine(`content: ${describeError(err)}`);
      return { ok: false, error: describeError(err), code };
    }
  };
  const need = (cond, msg) => { if (!cond) throw new Error(msg); };

  ipcMain.handle('content:config', () => call(async () => ({ curseforge: Boolean(await readKey()), fromEnv: Boolean(process.env.CURSEFORGE_API_KEY) })));
  ipcMain.handle('content:setKey', (_e, key) => call(async () => {
    const k = String(key || '').trim();
    if (!k) { await fsp.rm(keyFile(), { force: true }); keyCache = process.env.CURSEFORGE_API_KEY && KEY_OK.test(process.env.CURSEFORGE_API_KEY.trim()) ? process.env.CURSEFORGE_API_KEY.trim() : ''; return { curseforge: Boolean(keyCache) }; }
    need(KEY_OK.test(k), 'That does not look like a CurseForge API key.');
    const old = keyCache; keyCache = k;
    try { await cf.check(); } catch (err) { keyCache = old; throw err; }
    await fsp.writeFile(keyFile(), JSON.stringify({ key: k }), { mode: 0o600 });
    return { curseforge: true };
  }));
  ipcMain.handle('content:gameVersions', () => call(async () => ({ versions: await getMr().gameVersions() })));
  ipcMain.handle('content:categories', (_e, o) => call(async () => ({ categories: await get().categories(o || {}) })));
  ipcMain.handle('content:search', (_e, o) => {
    o = o || {};
    return call(async () => { need(!o.mc || VERSION_OK.test(o.mc), 'Invalid Minecraft version.'); return get().search(o); });
  });
  ipcMain.handle('content:details', (_e, o) => call(async () => { o = o || {}; need(ID_OK.test(String(o.id)), 'Invalid project id.'); need(!o.mc || VERSION_OK.test(o.mc), 'Invalid Minecraft version.'); return get().details({ ...o, id: String(o.id) }); }));
  ipcMain.handle('content:worlds', (_e, key) => call(() => get().worlds(String(key))));
  ipcMain.handle('content:installed', (_e, o) => call(() => get().installed(o || {})));
  ipcMain.handle('content:detect', (_e, o) => call(() => get().detect(o || {})));
  ipcMain.handle('content:updates', (_e, o) => call(() => get().checkUpdates(o || {})));
  ipcMain.handle('content:remove', (e, o) => call(async () => {
    o = o || {};
    need(!(isGameRunning && isGameRunning()), 'Close Minecraft before removing files.');
    const win = BrowserWindow.fromWebContents(e.sender);
    const res = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Remove file', 'Cancel'], defaultId: 1, cancelId: 1, title: 'Remove file', message: `Remove ${String(o.filename).slice(0, 100)}?`, detail: 'Only this one file is deleted from this instance. Your worlds and other files are not touched.' });
    if (res.response !== 0) return { cancelled: true };
    return get().remove(o);
  }));

  // Export one instance as a Modrinth (.mrpack) or CurseForge (.zip) modpack file the player can upload.
  ipcMain.handle('content:exportPack', (e, o) => call(async () => {
    o = o || {};
    need(!(isGameRunning && isGameRunning()), 'Close Minecraft before exporting.');
    need(o.format === 'modrinth' || o.format === 'curseforge', 'Choose Modrinth or CurseForge.');
    const inst = get().instance(o.key);
    let loaderVersion = null;
    if (inst.loader === 'fabric') { const m = getInstaller().findLoaderInstall(inst.mc, 'fabric'); loaderVersion = m && m.loader && m.loader.version; need(loaderVersion, 'Fabric is not installed for this version.'); }
    const mr = getMr();
    const ex = createExporter({ identify: (sha1) => mr.identify(sha1), readManifest: (dir) => mr.readManifest(dir), manifestKey: mr.manifestKey });
    const built = await ex.build({ instDir: inst.dir, mc: inst.mc, loader: inst.loader, loaderVersion, name: o.name, version: o.version, summary: String(o.summary || '').slice(0, 300), format: o.format });
    const win = BrowserWindow.fromWebContents(e.sender);
    const safe = String(o.name).trim().replace(/[^A-Za-z0-9._ -]/g, '_');
    const res = await dialog.showSaveDialog(win, { title: 'Save modpack', defaultPath: path.join(app.getPath('documents'), `${safe}-${o.version}.${built.ext}`), filters: [{ name: o.format === 'modrinth' ? 'Modrinth modpack' : 'CurseForge modpack', extensions: [built.ext] }] });
    if (res.canceled || !res.filePath) return { cancelled: true };
    await fsp.writeFile(res.filePath, built.buffer);
    return { file: res.filePath, listed: built.listed, overrides: built.overrides, notes: built.notes.slice(0, 20), format: o.format };
  }));

  const run = (kind) => async (e, o) => {
    if (getJob()) return { ok: false, error: 'Another installation is already running.' };
    if (isGameRunning && isGameRunning()) return { ok: false, error: 'Close Minecraft before installing content.' };
    const ctrl = new AC();
    setJob({ id: 'content', ctrl });
    const emit = (p) => { if (!e.sender.isDestroyed()) e.sender.send('content:progress', { id: String(o && o.id), source: o && o.source, ...p }); };
    try {
      return await call(async () => {
        o = o || {};
        need(ID_OK.test(String(o.id)), 'Invalid project id.');
        const r = await get()[kind]({ ...o, id: String(o.id), versionId: o.versionId ? String(o.versionId) : null }, { signal: ctrl.signal, emit });
        return { result: r };
      });
    } finally { setJob(null); }
  };
  ipcMain.handle('content:install', run('install'));
  ipcMain.handle('content:update', run('update'));
}

module.exports = { register };
