// The launcher must actually call the mod installer on a Fabric launch (the module alone was tested before, but nothing called it).
const fs = require('fs'), path = require('path');
let ok = 0, bad = 0; const t = (n, c) => { c ? ok++ : bad++; console.log(c ? 'PASS' : 'FAIL', n); };
const main = fs.readFileSync(path.join(__dirname, '../main.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8'));
t('main.js requires ./frost-mod', /require\('\.\/frost-mod'\)/.test(main));
t('main.js calls frostMod.prepare with the instance folder, version, loader and app folder', /frostMod\.prepare\(\{[^}]*gameDir[^}]*mc: id[^}]*loader[^}]*appDir: __dirname/.test(main));
t('the mod is prepared before the game command is built', main.indexOf('frostMod.prepare') > 0 && main.indexOf('frostMod.prepare') < main.indexOf('launch.buildCommand'));
t('a failure in the mod step is caught (never blocks the launch)', /catch \(modErr\)/.test(main));
t('in-game skin runs automatically (no dialog) on Fabric launch', /ingame-skin'\)\.prepare\(\{[\s\S]*?auto: true/.test(main));
t('packaged app includes assets/mods and the frost-mod module', pkg.build.files.includes('assets/**') && pkg.build.files.includes('*.js'));
console.log(bad ? `${bad} FAILED` : `all ${ok} passed`); process.exit(bad ? 1 : 0);
