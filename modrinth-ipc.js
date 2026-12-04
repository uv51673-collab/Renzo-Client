'use strict';
// IPC glue for Modrinth: validates what the window sends, picks the instance folder, asks before deleting.
const path = require('path');
const { checkId } = require('./install');

function register(d) {
  const { ipcMain, dialog, BrowserWindow, getInstaller, getMr, getFabric, getVersionEntry, instancesRoot, getJob, setJob, isGameRunning, logLine, describeError, Cancelled, AbortController: AC = AbortController } = d;
  const LOADERS = new Set(['vanilla', 'fabric']);

  const call = async (fn) => {
    try { return { ok: true, ...(await fn()) }; } catch (err) {
      if (Cancelled && err instanceof Cancelled) return { ok: false, cancelled: true };
      logLine(`modrinth: ${describeError(err)}`);
      return { ok: false, error: describeError(err) };
    }
  };

  // The folder this content goes into: the same one the game uses when it launches that version + loader.
  function target(o) {
    if (!o || !LOADERS.has(o.loader)) throw new Error('Unknown loader.');
    checkId(String(o.mc));
    const inst = getInstaller();
    if (o.type === 'mod') {
      if (o.loader !== 'fabric') throw new Error('Mods need Fabric. Choose Fabric for this version on the Versions page and install it.');
      if (!inst.findLoaderInstall(o.mc, 'fabric')) throw new Error(`Fabric is not installed for Minecraft ${o.mc} yet. Install it on the Versions page first.`);
    } else if (!inst.installed(o.mc) && !(o.loader === 'fabric' && inst.findLoaderInstall(o.mc, 'fabric'))) {
      throw new Error(`Install Minecraft ${o.mc} first (Versions page).`);
    }
    return path.join(instancesRoot(), `${o.loader}-${String(o.mc).replace(/[^A-Za-z0-9._-]/g, '_')}`);
  }
  const loaderFor = (o) => (o.type === 'mod' ? 'fabric' : null);

  ipcMain.handle('mr:search', (_e, o) => call(() => getMr().search({ ...(o || {}), loader: o && o.type === 'mod' ? (o.loader ? 'fabric' : null) : o && o.type === 'modpack' ? (o.loader || null) : null })));
  ipcMain.handle('mr:categories', (_e, type) => call(async () => ({ categories: await getMr().categories(type) })));
  ipcMain.handle('mr:project', (_e, o) => call(() => getMr().project({ ...(o || {}), loader: o && o.type === 'mod' ? 'fabric' : o && o.type === 'modpack' ? (o.loader || null) : null })));
  ipcMain.handle('mr:gameVersions', () => call(async () => ({ versions: await getMr().gameVersions() })));
  ipcMain.handle('mr:plan', (_e, o) => call(async () => {
    const instDir = target(o);
    return { plan: await getMr().plan({ type: o.type, projectId: o.projectId, versionId: o.versionId || null, mc: o.mc, loader: loaderFor(o), instDir }, new AC().signal) };
  }));
  ipcMain.handle('mr:install', async (e, planId) => {
    if (getJob()) return { ok: false, error: 'Another installation is already running.' };
    const ctrl = new AC();
    setJob({ id: 'content', ctrl });
    try {
      return await call(() => getMr().install(String(planId), { signal: ctrl.signal, onProgress: (p) => { if (!e.sender.isDestroyed()) e.sender.send('mr:progress', p); } }));
    } finally { setJob(null); }
  });
  ipcMain.handle('mr:modpackInstalled', () => call(async () => ({ items: await getMr().listModpacks(instancesRoot()) })));
  ipcMain.handle('mr:modpackInstall', async (e, o) => {
    if (getJob()) return { ok: false, error: 'Another installation is already running.' };
    const ctrl = new AC();
    setJob({ id: 'modpack', ctrl });
    const progress = (p) => { if (!e.sender.isDestroyed()) e.sender.send('mr:progress', p); };
    try {
      return await call(async () => {
        const mc = String(o && o.mc || '');
        const loader = String(o && o.loader || '');
        if (!['vanilla', 'fabric'].includes(loader)) throw new Error(`${loader} modpacks can be browsed, but Renzo Client currently installs and launches only Vanilla and Fabric runtimes.`);
        const installer = getInstaller();
        const prepareRuntime = async (dependencies, signal) => {
          let marker = installer.installed(mc);
          if (!marker) {
            const entry = await getVersionEntry(mc);
            if (!entry) throw new Error(`Minecraft ${mc} is not available from Mojang. Choose another pack version.`);
            progress({ id: mc, phase: `Installing Minecraft ${mc}`, filesDone: 0, filesTotal: 0, bytesDone: 0, bytesTotal: 0 });
            marker = await installer.install(mc, entry, { signal, onProgress: progress });
          }
          if (loader === 'fabric') {
            const installedFabric = installer.findLoaderInstall(mc, 'fabric');
            const loaderVersion = dependencies['fabric-loader'];
            if (installedFabric && (!loaderVersion || installedFabric.loader.version === loaderVersion)) return;
            await getFabric().install(mc, { signal, loaderVersion, onProgress: progress });
          }
        };
        const result = await getMr().installModpack({
          projectId: o.projectId, versionId: o.versionId || null, mc, loader, instancesRoot: instancesRoot(),
          signal: ctrl.signal, onProgress: progress, prepareRuntime,
        });
        return { modpack: result };
      });
    } finally { setJob(null); }
  });
  ipcMain.handle('mr:modpackRemove', async (e, key) => call(async () => {
    if (isGameRunning && isGameRunning()) throw new Error('Close Minecraft before removing a modpack.');
    const pack = await getMr().getModpack(instancesRoot(), key);
    const win = BrowserWindow.fromWebContents(e.sender);
    const res = await dialog.showMessageBox(win, {
      type: 'warning', buttons: ['Remove modpack', 'Cancel'], defaultId: 1, cancelId: 1, title: 'Remove modpack',
      message: `Remove ${String(pack.name).slice(0, 100)}?`,
      detail: 'Only this modpack instance and its files are deleted. Other modpacks, Minecraft versions, and shared game libraries are not touched.',
    });
    if (res.response !== 0) return { cancelled: true };
    await getMr().removeModpack(instancesRoot(), key);
    return {};
  }));
  ipcMain.handle('mr:installed', (_e, o) => call(async () => ({ items: await getMr().installed({ type: o.type, instDir: target({ ...o, type: o.type === 'mod' ? 'other' : o.type }) }) })));
  ipcMain.handle('mr:toggle', (_e, o) => call(async () => {
    const instDir = target({ ...o, type: 'other' });
    await getMr().toggle({ instDir, filename: o.filename });
    return { items: await getMr().installed({ type: 'mod', instDir }) };
  }));
  ipcMain.handle('mr:remove', (e, o) => call(async () => {
    const instDir = target({ ...o, type: 'other' });
    const win = BrowserWindow.fromWebContents(e.sender);
    const res = await dialog.showMessageBox(win, {
      type: 'warning', buttons: ['Remove file', 'Cancel'], defaultId: 1, cancelId: 1, title: 'Remove file',
      message: `Remove ${String(o.filename).slice(0, 100)}?`, detail: 'Only this one file is deleted from this instance. Your worlds and other files are not touched.',
    });
    if (res.response !== 0) return { cancelled: true, items: await getMr().installed({ type: o.type, instDir }) };
    await getMr().removeFile({ type: o.type, instDir, filename: o.filename });
    return { items: await getMr().installed({ type: o.type, instDir }) };
  }));
}

module.exports = { register };
