// Static checks of the Renzo main menu (the mod cannot be compiled here; CI builds it, and a javac stub harness was used while writing it).
const fs = require('fs'); const path = require('path');
let ok = 0, bad = 0; const t = (n, c) => { c ? ok++ : bad++; console.log(c ? 'PASS' : 'FAIL', n); };
const J = path.join(__dirname, '..', 'mod/src/main/java/frostclient/nametag/client');
const R = path.join(__dirname, '..', 'mod/src/main/resources/assets/frostclient');
const scr = fs.readFileSync(path.join(J, 'RenzoTitleScreen.java'), 'utf8'), hook = fs.readFileSync(path.join(J, 'FrostMenuMod.java'), 'utf8');
t('extends the vanilla title screen (vanilla buttons do the work)', /class RenzoTitleScreen extends TitleScreen/.test(scr));
t('the five real vanilla buttons are used by translation key', ['menu.singleplayer', 'menu.multiplayer', 'menu.online', 'menu.options', 'menu.quit'].every((k) => scr.includes(`"${k}"`)));
t('labels Singleplayer, Multiplayer, Realms, Options, Quit Game', ['Singleplayer', 'Multiplayer', 'Realms', 'Options...', 'Quit Game'].every((k) => scr.includes(`"${k}"`)));
t('no fake buttons: only widgets found in vanilla get a button', /if \(w == null\) continue;/.test(scr));
t('hook swaps only the exact vanilla TitleScreen class, outside a world', /TITLE_MENU_ON && client\.world == null[^\n]*getClass\(\) == TitleScreen\.class[^\n]*new RenzoTitleScreen\(\)/.test(hook));
t('title menu switch is on', /TITLE_MENU_ON = true/.test(hook));
const font = JSON.parse(fs.readFileSync(path.join(R, 'font/renzo_bg.json'), 'utf8')).providers[0];
t('background font: 4 rows x 6 tiles, each under the 256 px glyph limit', font.chars.length === 4 && font.chars.every((r) => [...r].length === 6) && font.height <= 256);
t('background texture exists', fs.existsSync(path.join(R, 'textures/font/renzo_bg.png')));
t('no heavy effects (no blur, no shaders)', !/blur|shader/i.test(scr));
console.log(`${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
