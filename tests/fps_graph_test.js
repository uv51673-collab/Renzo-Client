// perf:fps reads only what the mod wrote (renzo/fps.csv), ignores damaged lines, and apply of the Performance profile leaves a boost marker.
const fs = require('fs'); const os = require('os'); const path = require('path');
let ok = 0, bad = 0; const t = (n, c) => { c ? ok++ : bad++; console.log(c ? 'PASS' : 'FAIL', n); };
(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fps-')); const handlers = {};
  const dir = path.join(root, 'fabric-1.21.11'); fs.mkdirSync(path.join(dir, 'renzo'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'renzo', 'fps.csv'), '1000,60,50\nbroken\n1010,70,55\n1020,-5,1\n1030,99999,1\n1040,80,60\n');
  fs.writeFileSync(path.join(dir, 'renzo', 'boost.json'), JSON.stringify({ at: 1015 }));
  require('../performance-ipc').register({ ipcMain: { handle: (n, f) => { handlers[n] = f; } }, getInstaller: () => ({ installed: () => true, findLoaderInstall: () => true }), getMr: () => ({}), instancesRoot: () => root, isGameRunning: () => false, logLine: () => {}, describeError: (e) => e.message });
  const r = await handlers['perf:fps']({}, { mc: '1.21.11', loader: 'fabric' });
  t('only valid rows come back', r.ok && r.points.length === 3 && r.points.map((p) => p.avg).join() === '60,70,80');
  t('boost marker is read', r.boostAt === 1015);
  const none = await handlers['perf:fps']({}, { mc: '1.20.1', loader: 'fabric' });
  t('no file means an empty list, not an error', none.ok && none.points.length === 0 && none.boostAt === null);
  const bad1 = await handlers['perf:fps']({}, { mc: '../x', loader: 'fabric' });
  t('a bad version id is refused', !bad1.ok);
  console.log(`${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
})();
