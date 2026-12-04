'use strict';
const { EventEmitter } = require('events');
const { checkForUpdates, supported } = require('../updater');
let ok = 0, bad = 0; const t = (n, c, x = '') => { c ? ok++ : bad++; console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FAST = { check: 80, stall: 100, total: 600, restart: 10 };
const mkSplash = () => ({ log: [], held: false, step(t, p, f) { this.log.push([t, p, Boolean(f)]); }, hold(b) { this.held = b; } });
const mkAu = (behave) => { const au = new EventEmitter(); au.calls = 0; au.quit = null; au.quitAndInstall = (...a) => { au.quit = a; if (au.throwOnQuit) throw new Error('no'); };
  au.checkForUpdates = () => { au.calls++; return behave ? behave(au) : Promise.resolve(); }; return au; };
const packaged = { isPackaged: true };
const run = (au, sp, extra = {}) => checkForUpdates({ app: packaged, splash: sp, autoUpdater: au, env: {}, platform: 'win32', timeouts: FAST, ...extra });

(async () => {
  // supported()
  t('dev run (not packaged) is not supported', supported({ isPackaged: false }, {}, 'win32') === false);
  t('Windows packaged is supported', supported(packaged, {}, 'win32') === true);
  t('Linux AppImage is supported, plain .deb is not', supported(packaged, { APPIMAGE: '/x.AppImage' }, 'linux') === true && supported(packaged, {}, 'linux') === false);
  t('macOS is not supported', supported(packaged, {}, 'darwin') === false);
  let au = mkAu(); let sp = mkSplash();
  t('unsupported => skipped, updater never touched', (await checkForUpdates({ app: { isPackaged: false }, splash: sp, autoUpdater: au })) === 'skipped' && au.calls === 0);
  t('missing electron-updater module => skipped', (await run(null, sp)) === 'skipped');

  // no update
  au = mkAu((a) => { setTimeout(() => { a.emit('checking-for-update'); a.emit('update-not-available'); }, 5); return Promise.resolve(); }); sp = mkSplash();
  t('no update => none, shows "Checking for updates"', (await run(au, sp)) === 'none' && sp.log[0][0] === 'Checking for updates' && sp.held === false);
  t('settings are safe (no downgrade, no prerelease, auto download)', au.autoDownload === true && au.allowDowngrade === false && au.allowPrerelease === false);

  // GitHub never answers
  au = mkAu(() => new Promise(() => {})); sp = mkSplash(); const t0 = Date.now();
  t('no answer => error after the check timeout (launcher opens)', (await run(au, sp)) === 'error' && Date.now() - t0 < 400);

  // offline: event and rejection
  au = mkAu((a) => { setTimeout(() => a.emit('error', new Error('ENOTFOUND')), 5); return new Promise(() => {}); });
  t('offline error event => error', (await run(au, mkSplash())) === 'error');
  au = mkAu(() => Promise.reject(new Error('boom')));
  t('checkForUpdates rejecting => error, no crash', (await run(au, mkSplash())) === 'error');
  au = mkAu(() => { throw new Error('sync'); });
  t('checkForUpdates throwing => error, no crash', (await run(au, mkSplash())) === 'error');

  // full update path
  au = mkAu((a) => { setTimeout(async () => { a.emit('checking-for-update'); a.emit('update-available', { version: '1.2.3' }); for (const p of [10, 50, 100]) { await sleep(10); a.emit('download-progress', { percent: p }); } a.emit('update-downloaded', {}); }, 5); return new Promise(() => {}); });
  sp = mkSplash(); const r = await run(au, sp);
  t('update => installing, quitAndInstall(true,true) called once', r === 'installing' && au.quit && au.quit[0] === true && au.quit[1] === true);
  const texts = sp.log.map((l) => l[0]);
  t('splash shows found, progress and restart text', texts.includes('Update 1.2.3 found') && texts.includes('Downloading update 50%') && texts.includes('Installing update, restarting...'));
  const pcts = sp.log.filter((l) => l[2]).map((l) => l[1]);
  t('progress never goes backwards and stays under 100', pcts.every((p, i) => i === 0 || p >= pcts[i - 1]) && pcts.every((p) => p < 100));
  t('splash stays held while installing', sp.held === true);

  // version text is sanitised
  au = mkAu((a) => { setTimeout(() => a.emit('update-available', { version: '1.0"><script>' + 'x'.repeat(100) }), 5); return new Promise(() => {}); }); sp = mkSplash();
  await run(au, sp, { timeouts: { ...FAST, stall: 30 } });
  t('version text is cleaned and cut', !/[<>"]/.test(sp.log.map((l) => l[0]).join('')) && sp.log.every((l) => l[0].length < 60));

  // stalls
  au = mkAu((a) => { setTimeout(() => { a.emit('update-available', { version: '2.0.0' }); a.emit('download-progress', { percent: 5 }); }, 5); return new Promise(() => {}); }); sp = mkSplash();
  t('download stalls => error and splash is released', (await run(au, sp)) === 'error' && sp.held === false);
  au = mkAu((a) => { setTimeout(() => a.emit('update-available', { version: '2.0.0' }), 5); const iv = setInterval(() => a.emit('download-progress', { percent: 1 }), 30); setTimeout(() => clearInterval(iv), 900); return new Promise(() => {}); });
  const t1 = Date.now(); t('slow but moving download still gives up at the total cap', (await run(au, mkSplash())) === 'error' && Date.now() - t1 < 800);

  // error mid-download, quit failing, late events
  au = mkAu((a) => { setTimeout(() => { a.emit('update-available', { version: '2.0.0' }); a.emit('error', new Error('sha512 mismatch')); }, 5); return new Promise(() => {}); }); sp = mkSplash();
  t('bad file / error during download => error, launcher opens', (await run(au, sp)) === 'error' && sp.held === false);
  au = mkAu((a) => { setTimeout(() => { a.emit('update-available', { version: '2.0.0' }); a.emit('update-downloaded', {}); }, 5); return new Promise(() => {}); }); au.throwOnQuit = true;
  t('quitAndInstall throwing => error, launcher still opens', (await run(au, mkSplash())) === 'error');
  au = mkAu((a) => { setTimeout(() => { a.emit('update-not-available'); a.emit('update-downloaded', {}); a.emit('error', new Error('late')); }, 5); return Promise.resolve(); });
  t('late events after the result are ignored (no restart)', (await run(au, mkSplash())) === 'none' && (await sleep(60), au.quit === null));
  t('a broken splash object never breaks updating', (await run(mkAu((a) => { setTimeout(() => a.emit('update-not-available'), 5); return Promise.resolve(); }), {})) === 'none');
  console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
})();
