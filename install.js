'use strict';
// Minecraft installer (main process): downloads the client, libraries and assets Mojang lists for a version,
// checks every file's SHA-1, and only then writes the "installed" marker. Nothing downloaded is ever executed here.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const zlib = require('zlib');
const { once } = require('events');
const streams = require('./streams');

const OFFICIAL_HOSTS = [
  'launchermeta.mojang.com', 'piston-meta.mojang.com', 'piston-data.mojang.com',
  'libraries.minecraft.net', 'resources.download.minecraft.net', 'launcher.mojang.com',
  'meta.fabricmc.net', 'maven.fabricmc.net',   // Fabric loader metadata and libraries
  'api.modrinth.com', 'cdn.modrinth.com',      // Modrinth mod search and downloads
  'edge.forgecdn.net', 'mediafilez.forgecdn.net',   // CurseForge file downloads (the CurseForge API itself is not fetched through the installer)
];
const SHA1_RE = /^[0-9a-f]{40}$/;
const CONCURRENCY = 4;
const FILE_TIMEOUT_MS = 120000;
const MAX_JSON_BYTES = 8 * 1024 * 1024;

class InstallError extends Error {}
class Cancelled extends Error {}

/* ---------- pure helpers (tested directly) ---------- */
function currentOs() {
  const name = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux';
  return { name, arch: process.arch === 'ia32' ? 'x86' : 'x64', release: os.release() };
}

// Mojang's rule format: the last matching rule decides; no rules means allowed. We enable no optional "features".
function rulesAllow(rules, env = currentOs()) {
  if (!Array.isArray(rules) || rules.length === 0) return true;
  let allowed = false;
  for (const rule of rules) {
    let match = true;
    if (rule.os) {
      if (rule.os.name && rule.os.name !== env.name) match = false;
      if (rule.os.arch && rule.os.arch !== env.arch) match = false;
      if (rule.os.version) { try { if (!new RegExp(rule.os.version).test(env.release)) match = false; } catch { match = false; } }
    }
    if (rule.features && Object.values(rule.features).some(Boolean)) match = false;
    if (match) allowed = rule.action === 'allow';
  }
  return allowed;
}

function safeJoin(base, rel) {
  if (typeof rel !== 'string' || !rel || path.isAbsolute(rel) || rel.split(/[\\/]/).includes('..')) throw new InstallError(`Unsafe file path in Mojang data: ${String(rel).slice(0, 80)}`);
  const full = path.resolve(base, rel);
  if (full !== base && !full.startsWith(base + path.sep)) throw new InstallError('A file path tried to leave the install folder.');
  return full;
}

function checkId(id) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9._ -]{1,64}$/.test(id) || id.includes('..')) throw new InstallError('Invalid version name.');
  return id;
}

// Which files a version needs. `libs` go on the class path, `natives` are unpacked, everything else is just downloaded.
function planFiles(vjson, root, env = currentOs()) {
  const dirs = { libs: path.join(root, 'libraries'), assets: path.join(root, 'assets') };
  const id = checkId(vjson.id);
  const vdir = path.join(root, 'versions', id);
  const items = [];
  const classpath = [];
  const natives = [];
  const need = (obj, label) => {
    if (!obj || typeof obj.url !== 'string' || !SHA1_RE.test(String(obj.sha1))) throw new InstallError(`Mojang data for ${label} is incomplete.`);
    return { url: obj.url, sha1: obj.sha1, size: Number.isInteger(obj.size) ? obj.size : 0 };
  };
  const client = vjson.downloads && vjson.downloads.client;
  items.push({ kind: 'client', ...need(client, 'the game file'), dest: path.join(vdir, `${id}.jar`) });
  for (const lib of vjson.libraries || []) {
    if (!rulesAllow(lib.rules, env)) continue;
    const d = lib.downloads || {};
    if (d.artifact) {
      const dest = safeJoin(dirs.libs, d.artifact.path);
      items.push({ kind: 'library', ...need(d.artifact, lib.name), dest });
      classpath.push(dest);
    }
    const key = lib.natives && lib.natives[env.name];
    if (key) {
      const c = d.classifiers && d.classifiers[String(key).replace('${arch}', env.arch === 'x86' ? '32' : '64')];
      if (c) {
        const dest = safeJoin(dirs.libs, c.path);
        items.push({ kind: 'native', ...need(c, lib.name), dest });
        natives.push({ dest, exclude: (lib.extract && lib.extract.exclude) || [] });
      }
    }
  }
  const ai = vjson.assetIndex;
  items.push({ kind: 'assetIndex', ...need(ai, 'the asset list'), dest: safeJoin(path.join(dirs.assets, 'indexes'), `${String(ai.id)}.json`) });
  const lc = vjson.logging && vjson.logging.client && vjson.logging.client.file;
  if (lc) items.push({ kind: 'logconfig', ...need(lc, 'the log settings'), dest: safeJoin(path.join(dirs.assets, 'log_configs'), String(lc.id)) });
  return { items, classpath, natives, vdir, id, assetIndexId: String(ai.id) };
}

