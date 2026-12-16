// Renzo Client - Electron main process.
// Launcher logic (network, files, Minecraft) lives here and in later modules, never in the renderer.
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const splash = require('./splash');
const { checkForUpdates } = require('./updater');
let updateGate = Promise.resolve('none');   // resolves when the start-up update check is over
const fs = require('fs');
const os = require('os');
const profiles = require('./profiles');
const java = require('./java');
const settings = require('./settings');
const { createInstaller, Cancelled } = require('./install');
const launch = require('./launch');
const { createModrinth } = require('./modrinth');
const modrinthIpc = require('./modrinth-ipc');
const instances = require('./instances-ipc');
const instanceFiles = require('./instance-files');
const frostMod = require('./frost-mod');
const crash = require('./crash');
const serversIpc = require('./servers-ipc');
const perfIpc = require('./performance-ipc');
const { createFabric } = require('./fabric');
const { createPresence } = require('./rpc');
const playtimeStore = require('./playtime');
const javaAuto = require('./javaauto');
const sysboost = require('./sysboost').create({ file: path.join(app.getPath('userData'), 'sysboost.json'), log: (m) => logLine(m) });

// Keep all launcher data in one clear place (no admin rights needed).
function dataDir() {
  if (process.platform === 'win32') return path.join(process.env.LOCALAPPDATA || app.getPath('appData'), 'FrostClient');
  return path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'FrostClient');
}
app.setPath('userData', dataDir());

const MANIFEST_URL = 'https://launchermeta.mojang.com/mc/game/version_manifest_v2.json';
const CACHE_MS = 10 * 60 * 1000;
const TIMEOUT_MS = 15000;
let manifestCache = null;
const versionUrls = new Map(); // id -> { url, sha1 } of Mojang's version file (kept in the main process)

const gotLock = app.requestSingleInstanceLock();      // two launchers writing the same files would corrupt them
if (!gotLock) app.quit();
app.on('second-instance', () => {
  const w = BrowserWindow.getAllWindows()[0];
  if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
});

