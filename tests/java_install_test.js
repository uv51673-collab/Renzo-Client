// Static checks: installing a version also fetches the Java it needs; the manual Java panel is gone from Settings and Home.
const fs = require('fs'); const path = require('path');
let ok = 0, bad = 0; const t = (n, c) => { c ? ok++ : bad++; console.log(c ? 'PASS' : 'FAIL', n); };
const rd = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const main = rd('main.js'), app = rd('renderer/app.js'), home = rd('renderer/home.js');
const inst = main.slice(main.indexOf("ipcMain.handle('install:start'"), main.indexOf("ipcMain.handle('install:cancel'"));
t('install:start downloads the needed Java (javaAuto.ensure)', /javaAuto\.ensure/.test(inst) && /recommendedMajor/.test(inst));
t('Java progress is sent on install:progress', /install:progress/.test(inst) && /Downloading Java/.test(inst));
t('a hand-picked Java in settings is not replaced', /cfg\.javaPath/.test(inst));
t('a Java failure does not fail the install', /java after install skipped/.test(inst));
t('Settings no longer shows the Java panel', !/settings-grid' }, javaPanel/.test(app));
t('Home no longer shows Java status', !/javaStatus\(\)/.test(home) && !/javaStatus\(\)\.kind/.test(app.slice(app.indexOf('function homePage'))));
console.log(`${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
