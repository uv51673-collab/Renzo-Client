// Modpack export: Modrinth .mrpack and CurseForge .zip built from a fake instance folder; read back with the launcher's own zip reader.
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { createExporter, crc32 } = require('../modpack-export.js');
const { readZip } = require('../install.js');
let ok = 0, bad = 0; const t = (n, c, x = '') => { c ? ok++ : bad++; console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); };
const fail = async (fn) => { try { await fn(); return null; } catch (e) { return e; } };
const sha = (b, a) => crypto.createHash(a).update(b).digest('hex');
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'renzo-pack-'));
  const w = (rel, data) => { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); return Buffer.from(data); };
  const A = w('mods/sodium.jar', 'SODIUM'), B = w('mods/handmade.jar', 'HAND'), C = w('mods/cfmod.jar', 'CFMOD');
  w('mods/off.jar.disabled', 'OFF'); w('resourcepacks/pack.zip', 'PACK'); w('config/sodium.toml', 'a=1'); w('config/.secret', 'x'); w('config/run.log', 'log');
  w('saves/World/level.dat', 'LEVEL'); w('options.txt', 'x'); w('screenshots/a.png', 'png'); w('mods/we ird;name.jar', 'WEIRD');
  const key = (type, f) => `${type}/${f}`;
  const manifest = { files: { [key('mod', 'cfmod.jar')]: { source: 'curseforge', projectId: 'cf:123', versionId: 456, sha1: sha(C, 'sha1') } } };
  const identify = async (sha1) => sha1 === sha(A, 'sha1') ? { projectId: 'AANobbMI', file: { url: 'https://cdn.modrinth.com/data/AANobbMI/versions/x/sodium.jar', sha1, sha512: sha(A, 'sha512'), size: A.length, filename: 'sodium.jar' } } : null;
  const ex = createExporter({ identify, readManifest: async () => manifest, manifestKey: key });
  const base = { instDir: dir, mc: '1.21.11', loader: 'fabric', loaderVersion: '0.17.3', name: 'My Pack', version: '1.0.0', summary: 's' };
  t('crc32 known value', crc32(Buffer.from('123456789')) === 0xCBF43926);

  let r = await ex.build({ ...base, format: 'modrinth' });
  let z = Object.fromEntries(readZip(r.buffer).map((e) => [e.name, e.data]));
  const idx = JSON.parse(z['modrinth.index.json'].toString());
  t('mrpack: index has game, name, version, dependencies', idx.formatVersion === 1 && idx.game === 'minecraft' && idx.name === 'My Pack' && idx.versionId === '1.0.0' && idx.dependencies.minecraft === '1.21.11' && idx.dependencies['fabric-loader'] === '0.17.3');
  t('mrpack: the Modrinth mod is listed with link and both checksums', idx.files.length === 1 && idx.files[0].path === 'mods/sodium.jar' && idx.files[0].downloads[0].startsWith('https://cdn.modrinth.com/') && idx.files[0].hashes.sha1 === sha(A, 'sha1') && idx.files[0].hashes.sha512 === sha(A, 'sha512') && idx.files[0].fileSize === A.length);
  t('mrpack: files not on Modrinth go to overrides, byte for byte', z['overrides/mods/handmade.jar'].equals(B) && z['overrides/mods/cfmod.jar'].equals(C) && z['overrides/resourcepacks/pack.zip'].equals(Buffer.from('PACK')));
  t('mrpack: config included, hidden/log files, disabled mods, saves, options, screenshots are not', z['overrides/config/sodium.toml'].toString() === 'a=1' && !Object.keys(z).some((n) => /secret|run\.log|off\.jar|level\.dat|options\.txt|screenshots/.test(n)));
  t('mrpack: unusual file name skipped and reported', !Object.keys(z).some((n) => n.includes('weird') || n.includes('we ird')) && r.notes.some((x) => x.includes('we ird;name.jar')));
  t('mrpack extension', r.ext === 'mrpack' && r.listed === 1);

  r = await ex.build({ ...base, format: 'curseforge' });
  z = Object.fromEntries(readZip(r.buffer).map((e) => [e.name, e.data]));
  const man = JSON.parse(z['manifest.json'].toString());
  t('curseforge: manifest basics', man.manifestType === 'minecraftModpack' && man.manifestVersion === 1 && man.minecraft.version === '1.21.11' && man.minecraft.modLoaders[0].id === 'fabric-0.17.3' && man.overrides === 'overrides' && man.name === 'My Pack');
  t('curseforge: CurseForge-installed mod listed by ids', man.files.length === 1 && man.files[0].projectID === 123 && man.files[0].fileID === 456 && man.files[0].required === true);
  t('curseforge: the Modrinth-only mod is packed into overrides (no invented ids)', z['overrides/mods/sodium.jar'].equals(A) && !z['overrides/mods/cfmod.jar'] && r.ext === 'zip');

  r = await ex.build({ ...base, loader: 'vanilla', loaderVersion: null, format: 'curseforge' });
  z = Object.fromEntries(readZip(r.buffer).map((e) => [e.name, e.data]));
  t('vanilla instance: no loader in the manifest', JSON.parse(z['manifest.json'].toString()).minecraft.modLoaders.length === 0);
  let e = await fail(() => ex.build({ ...base, format: 'x' })); t('bad format refused', Boolean(e));
  e = await fail(() => ex.build({ ...base, name: ' ', format: 'modrinth' })); t('empty name refused', Boolean(e));
  e = await fail(() => ex.build({ ...base, version: '1 0', format: 'modrinth' })); t('bad version refused', Boolean(e));
  e = await fail(() => ex.build({ ...base, loaderVersion: '../x', format: 'modrinth' })); t('bad loader version refused', Boolean(e));
  console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('CRASH', e); process.exit(1); });
