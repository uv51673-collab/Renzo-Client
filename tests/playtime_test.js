// Playtime tracking: sessions, midnight split, crash recovery, tiny sessions ignored.
const fs = require('fs'); const os = require('os'); const path = require('path');
const { create, MIN_SESSION_SEC } = require('../playtime');
let fail = 0; const t = (n, c, x = '') => { if (!c) fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  ' + x : ''}`); };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-')); const file = path.join(dir, 'playtime.json');
let clock = new Date(2026, 11, 5, 10, 0, 0).getTime(); const now = () => clock;
const mk = (f = file) => create({ file: f, now, setIntervalFn: () => ({ unref() {} }), clearIntervalFn: () => {} });

let p = mk();
t('starts empty', p.summary().totalSec === 0 && !p.summary().playingNow);
p.start('fabric-1.21.11'); clock += 3600e3; 
t('live session counts while playing', p.summary().playingNow && p.summary().totalSec === 3600);
t('stop returns seconds', p.stop() === 3600);
let s = p.summary();
t('total, sessions, longest', s.totalSec === 3600 && s.sessions === 1 && s.longestSec === 3600);
t('per-instance total', s.byKey['fabric-1.21.11'] === 3600);
t('today bar has the hour', s.days[6].sec === 3600 && s.days.length === 7);
p.start('vanilla-1.20.4'); clock += (MIN_SESSION_SEC - 1) * 1000;
t('tiny session ignored', p.stop() === null && p.summary().sessions === 1);
clock = new Date(2026, 11, 5, 23, 30, 0).getTime(); p.start('fabric-1.21.11'); clock += 3600e3;   // crosses midnight
p.stop(); s = p.summary();
const d5 = s.days.find((d) => d.date === '2026-12-05'); const d6 = s.days.find((d) => d.date === '2026-12-06');
t('midnight split values', d5 && d6 && d5.sec === 3600 + 1800 && d6.sec === 1800, JSON.stringify([d5, d6]));
t('week total sums days', s.weekSec === s.days.reduce((n, d) => n + d.sec, 0) && s.weekSec === 7200);
// persistence + crash recovery
p.start('fabric-1.21.11'); clock += 600e3;
const crashed = JSON.parse(fs.readFileSync(file, 'utf8'));
t('active session is saved to disk', crashed.active && crashed.active.key === 'fabric-1.21.11');
clock += 5 * 3600e3;                                // the launcher died here, hours pass
const before = p.summary().totalSec;
const p2 = mk();                                    // next launcher start
t('stale session closed at last heartbeat (no phantom hours)', p2.summary().totalSec === 7200 && !p2.summary().playingNow, `${before} -> ${p2.summary().totalSec}`);
fs.writeFileSync(file, '{not json');
t('corrupt file starts fresh without throwing', mk().summary().totalSec === 0);
console.log(fail ? `\n${fail} FAILED` : '\nplaytime: all passed'); process.exit(fail ? 1 : 0);