let closing = false;
function createWindow() {
  const win = new BrowserWindow({
    width: 1180,
    height: 720,
    minWidth: 900,
    minHeight: 560,
    backgroundColor: '#0b1118',
    show: false,                 // shown once the first page is painted: no white flash, feels faster
    title: 'Renzo Client',
    frame: false,
    icon: path.join(__dirname, 'assets', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,         // saves memory and start-up work: there is nothing to spell-check
    },
  });
  win.once('ready-to-show', () => updateGate.then((r) => { if (r !== 'installing') splash.finish(() => { if (!win.isDestroyed()) win.show(); }); }));
  win.once('show', () => splash.closeSoon());   // also covers the 4 second fallback below
  updateGate.then((r) => { if (r !== 'installing') setTimeout(() => { if (!win.isDestroyed() && !win.isVisible()) win.show(); }, 4000); });   // never stay hidden if the event is missed
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.on('close', (e) => {                              // do not close in the middle of a download, backup or game
    if (closing) return;
    const what = job ? 'work' : runner.running ? 'game' : null;
    if (!what) return;
    e.preventDefault();
    dialog.showMessageBox(win, {
      type: 'warning', buttons: ['Keep open', 'Close anyway'], defaultId: 0, cancelId: 0, title: 'Renzo Client',
      message: what === 'game' ? 'Minecraft is still running.' : 'A download, backup or restore is still running.',
      detail: what === 'game' ? 'Closing Renzo Client may close the game too, and unsaved progress could be lost.' : 'It will be stopped and half-finished files are cleaned up.',
    }).then((r) => { if (r.response === 1) { closing = true; if (job) job.ctrl.abort(); setTimeout(() => win.close(), job ? 900 : 0); } });
  });
  // The launcher never opens arbitrary pages or windows.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

async function fetchManifest(force) {
  const now = Date.now();
  if (!force && manifestCache && now - manifestCache.fetchedAt < CACHE_MS) {
    return { ok: true, ...manifestCache, fromCache: true };
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(MANIFEST_URL, {
      signal: ctrl.signal,
      headers: { 'User-Agent': `FrostClient/${app.getVersion()}` },
    });
    if (!res.ok) throw new Error(`Mojang metadata server answered HTTP ${res.status}.`);
    const data = await res.json();
    if (!data || !Array.isArray(data.versions)) throw new Error('Unexpected metadata format.');
    versionUrls.clear();
    for (const v of data.versions) if (java.isAllowedMojangUrl(v.url) && /^[0-9a-f]{40}$/.test(String(v.sha1))) versionUrls.set(v.id, { url: v.url, sha1: v.sha1 });
    manifestCache = {
      fetchedAt: now,
      latest: data.latest,
      versions: data.versions.map((v) => ({ id: v.id, type: v.type, releaseTime: v.releaseTime })),
    };
    return { ok: true, ...manifestCache, fromCache: false };
  } catch (err) {
    const error = err.name === 'AbortError' ? 'The request timed out.' : String(err.message || err);
    return { ok: false, error };
  } finally {
    clearTimeout(timer);
  }
}

// ---- Update pill. Windows / AppImage update themselves at start-up (updater.js); a Linux .deb is handled by debupdate.js.
const debUpdate = require('./debupdate');
let debUpd = null;
const getDebUpd = () => {
  if (!debUpdate.isDebInstall(app)) return null;
  return debUpd || (debUpd = debUpdate.createDebUpdater({
    version: app.getVersion(), dir: path.join(app.getPath('userData'), 'updates'), repo: debUpdate.readRepo(process.resourcesPath), userAgent: `RenzoClient/${app.getVersion()}`,
    send: (s) => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('update:state', s); },
    relaunch: () => { app.relaunch(); app.exit(0); }, openFolder: (f) => { shell.showItemInFolder(f); },
  }));
};
ipcMain.handle('update:get', () => { const u = getDebUpd(); return u ? u.get() : { status: 'idle', current: app.getVersion() }; });
ipcMain.handle('update:check', async () => { const u = getDebUpd(); return u ? u.check(true) : { status: 'unavailable', manual: true, current: app.getVersion(), message: 'This install updates itself when the launcher starts.' }; });
ipcMain.handle('update:download', async () => { const u = getDebUpd(); return u ? u.download() : { ok: false, message: 'Not supported here.' }; });
ipcMain.handle('update:install', async () => { const u = getDebUpd(); return u ? u.install() : { ok: false, message: 'Not supported here.' }; });

ipcMain.handle('sys:driverPage', async (_e, vendor) => {
  const url = require('./sysboost').DRIVER_PAGES[vendor];
  if (!url) return { ok: false, error: 'Unknown vendor.' };
  try { await shell.openExternal(url); return { ok: true }; } catch (err) { return { ok: false, error: err.message }; }
});
ipcMain.handle('sys:info', () => ({ ok: true, supported: sysboost.supported(), enabled: settings.read().sysBoost }));
ipcMain.handle('sys:undo', async () => { await sysboost.restorePower(); await sysboost.removeGpu(); await settings.set({ sysBoost: false }); return { ok: true }; });
sysboost.restorePower().catch(() => {});   // the launcher was closed while the game ran: put the old power plan back

ipcMain.handle('app:openLink', async (_e, url) => {
  if (!require('./links').isAllowedLink(url)) return { ok: false, error: 'That link is not allowed.' };
  try { await shell.openExternal(String(url)); return { ok: true }; } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('app:info', () => ({
  name: 'Renzo Client',
  version: app.getVersion(),
  platform: process.platform,
  arch: process.arch,
  electron: process.versions.electron,
  totalMemMB: Math.round(os.totalmem() / 1048576),
  dataDir: app.getPath('userData'),
}));

// Custom title bar controls (the window has no native frame).
ipcMain.on('win:control', (e, action) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win) return;
  if (action === 'minimize') win.minimize();
  else if (action === 'maximize') (win.isMaximized() ? win.unmaximize() : win.maximize());
  else if (action === 'close') win.close();
});

ipcMain.handle('versions:get', (_e, force) => fetchManifest(Boolean(force)));

