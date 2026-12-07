'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), cp = require('child_process');
const { prepare, FABRIC_API_ID } = require('../frost-mod');
let ok = 0, bad = 0; const t = (n, c, x = '') => { c ? ok++ : bad++; console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'frostmod-'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const JAR = Buffer.from('PK-fake-jar-0.5.0'.padEnd(2000, 'x'));
function mkApp(over = {}) {
  const app = fs.mkdtempSync(path.join(tmp, 'app-')); const dir = path.join(app, 'assets', 'mods'); fs.mkdirSync(dir, { recursive: true });
  const jar = over.jar || 'frost-nametag-0.5.0.jar'; fs.writeFileSync(path.join(dir, jar), over.buf || JAR);
  fs.writeFileSync(path.join(dir, 'frost-mod.json'), JSON.stringify({ jar, sha256: over.sha || sha(over.buf || JAR), mc: over.mc || ['1.21.11'] }));
  return app;
}
const mkGame = () => fs.mkdtempSync(path.join(tmp, 'game-'));
const mkMr = (o = {}) => { const calls = { plan: [], install: [] }; return { calls,
  installed: async () => o.installed || [], plan: async (p) => { calls.plan.push(p); return o.plan || { id: 'PLAN1', canInstall: true, items: [{ projectId: FABRIC_API_ID, title: 'Fabric API', versionNumber: '0.141.6' }] }; },
  install: async (id) => { calls.install.push(id); if (o.installThrows) throw new Error('network down'); return {}; } }; };
const run = (game, app, mr, extra = {}) => { const logs = []; let job = null; return prepare({ gameDir: game, mc: '1.21.11', loader: 'fabric', appDir: app, getMr: () => mr, getJob: () => job, setJob: (j) => { job = j; }, logLine: (m) => logs.push(m), ...extra }).then((r) => ({ r, logs })); };
const mods = (g) => { try { return fs.readdirSync(path.join(g, 'mods')).sort(); } catch { return []; } };

(async () => {
  let g = mkGame(); let res = await run(g, mkApp(), mkMr({ installed: [{ projectId: FABRIC_API_ID, filename: 'fabric-api-0.141.jar' }] }));
  t('first launch copies the mod into mods/', mods(g).join() === 'frost-nametag-0.5.0.jar' && res.r.jar === 'installed' && res.r.api === 'present');
  t('the copied file is byte-identical', sha(fs.readFileSync(path.join(g, 'mods', 'frost-nametag-0.5.0.jar'))) === sha(JAR));
  const st = fs.statSync(path.join(g, 'mods', 'frost-nametag-0.5.0.jar')).mtimeMs;
  await new Promise((r) => setTimeout(r, 20)); res = await run(g, mkApp(), mkMr({ installed: [{ projectId: FABRIC_API_ID, filename: 'x.jar' }] }));
  t('second launch changes nothing', res.r.jar === 'current' && fs.statSync(path.join(g, 'mods', 'frost-nametag-0.5.0.jar')).mtimeMs === st);

  g = mkGame(); fs.mkdirSync(path.join(g, 'mods')); fs.writeFileSync(path.join(g, 'mods', 'sodium.jar'), 'S'); fs.writeFileSync(path.join(g, 'mods', 'frost-nametag-0.4.1.jar'), 'old');
  res = await run(g, mkApp(), mkMr({ installed: [{ filename: 'fabric-api-1.jar' }] }));
  t('older Frost jar is replaced, other mods untouched', mods(g).join() === 'frost-nametag-0.5.0.jar,sodium.jar' && res.r.jar === 'installed');

  g = mkGame(); fs.mkdirSync(path.join(g, 'mods')); fs.writeFileSync(path.join(g, 'mods', 'frost-nametag-0.6.0.jar'), 'mine');
  res = await run(g, mkApp(), mkMr({ installed: [{ filename: 'fabric-api-1.jar' }] }));
  t('a newer local build is kept (not downgraded)', mods(g).join() === 'frost-nametag-0.6.0.jar' && res.r.jar === 'kept-local');
  g = mkGame(); fs.mkdirSync(path.join(g, 'mods')); fs.writeFileSync(path.join(g, 'mods', 'frost-nametag-0.5.0.jar'), 'my own rebuild');
  res = await run(g, mkApp(), mkMr({ installed: [{ filename: 'fabric-api-1.jar' }] }));
  t('same version but a local rebuild is kept', fs.readFileSync(path.join(g, 'mods', 'frost-nametag-0.5.0.jar'), 'utf8') === 'my own rebuild' && res.r.jar === 'kept-local');

  g = mkGame(); fs.mkdirSync(path.join(g, 'mods')); fs.writeFileSync(path.join(g, 'mods', 'frost-nametag-0.5.0.jar.disabled'), 'off');
  res = await run(g, mkApp(), mkMr());
  t('a jar switched off in the Mods tab is not added again', mods(g).join() === 'frost-nametag-0.5.0.jar.disabled' && res.r.jar === 'disabled');

  g = mkGame(); res = await run(g, mkApp({ sha: 'a'.repeat(64) }), mkMr());
  t('a bundled jar that fails its checksum is refused', mods(g).length === 0 && res.r.skipped === 'bad-bundle' && /checksum/.test(res.logs.join()));
  g = mkGame(); res = await run(g, mkApp({ mc: ['1.20.1'] }), mkMr());
  t('a jar built for another Minecraft version is not added', mods(g).length === 0 && res.r.skipped === 'other-version');
  g = mkGame(); res = await run(g, mkApp(), mkMr(), { loader: 'vanilla' });
  t('vanilla instances are skipped', res.r.skipped === 'vanilla' && mods(g).length === 0);
  g = mkGame(); res = await run(g, fs.mkdtempSync(path.join(tmp, 'empty-')), mkMr());
  t('a launcher without a bundled mod just skips (no error)', res.r.skipped === 'no-bundle');
  g = mkGame(); const evil = mkApp(); fs.writeFileSync(path.join(evil, 'assets', 'mods', 'frost-mod.json'), JSON.stringify({ jar: '../../evil.jar', sha256: 'a'.repeat(64), mc: ['1.21.11'] }));
  res = await run(g, evil, mkMr()); t('a manifest with a path in the jar name is refused', res.r.skipped === 'bad-bundle' && mods(g).length === 0);

  // Fabric API
  g = mkGame(); let mr = mkMr(); res = await run(g, mkApp(), mr);
  t('missing Fabric API is installed through plan + install with the right target', res.r.api === 'installed' && mr.calls.plan[0].projectId === FABRIC_API_ID && mr.calls.plan[0].mc === '1.21.11' && mr.calls.plan[0].loader === 'fabric' && mr.calls.plan[0].instDir === g && mr.calls.install[0] === 'PLAN1');
  g = mkGame(); mr = mkMr({ installed: [{ filename: 'fabric-api-0.100.0+1.21.jar' }] }); res = await run(g, mkApp(), mr);
  t('Fabric API already there (any file name) => nothing downloaded', res.r.api === 'present' && mr.calls.plan.length === 0);
  g = mkGame(); mr = mkMr({ plan: { canInstall: false, unresolved: [{ reason: 'No release for this version.' }] } }); res = await run(g, mkApp(), mr);
  t('no Fabric API for this version => mod still added, launch not blocked', res.r.api === 'cannot' && mods(g).includes('frost-nametag-0.5.0.jar') && mr.calls.install.length === 0);
  g = mkGame(); mr = mkMr({ plan: { id: 'P', canInstall: true, items: [{ projectId: FABRIC_API_ID, title: 'Totally Different Mod', versionNumber: '1' }] } }); res = await run(g, mkApp(), mr);
  t('a download that is not Fabric API is not installed', res.r.api === 'cannot' && mr.calls.install.length === 0);
  g = mkGame(); res = await run(g, mkApp(), mkMr({ installThrows: true }));
  t('network failure never throws and releases the job', res.r.api === 'error' && /network down/.test(res.logs.join()));
  g = mkGame(); mr = mkMr(); res = await run(g, mkApp(), mr, { getJob: () => ({ id: 'busy' }) });
  t('another install running => Fabric API is skipped, not forced', res.r.api === 'busy' && mr.calls.plan.length === 0);
  g = mkGame(); let job = null; mr = mkMr(); await prepare({ gameDir: g, mc: '1.21.11', loader: 'fabric', appDir: mkApp(), getMr: () => mr, getJob: () => job, setJob: (j) => { job = j; }, logLine() {} });
  t('the job slot is free again afterwards', job === null);
  g = mkGame(); res = await run(g, mkApp(), mkMr(), { logLine: () => { throw new Error('log broke'); } }); t('a failing logger cannot break the launch', res.r.jar === 'installed');

  // bundle tool
  const proj = fs.mkdtempSync(path.join(tmp, 'proj-')); fs.writeFileSync(path.join(proj, 'main.js'), '');
  const jar = path.join(tmp, 'frost-nametag-0.7.1.jar'); fs.writeFileSync(jar, JAR);
  const tool = path.resolve(__dirname, '..', 'tools', 'bundle-frost-mod.py');
  const out = cp.spawnSync('python3', ['-I', tool, jar, '--mc', '1.21.11'], { cwd: proj, encoding: 'utf8' });
  const man = JSON.parse(fs.readFileSync(path.join(proj, 'assets', 'mods', 'frost-mod.json'), 'utf8'));
  t('bundle tool copies the jar and writes a matching manifest', out.status === 0 && man.jars.length === 1 && man.jars[0].jar === 'frost-nametag-0.7.1.jar' && man.jars[0].sha256 === sha(JAR) && man.jars[0].mc[0] === '1.21.11');
  res = await run(mkGame(), proj, mkMr({ installed: [{ filename: 'fabric-api.jar' }] })); t('a launcher bundled by the tool works end to end', res.r.jar === 'installed');
  const src = path.join(tmp, 'frost-nametag-0.7.1-sources.jar'); fs.writeFileSync(src, JAR);
  t('bundle tool refuses a -sources jar', cp.spawnSync('python3', ['-I', tool, src, '--mc', '1.21.11'], { cwd: proj }).status !== 0);
  // one jar per Minecraft version: the launcher installs the one that matches the instance
  const JAR10 = Buffer.from('PK-fake-jar-for-1.21.10'.padEnd(2500, 'y'));
  const jar10 = path.join(tmp, 'frost-nametag-0.7.1+mc1.21.10.jar'); fs.writeFileSync(jar10, JAR10);
  const out10 = cp.spawnSync('python3', ['-I', tool, jar10, '--mc', '1.21.10'], { cwd: proj, encoding: 'utf8' });
  const man2 = JSON.parse(fs.readFileSync(path.join(proj, 'assets', 'mods', 'frost-mod.json'), 'utf8'));
  t('bundle tool adds a second jar without removing the first', out10.status === 0 && man2.jars.length === 2 && fs.readdirSync(path.join(proj, 'assets', 'mods')).filter((n) => n.endsWith('.jar')).length === 2);
  g = mkGame(); res = await run(g, proj, mkMr({ installed: [{ filename: 'fabric-api.jar' }] }), { mc: '1.21.10' });
  t('Minecraft 1.21.10 gets the jar built for 1.21.10', res.r.jar === 'installed' && mods(g).join() === 'frost-nametag-0.7.1+mc1.21.10.jar' && sha(fs.readFileSync(path.join(g, 'mods', mods(g)[0]))) === sha(JAR10));
  g = mkGame(); res = await run(g, proj, mkMr({ installed: [{ filename: 'fabric-api.jar' }] }), { mc: '1.21.11' });
  t('Minecraft 1.21.11 gets the jar built for 1.21.11', res.r.jar === 'installed' && mods(g).join() === 'frost-nametag-0.7.1.jar');
  g = mkGame(); res = await run(g, proj, mkMr(), { mc: '1.21.9' });
  t('a version without a bundled jar gets nothing and the launch goes on', res.r.skipped === 'other-version' && mods(g).length === 0 && res.logs.some((l) => /1\.21\.9/.test(l) && /1\.21\.10/.test(l)), JSON.stringify(res));
  const re = require('../tools/../frost-mod').readBundle; const rb = await re(proj, '1.21.10');
  t('readBundle picks the entry for the version and checks its checksum', rb.man.jar === 'frost-nametag-0.7.1+mc1.21.10.jar' && Buffer.compare(rb.buf, JAR10) === 0);
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
})();
