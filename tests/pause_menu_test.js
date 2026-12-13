// Static checks of the in-game Renzo pause menu sources (the class itself is compiled and exercised by CI; see mod/README).
const fs = require('fs'), path = require('path');
let ok = 0, bad = 0; const t = (n, c, x = '') => { c ? ok++ : bad++; console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); };
const mod = path.join(__dirname, '..', 'mod', 'src', 'main');
const J = path.join(mod, 'java/frostclient/nametag/client');
const scr = fs.readFileSync(path.join(J, 'RenzoPauseScreen.java'), 'utf8');
const hook = fs.readFileSync(path.join(J, 'FrostMenuMod.java'), 'utf8');
t('pause screen extends the vanilla one (keeps vanilla disconnect/save logic)', /class RenzoPauseScreen extends GameMenuScreen/.test(scr));
t('ESC pause menu is switched off for now (PAUSE_MENU_ON = false)', /PAUSE_MENU_ON = false/.test(hook));
t('ESC hook swaps only the exact vanilla class and only inside a world', /client\.world != null[^\n]*getClass\(\) == GameMenuScreen\.class[^\n]*new RenzoPauseScreen\(\)/.test(hook));
t('pending follow-up is handled every tick', /RenzoPauseScreen\.tickPending\(client\)/.test(hook));
t('only the launcher Discord invite is linked', (scr.match(/https?:\/\/[^"\s]+/g) || []).join() === 'https://discord.gg/KSjCUWbBGz' && fs.readFileSync(path.join(__dirname, '..', 'renderer/home.js'), 'utf8').includes("'https://discord.gg/KSjCUWbBGz'"));
t('every button label of the spec is present', ['Resume Game', 'Singleplayer', 'Multiplayer', 'Cosmetics', 'Mods', 'Store', 'Disconnect and Return to Menu', 'RENZO CLIENT'].every((l) => scr.includes(`"${l}"`)));
t('unavailable features are inert (no action)', /new Btn\("cosm", "Cosmetics", "hanger", false, null\)/.test(scr) && /new Btn\("store", "Store", "store", false, null\)/.test(scr));
const font = JSON.parse(fs.readFileSync(path.join(mod, 'resources/assets/frostclient/font/discord.json'), 'utf8'));
t('discord font points at an existing texture', font.providers[0].file === 'frostclient:font/discord.png' && fs.existsSync(path.join(mod, 'resources/assets/frostclient/textures/font/discord.png')));
t('every icon the screen uses exists', [...scr.matchAll(/new Btn\("[a-z]+", [^,]+, "([a-z]+)"/g)].every((m) => fs.readFileSync(path.join(J, 'Icons.java'), 'utf8').includes(`MAP.put("${m[1]}"`)));
console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
