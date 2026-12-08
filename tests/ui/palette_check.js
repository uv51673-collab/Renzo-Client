// Chromium check of the Home additions (greeting, search pill, manage link) and the Ctrl+K palette.
const { chromium } = require('playwright');
const path = require('path');
let ok = 0, bad = 0; const t = (n, c, x = '') => { c ? ok++ : bad++; console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); };
(async () => {
  const b = await chromium.launch();
  try {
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
    await p.goto('file://' + path.join(__dirname, '../../renderer/index.html#home'));
    await p.waitForSelector('.r-stage', { timeout: 5000 }); await p.waitForTimeout(300);
    const T = (s) => `${w}x${h}: ${s}`;
    t(T('greeting shows the profile name'), /Shard_Plays/.test(await p.textContent('.r-hero-hello')), await p.textContent('.r-hero-hello'));
    t(T('no version yet: stage asks to choose one'), /Renzo Client/.test(await p.textContent('.r-stage-title')) && /CHOOSE VERSION/i.test(await p.textContent('.r-launch2')));
    await p.click('.r-ptile:not(.add)'); await p.waitForTimeout(300);
    t(T('clicking an instance tile selects its version'), /Renzo 1\.21\.11/.test(await p.textContent('.r-stage-title')));
    t(T('stage shows title, split launch button and skin'), /Renzo 1\.21\.11/.test(await p.textContent('.r-stage-title')) && await p.isVisible('.r-launch2') && await p.isVisible('.r-l2-more') && (w <= 900 || await p.isVisible('.r-stage-skin')));
    await p.click('.r-l2-more'); await p.waitForSelector('.r-drop', { timeout: 2000 });
    t(T('dropdown lists change version, instance page, new instance'), (await p.$$eval('.r-drop-item', (e) => e.map((x) => x.textContent))).join('|') === 'Change version|Open instance page|New instance');
    await p.mouse.click(5, 300); await p.waitForTimeout(100);
    t(T('clicking elsewhere closes the dropdown'), !(await p.$('.r-drop')));
    t(T('instance tile and new-instance tile are shown'), (await p.$$('.r-ptile')).length === 2 && /New instance/.test(await p.textContent('.r-ptile.add')));
    await p.evaluate(() => { window.frost.openLink = (u) => { window.__opened = u; return Promise.resolve({ ok: true }); }; });
    t(T('Discord card shows Join and the invite is set'), /Join/.test(await p.textContent('.r-discord')) && (await p.getAttribute('.r-discord', 'title')) === 'https://discord.gg/KSjCUWbBGz');
    await p.click('.r-discord'); await p.waitForTimeout(80);
    t(T('clicking the Discord card opens the invite through openLink'), (await p.evaluate(() => window.__opened)) === 'https://discord.gg/KSjCUWbBGz');
    t(T('manage link goes to mods'), (await p.getAttribute('.r-manage', 'href')) === '#mods');
    t(T('search pill is in the title bar'), await p.isVisible('.tb-search'));
    await p.click('.tb-search'); await p.waitForSelector('.pal', { timeout: 2000 });
    t(T('click opens the palette with input focused'), await p.evaluate(() => document.activeElement && document.activeElement.classList.contains('pal-input')));
    t(T('palette lists pages and the instance'), (await p.$$eval('.pal-item', (e) => e.map((x) => x.textContent))).some((x) => /Instances/.test(x)) && (await p.textContent('.pal')).includes('1.21.11 Fabric'));
    await p.keyboard.type('about'); await p.waitForTimeout(80);
    const items = await p.$$eval('.pal-item', (e) => e.map((x) => x.textContent));
    t(T('typing filters the list'), items.length >= 1 && items.every((x) => /about/i.test(x)), JSON.stringify(items));
    await p.keyboard.press('Enter'); await p.waitForTimeout(150);
    t(T('Enter jumps to the first match and closes'), (await p.evaluate(() => location.hash)) === '#about' && !(await p.$('.pal')));
    await p.keyboard.press('Control+k'); await p.waitForSelector('.pal');
    t(T('Ctrl+K opens it from any page'), true);
    await p.keyboard.type('1.21.11'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowUp'); await p.keyboard.press('Enter'); await p.waitForTimeout(250);
    t(T('choosing an instance opens its page'), (await p.evaluate(() => location.hash)) === '#instances' && Boolean(await p.$('.ip')));
    await p.keyboard.press('Control+k'); await p.waitForSelector('.pal'); await p.keyboard.type('zzzz'); await p.waitForTimeout(60);
    t(T('no match shows a message'), /Nothing matches/.test(await p.textContent('.pal-list')));
    await p.keyboard.press('Escape'); await p.waitForTimeout(60);
    t(T('Escape closes it'), !(await p.$('.pal')));
    await p.keyboard.press('Control+k'); await p.waitForSelector('.pal'); await p.mouse.click(5, 5); await p.waitForTimeout(60);
    t(T('clicking outside closes it'), !(await p.$('.pal')));
    if (w === 1180) { await p.goto('file://' + path.join(__dirname, '../../renderer/index.html#home')); await p.waitForSelector('.r-stage'); await p.waitForTimeout(250); await p.keyboard.press('Control+k'); await p.waitForSelector('.pal'); await p.screenshot({ path: path.join(__dirname, 'palette-1180.png') }); }
    t(T('no page errors'), errs.length === 0, errs.join(' | '));
    await p.close();
  }
  } catch (e) { bad++; console.log('FAIL script error:', e.message); }
  await b.close(); console.log(bad ? `${bad} FAILED` : `all ${ok} passed`); process.exit(bad ? 1 : 0);
})();
