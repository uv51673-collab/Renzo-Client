'use strict';
// Start-up auto update (electron-updater + GitHub Releases).
// It can never block or break the launcher: every outcome below resolves, and anything unexpected means "carry on and open normally".
//   'none'       no update (or nothing to check)         'skipped'  not supported here (dev run, .deb, macOS, module missing)
//   'error'      offline / GitHub down / stalled / bad update file   'installing'  update downloaded, the app is restarting into it
// electron-updater itself verifies the downloaded file against the sha512 in latest.yml and refuses a mismatch.

const DEFAULTS = { check: 5000, stall: 30000, total: 240000, restart: 700 };

function loadUpdater() {
  try { return require('electron-updater').autoUpdater; } catch { return null; }
}

// Windows installer and Linux AppImage can update themselves. A .deb cannot (it needs the system package manager).
function supported(app, env = process.env, platform = process.platform) {
  if (!app || !app.isPackaged) return false;
  if (platform === 'win32') return true;
  if (platform === 'linux') return Boolean(env.APPIMAGE);
  return false;
}

function checkForUpdates({ app, splash, autoUpdater, env, platform, timeouts } = {}) {
  const T = { ...DEFAULTS, ...(timeouts || {}) };
  if (!supported(app, env, platform)) return Promise.resolve('skipped');
  const au = autoUpdater === undefined ? loadUpdater() : autoUpdater;
  if (!au) return Promise.resolve('skipped');

  return new Promise((resolve) => {
    let done = false, installing = false, timer = null, total = null;
    const say = (text, pct, force) => { try { splash.step(text, pct, force); } catch { /* splash is optional */ } };
    const hold = (b) => { try { splash.hold(b); } catch { /* splash is optional */ } };
    const finish = (result) => {
      if (done) return;
      done = true; clearTimeout(timer); clearTimeout(total);
      if (result !== 'installing') hold(false);
      resolve(result);
    };
    const arm = (ms) => { clearTimeout(timer); timer = setTimeout(() => { if (!installing) finish('error'); }, ms); };

    try {
      au.autoDownload = true;
      au.autoInstallOnAppQuit = true;     // if a late download finishes after we gave up, it is installed when the launcher is closed
      au.allowDowngrade = false;
      au.allowPrerelease = false;
    } catch { /* read-only property: keep defaults */ }

    au.on('checking-for-update', () => say('Checking for updates', 8));
    au.on('update-not-available', () => finish('none'));
    au.on('update-available', (info) => {
      if (done) return;
      hold(true);
      const v = info && info.version ? ` ${String(info.version).replace(/[^0-9A-Za-z._-]/g, '').slice(0, 20)}` : '';
      say(`Update${v} found`, 12, true);
      arm(T.stall);
    });
    au.on('download-progress', (p) => {
      if (done || installing) return;
      const pc = Math.max(0, Math.min(100, Number(p && p.percent) || 0));
      say(`Downloading update ${Math.floor(pc)}%`, 12 + pc * 0.8, true);
      arm(T.stall);
    });
    au.on('update-downloaded', () => {
      if (done || installing) return;
      installing = true; clearTimeout(timer); clearTimeout(total);
      say('Installing update, restarting...', 98, true);
      setTimeout(() => {
        try { au.quitAndInstall(true, true); finish('installing'); }
        catch { installing = false; finish('error'); }
      }, T.restart);
    });
    au.on('error', () => { if (!installing) finish('error'); });

    arm(T.check);                                   // no answer from GitHub in time: just start the launcher
    total = setTimeout(() => { if (!installing) finish('error'); }, T.total);
    try {
      const r = au.checkForUpdates();
      if (r && typeof r.catch === 'function') r.catch(() => { if (!installing) finish('error'); });
    } catch { finish('error'); }
  });
}

module.exports = { checkForUpdates, supported };