function planAssets(index, root, base = 'https://resources.download.minecraft.net') {
  const objects = index && index.objects;
  if (!objects || typeof objects !== 'object') throw new InstallError('The asset list is missing its files.');
  const out = [];
  for (const entry of Object.values(objects)) {
    if (!entry || !SHA1_RE.test(String(entry.hash)) || !Number.isInteger(entry.size) || entry.size < 0) throw new InstallError('The asset list has an invalid entry.');
    out.push({ kind: 'asset', url: `${base}/${entry.hash.slice(0, 2)}/${entry.hash}`, sha1: entry.hash, size: entry.size, dest: path.join(root, 'assets', 'objects', entry.hash.slice(0, 2), entry.hash) });
  }
  return out;
}

/* ---------- minimal ZIP reader (stored + deflate) for old native libraries ---------- */
function readZip(buf, limits = { entry: 50 * 1024 * 1024, total: 200 * 1024 * 1024 }) {
  let i = buf.length - 22;
  const stop = Math.max(0, buf.length - 65557);
  while (i >= stop && buf.readUInt32LE(i) !== 0x06054b50) i--;
  if (i < stop) throw new InstallError('A native library file is not a valid ZIP.');
  const count = buf.readUInt16LE(i + 10);
  let p = buf.readUInt32LE(i + 16);
  const entries = [];
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new InstallError('A native library ZIP is damaged.');
    const method = buf.readUInt16LE(p + 10), comp = buf.readUInt32LE(p + 20), size = buf.readUInt32LE(p + 24);
    const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lo = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    p += 46 + nl + el + cl;
    if (name.endsWith('/')) continue;
    if (size > limits.entry || (total += size) > limits.total) throw new InstallError('A native library ZIP is too large to be safe.');
    const ds = lo + 30 + buf.readUInt16LE(lo + 26) + buf.readUInt16LE(lo + 28);
    const raw = buf.subarray(ds, ds + comp);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) data = zlib.inflateRawSync(raw, { maxOutputLength: limits.entry });
    else throw new InstallError('A native library ZIP uses an unsupported format.');
    entries.push({ name, data });
  }
  return entries;
}

async function extractNatives(natives, outDir) {
  await fsp.rm(outDir, { recursive: true, force: true });
  await fsp.mkdir(outDir, { recursive: true });
  for (const n of natives) {
    for (const e of readZip(await fsp.readFile(n.dest))) {
      if (n.exclude.some((x) => e.name.startsWith(x))) continue;
      if (e.name.includes('/') || e.name.includes('\\') || e.name.includes('..')) continue; // natives are flat files
      await fsp.writeFile(path.join(outDir, e.name), e.data);
    }
  }
}

/* ---------- downloading ---------- */
async function hashFile(file, algo = 'sha1') {
  const h = crypto.createHash(algo);
  for await (const chunk of fs.createReadStream(file)) h.update(chunk);
  return h.digest('hex');
}

