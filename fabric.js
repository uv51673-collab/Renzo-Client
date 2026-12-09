'use strict';
// Fabric loader support. Fabric publishes a "profile" that sits on top of a vanilla install (inheritsFrom).
// Its libraries come from Fabric's Maven server, which gives a .sha1 file next to every jar; we verify against that.
// (That protects against corrupted downloads, but it comes from the same server as the jar.)
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { InstallError, Cancelled, safeJoin, checkId } = require('./install');

const VERSION_RE = /^[0-9A-Za-z.+_-]{1,40}$/;
const PART_RE = /^[A-Za-z0-9_.+-]+$/;
const SHA1_LINE = /^([0-9a-f]{40})(\s|$)/i;
const CACHE_MS = 10 * 60 * 1000;

function mavenPath(name) {
  const [group, artifact, version, classifier] = String(name).split(':');
  const parts = [group, artifact, version, classifier].filter((x) => x !== undefined);
  if (!parts.every((x) => x && PART_RE.test(x) && !x.includes('..') && x !== '.') || parts.length > 4) throw new InstallError('A Fabric library has an unusual name, so it was refused.');
  return `${group.replace(/\./g, '/')}/${artifact}/${version}/${artifact}-${version}${classifier ? `-${classifier}` : ''}.jar`;
}

function createFabric({ installer, metaBase = 'https://meta.fabricmc.net' }) {
  const root = installer.root;
  const cache = new Map();

  async function loaders(mcId, signal) {
    const hit = cache.get(mcId);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.list;
    checkId(mcId);
    let raw;
    try { raw = await installer.getJson(`${metaBase}/v2/versions/loader/${encodeURIComponent(mcId)}`, signal); } catch (err) {
      if (/HTTP 404/.test(err.message)) raw = [];   // Fabric does not know this Minecraft version
      else throw err;
    }
    if (!Array.isArray(raw)) throw new InstallError('Fabric sent an unexpected answer.');
    const list = raw.filter((x) => x && x.loader && VERSION_RE.test(String(x.loader.version))).map((x) => ({ version: String(x.loader.version), stable: Boolean(x.loader.stable) }));
    cache.set(mcId, { at: Date.now(), list });
    return list;
  }

  async function info(mcId, signal = new AbortController().signal) {
    try {
      const list = await loaders(mcId, signal);
      const best = list.find((x) => x.stable) || list[0];
      return { ok: true, available: Boolean(best), version: best ? best.version : null, versions: list.slice(0, 10) };
    } catch (err) { return { ok: false, error: String(err.message || err) }; }
  }

  /** Newest stable loader version for a Minecraft version, or null (offline / not published). Never throws. */
  async function latest(mcId, signal = new AbortController().signal) {
    try { const list = await loaders(mcId, signal); const best = list.find((x) => x.stable) || list[0]; return best ? best.version : null; } catch { return null; }
  }

  // Needs the vanilla version to be installed already.
  async function install(mcId, o = {}) {
    const signal = o.signal || new AbortController().signal;
    const emit = o.onProgress || (() => {});
    const parentMarker = installer.installed(mcId);
    if (!parentMarker) throw new InstallError(`Install Minecraft ${mcId} first.`);
    const state = { phase: 'Looking up Fabric', filesDone: 0, filesTotal: 0, bytesDone: 0, bytesTotal: 0 };
    const send = () => emit({ id: mcId, ...state });
    send();

    const list = await loaders(mcId, signal);
    const pick = o.loaderVersion ? list.find((x) => x.version === o.loaderVersion) : (list.find((x) => x.stable) || list[0]);
    if (!pick) throw new InstallError(`Fabric is not available for Minecraft ${mcId}.`);
    const profile = await installer.getJson(`${metaBase}/v2/versions/loader/${encodeURIComponent(mcId)}/${encodeURIComponent(pick.version)}/profile/json`, signal);
    if (!profile || typeof profile.id !== 'string' || profile.inheritsFrom !== mcId || typeof profile.mainClass !== 'string' || !Array.isArray(profile.libraries)) throw new InstallError('Fabric sent an unexpected profile.');
    const id = checkId(profile.id);
    if (!/^fabric-loader-/.test(id)) throw new InstallError('Fabric sent an unexpected profile name.');

    // 1. Work out the library files and their checksums.
    state.phase = 'Checking Fabric libraries'; send();
    const items = [];
    for (const lib of profile.libraries) {
      const rel = mavenPath(lib.name);
      const dest = safeJoin(path.join(root, 'libraries'), rel);   // path check first, before any network request
      const base = String(lib.url || 'https://maven.fabricmc.net/');
      const jarUrl = `${base.endsWith('/') ? base : `${base}/`}${rel}`;
      const sumText = await installer.getText(`${jarUrl}.sha1`, signal, 4096);
      const m = SHA1_LINE.exec(sumText.trim());
      if (!m) throw new InstallError(`No checksum was published for ${lib.name}.`);
      items.push({ kind: 'library', url: jarUrl, sha1: m[1].toLowerCase(), size: 0, dest });
    }

    // 2. Download and verify.
    state.phase = 'Downloading Fabric'; state.filesTotal = items.length; send();
    await installer.pool(items, signal, (n) => { state.bytesDone += n; send(); }, () => { state.filesDone++; send(); });
    if (signal.aborted) throw new Cancelled('Cancelled');

    // 3. Merge with the vanilla version file so launching only has to read one file.
    const vdir = path.join(root, 'versions', id);
    await fsp.mkdir(vdir, { recursive: true });
    const parent = JSON.parse(await fsp.readFile(path.join(root, 'versions', mcId, `${mcId}.json`), 'utf8'));
    const pa = parent.arguments || { game: [], jvm: [] };
    const ca = profile.arguments || {};
    const merged = {
      ...parent, id, mainClass: profile.mainClass,
      arguments: { game: [...(pa.game || []), ...(ca.game || [])], jvm: [...(pa.jvm || []), ...(ca.jvm || [])] },
    };
    await fsp.writeFile(path.join(vdir, `${id}.json`), JSON.stringify(profile, null, 2));
    await fsp.writeFile(path.join(vdir, `${id}.merged.json`), JSON.stringify(merged, null, 2));

    const own = items.map((i) => path.relative(root, i.dest));
    const classpath = [...new Set([...own, ...parentMarker.classpath])];
    await installer.writeMarker(id, {
      complete: true, id, mainClass: profile.mainClass, assetIndexId: parentMarker.assetIndexId, javaMajor: parentMarker.javaMajor,
      classpath, nativesDir: parentMarker.nativesDir, loader: { type: 'fabric', version: pick.version, mc: mcId },
      parent: mcId, files: items.length, installedAt: new Date().toISOString(),
    });
    state.phase = 'Done'; send();
    return { id, loaderVersion: pick.version };
  }

  return { info, install, loaders, latest };
}

module.exports = { createFabric, mavenPath };
