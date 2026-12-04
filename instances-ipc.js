'use strict';
// Instances = one folder per Minecraft version + loader (worlds, mods, packs, settings). Listing, folder size,
// opening the folder, backups, restore and delete, all confirmed in a native dialog before anything is removed.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const backup = require('./backup');

const KEY_RE = /^(vanilla|fabric)-([A-Za-z0-9._-]{1,64})$/;
const NAME_RE = /^[A-Za-z0-9._-]{1,120}\.zip$/;
const safeId = (mc) => String(mc).replace(/[^A-Za-z0-9._-]/g, '_');
const CAT_LABEL = { worlds: 'worlds', mods: 'mods', resourcepacks: 'resource packs', shaders: 'shader packs', settings: 'settings (config, options)' };

async function count(dir, test) {
  try { return (await fsp.readdir(dir, { withFileTypes: true })).filter((e) => !e.name.startsWith('.frost-') && test(e)).length; } catch { return 0; }
}
async function folderSize(dir, signal) {
  let total = 0;
  const stack = [dir];
  while (stack.length) {
    if (signal && signal.aborted) break;
    const d = stack.pop();
    let entries = [];
    try { entries = await fsp.readdir(d, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) stack.push(p);
      else if (e.isFile()) { try { total += (await fsp.stat(p)).size; } catch { /* vanished */ } }
    }
  }
  return total;
}

