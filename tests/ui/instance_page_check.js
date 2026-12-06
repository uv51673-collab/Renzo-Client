// Chromium check of the instance page with a mocked window.frost (the real folders are covered by tests/instance_files_test.js).
const { chromium } = require('playwright');
const path = require('path');
let ok = 0, bad = 0; const t = (n, c, x = '') => { c ? ok++ : bad++; console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); };
(async () => {
  const b = await chromium.launch();
  for (const [w, h] of [[1180, 760], [900, 700]]) {
    const p = await b.newPage({ viewport: { width: w, height: h } });
    const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    await p.addInitScript(() => {
      const ok = (o = {}) => Promise.resolve({ ok: true, ...o });
      window.__calls = [];
      const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
      const content = { mods: [{ file: 'sodium.jar', name: 'sodium', enabled: true, size: 1234567 }, { file: 'lithium.jar.disabled', name: 'lithium', enabled: false, size: 900000 }], resourcepacks: [{ file: 'faithful.zip', name: 'faithful', enabled: true, size: 5000000 }] };
      const base = {
        log() {}, windowControl() {}, appInfo: () => ok({ version: '0.1.1', platform: 'linux', arch: 'x64', electron: '28', totalMemMB: 16384, dataDir: '/x' }),
        getVersions: () => ok({ versions: [{ id: '1.21.11', type: 'release' }], latest: { release: '1.21.11' } }),
        profiles: { list: () => ok({ profiles: [{ id: 'p1', name: 'Shard_Plays', model: 'classic', skin: null }], selectedId: 'p1' }) },
        playtime: { get: () => ok({ totalSec: 9000, weekSec: 0, sessions: 1, longestSec: 1, days: [], today: '', byKey: { 'fabric-1.21.11': 7500 }, last: null }) },
        instances: {
          list: () => ok({ items: [{ key: 'fabric-1.21.11', mc: '1.21.11', loader: 'fabric', installed: true, hasFolder: true, lastPlayed: '2026-12-05T10:00:00Z', counts: { worlds: 2, mods: 2, resourcepacks: 1, shaders: 0 } }] }),
          size: () => ok({ bytes: 52428800 }), backups: () => ok({ items: [{ name: 'a.zip' }] }), onProgress: () => () => {}, open: () => ok(),
        },
        instfiles: {
          content: ({ kind }) => ok({ items: content[kind] }),
          toggle: (o) => { window.__calls.push(['toggle', o.file]); const on = /\.disabled$/.test(o.file); return ok({ file: on ? o.file.replace('.disabled', '') : o.file + '.disabled', enabled: on }); },
          remove: (o) => { window.__calls.push(['remove', o.file]); return ok({}); },
          worlds: () => ok({ items: [{ name: 'New World', mode: 'Survival', size: 20971520, lastPlayed: '2026-12-05T10:00:00Z' }, { name: 'Creative Build', mode: 'Creative', size: 1048576, lastPlayed: '2026-11-01T10:00:00Z' }] }),
          screenshots: () => ok({ items: window.__shots === 0 ? [] : [{ name: 's.png', url: png, modified: '2026-12-05T10:00:00Z', size: 70 }], total: window.__shots === 0 ? 0 : 1 }),
          files: ({ sub }) => ok({ sub: sub || '', items: sub ? [{ name: 'level.dat', dir: false, size: 2048, modified: '2026-12-05T10:00:00Z' }] : [{ name: 'saves', dir: true, size: null, modified: '2026-12-05T10:00:00Z' }, { name: 'options.txt', dir: false, size: 900, modified: '2026-12-05T10:00:00Z' }] }),
          openFolder: (o) => { window.__calls.push(['open', o.sub || '']); return ok(); },
        },
      };
      const sub = (o) => new Proxy(o, { get: (a, c) => (c in a ? a[c] : typeof c === 'string' && c.startsWith('on') ? () => () => {} : () => Promise.resolve({ ok: true, items: [], list: [], servers: [], runtimes: [], problems: [], days: [] })) });
      window.frost = new Proxy(base, { get: (t, k) => (k in t ? (typeof t[k] === 'object' ? sub(t[k]) : t[k]) : typeof k === 'string' ? (k === 'log' ? t.log : sub({})) : undefined) });
    });
    await p.goto('file://' + path.join(__dirname, '../../renderer/index.html#instances'));
    await p.waitForSelector('.inst-card', { timeout: 5000 });
    await p.click('.inst-card button:has-text("Details")'); await p.waitForSelector('.ip', { timeout: 3000 }); await p.waitForTimeout(250);
    const T = (s) => `${w}x${h}: ${s}`;
    t(T('Back link, Fabric + MC tags, big title, Play'), /Back/.test(await p.$eval('.ip-back', (e) => e.textContent)) && (await p.$$eval('.ip-tags .tag', (a) => a.map((x) => x.textContent).join())) === 'Fabric,MC 1.21.11' && /Minecraft 1.21.11/.test(await p.$eval('.ip-title h1', (e) => e.textContent)) && (await p.$('.ip-play:not([disabled])')) !== null);
    const stats = await p.$eval('.ip-stats', (e) => e.textContent);
    t(T('stats: status, last played, real per-instance playtime (2 h 5 min), settings + more'), /Ready to play/.test(stats) && /LAST PLAYED/.test(stats) && /2 h 5 min/.test(stats) && /Instance Settings/.test(stats) && (await p.$('#ip-more')) !== null, stats);
    t(T('four tabs'), (await p.$$eval('.ip-tab', (a) => a.map((x) => x.textContent).join())) === 'Content,Worlds,Gallery,Files');
    t(T('content: mods and packs with toggle, edit, delete; search + refresh + Add'), (await p.$$eval('.ip-row', (a) => a.length)) === 3 && (await p.$$eval('.ip-row .ip-switch', (a) => a.length)) === 3 && (await p.$$eval('.ip-row .ip-ico', (a) => a.length)) === 6 && (await p.$('.ip-search-in')) !== null && /Add/.test(await p.$eval('.ip-add', (e) => e.textContent)));
    await p.fill('.ip-search-in', 'lith'); await p.waitForTimeout(100);
    t(T('content search filters rows without losing focus'), (await p.$$eval('.ip-row', (a) => a.length)) === 1 && await p.evaluate(() => document.activeElement.classList.contains('ip-search-in')));
    await p.fill('.ip-search-in', '');
    await p.click('.ip-row:has-text("sodium") .ip-switch'); await p.waitForTimeout(150);
    t(T('toggle calls the backend and flips the switch'), (await p.evaluate(() => JSON.stringify(window.__calls))).includes('["toggle","sodium.jar"]') && (await p.$eval('.ip-row:has-text("sodium") .ip-switch', (e) => e.getAttribute('aria-checked'))) === 'false');
    await p.click('.ip-row:has-text("faithful") .ip-ico.danger'); await p.waitForTimeout(150);
    t(T('delete removes the row'), (await p.$$eval('.ip-row', (a) => a.length)) === 2);
    await p.click('#ip-tab-worlds'); await p.waitForTimeout(200);
    t(T('worlds: table columns World/Game mode/Size/Last played, rows, play + menu per row'), /WORLD/i.test(await p.$eval('.ip-tr.head', (e) => e.textContent)) && /Game mode/i.test(await p.$eval('.ip-tr.head', (e) => e.textContent)) && (await p.$$eval('.ip-tr:not(.head)', (a) => a.length)) === 2 && /Creative/.test(await p.$eval('.ip-table', (e) => e.textContent)) && /20 MB/.test(await p.$eval('.ip-table', (e) => e.textContent)) && (await p.$$eval('.ip-tr:not(.head) .ip-acts .ip-ico', (a) => a.length)) === 4 && /Browse worlds/.test(await p.$eval('.ip-add', (e) => e.textContent)));
    await p.fill('.ip-search-in', 'creative'); await p.waitForTimeout(100);
    t(T('worlds filter'), (await p.$$eval('.ip-tr:not(.head)', (a) => a.length)) === 1);
    await p.click('#ip-tab-gallery'); await p.waitForTimeout(200);
    t(T('gallery: screenshot grid'), (await p.$$eval('.ip-gallery .ip-shot img', (a) => a.length)) === 1);
    await p.evaluate(() => { window.__shots = 0; }); await p.click('.ip-tools .ip-ico[aria-label="Refresh"]'); await p.waitForTimeout(200);
    t(T('gallery: empty message'), /No screenshots yet\. Press F2 in-game to capture a screenshot\./.test(await p.$eval('.ip-empty', (e) => e.textContent)));
    await p.click('#ip-tab-files'); await p.waitForTimeout(200);
    t(T('files: Name/Size/Modified, folder first'), /Name/i.test(await p.$eval('.ip-tr.head', (e) => e.textContent)) && /Modified/i.test(await p.$eval('.ip-tr.head', (e) => e.textContent)) && (await p.$$eval('.ip-tr:not(.head) .ip-name', (a) => a[0].textContent)) === 'saves');
    await p.click('.ip-tr:not(.head) .ip-name.link'); await p.waitForTimeout(200);
    t(T('files: opens a subfolder and offers ..'), /level\.dat/.test(await p.$eval('.ip-table', (e) => e.textContent)) && /\.\./.test(await p.$eval('.ip-table', (e) => e.textContent)));
    t(T('news panel and instance card on the right'), /News/.test(await p.$eval('.ip-right', (e) => e.textContent)) && /Backups/.test(await p.$eval('.ip-right', (e) => e.textContent)));
    t(T('no horizontal page scroll'), await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await p.focus('#ip-tab-files'); await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(200);
    t(T('arrow keys move between tabs'), (await p.$eval('#ip-tab-gallery', (e) => e.getAttribute('aria-selected'))) === 'true');
    await p.click('#ip-more'); t(T('More menu opens'), (await p.$$eval('#ip-menu .ip-menu-item', (a) => a.length)) === 4); await p.mouse.click(5, 300); await p.waitForTimeout(100);
    await p.click('#ip-tab-content'); await p.waitForTimeout(200);
    await p.screenshot({ path: path.join(__dirname, `instance-${w}.png`) });
    await p.click('.ip-back'); await p.waitForTimeout(150);
    t(T('Back returns to the instance list'), (await p.$$eval('.inst-card', (a) => a.length)) === 1 && (await p.$$eval('.ip', (a) => a.length)) === 0);
    t(T('no console errors'), errs.length === 0, errs.join(' | '));
    await p.close();
  }
  await b.close(); console.log(bad ? `${bad} FAILED` : `ALL PASSED (${ok})`); process.exit(bad ? 1 : 0);
})();
