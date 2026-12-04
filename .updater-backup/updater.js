'use strict';
// Frost Client updater (main process).
// Windows (and Linux AppImage): electron-updater checks the GitHub Release, the user presses Update, the file is
// downloaded and its SHA-512 is verified by electron-updater, then "Restart and update" installs it.
// Linux .deb: a deb cannot update itself, so we only tell the user a newer version exists and open the download page.
// Nothing is checked in the background: one check ~15 s after start, and when the user clicks the version label.
const https = require('https');

const NAME_RE = /^[A-Za-z0-9._-]+$/;

function parseVer(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(v || ''));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
function isNewer(a, b) { // is version a newer than b?
  const x = parseVer(a), y = parseVer(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) { if (x[i] !== y[i]) return x[i] > y[i]; }
  return false;
}
const shortMsg = (e) => String((e && e.message) || e || 'unknown error').split('\n')[0].slice(0, 160);
function friendly(e) {
  const m = shortMsg(e);
  if (/404|Cannot find|latest\.yml|No published versions/i.test(m)) return 'No published release was found yet.';
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|network|timed out/i.test(m)) return 'Could not reach GitHub. Check your internet and try again.';
  return `Update check failed: ${m}`;
}

function httpGetJson(url, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.hostname !== 'api.github.com') return reject(new Error('Blocked host'));
    const req = https.get(url, { headers: { 'User-Agent': 'FrostClient-Updater', Accept: 'application/vnd.github+json' }, timeout: timeoutMs }, (res) => {
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`GitHub answered ${res.statusCode}`)); }
      let size = 0; const chunks = [];
      res.on('data', (c) => { size += c.length; if (size > 1048576) { req.destroy(new Error('Reply too large')); return; } chunks.push(c); });
      res.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (e) { reject(e); } });
    });
    req.on('timeout', () => req.destroy(new Error('timed out')));
    req.on('error', reject);
  });
}

function createUpdater(d) {
  const platform = d.platform || process.platform;
  const env = d.env || process.env;
  const cfg = d.config || {};
  const get = d.httpGetJson || httpGetJson;
  let state = { status: 'idle', current: d.app.getVersion(), version: null, progress: 0, message: '', mode: null, url: null, manual: false };
  let working = false;
  let au = null;

  const mode = () => ((platform === 'win32' || env.APPIMAGE) ? 'auto' : 'link');
  const configured = () => NAME_RE.test(cfg.owner || '') && NAME_RE.test(cfg.repo || '') && !/^YOUR_/i.test(cfg.owner) && !/^YOUR_/i.test(cfg.repo);
  const releasePage = () => `https://github.com/${cfg.owner}/${cfg.repo}/releases/latest`;

  function push() {
    try {
      const w = d.getWindow && d.getWindow();
      if (w && !w.isDestroyed() && !w.webContents.isDestroyed()) w.webContents.send('update:state', state);
    } catch (_) { /* window closing */ }
  }
  function setState(patch) { state = { ...state, ...patch }; push(); return state; }
  // A silent (automatic) check never shows "up to date" or errors: only a real update is shown.
  function finish(status, message) {
    working = false;
    return setState({ status: state.manual ? status : 'idle', message: message || '' });
  }

  function loadUpdater() {
    if (au) return au;
    au = (d.loadAutoUpdater || (() => require('electron-updater').autoUpdater))();
    au.autoDownload = false;
    au.autoInstallOnAppQuit = false;
    au.allowPrerelease = false;
    au.allowDowngrade = false;
    au.on('update-available', (info) => { working = false; setState({ status: 'available', version: info && info.version, progress: 0, message: '' }); });
    au.on('update-not-available', () => finish('uptodate', ''));
    au.on('download-progress', (p) => setState({ status: 'downloading', progress: Math.max(0, Math.min(100, Math.round((p && p.percent) || 0))) }));
    au.on('update-downloaded', (info) => { working = false; setState({ status: 'ready', version: (info && info.version) || state.version, progress: 100, message: '' }); });
    au.on('error', (e) => { if (state.status === 'downloading') { setState({ manual: true }); } finish('error', friendly(e)); });
    return au;
  }

  async function check(manual) {
    if (working || ['downloading', 'ready'].includes(state.status)) return state;
    setState({ manual: Boolean(manual), message: '' });
    if (!d.app.isPackaged && !d.allowDev) return finish('unavailable', 'Updates only work in the installed app, not in development.');
    if (!configured()) return finish('unavailable', 'Updates are not set up yet (GitHub repository is missing in package.json).');
    working = true;
    setState({ status: 'checking', mode: mode() });
    try {
      if (mode() === 'auto') {
        await loadUpdater().checkForUpdates(); // result arrives through the events above
        if (working) finish('uptodate', ''); // safety net if no event came
      } else {
        const rel = await get(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}/releases/latest`);
        if (isNewer(rel && rel.tag_name, state.current)) {
          working = false;
          setState({ status: 'available', version: String(rel.tag_name).replace(/^v/, ''), url: releasePage(), message: '' });
        } else finish('uptodate', '');
      }
    } catch (e) { finish('error', friendly(e)); }
    return state;
  }

  async function download() {
    if (state.status !== 'available') return { ok: false, message: 'There is no update to download.' };
    if (mode() !== 'auto') return openPage();
    setState({ status: 'downloading', progress: 0, manual: true });
    try { await loadUpdater().downloadUpdate(); } catch (e) { finish('error', friendly(e)); }
    return { ok: true };
  }

  function install() {
    if (state.status !== 'ready') return { ok: false, message: 'The update is not downloaded yet.' };
    if (d.isBusy && d.isBusy()) return { ok: false, message: 'Close Minecraft (or wait for the install to finish), then try again.' };
    try { loadUpdater().quitAndInstall(true, true); return { ok: true }; } catch (e) { return { ok: false, message: shortMsg(e) }; }
  }

  async function openPage() {
    const url = releasePage();
    if (!configured() || !url.startsWith(`https://github.com/${cfg.owner}/${cfg.repo}/`)) return { ok: false, message: 'No download page is set up.' };
    try { await d.shell.openExternal(url); return { ok: true }; } catch (e) { return { ok: false, message: shortMsg(e) }; }
  }

  return { check, download, install, openPage, getState: () => state, isNewer };
}

function register(ipcMain, deps) {
  let config = deps.config;
  if (!config) { try { config = (require('./package.json').build.publish || [])[0] || {}; } catch (_) { config = {}; } }
  const u = createUpdater({ ...deps, config });
  ipcMain.handle('update:state', () => u.getState());
  ipcMain.handle('update:check', () => u.check(true));
  ipcMain.handle('update:download', () => u.download());
  ipcMain.handle('update:install', () => u.install());
  ipcMain.handle('update:open', () => u.openPage());
  u.startupCheck = (delay = 15000) => { const t = setTimeout(() => { u.check(false).catch(() => {}); }, delay); if (t.unref) t.unref(); };
  return u;
}

module.exports = { register, createUpdater, parseVer, isNewer, friendly };