function register(d) {
  const { ipcMain, dialog, BrowserWindow, shell, getInstaller, instancesRoot, backupsRoot, getJob, setJob, isGameRunning, logLine, describeError, AbortController: AC = AbortController } = d;
  const fail = (error) => ({ ok: false, error });
  const call = async (fn) => {
    try { return { ok: true, ...(await fn()) }; } catch (err) {
      if (err instanceof backup.Cancelled) return { ok: false, cancelled: true };
      logLine(`instances: ${describeError(err)}`);
      return { ok: false, error: err instanceof backup.BackupError ? err.message : describeError(err) };
    }
  };
  const parse = (key) => {
    const m = KEY_RE.exec(String(key));
    if (!m || m[2].includes('..')) throw new backup.BackupError('Unknown instance.');
    const dir = path.join(instancesRoot(), String(key));
    if (!dir.startsWith(instancesRoot() + path.sep)) throw new backup.BackupError('Unknown instance.');
    return { loader: m[1], safe: m[2], dir, bdir: path.join(backupsRoot(), String(key)) };
  };
  const confirm = (e, o) => dialog.showMessageBox(BrowserWindow.fromWebContents(e.sender), { type: 'warning', defaultId: o.buttons.length - 1, cancelId: o.buttons.length - 1, ...o });
  const busy = () => (getJob() ? 'Another job is running. Wait for it to finish.' : isGameRunning() ? 'Close Minecraft first.' : null);
  const stamp = () => new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);

  async function metaFor(key, dir) {
    try { return JSON.parse(await fsp.readFile(path.join(dir, 'frost-instance.json'), 'utf8')); } catch { return null; }
  }

  ipcMain.handle('instances:list', () => call(async () => {
    const found = new Map();
    for (const { mc, loader } of getInstaller().listInstalled()) found.set(`${loader}-${safeId(mc)}`, { mc, loader, installed: true });
    let dirs = [];
    try { dirs = await fsp.readdir(instancesRoot(), { withFileTypes: true }); } catch { /* none yet */ }
    for (const e of dirs) {
      const m = e.isDirectory() && KEY_RE.exec(e.name);
      if (m && !found.has(e.name)) found.set(e.name, { mc: m[2], loader: m[1], installed: false });
    }
    const items = [];
    for (const [key, it] of found) {
      const dir = path.join(instancesRoot(), key);
      const meta = await metaFor(key, dir);
      let hasFolder = false; try { hasFolder = (await fsp.stat(dir)).isDirectory(); } catch { /* not created yet */ }
      items.push({ key, ...it, hasFolder, lastPlayed: meta && meta.lastPlayed || null,
        counts: hasFolder ? {
          worlds: await count(path.join(dir, 'saves'), (x) => x.isDirectory()),
          mods: await count(path.join(dir, 'mods'), (x) => x.isFile() && /\.jar(\.disabled)?$/i.test(x.name)),
          resourcepacks: await count(path.join(dir, 'resourcepacks'), (x) => x.isFile()),
          shaders: await count(path.join(dir, 'shaderpacks'), (x) => x.isFile()),
        } : { worlds: 0, mods: 0, resourcepacks: 0, shaders: 0 } });
    }
    items.sort((a, b) => String(b.lastPlayed || '').localeCompare(String(a.lastPlayed || '')) || a.key.localeCompare(b.key));   // never-played ones last
    return { items };
  }));

  ipcMain.handle('instances:size', (_e, key) => call(async () => ({ bytes: await folderSize(parse(key).dir) })));

  ipcMain.handle('instances:open', (_e, key) => call(async () => {
    const { dir } = parse(key);
    await fsp.mkdir(dir, { recursive: true });
    const err = await shell.openPath(dir);
    if (err) throw new Error(`Could not open the folder: ${err}`);
    return {};
  }));

  const runJob = async (e, id, fn) => {
    const ctrl = new AC();
    setJob({ id, ctrl });
    try { return await fn(ctrl.signal, (p) => { if (!e.sender.isDestroyed()) e.sender.send('backup:progress', p); }); } finally { setJob(null); }
  };

  ipcMain.handle('instances:backup', (e, o) => call(async () => {
    const { dir, bdir, safe, loader } = parse(o && o.key);
    if (getJob()) return fail('Another job is running. Wait for it to finish.');
    const cats = Array.isArray(o.categories) ? o.categories.filter((c) => backup.CATS[c]) : [];
    const outFile = path.join(bdir, `${o.key}-${stamp()}.zip`);
    const r = await runJob(e, 'backup', (signal, onProgress) => backup.createBackup({ instDir: dir, categories: cats, outFile, signal, onProgress, meta: { instance: { key: o.key, loader, mc: o.mc || safe } } }));
    return { name: path.basename(r.file), size: r.size, fileCount: r.fileCount };
  }));

  ipcMain.handle('instances:backups', (_e, key) => call(async () => {
    const { bdir } = parse(key);
    let names = []; try { names = (await fsp.readdir(bdir)).filter((n) => NAME_RE.test(n)); } catch { /* none yet */ }
    const items = [];
    for (const name of names) {
      const file = path.join(bdir, name); const st = await fsp.stat(file).catch(() => null);
      if (!st || !st.isFile()) continue;
      const meta = await backup.readMeta(file);
      items.push({ name, size: st.size, createdAt: (meta && meta.createdAt) || st.mtime.toISOString(), categories: meta ? meta.categories : [], fileCount: meta ? meta.fileCount : null, valid: Boolean(meta) });
    }
    items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    return { items };
  }));

  const checkName = async (bdir, name) => {
    if (typeof name !== 'string' || !NAME_RE.test(name)) throw new backup.BackupError('Invalid backup name.');
    if (!(await fsp.readdir(bdir).catch(() => [])).includes(name)) throw new backup.BackupError('That backup is not there anymore.');
    return path.join(bdir, name);
  };

  ipcMain.handle('instances:restore', (e, o) => call(async () => {
    const { dir, bdir } = parse(o && o.key);
    const why = busy(); if (why) return fail(why);
    const file = await checkName(bdir, o.name);
    const info = await backup.inspect(file);
    const cats = (Array.isArray(o.categories) ? o.categories : []).filter((c) => info.categories.includes(c));
    if (!cats.length) return fail('Choose something that is in this backup.');
    const res = await confirm(e, {
      buttons: ['Restore', 'Cancel'], title: 'Restore backup',
      message: `Restore ${cats.map((c) => CAT_LABEL[c]).join(', ')} from this backup?`,
      detail: `The current ${cats.map((c) => CAT_LABEL[c]).join(', ')} in this instance are not deleted: they are moved into a hidden folder named .frost-before-restore-... inside the instance, and the backup's files take their place. Anything created after the backup (for example a new world) is moved there too.`,
    });
    if (res.response !== 0) return { cancelled: true };
    const r = await runJob(e, 'restore', (signal, onProgress) => backup.restoreBackup({ file, instDir: dir, categories: cats, signal, onProgress }));
    return { restored: r.restored, keptOldIn: r.keptOldIn, ignored: r.ignored };
  }));

  ipcMain.handle('instances:deleteBackup', (e, o) => call(async () => {
    const { bdir } = parse(o && o.key);
    const file = await checkName(bdir, o.name);
    const res = await confirm(e, { buttons: ['Delete backup', 'Cancel'], title: 'Delete backup', message: `Delete the backup ${o.name}?`, detail: 'Only this backup file is deleted. The instance itself is not touched.' });
    if (res.response !== 0) return { cancelled: true };
    await fsp.unlink(file);
    return {};
  }));

  ipcMain.handle('instances:delete', (e, o) => call(async () => {
    const { dir, bdir, loader, safe } = parse(o && o.key);
    const why = busy(); if (why) return fail(why);
    const worlds = await count(path.join(dir, 'saves'), (x) => x.isDirectory());
    const mods = await count(path.join(dir, 'mods'), (x) => x.isFile());
    const size = await folderSize(dir);
    const res = await confirm(e, {
      buttons: ['Back up everything, then delete', 'Delete without backup', 'Cancel'], title: 'Delete instance',
      message: `Delete the whole instance ${o.key}?`,
      detail: `This removes its folder: ${worlds} world${worlds === 1 ? '' : 's'}, ${mods} mod file${mods === 1 ? '' : 's'}, resource and shader packs, screenshots, settings and logs (${(size / 1048576).toFixed(0)} MB). The downloaded Minecraft version stays installed. Backups are kept.`,
    });
    if (res.response === 2) return { cancelled: true };
    let backedUp = null;
    if (res.response === 0 && size > 0) {
      const outFile = path.join(bdir, `${o.key}-${stamp()}-before-delete.zip`);
      const r = await runJob(e, 'backup', (signal, onProgress) => backup.createBackup({ instDir: dir, categories: Object.keys(backup.CATS), outFile, signal, onProgress, meta: { instance: { key: o.key, loader, mc: o.mc || safe } } }));
      backedUp = path.basename(r.file);
    }
    await fsp.rm(dir, { recursive: true, force: true });
    return { backedUp };
  }));
}

// Remember which version/loader an instance folder is for, and when it was last played.
async function touch(instDir, meta) {
  try {
    await fsp.mkdir(instDir, { recursive: true });
    await fsp.writeFile(path.join(instDir, 'frost-instance.json'), JSON.stringify({ ...meta, lastPlayed: new Date().toISOString() }, null, 2));
  } catch { /* never block playing because of this */ }
}

module.exports = { register, touch, folderSize };
