// Content Browser backend: Modrinth + CurseForge search/details/install/update/remove/detect against local fake servers. No real network.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), zlib = require('zlib');
const I = require('../install.js'), M = require('../modrinth.js'), C = require('../content.js'), CF = require('../curseforge.js');
const sha = (b, a = 'sha512') => crypto.createHash(a).update(b).digest('hex');
let ok = 0, bad = 0; const t = (n, c, x = '') => { c ? ok++ : bad++; console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); };
const fail = async (fn) => { try { await fn(); return null; } catch (e) { return e; } };
const routes = new Map(); const files = new Map(); const hits = [];
const server = http.createServer((req, res) => {
  hits.push(req.url); const u = new URL(req.url, 'http://x'); const p = u.pathname;
  if (p.startsWith('/cdn/')) { const f = files.get(p); if (!f) { res.statusCode = 404; return res.end(); } return res.end(f); }
  const r = routes.get(p); if (!r) { res.statusCode = 404; return res.end('{}'); }
  res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(typeof r === 'function' ? r(u) : r));
});
// tiny ZIP writer (stored) for world fixtures
function zip(entries) {
  const loc = []; const cen = []; let off = 0;
  for (const [name, data] of entries) {
    const n = Buffer.from(name); const d = Buffer.from(data); const crc = zlib.crc32(d);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(d.length, 18); lh.writeUInt32LE(d.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(d.length, 20); ch.writeUInt32LE(d.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(off, 42);
    loc.push(lh, n, d); cen.push(ch, n); off += 30 + n.length + d.length;
  }
  const c = Buffer.concat(cen); const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(c.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...loc, c, end]);
}
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
  const root = '/tmp/ctest/mc', ir = '/tmp/ctest/instances'; fs.rmSync('/tmp/ctest', { recursive: true, force: true }); fs.mkdirSync(root, { recursive: true });
  const inst = I.createInstaller({ root, hosts: ['127.0.0.1'], allowLocalHttp: true });
  const mr = M.createModrinth({ installer: inst, root, apiBase: base + '/v2', retryMs: 10 });
  let key = ''; let cfCalls = [];
  const cfFetch = async (url, opts) => {
    cfCalls.push({ url, headers: opts.headers }); const u = new URL(url); const h = cfRoutes.get(u.pathname);
    if (!h) return { status: 404, ok: false, json: async () => ({}) };
    const r = typeof h === 'function' ? h(u) : h; if (r.__status) return { status: r.__status, ok: false, json: async () => ({}) };
    return { status: 200, ok: true, json: async () => r };
  };
  const cfRoutes = new Map();
  const cf = CF.createCurseForge({ getKey: () => key, fetchImpl: cfFetch, base: 'https://cf.test', retryMs: 5 });
  const c = C.createContent({ mr, cf, installer: inst, instancesRoot: () => ir });
  const KEY = 'fabric-9.9.9'; const dir = path.join(ir, KEY); fs.mkdirSync(dir, { recursive: true });
  const emitted = []; const ctx = () => ({ signal: new AbortController().signal, emit: (p) => emitted.push(p.phase) });

  // ---- fixtures (Modrinth)
  const file = (name, body) => { const b = Buffer.from(body); files.set('/cdn/' + name, b); return { hashes: { sha512: sha(b), sha1: sha(b, 'sha1') }, url: base + '/cdn/' + name, filename: name, primary: true, size: b.length }; };
  const ver = (id, pid, f, deps = [], extra = {}) => ({ id, project_id: pid, name: id, version_number: '1.0.' + id, version_type: 'release', date_published: '2026-01-01T00:00:00Z', downloads: 5, game_versions: ['9.9.9'], loaders: ['fabric'], files: [f], dependencies: deps, ...extra });
  routes.set('/v2/search', (u) => ({ hits: [{ project_id: 'AAAAAAAA', slug: 'a', title: 'Alpha', description: 'd', author: 'x', icon_url: null, downloads: 10, follows: 1, categories: ['fabric', 'optimization'], versions: ['9.9.9'], project_type: 'mod' }], offset: Number(u.searchParams.get('offset')), limit: 20, total_hits: 123 }));
  routes.set('/v2/tag/category', [{ name: 'optimization', project_type: 'mod' }, { name: 'utility', project_type: 'mod' }, { name: 'cursed', project_type: 'resourcepack' }]);
  let r = await c.search({ source: 'modrinth', type: 'mod', mc: '9.9.9', loaders: ['fabric', 'quilt'], categories: ['optimization', 'utility'], sort: 'relevance', query: 'sod', offset: 20 });
  const u1 = new URL(hits[hits.length - 1], 'http://x');
  t('modrinth search: facets = type, version, loaders (OR), each category (AND)', u1.searchParams.get('facets') === '[["project_type:mod"],["versions:9.9.9"],["categories:fabric","categories:quilt"],["categories:optimization"],["categories:utility"]]', u1.searchParams.get('facets'));
  t('modrinth search: real sort + offset + total passed through', u1.searchParams.get('index') === 'relevance' && u1.searchParams.get('offset') === '20' && r.total === 123 && r.hits[0].source === 'modrinth');
  await c.search({ source: 'modrinth', type: 'datapack', mc: '9.9.9' });
  t('datapack search: mod project type + datapack tag', new URL(hits[hits.length - 1], 'http://x').searchParams.get('facets') === '[["project_type:mod"],["categories:datapack"],["versions:9.9.9"]]');
  await c.search({ source: 'modrinth', type: 'shader', mc: '9.9.9', loaders: ['fabric'] });
  t('shader search: no loader facet', new URL(hits[hits.length - 1], 'http://x').searchParams.get('facets') === '[["project_type:shader"],["versions:9.9.9"]]');
  r = await c.search({ source: 'modrinth', type: 'world', mc: '9.9.9' });
  t('modrinth worlds: honest "not hosted", no fake results', r.hits.length === 0 && /CurseForge/.test(r.unsupported));
  let e = await fail(() => c.search({ source: 'modrinth', type: 'mod', categories: ['a&b'] })); t('category injection refused', Boolean(e));
  e = await fail(() => c.search({ source: 'x', type: 'mod' })); t('unknown source refused', Boolean(e));
  const cats = await c.categories({ source: 'modrinth', type: 'mod' });
  t('categories: all 19 listed, only provider-supported ones enabled', cats.length === 19 && cats.find((x) => x.id === 'optimization').enabled && !cats.find((x) => x.id === 'magic').enabled && cats[0].label === 'Adventure' && cats[18].label === 'Worldgen');

  // ---- install a mod with a required dependency
  const fMain = file('main.jar', 'MAIN-JAR'), fDep = file('dep.jar', 'DEP-JAR');
  routes.set('/v2/project/MAINAAAA/version', [ver('v1', 'MAINAAAA', fMain, [{ project_id: 'DEPAAAAA', dependency_type: 'required' }])]);
  routes.set('/v2/project/DEPAAAAA/version', [ver('d1', 'DEPAAAAA', fDep)]);
  routes.set('/v2/projects', [{ id: 'MAINAAAA', title: 'Main' }, { id: 'DEPAAAAA', title: 'Dep' }]);
  r = await c.install({ key: KEY, source: 'modrinth', type: 'mod', id: 'MAINAAAA' }, ctx());
  t('mod installed with its required dependency, into mods/', fs.existsSync(path.join(dir, 'mods/main.jar')) && fs.existsSync(path.join(dir, 'mods/dep.jar')) && r.dependencies.includes('Dep'));
  t('progress phases reported', emitted.includes('Preparing download') && emitted.includes('Installing dependencies') && emitted.includes('Completed'), emitted.join(','));
  let inl = (await c.installed({ key: KEY, type: 'mod' })).items;
  t('installed: matched by project id, versions recorded', inl.find((x) => x.filename === 'main.jar').projectId === 'MAINAAAA' && inl.find((x) => x.filename === 'main.jar').versionId === 'v1' && inl.length === 2);
  e = await fail(() => c.install({ key: KEY, source: 'modrinth', type: 'mod', id: 'MAINAAAA' }, ctx())); t('installing again is refused (no duplicates)', e && /Already installed/.test(e.message), e && e.message);
  e = await fail(() => c.install({ key: KEY, source: 'modrinth', type: 'mod', id: 'MAINAAAA', mc: '1.0.0' }, ctx())); t('other Minecraft version than the instance is refused', e && /Minecraft 9\.9\.9/.test(e.message));
  fs.mkdirSync(path.join(ir, 'vanilla-9.9.9'), { recursive: true });
  e = await fail(() => c.install({ key: 'vanilla-9.9.9', source: 'modrinth', type: 'mod', id: 'MAINAAAA' }, ctx())); t('mods into a Vanilla instance are refused', e && /Fabric/.test(e.message));
  e = await fail(() => c.install({ key: '../etc', source: 'modrinth', type: 'mod', id: 'MAINAAAA' }, ctx())); t('bad instance key refused', Boolean(e));
  routes.set('/v2/project/NOVERSION/version', []);
  e = await fail(() => c.install({ key: KEY, source: 'modrinth', type: 'mod', id: 'NOVERSION' }, ctx())); t('no compatible version -> clear error, nothing written', Boolean(e) && !fs.existsSync(path.join(dir, 'mods/NOVERSION')));

  // ---- resource pack + shader go to their own folders
  const fPack = file('pack.zip', 'PACK'), fShader = file('shade.zip', 'SHADE');
  routes.set('/v2/project/PACKAAAA/version', [ver('p1', 'PACKAAAA', fPack, [], { loaders: ['minecraft'] })]);
  routes.set('/v2/project/SHADAAAA/version', [ver('s1', 'SHADAAAA', fShader, [], { loaders: ['iris'] })]);
  await c.install({ key: KEY, source: 'modrinth', type: 'resourcepack', id: 'PACKAAAA' }, ctx());
  await c.install({ key: KEY, source: 'modrinth', type: 'shader', id: 'SHADAAAA' }, ctx());
  t('resource pack -> resourcepacks/, shader -> shaderpacks/', fs.existsSync(path.join(dir, 'resourcepacks/pack.zip')) && fs.existsSync(path.join(dir, 'shaderpacks/shade.zip')) && !fs.existsSync(path.join(dir, 'mods/pack.zip')));

  // ---- data pack needs a world
  const fDp = file('dp.zip', 'DATAPACK');
  routes.set('/v2/project/DATAAAAA/version', (u) => { t('datapack versions asked with loader "datapack"', u.searchParams.get('loaders') === '["datapack"]', u.search); return [ver('x1', 'DATAAAAA', fDp, [], { loaders: ['datapack'] })]; });
  e = await fail(() => c.install({ key: KEY, source: 'modrinth', type: 'datapack', id: 'DATAAAAA' }, ctx())); t('data pack without a world is refused', e && /world/i.test(e.message));
  fs.mkdirSync(path.join(dir, 'saves/My World'), { recursive: true }); fs.writeFileSync(path.join(dir, 'saves/My World/level.dat'), 'x');
  fs.mkdirSync(path.join(dir, 'saves/not-a-world'), { recursive: true });
  t('worlds listed (only folders with level.dat)', JSON.stringify((await c.worlds(KEY)).items) === '["My World"]');
  for (const w of ['../x', '..', 'a/b', 'Nope']) { e = await fail(() => c.install({ key: KEY, source: 'modrinth', type: 'datapack', id: 'DATAAAAA', world: w }, ctx())); t(`data pack world "${w}" refused`, Boolean(e)); }
  await c.install({ key: KEY, source: 'modrinth', type: 'datapack', id: 'DATAAAAA', world: 'My World' }, ctx());
  t('data pack -> saves/<world>/datapacks/', fs.existsSync(path.join(dir, 'saves/My World/datapacks/dp.zip')));
  t('data pack status tracked per world', (await c.installed({ key: KEY, type: 'datapack', world: 'My World' })).items[0].projectId === 'DATAAAAA');

  // ---- update: the old file goes only after the new one is in
  const fMain2 = file('main2.jar', 'MAIN-JAR-2');
  routes.set('/v2/project/MAINAAAA/version', [ver('v2', 'MAINAAAA', fMain2, []), ver('v1', 'MAINAAAA', fMain, [{ project_id: 'DEPAAAAA', dependency_type: 'required' }])]);
  let up = await c.checkUpdates({ key: KEY, type: 'mod' });
  t('update available detected (installed v1, latest v2)', up.updates.length === 1 && up.updates[0].projectId === 'MAINAAAA' && up.updates[0].latestId === 'v2', JSON.stringify(up));
  await c.update({ key: KEY, source: 'modrinth', type: 'mod', id: 'MAINAAAA' }, ctx());
  t('update installs the new file and removes the old one', fs.existsSync(path.join(dir, 'mods/main2.jar')) && !fs.existsSync(path.join(dir, 'mods/main.jar')) && fs.existsSync(path.join(dir, 'mods/dep.jar')));
  up = await c.checkUpdates({ key: KEY, type: 'mod' }); t('after update: nothing to update', up.updates.length === 0);

  // ---- identify unmanaged files by checksum
  fs.writeFileSync(path.join(dir, 'mods/handmade.jar'), 'HANDMADE'); fs.writeFileSync(path.join(dir, 'mods/mystery.jar'), 'MYSTERY');
  routes.set('/v2/version_file/' + sha('HANDMADE', 'sha1'), { id: 'hv1', project_id: 'HANDAAAA', version_number: '3.0' });
  const dt = await c.detect({ key: KEY, type: 'mod' });
  t('unmanaged file recognised by checksum, unknown one left alone', dt.found === 1 && dt.items.find((x) => x.filename === 'handmade.jar').projectId === 'HANDAAAA' && dt.items.find((x) => x.filename === 'mystery.jar').projectId === null);
  // ---- remove
  const rm = await c.remove({ key: KEY, type: 'mod', filename: 'handmade.jar' });
  t('remove deletes only that file and updates the list', !fs.existsSync(path.join(dir, 'mods/handmade.jar')) && fs.existsSync(path.join(dir, 'mods/mystery.jar')) && !rm.items.some((x) => x.filename === 'handmade.jar'));
  e = await fail(() => c.remove({ key: KEY, type: 'mod', filename: '../../x.jar' })); t('remove path traversal refused', Boolean(e));
  e = await fail(() => c.remove({ key: KEY, type: 'world', filename: 'My World' })); t('worlds are never deleted from the browser', e && /never deleted/.test(e.message));

  // ================= CurseForge =================
  e = await fail(() => c.search({ source: 'curseforge', type: 'mod', mc: '9.9.9' })); t('no API key -> clear "nokey" error, no request sent', e && e.code === 'nokey' && cfCalls.length === 0);
  key = 'K'.repeat(30);
  const cfMod = (id, extra = {}) => ({ id, name: 'CF Mod ' + id, slug: 'cf-' + id, summary: 'sum', downloadCount: 5000, authors: [{ name: 'dev' }], logo: { thumbnailUrl: 'https://media.forgecdn.net/a.png' }, categories: [{ id: 1, name: 'Performance' }], links: { websiteUrl: 'https://www.curseforge.com/minecraft/mc-mods/cf-' + id }, latestFilesIndexes: [{ gameVersion: '9.9.9', modLoader: 4 }], dateModified: '2026-02-02T00:00:00Z', ...extra });
  cfRoutes.set('/v1/mods/search', { data: [cfMod(11)], pagination: { index: 0, pageSize: 20, resultCount: 1, totalCount: 777 } });
  cfRoutes.set('/v1/categories', { data: [{ id: 500, name: 'Performance', slug: 'performance', classId: 6, parentCategoryId: 6 }, { id: 501, name: 'Magic', slug: 'magic', classId: 6, parentCategoryId: 6 }, { id: 9, name: 'Sub', slug: 'sub', classId: 6, parentCategoryId: 500 }] });
  r = await c.search({ source: 'curseforge', type: 'mod', mc: '9.9.9', loaders: ['fabric'], categories: ['optimization', 'magic'], sort: 'downloads', query: 'x', offset: 20 });
  const cu = new URL(cfCalls[cfCalls.length - 1].url);
  t('curseforge search: class, version, loader, sort, paging, key header', cu.searchParams.get('classId') === '6' && cu.searchParams.get('gameVersion') === '9.9.9' && cu.searchParams.get('modLoaderType') === '4' && cu.searchParams.get('sortField') === '6' && cu.searchParams.get('index') === '20' && cfCalls[cfCalls.length - 1].headers['x-api-key'] === key, cu.search);
  t('curseforge categories mapped to provider ids', JSON.parse(cu.searchParams.get('categoryIds')).join() === '500,501', cu.search);
  t('curseforge results are mapped (title, downloads, author, icon host-checked, total)', r.hits[0].title === 'CF Mod 11' && r.hits[0].downloads === 5000 && r.hits[0].author === 'dev' && r.hits[0].icon && r.total === 777 && r.hits[0].source === 'curseforge');
  for (const [ty, cid] of [['resourcepack', '12'], ['shader', '6552'], ['datapack', '6945'], ['world', '17']]) { await c.search({ source: 'curseforge', type: ty, mc: '9.9.9' }); const q = new URL(cfCalls[cfCalls.length - 1].url); t(`curseforge ${ty} -> classId ${cid}${ty === 'mod' ? '' : ', no loader filter'}`, q.searchParams.get('classId') === cid && !q.searchParams.get('modLoaderType')); }
  const cc = await c.categories({ source: 'curseforge', type: 'mod' });
  t('curseforge categories: matched ones enabled, others disabled', cc.find((x) => x.id === 'optimization').enabled && cc.find((x) => x.id === 'magic').enabled && !cc.find((x) => x.id === 'cursed').enabled);
  cfRoutes.set('/v1/mods/search', { __status: 403 }); e = await fail(() => c.search({ source: 'curseforge', type: 'mod', query: 'zz' })); t('rejected key -> clear message', e && e.code === 'badkey');
  cfRoutes.set('/v1/mods/search', { __status: 429 }); e = await fail(() => c.search({ source: 'curseforge', type: 'mod', query: 'yy' })); t('rate limited -> "busy" after retries', e && e.code === 'busy');
  cfRoutes.set('/v1/mods/search', { data: [cfMod(11)], pagination: { index: 0, totalCount: 1 } });

  // ---- CurseForge install (+ required dependency, checksum, no-third-party-download refusal)
  const cfFile = (id, name, body, deps = [], over = {}) => { const b = Buffer.from(body); files.set('/cdn/' + name, b); return { id, displayName: name, fileName: name, releaseType: 1, fileDate: '2026-03-0' + id + 'T00:00:00Z', fileLength: b.length, downloadUrl: base + '/cdn/' + name, hashes: [{ value: sha(b, 'sha1'), algo: 1 }], gameVersions: ['9.9.9', 'Fabric'], dependencies: deps, downloadCount: 1, ...over }; };
  cfRoutes.set('/v1/mods/21/files', { data: [cfFile(1, 'cfmain.jar', 'CFMAIN', [{ modId: 22, relationType: 3 }, { modId: 23, relationType: 2 }])] });
  cfRoutes.set('/v1/mods/22/files', { data: [cfFile(2, 'cfdep.jar', 'CFDEP')] });
  r = await c.install({ key: KEY, source: 'curseforge', type: 'mod', id: '21' }, ctx());
  t('curseforge mod + required dependency installed (optional one skipped)', fs.existsSync(path.join(dir, 'mods/cfmain.jar')) && fs.existsSync(path.join(dir, 'mods/cfdep.jar')) && r.dependencies.length === 1);
  inl = (await c.installed({ key: KEY, type: 'mod' })).items; const im = inl.find((x) => x.filename === 'cfmain.jar');
  t('curseforge install recorded: project id cf:21, source curseforge', im.projectId === 'cf:21' && im.source === 'curseforge');
  e = await fail(() => c.install({ key: KEY, source: 'curseforge', type: 'mod', id: '21' }, ctx())); t('curseforge duplicate refused', e && /Already installed/.test(e.message));
  cfRoutes.set('/v1/mods/31/files', { data: [cfFile(3, 'closed.jar', 'CLOSED', [], { downloadUrl: null })] });
  e = await fail(() => c.install({ key: KEY, source: 'curseforge', type: 'mod', id: '31' }, ctx())); t('download disabled by the author -> explained, not faked', e && /only allows downloading on CurseForge/.test(e.message) && !fs.existsSync(path.join(dir, 'mods/closed.jar')));
  cfRoutes.set('/v1/mods/32/files', { data: [cfFile(4, 'badhash.jar', 'REAL', [], { hashes: [{ value: 'a'.repeat(40), algo: 1 }] })] });
  e = await fail(() => c.install({ key: KEY, source: 'curseforge', type: 'mod', id: '32' }, ctx())); t('wrong checksum -> rejected, nothing left behind', Boolean(e) && !fs.existsSync(path.join(dir, 'mods/badhash.jar')) && !fs.existsSync(path.join(dir, 'mods/badhash.jar.part')));
  cfRoutes.set('/v1/mods/33/files', { data: [cfFile(5, '../evil.jar', 'EVIL')] });
  e = await fail(() => c.install({ key: KEY, source: 'curseforge', type: 'mod', id: '33' }, ctx())); t('unsafe file name refused', Boolean(e) && !fs.existsSync(path.join(dir, 'evil.jar')));
  cfRoutes.set('/v1/mods/34/files', { data: [cfFile(6, 'other.jar', 'OTHER', [], { gameVersions: ['1.0.0', 'Fabric'] })] });
  e = await fail(() => c.install({ key: KEY, source: 'curseforge', type: 'mod', id: '34' }, ctx())); t('file for another Minecraft version is not installed', e && /no file for Minecraft 9\.9\.9/.test(e.message), e && e.message);

  // ---- CurseForge world
  const world = zip([['Cool World/level.dat', 'LEVEL'], ['Cool World/region/r.0.0.mca', 'REGION']]);
  files.set('/cdn/world.zip', world);
  cfRoutes.set('/v1/mods/41/files', { data: [{ id: 7, displayName: 'world.zip', fileName: 'world.zip', releaseType: 1, fileDate: '2026-04-01T00:00:00Z', fileLength: world.length, downloadUrl: base + '/cdn/world.zip', hashes: [{ value: sha(world, 'sha1'), algo: 1 }], gameVersions: ['9.9.9'], dependencies: [] }] });
  r = await c.install({ key: KEY, source: 'curseforge', type: 'world', id: '41', title: 'Cool' }, ctx());
  t('world extracted into saves/<name>/ with its structure', fs.readFileSync(path.join(dir, 'saves/Cool World/level.dat'), 'utf8') === 'LEVEL' && fs.existsSync(path.join(dir, 'saves/Cool World/region/r.0.0.mca')) && r.files[0] === 'Cool World');
  t('world download zip cleaned up', !fs.existsSync(path.join(dir, '.renzo-tmp/world.zip')));
  fs.rmSync(path.join(dir, 'frost-installed.json'), { force: true });
  r = await c.install({ key: KEY, source: 'curseforge', type: 'world', id: '41' }, ctx());
  t('same world again never overwrites: a free name is used', r.files[0] === 'Cool World (2)' && fs.readFileSync(path.join(dir, 'saves/Cool World/level.dat'), 'utf8') === 'LEVEL');
  const evil = zip([['W/level.dat', 'L'], ['W/../../escape.txt', 'X']]);
  files.set('/cdn/evil.zip', evil);
  cfRoutes.set('/v1/mods/42/files', { data: [{ id: 8, displayName: 'evil.zip', fileName: 'evil.zip', releaseType: 1, fileDate: '2026-04-01T00:00:00Z', fileLength: evil.length, downloadUrl: base + '/cdn/evil.zip', hashes: [{ value: sha(evil, 'sha1'), algo: 1 }], gameVersions: ['9.9.9'], dependencies: [] }] });
  e = await fail(() => c.install({ key: KEY, source: 'curseforge', type: 'world', id: '42' }, ctx()));
  t('world with a path-traversal entry is refused and removed', Boolean(e) && !fs.existsSync('/tmp/ctest/escape.txt') && !fs.existsSync(path.join(dir, 'saves/W')) && !fs.existsSync(path.join(ir, 'escape.txt')));
  const nolvl = zip([['x/readme.txt', 'hi']]); files.set('/cdn/nolvl.zip', nolvl);
  cfRoutes.set('/v1/mods/43/files', { data: [{ id: 9, displayName: 'nolvl.zip', fileName: 'nolvl.zip', releaseType: 1, fileDate: '2026-04-01T00:00:00Z', fileLength: nolvl.length, downloadUrl: base + '/cdn/nolvl.zip', hashes: [{ value: sha(nolvl, 'sha1'), algo: 1 }], gameVersions: ['9.9.9'], dependencies: [] }] });
  e = await fail(() => c.install({ key: KEY, source: 'curseforge', type: 'world', id: '43' }, ctx())); t('zip without level.dat is not treated as a world', e && /not a Minecraft world/.test(e.message));
  // details
  cfRoutes.set('/v1/mods/21', { data: cfMod(21, { dateCreated: '2025-01-01T00:00:00Z' }) });
  cfRoutes.set('/v1/mods/21/description', { data: '<p>Hello <b>world</b></p><script>alert(1)</script>' });
  const dd = await c.details({ source: 'curseforge', type: 'mod', id: '21', mc: '9.9.9', loaders: ['fabric'] });
  t('curseforge details: text only (markup and scripts stripped), versions listed', dd.project.body === 'Hello world' && dd.versions.length === 1 && dd.project.url.startsWith('https://www.curseforge.com/'), JSON.stringify(dd.project.body));
  routes.set('/v2/project/MAINAAAA', { id: 'MAINAAAA', slug: 'main', title: 'Main', description: 'D', body: 'Long body', icon_url: null, downloads: 9, followers: 3, categories: ['utility', 'fabric'], loaders: ['fabric'], game_versions: ['9.9.9'], project_type: 'mod', updated: '2026-01-01', published: '2025-01-01' });
  routes.set('/v2/project/MAINAAAA/members', [{ role: 'Owner', user: { username: 'boss' } }]);
  const md = await c.details({ source: 'modrinth', type: 'mod', id: 'MAINAAAA', mc: '9.9.9', loaders: ['fabric'] });
  t('modrinth details: full text, author, versions with changelog field, page link', md.project.body === 'Long body' && md.project.author === 'boss' && md.versions.length === 2 && 'changelog' in md.versions[0] && md.project.url === 'https://modrinth.com/mod/main');
  server.close();
  console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('CRASH', e); process.exit(1); });