function createInstaller(opts) {
  const root = opts.root;
  const hosts = new Set(opts.hosts || OFFICIAL_HOSTS);
  const doFetch = opts.fetchImpl || fetch;
  const ua = opts.userAgent || 'FrostClient';
  const allowLocalHttp = Boolean(opts.allowLocalHttp);

  const urlOk = (u) => {
    try {
      const x = new URL(u);
      if (x.protocol === 'https:') return hosts.has(x.hostname);
      return allowLocalHttp && x.protocol === 'http:' && x.hostname === '127.0.0.1' && hosts.has(x.hostname);
    } catch { return false; }
  };

  // Fetch with redirects followed by hand (at most 3), and only to other official https addresses.
  async function openUrl(startUrl, signal) {
    if (!urlOk(startUrl)) throw new InstallError('Blocked: a download address is not an official address.');
    let url = startUrl;
    for (let hop = 0; ; hop++) {
      const res = await doFetch(url, { signal, redirect: 'manual', headers: { 'User-Agent': ua } });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        if (hop >= 3) throw new InstallError('Too many redirects while downloading.');
        url = new URL(res.headers.get('location'), url).toString();
        if (!urlOk(url)) throw new InstallError('Blocked: a download was redirected to an address that is not official.');
        continue;
      }
      return res;
    }
  }

  // Small text/JSON downloads (loader lists, checksums). Size-capped, with a timeout, cancellable.
  async function getText(url, signal, maxBytes = MAX_JSON_BYTES) {
    const ctrl = new AbortController();
    const onAbort = () => ctrl.abort();
    signal.addEventListener('abort', onAbort);
    const timer = setTimeout(() => ctrl.abort(), 30000);
    try {
      const res = await openUrl(url, ctrl.signal);
      if (!res.ok) throw new InstallError(`Download failed (HTTP ${res.status}).`);
      let bytes = 0;
      const parts = [];
      for await (const chunk of res.body) { bytes += chunk.length; if (bytes > maxBytes) throw new InstallError('A response was unexpectedly large.'); parts.push(chunk); }
      return Buffer.concat(parts).toString('utf8');
    } catch (err) {
      if (signal.aborted) throw new Cancelled('Cancelled');
      if (err.name === 'AbortError') throw new InstallError('A request timed out.');
      throw err;
    } finally { clearTimeout(timer); signal.removeEventListener('abort', onAbort); }
  }
  const getJson = async (url, signal) => JSON.parse(await getText(url, signal));

  async function download(item, signal, onBytes) {
    if (!urlOk(item.url)) throw new InstallError('Blocked: a download address is not an official Mojang address.');
    const algo = item.sha512 ? 'sha512' : 'sha1';   // Modrinth gives SHA-512; Mojang gives SHA-1
    const want = item[algo];
    try {
      const st = await fsp.stat(item.dest);
      if (st.isFile() && (!item.size || st.size === item.size) && await hashFile(item.dest, algo) === want) { onBytes(item.size, true); return; }
    } catch { /* not there yet */ }
    await fsp.mkdir(path.dirname(item.dest), { recursive: true });
    const tmp = `${item.dest}.part`;
    const ctrl = new AbortController();
    const onAbort = () => ctrl.abort();
    signal.addEventListener('abort', onAbort);
    const timer = setTimeout(() => ctrl.abort(), FILE_TIMEOUT_MS);
    let counted = 0;
    try {
      const res = await openUrl(item.url, ctrl.signal);
      if (!res.ok) throw new InstallError(`Download failed (HTTP ${res.status}).`);
      const hash = crypto.createHash(algo);
      const out = streams.guard(fs.createWriteStream(tmp));
      let bytes = 0;
      for await (const chunk of res.body) {
        hash.update(chunk); bytes += chunk.length; counted += chunk.length; onBytes(chunk.length, false);
        await streams.write(out, chunk);
      }
      await streams.end(out);
      if ((item.size && bytes !== item.size) || hash.digest('hex') !== want) throw new InstallError('A downloaded file did not match its checksum, so it was discarded.');
      await fsp.rename(tmp, item.dest);
    } catch (err) {
      await fsp.rm(tmp, { force: true });
      onBytes(-counted, false); // undo progress for this attempt
      if (signal.aborted) throw new Cancelled('Cancelled');
      if (err.name === 'AbortError') throw new InstallError('A download timed out.');
      throw err;
    } finally { clearTimeout(timer); signal.removeEventListener('abort', onAbort); }
  }

  async function withRetry(item, signal, onBytes) {
    for (let attempt = 1; ; attempt++) {
      try { return await download(item, signal, onBytes); } catch (err) {
        if (err instanceof Cancelled || err instanceof InstallError && /Blocked/.test(err.message) || attempt >= 3) throw err;
        await new Promise((r) => setTimeout(r, 400 * attempt));
      }
    }
  }

  async function pool(items, signal, onBytes, onFileDone) {
    let next = 0;
    let failure = null;
    const work = async () => {
      while (!failure && !signal.aborted) {
        const item = items[next++];
        if (!item) return;
        try { await withRetry(item, signal, onBytes); onFileDone(item); } catch (err) { failure = failure || err; }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, work));
    if (signal.aborted) throw new Cancelled('Cancelled');
    if (failure) throw failure;
  }

  const markerPath = (id) => path.join(root, 'versions', checkId(id), 'frost-install.json');
  const installed = (id) => {
    try {
      const m = JSON.parse(fs.readFileSync(markerPath(id), 'utf8'));
      if (!m || m.complete !== true) return null;
      if (m.loader) return Array.isArray(m.classpath) && m.classpath.every((rel) => fs.existsSync(path.join(root, rel))) ? m : null;
      return fs.existsSync(path.join(root, 'versions', id, `${id}.jar`)) ? m : null;
    } catch { return null; }
  };

  async function install(id, entry, o = {}) {
    checkId(id);
    const signal = o.signal || new AbortController().signal;
    const emit = o.onProgress || (() => {});
    const state = { phase: 'Reading version info', filesDone: 0, filesTotal: 0, bytesDone: 0, bytesTotal: 0 };
    let last = 0;
    const send = (force) => { const t = Date.now(); if (force || t - last > 150) { last = t; emit({ id, ...state }); } };
    const onBytes = (n) => { state.bytesDone += n; send(false); };
    const onFileDone = () => { state.filesDone++; send(false); };
    send(true);

    const vdir = path.join(root, 'versions', id);
    await fsp.rm(markerPath(id), { force: true });   // never leave a stale "installed" mark while working
    const vfile = { kind: 'version', url: entry.url, sha1: entry.sha1, size: 0, dest: path.join(vdir, `${id}.json`) };
    await withRetry(vfile, signal, () => {});
    const stat = await fsp.stat(vfile.dest);
    if (stat.size > MAX_JSON_BYTES) throw new InstallError('The version file is unexpectedly large.');
    const vjson = JSON.parse(await fsp.readFile(vfile.dest, 'utf8'));
    if (vjson.id !== id) throw new InstallError('Mojang sent data for a different version.');
    const plan = planFiles(vjson, root);

    state.phase = 'Downloading game files';
    state.filesTotal = plan.items.length; state.bytesTotal = plan.items.reduce((s, i) => s + i.size, 0); send(true);
    await pool(plan.items, signal, onBytes, onFileDone);

    const assetIndexItem = plan.items.find((i) => i.kind === 'assetIndex');
    const assets = planAssets(JSON.parse(await fsp.readFile(assetIndexItem.dest, 'utf8')), root, opts.assetBaseUrl);
    state.phase = 'Downloading sounds and textures';
    state.filesTotal += assets.length; state.bytesTotal += assets.reduce((s, i) => s + i.size, 0); send(true);
    await pool(assets, signal, onBytes, onFileDone);

    let nativesDir = null;
    if (plan.natives.length) {
      state.phase = 'Unpacking native libraries'; send(true);
      nativesDir = path.join(vdir, 'natives');
      await extractNatives(plan.natives, nativesDir);
    }
    if (signal.aborted) throw new Cancelled('Cancelled');
    const clientJar = path.join(vdir, `${id}.jar`);
    const marker = {
      complete: true, id, mainClass: vjson.mainClass, assetIndexId: plan.assetIndexId,
      javaMajor: vjson.javaVersion ? vjson.javaVersion.majorVersion : 8,
      classpath: [...plan.classpath, clientJar].map((f) => path.relative(root, f)),
      nativesDir: nativesDir ? path.relative(root, nativesDir) : null,
      files: plan.items.length + assets.length, installedAt: new Date().toISOString(),
    };
    const tmp = `${markerPath(id)}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(marker, null, 2));
    await fsp.rename(tmp, markerPath(id));
    state.phase = 'Done'; send(true);
    return marker;
  }

  const writeMarker = async (id, marker) => {
    const tmp = `${markerPath(id)}.tmp`;
    await fsp.mkdir(path.dirname(markerPath(id)), { recursive: true });
    await fsp.writeFile(tmp, JSON.stringify(marker, null, 2));
    await fsp.rename(tmp, markerPath(id));
  };

  // Newest complete loader install (e.g. Fabric) for a Minecraft version, or null.
  const findLoaderInstall = (mcId, type) => {
    let names = [];
    try { names = fs.readdirSync(path.join(root, 'versions')); } catch { return null; }
    let best = null;
    for (const name of names) {
      let m = null;
      try { m = installed(name); } catch { m = null; }
      if (m && m.loader && m.loader.type === type && m.loader.mc === mcId && (!best || String(m.installedAt) > String(best.installedAt))) best = m;
    }
    return best;
  };

  // Every complete install on disk: [{ mc, loader: 'vanilla'|'fabric' }]
  const listInstalled = () => {
    let names = [];
    try { names = fs.readdirSync(path.join(root, 'versions')); } catch { return []; }
    const out = [];
    for (const name of names) {
      let m = null;
      try { m = installed(name); } catch { m = null; }
      if (m) out.push(m.loader ? { mc: m.loader.mc, loader: m.loader.type } : { mc: m.id, loader: 'vanilla' });
    }
    return out;
  };

  return { install, installed, root, getText, getJson, pool, writeMarker, findLoaderInstall, listInstalled, urlOk };
}

const sha1File = (file) => hashFile(file, 'sha1');

module.exports = { hashFile, currentOs, createInstaller, rulesAllow, planFiles, planAssets, readZip, extractNatives, safeJoin, checkId, sha1File, InstallError, Cancelled, OFFICIAL_HOSTS };