const reportScan = () => {
  const bad = java.scanReport().errors;
  if (bad.length) logLine(`java scan: could not run ${bad.map((b) => `${b.path} (${b.error})`).join('; ')}`);
};
ipcMain.handle('java:detect', async (_e, force) => {
  try { const runtimes = await java.detect(Boolean(force)); reportScan(); return { ok: true, runtimes, problems: java.scanReport().errors }; } catch (err) { console.error('java detect:', err.message); return { ok: false, error: 'Could not scan for Java.' }; }
});
ipcMain.handle('java:required', async (_e, id) => {
  if (typeof id !== 'string' || id.length > 64) return { ok: false, error: 'Invalid version.' };
  try {
    if (!versionUrls.has(id)) { const m = await fetchManifest(false); if (!m.ok) return { ok: false, error: m.error }; }
    const entry = versionUrls.get(id);
    const url = entry && entry.url;
    if (!url) return { ok: false, error: `Minecraft ${id} was not found in Mojang's list.` };
    return { ok: true, id, ...(await java.fetchRequired(id, url, `FrostClient/${app.getVersion()}`)) };
  } catch (err) {
    return { ok: false, error: err.name === 'AbortError' ? 'The request timed out.' : String(err.message || err) };
  }
});

// ---- small log file (no secrets are ever written to it) ----
function logLine(text) {
  try {
    const dir = path.join(app.getPath('userData'), 'logs');
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'frost.log'), `${new Date().toISOString()} ${text}\n`);
  } catch { /* logging must never break the app */ }
}
// fetch() hides the real reason inside err.cause, so dig it out.
function describeError(err) {
  if (!err) return 'Unknown error';
  const cause = err.cause && (err.cause.code || err.cause.message);
  return `${err.message || String(err)}${cause ? ` (${cause})` : ''}`;
}

const playtime = playtimeStore.create({ file: path.join(app.getPath('userData'), 'playtime.json') });
ipcMain.handle('playtime:get', () => ({ ok: true, ...playtime.summary() }));

const rpc = createPresence({
  onLog: (message) => {
    console.info(`[Discord RPC] ${message}`);
    logLine(`discord rpc: ${message}`);
  },
  onError: (message) => {
    console.error(`[Discord RPC] ${message}`);
    logLine(`discord rpc error: ${message}`);
  },
});

// ---- Minecraft install (one job at a time) ----
let installer = null;
const getInstaller = () => installer || (installer = createInstaller({ root: path.join(app.getPath('userData'), 'minecraft'), userAgent: `FrostClient/${app.getVersion()}` }));
let job = null;
let fabric = null;
const getFabric = () => fabric || (fabric = createFabric({ installer: getInstaller() }));
const LOADERS = new Set(['vanilla', 'fabric']);

ipcMain.handle('loader:info', async (_e, id) => {
  if (typeof id !== 'string' || id.length > 64) return { ok: false, error: 'Invalid version.' };
  try { return await getFabric().info(id); } catch (err) { return { ok: false, error: describeError(err) }; }
});

ipcMain.handle('install:status', (_e, id, loader = 'vanilla') => {
  try {
    if (!LOADERS.has(loader)) return { ok: false, error: 'Unknown loader.' };
    if (loader === 'fabric') {
      const m = getInstaller().findLoaderInstall(id, 'fabric');
      return { ok: true, installed: Boolean(m), loaderVersion: m ? m.loader.version : null, running: job ? job.id : null };
    }
    return { ok: true, installed: Boolean(getInstaller().installed(id)), running: job ? job.id : null };
  } catch { return { ok: false, error: 'Invalid version.' }; }
});

