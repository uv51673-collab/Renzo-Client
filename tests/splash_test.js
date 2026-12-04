'use strict';
const fs = require('fs'), path = require('path');
const electron = require('electron');
let ok = 0, bad = 0; const t = (n, c, x = '') => { c ? ok++ : bad++; console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); };
const made = []; let throwOnNew = false;
class FakeWin {
  constructor(o) { if (throwOnNew) throw new Error('no display'); this.o = o; this.js = []; this.destroyed = false; this.shown = false; this.l = {}; made.push(this);
    this.webContents = { setWindowOpenHandler() {}, on() {}, executeJavaScript: (s) => { this.js.push(s); return Promise.resolve(); } }; }
  once(e, f) { this.l[e] = f; } on(e, f) { this.l[e] = f; }
  isDestroyed() { return this.destroyed; } show() { this.shown = true; } destroy() { this.destroyed = true; }
  loadFile(f) { this.file = f; return Promise.resolve(); }
}
electron.BrowserWindow = FakeWin;
const splash = require('../splash');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  splash.open();
  const w = made[0];
  t('opens one frameless, sandboxed window without node', made.length === 1 && w.o.frame === false && w.o.webPreferences.sandbox === true && w.o.webPreferences.nodeIntegration === false && w.o.webPreferences.contextIsolation === true);
  t('loads renderer/splash.html and the file exists', /renderer[\\/]splash\.html$/.test(w.file) && fs.existsSync(w.file));
  t('page, css, script and logo exist', ['splash.css', 'splash-ui.js'].every((f) => fs.existsSync(path.join(__dirname, '..', 'renderer', f))) && fs.existsSync(path.join(__dirname, '..', 'assets', 'frost_logo.png')));
  splash.open(); t('open twice makes no second window', made.length === 1);
  w.l['ready-to-show'](); t('shown on ready-to-show', w.shown === true);
  splash.step('Checking Java', 40); splash.step('Back', 10);
  t('bar only moves forward', splash._state().pct === 40 && /"Back", 40\)/.test(w.js[1]), w.js[1]);
  splash.step('evil"); alert(1); ("', 50);
  t('status text is JSON-escaped (no script injection)', w.js[2].includes('\\"') && !/\("evil"\)/.test(w.js[2]), w.js[2]);
  splash.step('x'.repeat(500), 60); t('long text is cut', w.js[3].length < 200);
  splash.hold(true); splash.step('Java ready', 70); splash.step('Downloading update 5%', 20, true);
  t('while held, normal steps are ignored but forced ones pass', !w.js.some((s) => /Java ready/.test(s)) && w.js.some((s) => /Downloading update 5%/.test(s)));
  splash.hold(false);
  let called = 0; const t0 = Date.now();
  splash.finish(() => { called++; });
  await sleep(50); t('finish waits for the minimum time', called === 0);
  await sleep(700); t('finish calls back once, then fades out', called === 1 && w.destroyed === false && w.js.some((s) => /__fadeOutSplash/.test(s)));
  await sleep(350); t('and the window is removed after the fade', w.destroyed === true && Date.now() - t0 >= 650 && splash._state().open === false);
  t('Ready 100 was sent', w.js.some((s) => /"Ready", 100\)/.test(s)));
  // no window: callback still runs, immediately
  let c2 = 0; splash.finish(() => { c2++; }); await sleep(30); t('finish without a window still calls back', c2 === 1);
  // window creation fails: never throws, never blocks
  throwOnNew = true; let threw = false; try { splash.open(); splash.step('x', 1); } catch { threw = true; } throwOnNew = false;
  t('failing to create the window is harmless', !threw && splash._state().open === false);
  // callback throws: splash still closes
  splash.open(); const w2 = made[made.length - 1]; let err = null;
  process.once('uncaughtException', (e) => { err = e; });
  splash.finish(() => { throw new Error('boom'); }); await sleep(1200);
  t('splash closes even if the callback throws', w2.destroyed === true && err && err.message === 'boom');
  splash.close(); splash.close(); t('close twice is safe', true);
  // renderer script
  const els = { st: { textContent: '' }, bar: { style: {} } };
  global.window = {}; global.document = { getElementById: (i) => els[i] };
  require('vm').runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'renderer', 'splash-ui.js'), 'utf8'));
  els.st.classList = { add() {}, remove() {} }; global.document.body = { classList: { add(c) { els.body = c; } } };
  window.__setSplash('Hello', 55); await sleep(200); t('page script sets text and width', els.st.textContent === 'Hello' && els.bar.style.width === '55%');
  window.__fadeOutSplash(); t('fade-out adds the out class', els.body === 'out');
  window.__setSplash('x', 999); t('page script clamps percent', els.bar.style.width === '100%');
  const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'splash.html'), 'utf8');
  t('page has strict CSP and no inline script or names', /script-src 'self'/.test(html) && !/<script>[^<]/.test(html) && !/Anmol|Arpita|made by/i.test(html));
  console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
})();
