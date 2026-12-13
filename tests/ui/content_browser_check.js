// Chromium check of the Content Browser with a mocked window.frost.content (backend is covered by tests/content_test.js).
const { chromium } = require('playwright');
const path = require('path');
let ok = 0, bad = 0; const t = (n, c, x = '') => { c ? ok++ : bad++; console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); };
(async () => {
  const b = await chromium.launch();
  for (const [w, h] of [[1280, 800], [820, 700]]) {
    const p = await b.newPage({ viewport: { width: w, height: h } });
    const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    await p.addInitScript(() => {
      const ok = (o = {}) => Promise.resolve({ ok: true, ...o });
      window.__calls = []; window.__inst = {};
      const mk = (n, src) => ({ id: String(n), source: src, title: `${src} Mod ${n}`, description: 'desc ' + n, author: 'dev', icon: null, downloads: 1000 * n, categories: ['optimization'], loaders: ['fabric'], versions: ['1.21.11'] });
      const content = {
        config: () => ok({ curseforge: false }), setKey: (k) => { window.__calls.push(['key', !!k]); return ok({ curseforge: true }); },
        gameVersions: () => ok({ versions: ['1.21.11', '1.21.10'] }), worlds: () => ok({ items: ['My World'] }),
        categories: ({ source }) => ok({ categories: ['Adventure', 'Optimization', 'Utility'].map((l) => ({ id: l.toLowerCase(), label: l, enabled: l !== 'Adventure' })) }),
        search: (o) => { window.__calls.push(['search', JSON.stringify(o)]);
          if (o.source === 'curseforge') return ok({ hits: [], total: 0 }).then(() => ({ ok: false, error: 'CurseForge needs an API key.' }));
          return new Promise((r) => setTimeout(() => r({ ok: true, total: 45, hits: Array.from({ length: 20 }, (_, i) => mk(o.offset + i + 1, 'modrinth')) }), 40)); },
        installed: () => ok({ items: Object.keys(window.__inst).map((id) => ({ projectId: id, filename: id + '.jar', managed: true })) }),
        updates: () => ok({ updates: [{ projectId: '2', filename: 'two.jar', current: '1.0', latest: '2.0' }, { projectId: '5', filename: 'five.jar', current: '1', latest: '1.1' }] }),
        update: (o) => { window.__calls.push(['update', o.id, o.source]); return ok({ result: {} }); },
        install: (o) => { window.__calls.push(['install', o.id]); window.__inst[o.id] = 1; return ok({ result: {} }); },
        remove: (o) => { window.__calls.push(['remove', o.filename]); delete window.__inst[o.filename.replace('.jar', '')]; return ok({ items: [] }); },
        details: () => ok({ project: { body: 'Long body text', url: 'https://modrinth.com/mod/x' }, versions: [{ name: 'v1', versionNumber: '1', channel: 'release', gameVersions: ['1.21.11'], date: '2026-01-01', changelog: 'Fixed stuff', dependencies: [] }] }),
        exportPack: (o) => { window.__calls.push(['export', JSON.stringify(o)]); return ok({ file: '/home/u/pack.mrpack', listed: 3, overrides: 2, notes: [] }); },
        cancel: () => ok(), onProgress: () => () => {},
      };
      window.__inst['1'] = 1; window.__inst['2'] = 1;
      const base = {
        log() {}, windowControl() {}, appInfo: () => ok({ version: '0.1.6', platform: 'linux', arch: 'x64', electron: '28', totalMemMB: 16384, dataDir: '/x' }),
        getVersions: () => ok({ versions: [{ id: '1.21.11', type: 'release' }], latest: { release: '1.21.11' } }), content,
        instances: { list: () => ok({ items: [{ key: 'fabric-1.21.11', mc: '1.21.11', loader: 'fabric', installed: true, hasFolder: true, counts: { worlds: 1, mods: 2, resourcepacks: 0, shaders: 0 } }] }), size: () => ok({ bytes: 1 }), backups: () => ok({ items: [] }), onProgress: () => () => {}, open: () => ok() },
        instfiles: { content: () => ok({ items: [] }), worlds: () => ok({ items: [] }), screenshots: () => ok({ items: [], total: 0 }), files: () => ok({ items: [] }) },
      };
      const sub = (o) => new Proxy(o, { get: (a, c) => (c in a ? a[c] : typeof c === 'string' && c.startsWith('on') ? () => () => {} : () => Promise.resolve({ ok: true, items: [], list: [], servers: [], runtimes: [], problems: [], days: [] })) });
      window.frost = new Proxy(base, { get: (t, k) => (k in t ? (typeof t[k] === 'object' ? sub(t[k]) : t[k]) : typeof k === 'string' ? (k === 'log' ? t.log : sub({})) : undefined) });
    });
    await p.goto('file://' + path.join(__dirname, '../../renderer/index.html#instances'));
    await p.waitForSelector('.inst-card'); await p.click('.inst-card button:has-text("Details")'); await p.waitForSelector('.ip');
    const T = (s) => `${w}x${h}: ${s}`;
    await p.click('.ip-tools button:has-text("Export")'); await p.waitForSelector('.ip-exp');
    t(T('export panel opens with default name'), (await p.inputValue('.ip-exp input[aria-label="Pack name"]')) === 'Fabric 1.21.11 pack');
    await p.click('.ip-exp .perf-profile:has-text("CurseForge")'); await p.click('.ip-exp button:has-text("Choose where to save")'); await p.waitForSelector('.ip-exp .note');
    t(T('export sends format/name/version and shows the result'), await p.evaluate(() => { const c = window.__calls.find((x) => x[0] === 'export'); const o = JSON.parse(c[1]); return o.format === 'curseforge' && o.version === '1.0.0' && o.key === 'fabric-1.21.11'; }) && /3 files are linked, 2 are packed/.test(await p.textContent('.ip-exp .note')));
    await p.click('.ip-exp button:has-text("Close")');
    await p.evaluate(() => { window.__calls.length = 0; });
    await p.click('.ip-upd-btn'); await p.waitForSelector('.ip-upd .ip-upd-list');
    t(T('Update all lists the mods with older to newer versions'), (await p.$$('.ip-upd-list li')).length === 2 && /1\.0 → 2\.0/.test(await p.textContent('.ip-upd-list')));
    await p.click('.ip-upd button:has-text("Update all (2)")'); await p.waitForSelector('.ip-upd:has-text("2 of 2 updated")', { timeout: 3000 });
    t(T('Update all runs the real update for every listed mod'), await p.evaluate(() => { const u = window.__calls.filter((c) => c[0] === 'update'); return u.length === 2 && u[0][1] === '2' && u[1][1] === '5' && u[0][2] === 'modrinth'; }));
    await p.click('.ip-upd button:has-text("Close")');
    await p.click('.ip-add'); await p.waitForSelector('.cb-card:not(.cb-skel)', { timeout: 3000 });
    t(T('Add opens the Content Browser'), (await p.textContent('.cb-top h1')) === 'Content Browser');
    t(T('count shows real total'), /Mods \(45 results\)/.test(await p.textContent('.cb-count')), await p.textContent('.cb-count'));
    t(T('20 cards'), (await p.$$('.cb-card:not(.cb-skel)')).length === 20);
    t(T('installed / update / install states'), (await p.textContent('.cb-card:nth-child(1)')).includes('Installed') && (await p.textContent('.cb-card:nth-child(2)')).includes('Update') && (await p.textContent('.cb-card:nth-child(3)')).includes('Install'));
    t(T('initial search uses instance version + fabric'), await p.evaluate(() => { const c = window.__calls.find((x) => x[0] === 'search'); const o = JSON.parse(c[1]); return o.mc === '1.21.11' && o.loaders[0] === 'fabric' && o.type === 'mod'; }));
    const sw = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); t(T('no horizontal overflow'), sw <= 0, sw);
    if (w < 980) { const L0 = await p.$eval('.cb-filters', (e) => e.getBoundingClientRect().left); t(T('filters hidden in drawer'), L0 >= w - 2, L0); await p.click('.cb-fbtn'); await p.waitForTimeout(300); t(T('drawer opens'), (await p.$eval('.cb-filters', (e) => e.getBoundingClientRect().left)) < w - 200); }
    // search debounce + focus kept
    await p.evaluate(() => { window.__calls.length = 0; });
    if (w < 980) await p.click('.cb-scrim'); 
    await p.click('.cb-search'); await p.keyboard.type('sodium', { delay: 30 }); await p.waitForTimeout(600);
    const sc = await p.evaluate(() => window.__calls.filter((x) => x[0] === 'search').length); t(T('typing is debounced into one search'), sc === 1, sc);
    t(T('search box keeps focus'), await p.evaluate(() => document.activeElement.classList.contains('cb-search')));
    t(T('query is sent'), await p.evaluate(() => JSON.parse(window.__calls.find((x) => x[0] === 'search')[1]).query === 'sodium'));
    // install
    await p.evaluate(() => { window.__calls.length = 0; });
    await p.click('.cb-card:nth-child(3) .cb-act:has-text("Install")'); await p.waitForTimeout(300);
    t(T('install calls backend, card becomes Installed'), await p.evaluate(() => window.__calls.some((x) => x[0] === 'install' && x[1] === '3')) && (await p.textContent('.cb-card:nth-child(3)')).includes('Installed'));
    // details + back keeps results
    await p.click('.cb-card:nth-child(4) .cb-meta'); await p.waitForSelector('.cb-detail .cb-text');
    t(T('details page shows body + versions'), /Long body text/.test(await p.textContent('.cb-detail')) && /Fixed stuff/.test(await p.textContent('.cb-detail')));
    await p.click('.cb-detail button:has-text("Back to results")'); await p.waitForTimeout(100);
    t(T('back from details keeps query + results'), (await p.inputValue('.cb-search')) === 'sodium' && (await p.$$('.cb-card:not(.cb-skel)')).length === 20);
    // load more
    await p.click('.cb-more button'); await p.waitForTimeout(250);
    t(T('load more appends'), (await p.$$('.cb-card:not(.cb-skel)')).length === 40);
    // list view
    await p.click('[aria-label="List view"]'); t(T('list view'), (await p.$$('.cb-grid.cb-list')).length === 1);
    // type switch: datapack needs world
    if (w < 980) { await p.click('.cb-fbtn'); await p.waitForTimeout(250); }
    await p.click('.cb-filters .cb-chip:has-text("Data Packs")'); await p.waitForTimeout(200);
    t(T('data pack: world choice demanded'), /Choose the world/.test(await p.textContent('.cb-results')) && await p.$eval('.cb-card .cb-act', (e) => e.disabled));
    // curseforge without key
    await p.click('.cb-filters .cb-chip:has-text("Mods")'); await p.click('.cb-filters .cb-chip:has-text("CurseForge")'); await p.waitForTimeout(250);
    t(T('curseforge without key: clear message + key box, no fake data'), /not set up/.test(await p.textContent('.cb-results')) && (await p.$$('#cb-key')).length === 1 && (await p.$$('.cb-card:not(.cb-skel)')).length === 0);
    await p.fill('#cb-key', 'K'.repeat(32)); await p.click('.cb-key button'); await p.waitForTimeout(200);
    t(T('key goes to backend only'), await p.evaluate(() => window.__calls.some((x) => x[0] === 'key' && x[1])));
    // clear + back
    await p.click('.cb-filters button:has-text("Clear")'); await p.waitForTimeout(100);
    if (w < 980) { await p.click('.cb-close'); }
    await p.click('.cb-back'); await p.waitForSelector('.ip');
    t(T('Back returns to the same instance page'), (await p.$$('.ip')).length === 1 && (await p.$$('.cb')).length === 0);
    await p.screenshot({ path: path.join(__dirname, `content-${w}.png`) });
    t(T('no console errors'), errs.length === 0, errs.join(' | '));
    await p.close();
  }
  await b.close(); console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
})();