ipcMain.handle('install:start', async (e, id, loader = 'vanilla') => {
  if (!LOADERS.has(loader)) return { ok: false, error: 'Unknown loader.' };
  if (job) return { ok: false, error: `Minecraft ${job.id} is already being installed.` };
  if (typeof id !== 'string' || id.length > 64) return { ok: false, error: 'Invalid version.' };
  job = { id, ctrl: new AbortController() };
  try {
    if (!versionUrls.has(id)) { const m = await fetchManifest(false); if (!m.ok) return { ok: false, error: `Could not reach Mojang: ${m.error}` }; }
    const entry = versionUrls.get(id);
    if (!entry) return { ok: false, error: `Minecraft ${id} was not found in Mojang's list.` };
    const opts = { signal: job.ctrl.signal, onProgress: (p) => { if (!e.sender.isDestroyed()) e.sender.send('install:progress', p); } };
    const inst = getInstaller();
    let marker = null;
    if (loader === 'vanilla' || !inst.installed(id)) marker = await inst.install(id, entry, opts);   // Fabric sits on top of vanilla
    let loaderVersion = null;
    if (loader === 'fabric') { const f = await getFabric().install(id, opts); loaderVersion = f.loaderVersion; }
    // Java: fetch the Java this version needs together with the game (checked download, kept for next time). A failure here is not fatal:
    // launching tries again and says what went wrong.
    try {
      const cur = loader === 'fabric' ? inst.findLoaderInstall(id, 'fabric') : inst.installed(id);
      const cfg = settings.read();
      const want = cfg.javaPath || !cur ? null : javaAuto.recommendedMajor(cur.javaMajor);
      if (want) {
        const have = (await java.detect(false)).some((r) => r.major === want);
        if (!have) {
          const send = (phase, extra = {}) => { if (!e.sender.isDestroyed()) e.sender.send('install:progress', { id, phase, filesDone: 0, filesTotal: 0, bytesDone: 0, bytesTotal: 0, ...extra }); };
          let last = -1; send(`Downloading Java ${want}`);
          const got = await javaAuto.ensure({ major: want, dir: path.join(app.getPath('userData'), 'java'), userAgent: `RenzoClient/${app.getVersion()}`,
            onProgress: (pr) => { const pct = Math.floor(pr * 100); if (pct !== last) { last = pct; send(`Downloading Java ${want}: ${pct}%`, { bytesDone: pct, bytesTotal: 100 }); } } });
          if (got.ok) { logLine(`java ${got.major} ready at ${got.path}`); await java.detect(true); } else logLine(`java ${want} download skipped: ${got.error}`);
        }
      }
    } catch (je) { logLine(`java after install skipped: ${describeError(je)}`); }
    return loader === 'fabric' ? { ok: true, files: marker ? marker.files : 0, loaderVersion } : { ok: true, files: marker.files };
  } catch (err) {
    if (err instanceof Cancelled) return { ok: false, cancelled: true };
    const detail = describeError(err);
    logLine(`install ${id} failed: ${detail}${err && err.stack ? `\n${err.stack}` : ''}`);
    console.error('install error:', detail);
    return { ok: false, error: detail.length > 300 ? `${detail.slice(0, 300)}...` : detail };
  } finally { job = null; }
});

ipcMain.handle('install:cancel', () => { if (job) job.ctrl.abort(); return { ok: true }; });

// ---- Modrinth: browse, install, manage mods and resource packs ----
let modrinth = null;
const getMr = () => modrinth || (modrinth = createModrinth({ installer: getInstaller(), root: getInstaller().root }));
modrinthIpc.register({
  ipcMain, dialog, BrowserWindow, getInstaller, getMr, getFabric,
  getVersionEntry: async (id) => { const r = await fetchManifest(false); return r.ok ? versionUrls.get(id) || null : null; },
  logLine, describeError, Cancelled,
  instancesRoot: () => path.join(app.getPath('userData'), 'instances'),
  getJob: () => job, setJob: (j) => { job = j; }, isGameRunning: () => runner.running,
});

// ---- Content Browser (Modrinth + CurseForge) ----
require('./content-ipc').register({
  ipcMain, app, dialog, BrowserWindow, getInstaller, getMr, logLine, describeError, Cancelled,
  instancesRoot: () => path.join(app.getPath('userData'), 'instances'),
  getJob: () => job, setJob: (j) => { job = j; }, isGameRunning: () => runner.running,
});

