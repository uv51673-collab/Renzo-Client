const fs = require('fs'), path = require('path'), os = require('os'), zlib = require('zlib');
const M = require(__dirname + '/../instance-files.js');
let ok = 0, bad = 0; const t = (n, c, x = '') => { c ? ok++ : bad++; console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); };
const base = path.join(os.tmpdir(), 'frost-ifiles-test'); fs.rmSync(base, { recursive: true, force: true });
const root = path.join(base, 'instances'); fs.mkdirSync(root, { recursive: true });
const mk = (dir, files) => { for (const [n, c] of Object.entries(files)) { const f = path.join(dir, n); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, c); } };
const str = (s) => { const b = Buffer.from(s); const l = Buffer.alloc(2); l.writeUInt16BE(b.length); return Buffer.concat([l, b]); };
const intTag = (name, v) => { const b = Buffer.alloc(4); b.writeInt32BE(v); return Buffer.concat([Buffer.from([3]), str(name), b]); };
const strTag = (name, v) => Buffer.concat([Buffer.from([8]), str(name), str(v)]);
const level = (mode) => zlib.gzipSync(Buffer.concat([Buffer.from([10]), str(''), Buffer.from([10]), str('Data'), strTag('LevelName', 'x'), intTag('GameType', mode), Buffer.from([0]), Buffer.from([0])]));
const handlers = {}; let running = false, answer = 0, opened = [], openErr = '';
M.register({
  ipcMain: { handle: (c, f) => { handlers[c] = f; } },
  dialog: { showMessageBox: async () => ({ response: answer }) }, BrowserWindow: { fromWebContents: () => null },
  shell: { openPath: async (p) => { opened.push(p); return openErr; } },
  instancesRoot: () => root, isGameRunning: () => running, logLine: () => {}, describeError: (e) => e.message,
});
const call = (c, o) => handlers[c]({}, o);
(async () => {
  const dir = path.join(root, 'fabric-9.9.9');
  mk(dir, { 'mods/a.jar': '1', 'mods/b.jar.disabled': '22', 'mods/notes.txt': 'x', 'resourcepacks/p.zip': 'zz',
    'saves/Alpha/region/r.mca': '0123456789', 'saves/Beta/x': 'x', 'saves/.hidden/x': 'x', 'options.txt': 'o' });
  fs.writeFileSync(path.join(dir, 'saves/Alpha/level.dat'), level(1)); fs.writeFileSync(path.join(dir, 'saves/Beta/level.dat'), level(3));
  t('nbt: reads GameType inside Data', M.nbtFindInt(zlib.gunzipSync(level(2)), 'GameType') === 2);
  t('nbt: garbage gives null, never throws', M.nbtFindInt(Buffer.from('not nbt at all'), 'GameType') === null);
  let r = await call('instfiles:content', { key: 'fabric-9.9.9', kind: 'mods' });
  t('content: jar and jar.disabled only, enabled flag, clean names', r.ok && r.items.length === 2 && r.items[0].name === 'a' && r.items[0].enabled && r.items[1].name === 'b' && !r.items[1].enabled, JSON.stringify(r));
  r = await call('instfiles:content', { key: 'fabric-9.9.9', kind: 'resourcepacks' });
  t('content: resource packs listed', r.ok && r.items.length === 1 && r.items[0].name === 'p');
  r = await call('instfiles:content', { key: 'fabric-9.9.9', kind: 'worlds' });
  t('content: unknown kind refused', !r.ok);
  r = await call('instfiles:content', { key: 'vanilla-1.0', kind: 'mods' });
  t('content: missing folder is just empty', r.ok && r.items.length === 0);
  r = await call('instfiles:toggle', { key: 'fabric-9.9.9', kind: 'mods', file: 'a.jar' });
  t('toggle: switching off renames to .disabled', r.ok && r.file === 'a.jar.disabled' && r.enabled === false && fs.existsSync(path.join(dir, 'mods/a.jar.disabled')) && !fs.existsSync(path.join(dir, 'mods/a.jar')));
  r = await call('instfiles:toggle', { key: 'fabric-9.9.9', kind: 'mods', file: 'a.jar.disabled' });
  t('toggle: switching on removes .disabled', r.ok && r.file === 'a.jar' && r.enabled === true && fs.existsSync(path.join(dir, 'mods/a.jar')));
  for (const f of ['../options.txt', 'sub/a.jar', '.hidden.jar', '', 'notes.txt']) { const x = await call('instfiles:toggle', { key: 'fabric-9.9.9', kind: 'mods', file: f }); t('toggle: refuses ' + JSON.stringify(f), !x.ok); }
  running = true; r = await call('instfiles:toggle', { key: 'fabric-9.9.9', kind: 'mods', file: 'a.jar' }); t('toggle: not while the game runs', !r.ok && /Close Minecraft/.test(r.error)); running = false;
  answer = 1; r = await call('instfiles:remove', { key: 'fabric-9.9.9', kind: 'mods', file: 'a.jar' }); t('remove: Cancel keeps the file', r.ok && r.cancelled && fs.existsSync(path.join(dir, 'mods/a.jar')));
  answer = 0; r = await call('instfiles:remove', { key: 'fabric-9.9.9', kind: 'mods', file: 'a.jar' }); t('remove: confirmed deletes only that file', r.ok && !fs.existsSync(path.join(dir, 'mods/a.jar')) && fs.existsSync(path.join(dir, 'mods/b.jar.disabled')));
  r = await call('instfiles:worlds', 'fabric-9.9.9');
  const a = r.items.find((w) => w.name === 'Alpha'), b = r.items.find((w) => w.name === 'Beta');
  t('worlds: two worlds, hidden folder skipped', r.ok && r.items.length === 2);
  t('worlds: game mode from level.dat', a.mode === 'Creative' && b.mode === 'Spectator', JSON.stringify(r.items));
  t('worlds: size counts the world files', a.size > 10 && Boolean(a.lastPlayed));
  mk(dir, { 'screenshots/2026-01-01_a.png': 'png1', 'screenshots/notes.txt': 'x', 'screenshots/b.png': 'png2' });
  r = await call('instfiles:screenshots', 'fabric-9.9.9');
  t('screenshots: pngs only, as data URLs', r.ok && r.items.length === 2 && r.total === 2 && /^data:image\/png;base64,/.test(r.items[0].url));
  r = await call('instfiles:screenshots', 'vanilla-1.0'); t('screenshots: none yet is empty', r.ok && r.items.length === 0 && r.total === 0);
  r = await call('instfiles:files', { key: 'fabric-9.9.9' });
  t('files: folders first, then files, with sizes', r.ok && r.items[0].dir === true && r.items.some((f) => f.name === 'options.txt' && f.size === 1 && !f.dir));
  r = await call('instfiles:files', { key: 'fabric-9.9.9', sub: 'saves/Alpha' });
  t('files: can open a subfolder', r.ok && r.sub === 'saves/Alpha' && r.items.some((f) => f.name === 'level.dat'));
  for (const s of ['..', '../..', 'saves/../../x', 'a\\b']) { const x = await call('instfiles:files', { key: 'fabric-9.9.9', sub: s }); t('files: refuses ' + JSON.stringify(s), !x.ok); }
  for (const k of ['../x', 'forge-1.0', 'vanilla-../etc', '']) { const x = await call('instfiles:worlds', k); t('bad key refused: ' + JSON.stringify(k), !x.ok); }
  r = await call('instfiles:openFolder', { key: 'fabric-9.9.9', sub: 'saves' }); t('openFolder: opens exactly that folder', r.ok && opened[0] === path.join(dir, 'saves'));
  r = await call('instfiles:openFolder', { key: 'fabric-9.9.9', sub: '../x' }); t('openFolder: other folders refused', !r.ok);
  console.log(bad ? `${bad} FAILED` : `all ${ok} passed`); process.exit(bad ? 1 : 0);
})();
