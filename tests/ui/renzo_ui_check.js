// Loads the real renderer in Chromium with a mocked window.frost; checks images, console errors, nav and layout.
// Needs Playwright: npm i -D playwright (dev only). Run: node tests/ui/renzo_ui_check.js
const { chromium } = require('playwright');
const path = require('path');
const root = path.resolve(__dirname, '..', '..');
const mock = () => {
  const ok = (o = {}) => Promise.resolve({ ok: true, ...o });
  const noop = () => () => {};
  window.frost = {
    log() {}, windowControl() {}, appInfo: () => Promise.resolve({ name: 'Renzo Client', version: '0.1.0', platform: 'linux', arch: 'x64', electron: '28', totalMemMB: 16384, dataDir: '/x' }),
    getVersions: () => ok({ versions: [{ id: '1.21.11', type: 'release', releaseTime: '2025-12-01T00:00:00Z' }, { id: '1.20.4', type: 'release', releaseTime: '2023-12-07T00:00:00Z' }, { id: '24w01a', type: 'snapshot', releaseTime: '2024-01-03T00:00:00Z' }], latest: { release: '1.21.11', snapshot: '24w01a' } }),
    profiles: { list: () => ok({ profiles: [{ id: 'p1', name: 'RenzoTheGoat', model: 'classic', skin: null }, { id: 'p2', name: 'Eren_Yeager', model: 'classic', skin: null }], selected: 'p1', selectedId: 'p1' }), select: (id) => { window.__sel = id; return ok({ db: { profiles: [{ id: 'p1', name: 'RenzoTheGoat', model: 'classic', skin: null }, { id: 'p2', name: 'Eren_Yeager', model: 'classic', skin: null }], selectedId: id } }); }, add: ok, rename: ok, remove: ok },
    skins: { list: () => ok({ skins: [] }), import: ok, read: () => ok({}) },
    settings: { get: () => Promise.resolve({ limits: { min: 1024, max: 8192 }, memoryMB: 4096, java: { mode: 'auto' } }), set: ok },
    java: { detect: () => ok({ runtimes: [], problems: [] }), need: () => ok({}) },
    game: { launch: () => ok(), stop: ok, state: () => Promise.resolve({}), onStatus: noop },
    install: { start: ok, cancel: ok, status: () => ok({ installed: true }), installed: () => ok({ installed: true }), onProgress: noop },
    loader: { info: () => ok({ available: true }) },
    servers: { list: () => ok({ servers: [{ id: 's1', name: 'My server', host: 'play.example.net', port: 25565, explicitPort: false, favorite: true }] }), ping: () => ok({ status: { online: true, players: { online: 3, max: 20 }, latencyMs: 42 } }), add: ok, update: ok, remove: ok },
    modrinth: { search: () => ok({ hits: [] }), onProgress: noop }, instances: { list: () => ok({ items: [{ key: 'fabric-1.21.11', mc: '1.21.11', loader: 'fabric', installed: true, hasFolder: true, lastPlayed: new Date(Date.now() - 3 * 3600e3).toISOString(), counts: { worlds: 2, mods: 14, resourcepacks: 1, shaders: 0 } }, { key: 'vanilla-1.20.4', mc: '1.20.4', loader: 'vanilla', installed: true, hasFolder: true, lastPlayed: null, counts: { worlds: 1, mods: 0, resourcepacks: 0, shaders: 2 } }] }), onProgress: noop },
    playtime: { get: () => ok({ totalSec: 45900, weekSec: 12600, sessions: 9, longestSec: 7800, playingNow: false, days: [0, 3600, 0, 5400, 1800, 0, 1800].map((s, i) => ({ date: `2026-11-${String(29 + i > 30 ? 29 + i - 30 : 29 + i).padStart(2, '0')}`, sec: s })) }) },
    crash: { list: () => ok({ items: [] }) }, sys: { info: () => ok({ supported: true, enabled: false }), driverPage: (v) => { window.__drv = v; return ok(); }, undo: ok }, performance: { fps: () => ok({ points: [{ t: 1000, avg: 60, low: 50 }, { t: 1010, avg: 62, low: 51 }, { t: 1020, avg: 58, low: 49 }, { t: 1030, avg: 110, low: 90 }, { t: 1040, avg: 120, low: 95 }], boostAt: 1025 }), mods: () => ok({ mods: [{ id: 'AANobbMI', name: 'Sodium', what: 'x', available: true, installed: false, version: '1', channel: 'release', suggest: [] }, { id: 'LQ3K71Q1', name: 'Dynamic FPS', what: 'x', available: true, installed: false, version: '1', channel: 'release', suggest: [] }] }), apply: (o) => { window.__boost = o; return ok({ result: { changed: 5, backup: 'b' } }); }, plan: (o) => { window.__plan = o; return ok({ plan: { id: 'x', items: [{ title: 'Sodium', role: 'primary', channel: 'release', versionNumber: '1', filename: 'a.jar', size: 10, present: false }], conflicts: [], optional: [], unresolved: [], destination: 'mods', canInstall: true } }); }, preview: () => ok({ preview: { hasFile: false, message: 'x', changes: [], skipped: [], missing: [] } }) },
  };
  // Anything the mock does not define answers with an empty-but-valid reply, so pages that are not under test still render.
  const empty = () => Promise.resolve({ ok: true, mods: [], hits: [], categories: [], versions: [], runtimes: [], problems: [], items: [], list: [], files: [], crashes: [], backups: [], jars: [], total: 0 });
  const fill = (o) => new Proxy(o, { get: (t, k) => (k in t ? (t[k] && typeof t[k] === 'object' && !Array.isArray(t[k]) ? fill(t[k]) : t[k]) : typeof k === 'string' ? empty : undefined) });
  window.frost = fill(window.frost);
  localStorage.setItem('frost.selectedVersion', '1.21.11'); localStorage.setItem('frost.loaders', JSON.stringify({ '1.21.11': 'fabric' }));
};
(async () => {
  const b = await chromium.launch();
  let fail = 0;
  const t = (n, c, x = '') => { if (!c) fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  ' + x : ''}`); };
  for (const [w, h] of [[900, 560], [1180, 720], [1600, 900]]) {
    const p = await b.newPage({ viewport: { width: w, height: h } });
    const bad = [];
    p.on('console', (m) => { if (m.type() === 'error') bad.push(m.text()); });
    p.on('pageerror', (e) => bad.push('pageerror ' + e.message));
    p.on('requestfailed', (r) => bad.push('requestfailed ' + r.url()));
    await p.addInitScript(mock);
    await p.goto('file://' + root + '/renderer/index.html');
    await p.waitForSelector('.stage'); await p.waitForTimeout(500);
    const imgs = await p.$$eval('img', (is) => is.map((i) => ({ s: i.getAttribute('src'), ok: i.complete && i.naturalWidth > 0 })));
    t(`${w}x${h}: all ${imgs.length} images loaded`, imgs.length >= 1 && imgs.every((i) => i.ok), JSON.stringify(imgs.filter((i) => !i.ok)));
    const navs = await p.$$eval('#nav .rail-item', (a) => a.map((x) => x.textContent.trim()));
    t(`${w}x${h}: rail has Play, Versions, Instances, Mods, Skins, New, Settings`, navs.join(',') === 'Play,Versions,Instances,Mods,Skins,New,Settings', navs.join(','));
    t(`${w}x${h}: every rail entry is an icon with its label underneath`, await p.$$eval('#nav .rail-item', (a) => a.every((x) => x.querySelector('svg') && x.querySelector('span') && getComputedStyle(x).flexDirection === 'column' && x.querySelector('span').getBoundingClientRect().top >= x.querySelector('svg').getBoundingClientRect().bottom - 1)));
    t(`${w}x${h}: New and Settings are pinned at the bottom of the rail`, await p.evaluate(() => { const g = document.querySelector('#nav a[title="Settings"]').getBoundingClientRect(); const pl = document.querySelector('#nav [aria-label="New instance"]').getBoundingClientRect(); const r = document.getElementById('nav').getBoundingClientRect(); return pl.bottom <= g.top + 1 && r.bottom - g.bottom < 60; }));
    t(`${w}x${h}: account chip is in the title bar`, await p.evaluate(() => { const c = document.querySelector('#topbar #acct-tile'); return Boolean(c) && /Offline account/.test(c.textContent) && c.getBoundingClientRect().top < 50; }));
    const ov = await p.evaluate(() => { const pg = document.getElementById('page'); return document.documentElement.scrollWidth > innerWidth || pg.scrollWidth > pg.clientWidth; });
    t(`${w}x${h}: Home no longer has cape buttons`, await p.$$eval('.hero-row button', (a) => a.filter((x) => /cape/i.test(x.textContent)).length) === 0);
    t(`${w}x${h}: no horizontal overflow`, !ov);
    t(`${w}x${h}: footer visible`, await p.$eval('.footbar', (f) => f.getBoundingClientRect().bottom <= innerHeight + 1));
    t(`${w}x${h}: icons rendered`, await p.$$eval('#nav svg, .acct-tile svg', (s) => s.every((x) => x.children.length >= 1)));
    if (w === 1180) {
      await p.click('#acct-tile'); await p.waitForTimeout(150);
      t('avatar tile opens the account panel', (await p.$$eval('#acct-pop .acct-row', (a) => a.length)) === 2 && /OTHER ACCOUNTS/.test(await p.$eval('#acct-pop', (e) => e.textContent)) && /Add account/.test(await p.$eval('#acct-pop', (e) => e.textContent)) && (await p.$$eval('#acct-pop .dot', (a) => a.length)) === 1);
      await p.mouse.click(700, 400); await p.waitForTimeout(150);
      t('clicking outside closes the account panel', (await p.$$eval('#acct-pop', (a) => a.length)) === 0);
      await p.click('#acct-tile'); await p.click('#acct-pop .acct-row:not(.active) .acct-act'); await p.waitForTimeout(200);
      t('switch icon selects that account and closes the panel', (await p.evaluate(() => window.__sel)) === 'p2' && (await p.$$eval('#acct-pop', (a) => a.length)) === 0 && /Eren_Yeager/.test(await p.$eval('#acct-tile', (e) => e.getAttribute('aria-label'))));
      await p.click('#nav [aria-label="New instance"]'); await p.waitForTimeout(250);
      t('plus opens New instance with a version selector', (await p.$$eval('.modal select option', (a) => a.length)) === 3 && /Vanilla/.test(await p.$eval('.modal .chips', (e) => e.textContent)) && /Fabric/.test(await p.$eval('.modal .chips', (e) => e.textContent)));
      await p.keyboard.press('Escape'); await p.waitForTimeout(100);
      await p.click('#nav a[title="Settings"]'); await p.waitForTimeout(150);
      t('gear opens Settings', (await p.evaluate(() => location.hash)) === '#settings');
      await p.evaluate(() => { location.hash = '#home'; }); await p.waitForTimeout(150);
      for (const id of ['versions', 'instances', 'mods', 'performance', 'skins', 'accounts', 'servers', 'crash', 'settings', 'about']) {
        await p.evaluate((i) => { location.hash = '#' + i; }, id); await p.waitForTimeout(150);
        if (process.env.SHOTS && w === 1180) await p.screenshot({ path: path.join(process.env.SHOTS, `page-${id}.png`) });
        t(`#${id} page still opens`, (await p.$eval('#page', (e) => e.textContent.length)) > 20);
      }
      await p.evaluate(() => { location.hash = '#home'; }); await p.waitForTimeout(150);
      t('Home has an FPS Boost shortcut', await p.$$eval('.shortcuts a[href="#performance"]', (a) => a.length) === 1);
      await p.evaluate(() => { location.hash = '#skins'; }); await p.waitForTimeout(250);
      t('Skins page no longer carries the cape panel', (await p.$$('#cape-panel')).length === 0);
      await p.click('.tabs .tab:nth-child(2)'); await p.waitForTimeout(250);
      if (process.env.SHOTS && w === 1180) await p.screenshot({ path: path.join(process.env.SHOTS, 'page-capes.png') });
      t('Capes tab (second section) has the cape import', await p.$$eval('#cape-panel .btn', (a) => a.some((x) => /cape/i.test(x.textContent))));
      await p.click('.tabs .tab:nth-child(1)'); await p.waitForTimeout(100);
      await p.evaluate(() => { location.hash = '#performance'; }); await p.waitForTimeout(300);
      t('Performance page draws the FPS graph from real points', await p.$$eval('.fps-svg .fps-line', (a) => a.length) === 1 && await p.$$eval('.fps-svg .fps-mark', (a) => a.length) === 1);
      t('FPS graph shows before, after and the change', JSON.stringify(await p.$$eval('.fps-stat b', (a) => a.map((x) => x.textContent))) === JSON.stringify(['60 FPS', '115 FPS', '+92%']));
      if (process.env.SHOTS && w === 1180) await (await p.$('.fps-card')).screenshot({ path: path.join(process.env.SHOTS, 'page-fps.png') });
      const boostBtn = await p.$('.perf-boost .btn.primary');
      t('Performance page has an FPS Boost button', !!boostBtn);
      if (boostBtn) {
        await boostBtn.click(); await p.waitForTimeout(500);
        t('FPS Boost shows the driver buttons and the Undo for the Windows boost', JSON.stringify(await p.$$eval('.perf-sys .btn', (a) => a.map((x) => x.textContent))) === JSON.stringify(['Undo Windows boost', 'NVIDIA', 'AMD', 'Intel']));
        t('FPS Boost applies the Performance Focus profile', (await p.evaluate(() => window.__boost && window.__boost.profile)) === 'performance');
        t('FPS Boost asks for a plan with Sodium but not the optional Dynamic FPS', JSON.stringify(await p.evaluate(() => window.__plan && window.__plan.ids)) === JSON.stringify(['AANobbMI']));
      }
      await p.keyboard.press('Escape'); await p.evaluate(() => { document.querySelectorAll('.modal-back, .toast').forEach((e) => e.remove()); location.hash = '#home'; }); await p.waitForTimeout(400);
    }
    await p.screenshot({ path: path.join(__dirname, `home-${w}.png`) });
    t(`${w}x${h}: no console errors`, bad.length === 0, bad.join(' | ').slice(0, 300));
    await p.close();
  }
  await b.close();
  console.log(fail ? `\n${fail} FAILED` : '\nALL PASSED'); process.exit(fail ? 1 : 0);
})();