// ---- Launch Minecraft (offline profile; one game at a time) ----
const runner = new launch.GameRunner();
let lastStatus = null;
let gameStartedAt = null;
ipcMain.handle('game:state', () => lastStatus);
ipcMain.handle('game:stop', () => ({ ok: runner.stop() }));
ipcMain.handle('game:launch', async (e, id, profileId, loader = 'vanilla', modpackKey = null) => {
  try {
    if (!LOADERS.has(loader)) return { ok: false, error: 'Unknown loader.' };
    if (runner.running) return { ok: false, error: 'Minecraft is already running.' };
    const inst = getInstaller();
    const modpack = modpackKey ? await getMr().getModpack(path.join(app.getPath('userData'), 'instances'), modpackKey) : null;
    if (modpack && (modpack.mc !== id || modpack.loader !== loader)) return { ok: false, error: 'This modpack does not match the selected Minecraft runtime.' };
    let marker = null;
    try { marker = loader === 'fabric' ? inst.findLoaderInstall(id, 'fabric') : inst.installed(id); } catch { return { ok: false, error: 'Invalid version.' }; }
    if (!marker) return { ok: false, error: loader === 'fabric' ? `Fabric is not installed for Minecraft ${id} yet.` : `Minecraft ${id} is not installed yet.` };
    const profile = profiles.getProfile(profileId);
    if (!profile) return { ok: false, error: 'Create a local profile first.' };
    const cfg = settings.read();
    // Fabric: if the loader is not the newest stable one any more, update it first (quietly; offline or any error just keeps the old one).
    if (loader === 'fabric' && marker.loader && marker.loader.version) {
      try {
        const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 15000);
        const newest = await getFabric().latest(id, ctrl.signal); clearTimeout(timer);
        if (newest && newest !== marker.loader.version) {
          if (!e.sender.isDestroyed()) e.sender.send('game:status', { state: 'preparing', message: `Updating Fabric loader to ${newest}` });
          await getFabric().install(id, { loaderVersion: newest });
          marker = inst.findLoaderInstall(id, 'fabric') || marker;
          logLine(`fabric loader updated to ${newest}`);
        }
      } catch (fe) { logLine(`fabric loader update skipped: ${describeError(fe)}`); }
    }
    // Java: use the recommended newest safe Java for this game (25 for 1.20.5+ / 26.x, 21 for 1.18-1.20.4). It is downloaded once
    // and its build is refreshed weekly. A Java picked by hand in Settings is never replaced. Any failure keeps what is there.
    const wantJava = cfg.javaPath ? null : javaAuto.recommendedMajor(marker.javaMajor);
    if (wantJava) {
      try {
        const have = (await java.detect(false)).some((r) => r.major === wantJava);
        if (!have) e.sender.send('game:status', { state: 'preparing', message: `Getting Java ${wantJava} ready (first time only)` });
        const up = await javaAuto.ensure({ major: wantJava, dir: path.join(app.getPath('userData'), 'java'), userAgent: `RenzoClient/${app.getVersion()}`, refresh: true });
        if (up.ok && (!have || up.updated)) { logLine(`java ${up.major} ${up.updated ? 'updated' : 'ready'} at ${up.path}`); await java.detect(true); }
        else if (!up.ok) logLine(`java ${wantJava} update skipped: ${up.error}`);
      } catch (je) { logLine(`java update skipped: ${describeError(je)}`); }
    }
    let runtimes = await java.detect(false);
    let pick = launch.chooseJava(runtimes, cfg.javaPath, marker.javaMajor, wantJava);
    if (!pick.ok) {                                   // the list may be stale or incomplete: look again before giving up
      runtimes = await java.detect(true);
      pick = launch.chooseJava(runtimes, cfg.javaPath, marker.javaMajor, wantJava);
    }
    let autoJavaErr = '';
    if (!pick.ok) {                                   // no suitable Java on this PC: get the right one once (checked download, kept for next time)
      const need = marker.javaMajor;
      const tell = (message) => { if (!e.sender.isDestroyed()) e.sender.send('game:status', { state: 'preparing', message }); };
      tell(`Getting Java ${need} ready (first time only)`);
      let lastPct = -1;
      const got = await javaAuto.ensure({ major: need, dir: path.join(app.getPath('userData'), 'java'), userAgent: `RenzoClient/${app.getVersion()}`,
        onProgress: (p) => { const pct = Math.floor(p * 100); if (pct !== lastPct) { lastPct = pct; tell(`Downloading Java ${need}: ${pct}%`); } } });
      if (got.ok) { logLine(`java ${got.major} ready at ${got.path}`); runtimes = await java.detect(true); pick = launch.chooseJava(runtimes, null, need); }
      else { autoJavaErr = got.error; logLine(`auto java: ${got.error}`); }
    }
    if (!pick.ok) {
      reportScan();
      const found = runtimes.length ? runtimes.map((r) => `Java ${r.major} (${r.path})`).join(', ') : 'none';
      const bad = java.scanReport().errors.map((b) => `${b.path} (${b.error})`);
      return { ok: false, error: `${pick.error} Found on this PC: ${found}.${autoJavaErr ? ` ${autoJavaErr}` : ''}${bad.length ? ` Could not run: ${bad.join(', ')}.` : ''}` };
    }
    const root = inst.root;
    const missing = marker.classpath.map((rel) => path.join(root, rel)).filter((f) => !fs.existsSync(f));
    if (missing.length) return { ok: false, error: 'Some game files are missing. Install this version again.' };
    const vfile = marker.loader ? path.join(root, 'versions', marker.id, `${marker.id}.merged.json`) : path.join(root, 'versions', id, `${id}.json`);
    const vjson = JSON.parse(fs.readFileSync(vfile, 'utf8'));
    const safe = id.replace(/[^A-Za-z0-9._-]/g, '_');
    const gameDir = modpack ? modpack.gameDirPath : path.join(app.getPath('userData'), 'instances', `${loader}-${safe}`);
    await instances.touch(gameDir, { mc: id, loader });   // remembers which version/loader this folder is for
    if (!modpack) {
      try {   // Fabric launch: put the Renzo mod (Right Shift menu) and Fabric API into the instance. Never blocks the launch.
        const fm = await frostMod.prepare({ gameDir, mc: id, loader, appDir: __dirname, getMr, getJob: () => job, setJob: (j) => { job = j; }, logLine });
        logLine(`frost mod: ${JSON.stringify(fm)}`);
      } catch (modErr) { logLine(`frost mod: ${describeError(modErr)}`); }
      try {
        await require('./ingame-skin').prepare({
          gameDir, mc: id, loader, profile, skinDir: path.join(app.getPath('userData'), 'skins'), capeDir: path.join(app.getPath('userData'), 'capes'),
          cropFrame: async (buf, w, hgt) => require('electron').nativeImage.createFromBuffer(buf).crop({ x: 0, y: 0, width: w, height: hgt }).toPNG(), userData: app.getPath('userData'), auto: true,
          dialog, parent: BrowserWindow.fromWebContents(e.sender), getMr, getJob: () => job, setJob: (j) => { job = j; }, logLine,
        });
      } catch (skinErr) { logLine(`in-game skin: ${describeError(skinErr)}`); }
    }
    const cmd = launch.buildCommand({ root, vjson, marker, gameDir, playerName: profile.name, memoryMB: cfg.memoryMB, javaPath: pick.runtime.path, javaMajor: pick.runtime.major, tune: cfg.fastFlags, launcherVersion: app.getVersion() });
    const send = (st) => {
      lastStatus = st;
      if (st.state === 'starting') {
        gameStartedAt = Date.now();
        try { fs.unlinkSync(path.join(gameDir, 'renzo', 'presence.json')); } catch (_) { /* no old file */ }   // so last session's server is never shown
        rpc.game(id, gameStartedAt, { player: profile.name, gameDir });
      } else if (st.state === 'running') { rpc.game(id, gameStartedAt || Date.now(), { player: profile.name, gameDir }); playtime.start(path.basename(gameDir)); }
      else if (st.state === 'exited' || st.state === 'crashed' || st.state === 'failed') { rpc.idle(); gameStartedAt = null; playtime.stop(); sysboost.restorePower().catch(() => {}); }
      if (st.state === 'crashed' || st.state === 'failed') logLine(`game ${id} ${st.state}: ${st.message || ''}`);
      if (!e.sender.isDestroyed()) e.sender.send('game:status', st);
    };
    if (cfg.sysBoost) { try { const sb = await sysboost.start(pick.runtime.path); if (sb.applied.length) logLine(`sysboost applied: ${sb.applied.join(', ')}`); } catch (se) { logLine(`sysboost skipped: ${describeError(se)}`); } }
    return runner.start({ boost: cfg.fastFlags, command: cmd.command, args: cmd.args, cwd: gameDir, logFile: path.join(app.getPath('userData'), 'logs', `game-${loader}-${safe}.log`), id, onStatus: send });
  } catch (err) {
    logLine(`launch ${id} failed: ${describeError(err)}`);
    return { ok: false, error: describeError(err) };
  }
});

