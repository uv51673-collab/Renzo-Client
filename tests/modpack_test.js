'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const I = require('../install');
const M = require('../modrinth');

const sha = (bytes, algorithm = 'sha1') => crypto.createHash(algorithm).update(bytes).digest('hex');
function zip(entries) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [filename, value] of Object.entries(entries)) {
    const name = Buffer.from(filename);
    const data = Buffer.isBuffer(value) ? value : Buffer.from(value);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    name.copy(local, 30);
    locals.push(local, data);
    const record = Buffer.alloc(46 + name.length);
    record.writeUInt32LE(0x02014b50, 0);
    record.writeUInt16LE(20, 4);
    record.writeUInt16LE(20, 6);
    record.writeUInt16LE(0, 8);
    record.writeUInt16LE(0, 10);
    record.writeUInt32LE(data.length, 20);
    record.writeUInt32LE(data.length, 24);
    record.writeUInt16LE(name.length, 28);
    record.writeUInt32LE(offset, 42);
    name.copy(record, 46);
    central.push(record);
    offset += local.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries && Object.keys(entries).length, 8);
  end.writeUInt16LE(entries && Object.keys(entries).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

let passed = 0;
let failed = 0;
const test = (name, condition, detail = '') => {
  if (condition) passed++;
  else failed++;
  console.log(condition ? 'PASS' : 'FAIL', name, condition ? '' : detail);
};
const rejects = async (fn) => { try { await fn(); return null; } catch (error) { return error; } };

(async () => {
  const requests = [];
  const routes = new Map();
  const downloads = new Map();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    requests.push(url);
    if (url.pathname.startsWith('/cdn/')) {
      const body = downloads.get(url.pathname);
      if (!body) { res.statusCode = 404; return res.end(); }
      return res.end(body);
    }
    const answer = routes.get(url.pathname);
    if (!answer) { res.statusCode = 404; return res.end('{}'); }
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(typeof answer === 'function' ? answer(url) : answer));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const root = '/tmp/frost-modpack-test/game';
  const instancesRoot = '/tmp/frost-modpack-test/instances';
  fs.rmSync('/tmp/frost-modpack-test', { recursive: true, force: true });
  const installer = I.createInstaller({ root, hosts: ['127.0.0.1'], allowLocalHttp: true });
  const mr = M.createModrinth({ installer, root, apiBase: `${base}/v2` });
  const projectId = 'PACKTEST1';
  const versionId = 'PACKVER1';

  const modBytes = Buffer.from('mod file bytes');
  downloads.set('/cdn/mod.jar', modBytes);
  const index = {
    formatVersion: 1,
    game: 'minecraft',
    versionId,
    name: 'Frost Test Pack',
    files: [{
      path: 'mods/example.jar',
      hashes: { sha1: sha(modBytes) },
      downloads: [`${base}/cdn/mod.jar`],
      fileSize: modBytes.length,
    }],
    dependencies: { minecraft: '9.9.9', 'fabric-loader': '0.16.5' },
  };
  const archive = zip({
    'modrinth.index.json': JSON.stringify(index),
    'overrides/config/frost-test.txt': 'pack config',
    'server-overrides/server.txt': 'not copied',
  });
  downloads.set('/cdn/test-pack.mrpack', archive);
  routes.set(`/v2/version/${versionId}`, {
    id: versionId, project_id: projectId, name: 'Test release', version_number: '1.0',
    version_type: 'release', game_versions: ['9.9.9'], loaders: ['fabric'],
    files: [{
      filename: 'test-pack.mrpack', url: `${base}/cdn/test-pack.mrpack`, primary: true,
      size: archive.length, hashes: { sha1: sha(archive), sha512: sha(archive, 'sha512') },
    }],
  });
  routes.set('/v2/search', () => ({ hits: [], total_hits: 0, offset: 0 }));
  routes.set('/v2/tag/game_version', [{ version: '9.9.9', version_type: 'release' }, { version: 'snapshot', version_type: 'snapshot' }]);
  routes.set(`/v2/project/${projectId}`, {
    id: projectId, title: 'Frost Test Pack', description: 'A real pack fixture', icon_url: 'https://cdn.modrinth.com/pack.png',
    downloads: 1234, followers: 12, categories: ['adventure'], loaders: ['fabric'], game_versions: ['9.9.9'],
    client_side: 'required', server_side: 'required', project_type: 'modpack',
  });
  routes.set(`/v2/project/${projectId}/members`, [{ role: 'Owner', user: { username: 'FrostAuthor' } }]);
  routes.set(`/v2/project/${projectId}/version`, [{
    id: versionId, project_id: projectId, name: 'Test release', version_number: '1.0', version_type: 'release',
    game_versions: ['9.9.9'], loaders: ['fabric'], files: [{ filename: 'test-pack.mrpack', size: archive.length }],
  }]);

  try {
    const found = await mr.search({ type: 'modpack', mc: '9.9.9', loader: 'forge', query: 'pack' });
    const search = requests.findLast((request) => request.pathname === '/v2/search');
    test('modpack search facets include Minecraft version and selected loader',
      found.total === 0 && search.searchParams.get('facets') === '[["project_type:modpack"],["versions:9.9.9"],["categories:forge"]]',
      search && search.searchParams.get('facets'));
    test('game version list excludes snapshots', JSON.stringify(await mr.gameVersions()) === '["9.9.9"]');
    const details = await mr.project({ id: projectId, type: 'modpack', mc: '9.9.9', loader: 'fabric' });
    const detailRequest = requests.findLast((request) => request.pathname === `/v2/project/${projectId}/version`);
    test('modpack details include author, download count and matching release',
      details.project.author === 'FrostAuthor' && details.project.downloads === 1234 && details.versions[0].id === versionId);
    test('modpack release lookup applies both Minecraft and loader filters',
      decodeURIComponent(detailRequest.search).includes('game_versions=["9.9.9"]') && decodeURIComponent(detailRequest.search).includes('loaders=["fabric"]'));

    let prepared = null;
    const progress = [];
    const installed = await mr.installModpack({
      projectId, versionId, mc: '9.9.9', loader: 'fabric', instancesRoot,
      prepareRuntime: async (dependencies) => { prepared = dependencies; },
      onProgress: (event) => progress.push(event),
    });
    const gameDir = path.join(instancesRoot, installed.key, 'game');
    test('valid .mrpack is unpacked into a unique game directory', installed.name === 'Frost Test Pack' && fs.existsSync(path.join(gameDir, 'mods', 'example.jar')));
    test('override files are applied but server overrides are excluded',
      fs.readFileSync(path.join(gameDir, 'config', 'frost-test.txt'), 'utf8') === 'pack config' && !fs.existsSync(path.join(gameDir, 'server.txt')));
    test('runtime preparation receives the exact Minecraft and Fabric versions',
      prepared.minecraft === '9.9.9' && prepared['fabric-loader'] === '0.16.5' && installed.loaderVersion === '0.16.5');
    test('progress reports completion and installed modpacks can be reopened',
      progress.at(-1).phase === 'Done' && (await mr.getModpack(instancesRoot, installed.key)).key === installed.key);
    const duplicate = await rejects(() => mr.installModpack({ projectId, versionId, mc: '9.9.9', loader: 'fabric', instancesRoot }));
    test('duplicate modpack releases are rejected', Boolean(duplicate) && /already installed/.test(duplicate.message));
    await mr.removeModpack(instancesRoot, installed.key);
    test('removing a modpack deletes only its isolated instance', (await mr.listModpacks(instancesRoot)).length === 0 && !fs.existsSync(path.join(instancesRoot, installed.key)));

    const tampered = Buffer.from('unexpected content');
    downloads.set('/cdn/bad-mod.jar', tampered);
    const badIndex = { ...index, files: [{ ...index.files[0], downloads: [`${base}/cdn/bad-mod.jar`] }] };
    const badArchive = zip({ 'modrinth.index.json': JSON.stringify(badIndex) });
    downloads.set('/cdn/bad-pack.mrpack', badArchive);
    routes.set('/v2/version/BADPACK1', {
      id: 'BADPACK1', project_id: 'BADPACK2', game_versions: ['9.9.9'], loaders: ['fabric'],
      files: [{ filename: 'bad-pack.mrpack', url: `${base}/cdn/bad-pack.mrpack`, primary: true, size: badArchive.length, hashes: { sha1: sha(badArchive) } }],
    });
    const badDownload = await rejects(() => mr.installModpack({
      projectId: 'BADPACK2', versionId: 'BADPACK1', mc: '9.9.9', loader: 'fabric', instancesRoot,
    }));
    test('a tampered mod download rolls back the incomplete instance', Boolean(badDownload) && /checksum/.test(badDownload.message)
      && (await mr.listModpacks(instancesRoot)).length === 0
      && !(await fs.promises.readdir(instancesRoot)).some((name) => name.includes('.partial-')));

    const unsafeIndex = { ...index, files: [{ ...index.files[0], path: '../../outside.jar' }] };
    const unsafeArchive = zip({ 'modrinth.index.json': JSON.stringify(unsafeIndex) });
    downloads.set('/cdn/unsafe-pack.mrpack', unsafeArchive);
    routes.set('/v2/version/BADPATH1', {
      id: 'BADPATH1', project_id: 'BADPATH2', game_versions: ['9.9.9'], loaders: ['fabric'],
      files: [{ filename: 'unsafe-pack.mrpack', url: `${base}/cdn/unsafe-pack.mrpack`, primary: true, size: unsafeArchive.length, hashes: { sha1: sha(unsafeArchive) } }],
    });
    const unsafePath = await rejects(() => mr.installModpack({
      projectId: 'BADPATH2', versionId: 'BADPATH1', mc: '9.9.9', loader: 'fabric', instancesRoot,
    }));
    test('unsafe archive paths are rejected without writing outside the instance',
      Boolean(unsafePath) && /Unsafe file path/.test(unsafePath.message) && !fs.existsSync('/tmp/frost-modpack-test/outside.jar'));
  } finally {
    server.close();
    fs.rmSync('/tmp/frost-modpack-test', { recursive: true, force: true });
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