instances.register({
  ipcMain, dialog, BrowserWindow, shell, getInstaller, logLine, describeError,
  instancesRoot: () => path.join(app.getPath('userData'), 'instances'),
  backupsRoot: () => path.join(app.getPath('userData'), 'backups'),
  getJob: () => job, setJob: (j) => { job = j; }, isGameRunning: () => runner.running,
});

instanceFiles.register({
  ipcMain, dialog, BrowserWindow, shell, logLine, describeError,
  instancesRoot: () => path.join(app.getPath('userData'), 'instances'),
  isGameRunning: () => runner.running,
});

perfIpc.register({
  ipcMain, getInstaller, getMr, logLine, describeError,
  instancesRoot: () => path.join(app.getPath('userData'), 'instances'),
  isGameRunning: () => runner.running,
});

// ---- Servers: saved list; status is only checked when the user asks ----
serversIpc.register({ ipcMain, dialog, BrowserWindow, logLine, describeError, file: () => path.join(app.getPath('userData'), 'servers.json') });

// ---- Crash Analyzer (reads logs only; nothing is uploaded) ----
const crashDirs = () => ({ instancesRoot: path.join(app.getPath('userData'), 'instances'), logsRoot: path.join(app.getPath('userData'), 'logs') });
const crashCall = async (fn) => { try { return { ok: true, ...(await fn()) }; } catch (err) { logLine(`crash analyzer: ${describeError(err)}`); return { ok: false, error: describeError(err) }; } };
ipcMain.handle('crash:list', () => crashCall(async () => ({ items: await crash.list(crashDirs()) })));
ipcMain.handle('crash:analyze', (_e, id) => crashCall(async () => {
  const report = await crash.analyzeFile(id, crashDirs());
  return { report, summary: crash.summary({ report, app: { version: app.getVersion() }, system: `${process.platform} ${process.arch}` }) };
}));
ipcMain.handle('crash:export', (_e, id) => crashCall(async () => {
  const report = await crash.analyzeFile(id, crashDirs());
  const dir = path.join(app.getPath('userData'), 'diagnostics');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `diagnostic-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.txt`);
  fs.writeFileSync(file, crash.summary({ report, app: { version: app.getVersion() }, system: `${process.platform} ${process.arch}` }));
  return { file };
}));
ipcMain.handle('crash:openLogs', () => crashCall(async () => {
  const dir = crashDirs().logsRoot; fs.mkdirSync(dir, { recursive: true });
  const err = await shell.openPath(dir); if (err) throw new Error(`Could not open the folder: ${err}`);
  return {};
}));

profiles.register(ipcMain);
settings.register(ipcMain);

process.on('uncaughtException', (err) => { logLine(`uncaught error: ${(err && err.stack) || err}`); });
process.on('unhandledRejection', (err) => { logLine(`unhandled rejection: ${(err && err.stack) || err}`); });
ipcMain.on('app:log', (_e, text) => logLine(`window: ${String(text).slice(0, 500)}`));

if (gotLock) app.whenReady().then(() => {
  // Warm up while the window loads: the Java list and Mojang's version list are ready (cached) when the pages ask for them.
  try { java.detect(false).then(() => { try { reportScan(); } catch { /* ignore */ } }).catch(() => {}); } catch { /* ignore */ }
  try { fetchManifest(false).catch(() => {}).then(() => splash.step('Loading Minecraft versions', 90)); } catch { /* ignore */ }
  logLine('Electron is ready; starting Discord Rich Presence.');
  rpc.start();
  splash.open();
  splash.step('Starting Renzo Client', 10);
  updateGate = checkForUpdates({ app, splash });
  createWindow();
  setTimeout(() => { const u = getDebUpd(); if (u) u.check(false).catch(() => {}); }, 4000);   // .deb: look for a newer release a few seconds after start
});
let rpcShutdownStarted = false;
app.on('before-quit', (e) => {
  playtime.stop();
  if (rpcShutdownStarted) return;
  e.preventDefault();
  rpcShutdownStarted = true;
  rpc.stop()
    .catch((err) => logLine(`discord rpc shutdown: ${describeError(err)}`))
    .finally(() => app.quit());
});
app.on('window-all-closed', () => app.quit());
