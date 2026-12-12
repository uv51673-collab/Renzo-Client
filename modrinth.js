'use strict';
// Modrinth (official API v2): search, project details, compatible versions, dependency planning,
// hash-verified installs into an instance, and managing the installed files. Public data only, no account.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { InstallError, Cancelled, safeJoin, hashFile, readZip } = require('./install');

const TYPES = {
  mod: { folder: 'mods', ext: /\.jar$/i, needsLoader: true },
  resourcepack: { folder: 'resourcepacks', ext: /\.zip$/i, needsLoader: false },
  shader: { folder: 'shaderpacks', ext: /\.zip$/i, needsLoader: false },
  modpack: { folder: '', ext: /\.mrpack$/i, needsLoader: false },
  // Data packs are mods on Modrinth that carry the "datapack" tag. They go into <world>/datapacks, so callers pass the world folder as instDir.
  datapack: { folder: 'datapacks', ext: /\.zip$/i, needsLoader: false, apiType: 'mod', tag: 'datapack' },
};
const SORTS = new Set(['downloads', 'follows', 'updated', 'newest', 'relevance']);
const LOADERS = new Set(['fabric']);
const PACK_LOADERS = new Set(['fabric', 'forge', 'neoforge', 'quilt']);
const KNOWN_LOADERS = new Set(['fabric', 'forge', 'neoforge', 'quilt', 'liteloader', 'rift', 'babric', 'legacy-fabric', 'ornithe']);
const ID_RE = /^[A-Za-z0-9._-]{1,64}$/;
const MC_RE = /^[A-Za-z0-9._ -]{1,64}$/;
const FILE_RE = /^[A-Za-z0-9._+()\[\] -]{1,150}$/;
const CAT_RE = /^[a-z0-9-]{1,40}$/;
const MAX_FILE = 300 * 1024 * 1024;
const MAX_PACK_FILES = 20000;
const MAX_PACK_BYTES = 10 * 1024 * 1024 * 1024;
const TTL = { search: 5 * 60e3, project: 10 * 60e3, versions: 5 * 60e3, tags: 60 * 60e3 };
const ICON_PREFIX = 'https://cdn.modrinth.com/';

const bad = (m) => new InstallError(m);
const manifestName = 'frost-installed.json';

function checkType(t) { if (!TYPES[t]) throw bad('Unknown content type.'); return t; }
function checkId(i) { if (typeof i !== 'string' || !ID_RE.test(i)) throw bad('Invalid project id.'); return i; }
function checkMc(m) { if (typeof m !== 'string' || !MC_RE.test(m) || m.includes('..')) throw bad('Invalid Minecraft version.'); return m; }
function checkLoader(l, type) {
  if (type === 'modpack') { if (!PACK_LOADERS.has(l)) throw bad('Choose Fabric, Forge, NeoForge, or Quilt for this modpack.'); return l; }
  if (!TYPES[type].needsLoader) return null;
  if (!LOADERS.has(l)) throw bad('Mods need a supported loader (Fabric).');
  return l;
}

function buildFacets({ type, mc, loader, loaders, category, categories }) {
  const f = [[`project_type:${TYPES[type].apiType || type}`]];
  if (TYPES[type].tag) f.push([`categories:${TYPES[type].tag}`]);
  if (mc) f.push([`versions:${mc}`]);
  const ls = (loaders && loaders.length ? loaders : loader ? [loader] : []);
  if (ls.length) f.push(ls.map((l) => `categories:${l}`));           // any of the chosen loaders
  for (const c of (categories && categories.length ? categories : category ? [category] : [])) f.push([`categories:${c}`]);   // every chosen category
  return JSON.stringify(f);
}

const safeIcon = (u) => (typeof u === 'string' && u.startsWith(ICON_PREFIX) && u.length < 300 ? u : null);
const num = (n) => (Number.isFinite(n) ? n : null);

function mapHit(h) {
  return {
    id: String(h.project_id), slug: String(h.slug || ''), title: String(h.title || ''), description: String(h.description || ''),
    author: String(h.author || ''), icon: safeIcon(h.icon_url), downloads: num(h.downloads), follows: num(h.follows),
    categories: (h.display_categories || h.categories || []).filter((c) => typeof c === 'string' && !KNOWN_LOADERS.has(c)).slice(0, 4),
    loaders: (h.categories || []).filter((c) => KNOWN_LOADERS.has(c)),
    versions: Array.isArray(h.versions) ? h.versions.slice(-6) : [], dateModified: h.date_modified || null, type: h.project_type || null,
  };
}

function mapVersion(v) {
  const file = (v.files || []).find((f) => f.primary) || (v.files || [])[0] || null;
  return {
    id: String(v.id), name: String(v.name || v.version_number || ''), versionNumber: String(v.version_number || ''), channel: String(v.version_type || ''),
    date: v.date_published || null, downloads: num(v.downloads), loaders: v.loaders || [], gameVersions: v.game_versions || [],
    size: file ? num(file.size) : null, filename: file ? String(file.filename) : null,
  };
}

function createModrinth({ installer, root, apiBase = 'https://api.modrinth.com/v2', retryMs = 1500 }) {
  const cache = new Map();
  const inflight = new Map();
  const plans = new Map();

  async function api(pathAndQuery, { ttl, force = false, signal = new AbortController().signal } = {}) {
    const hit = cache.get(pathAndQuery);
    if (hit && !force && Date.now() - hit.at < ttl) return { data: hit.data, fetchedAt: hit.at, fromCache: true };
    if (inflight.has(pathAndQuery) && !force) return inflight.get(pathAndQuery);
    const run = (async () => {
      for (let attempt = 1; ; attempt++) {
        try {
          const data = await installer.getJson(`${apiBase}${pathAndQuery}`, signal);
          const at = Date.now();
          cache.set(pathAndQuery, { at, data });
          if (cache.size > 300) cache.delete(cache.keys().next().value);
          return { data, fetchedAt: at, fromCache: false };
        } catch (err) {
          if (/HTTP 429/.test(err.message) && attempt < 3 && !signal.aborted) { await new Promise((r) => setTimeout(r, retryMs * attempt)); continue; }
          if (/HTTP 429/.test(err.message)) throw bad('Modrinth is busy right now (too many requests). Wait a minute and try again.');
          if (/HTTP 404/.test(err.message)) throw bad('Not found on Modrinth.');
          throw err;
        }
      }
    })();
    inflight.set(pathAndQuery, run);
    try { return await run; } finally { inflight.delete(pathAndQuery); }
  }

  const q = (obj) => Object.entries(obj).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');

  async function search(o) {
    const type = checkType(o.type);
    const sort = SORTS.has(o.sort) ? o.sort : 'downloads';
    const mc = o.mc ? checkMc(o.mc) : null;
    const multi = Array.isArray(o.loaders);
    const loader = !multi && o.loader ? checkLoader(o.loader, type) : null;
    const loaders = multi ? o.loaders.slice(0, 8).map((l) => { if (!KNOWN_LOADERS.has(l)) throw bad('Unknown loader.'); return l; }) : null;
    const category = o.category ? (CAT_RE.test(o.category) ? o.category : (() => { throw bad('Invalid category.'); })()) : null;
    const categories = Array.isArray(o.categories) ? o.categories.slice(0, 8).map((c) => { if (!CAT_RE.test(String(c))) throw bad('Invalid category.'); return String(c); }) : null;
    const query = typeof o.query === 'string' ? o.query.slice(0, 100) : '';
    const offset = Number.isInteger(o.offset) && o.offset >= 0 && o.offset <= 9980 ? o.offset : 0;
    const limit = Number.isInteger(o.limit) && o.limit >= 1 && o.limit <= 50 ? o.limit : 20;
    const r = await api(`/search?${q({ query, facets: buildFacets({ type, mc, loader, loaders, category, categories }), index: sort, offset, limit })}`, { ttl: TTL.search, force: Boolean(o.force) });
    const d = r.data || {};
    if (!Array.isArray(d.hits)) throw bad('Modrinth sent an unexpected answer.');
    return { hits: d.hits.map(mapHit), total: num(d.total_hits) || 0, offset: num(d.offset) || 0, fetchedAt: r.fetchedAt, fromCache: r.fromCache };
  }

  async function categories(type) {
    checkType(type);
    const r = await api('/tag/category', { ttl: TTL.tags });
    return (Array.isArray(r.data) ? r.data : []).filter((c) => c.project_type === (TYPES[type].apiType || type) && CAT_RE.test(String(c.name))).map((c) => ({ name: c.name, header: c.header }));
  }

  const versionQuery = (type, mc, loader) => {
    const p = {};
    if (mc) p.game_versions = JSON.stringify([mc]);
    if (TYPES[type] && TYPES[type].tag) p.loaders = JSON.stringify([TYPES[type].tag]);
    else if (loader) p.loaders = JSON.stringify([loader]);
    return q(p);
  };

  async function project(o) {
    const type = checkType(o.type); const id = checkId(o.id); const mc = o.mc ? checkMc(o.mc) : null; const loader = o.loader ? checkLoader(o.loader, type) : null;
    const force = Boolean(o.force);
    const [p, vs, team] = await Promise.all([
      api(`/project/${id}`, { ttl: TTL.project, force }),
      api(`/project/${id}/version${versionQuery(type, mc, loader) ? `?${versionQuery(type, mc, loader)}` : ''}`, { ttl: TTL.versions, force }),
      o.light ? Promise.resolve({ data: [] }) : api(`/project/${id}/members`, { ttl: TTL.project, force }).catch(() => ({ data: [] })),
    ]);
    const d = p.data || {};
    const owner = (Array.isArray(team.data) ? team.data : []).find((m) => m.role === 'Owner') || (team.data || [])[0];
    return {
      project: {
        id: String(d.id), slug: String(d.slug || ''), title: String(d.title || ''), description: String(d.description || ''), icon: safeIcon(d.icon_url),
        author: owner && owner.user ? String(owner.user.username || '') : '', downloads: num(d.downloads), followers: num(d.followers),
        categories: (d.categories || []).filter((c) => !KNOWN_LOADERS.has(c)), loaders: d.loaders || [], gameVersions: (d.game_versions || []).slice(-12),
        clientSide: d.client_side || null, serverSide: d.server_side || null, updated: d.updated || null, published: d.published || null, projectType: d.project_type || null,
      },
      versions: (Array.isArray(vs.data) ? vs.data : []).map(mapVersion), fetchedAt: Math.min(p.fetchedAt, vs.fetchedAt),
    };
  }

  /* ---------- instance files ---------- */
  const folderOf = (instDir, type) => path.join(instDir, TYPES[type].folder);
  const manifestFile = (instDir) => path.join(instDir, manifestName);
  async function readManifest(instDir) {
    try {
      const m = JSON.parse(await fsp.readFile(manifestFile(instDir), 'utf8'));
      return m && typeof m === 'object' && m.files && typeof m.files === 'object' ? m : { files: {} };
    } catch { return { files: {} }; }
  }
  async function writeManifest(instDir, m) {
    await fsp.mkdir(instDir, { recursive: true });
    const tmp = `${manifestFile(instDir)}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(m, null, 2));
    await fsp.rename(tmp, manifestFile(instDir));
  }
  const key = (type, filename) => `${type}/${filename}`;

  function checkFile(file, type) {
    if (!file || !installer.urlOk(String(file.url))) throw bad('Blocked: a download address is not an official Modrinth address.');
    const name = String(file.filename);
    if (!FILE_RE.test(name) || name.includes('..') || !TYPES[type].ext.test(name)) throw bad(`Modrinth offered an unusual file name (${name.slice(0, 60)}), so it was refused.`);
    const h = file.hashes || {};
    const sha512 = /^[0-9a-f]{128}$/i.test(String(h.sha512)) ? String(h.sha512).toLowerCase() : null;
    const sha1 = /^[0-9a-f]{40}$/i.test(String(h.sha1)) ? String(h.sha1).toLowerCase() : null;
    if (!sha512 && !sha1) throw bad('Modrinth published no checksum for this file, so it was refused.');
    if (!Number.isInteger(file.size) || file.size <= 0 || file.size > MAX_FILE) throw bad('The file size looks wrong, so it was refused.');
    return { filename: name, url: String(file.url), sha512, sha1, size: file.size };
  }

  const compatible = (v, mc, loader) => Array.isArray(v.game_versions) && v.game_versions.includes(mc) && (!loader || (Array.isArray(v.loaders) && v.loaders.includes(loader)));

  /* ---------- planning: the version, its required dependencies, conflicts ---------- */
  async function plan(o, signal) {
    const type = checkType(o.type); const mc = checkMc(o.mc); const loader = checkLoader(o.loader, type);
    const roots = (Array.isArray(o.projectIds) ? o.projectIds : [o.projectId]).map(checkId);   // several mods can be planned together
    if (!roots.length || roots.length > 20) throw bad('Choose between 1 and 20 projects.');
    if (!o.instDir) throw bad('No instance folder.');
    const instDir = o.instDir;
    const manifest = await readManifest(instDir);
    const installedProjects = new Map(Object.entries(manifest.files).map(([k, v]) => [v.projectId, k]));
    const items = []; const unresolved = []; const optional = []; const conflicts = []; const seen = new Set();

    async function pickVersion(pid, versionId) {
      if (versionId) { const v = (await api(`/version/${checkId(versionId)}`, { ttl: TTL.versions, signal })).data; return v && compatible(v, mc, loader) ? v : null; }
      const list = (await api(`/project/${checkId(pid)}/version?${versionQuery(type, mc, loader)}`, { ttl: TTL.versions, signal })).data;
      const ok = (Array.isArray(list) ? list : []).filter((v) => compatible(v, mc, loader));
      return ok.find((v) => v.version_type === 'release') || ok[0] || null;
    }

    async function add(pid, versionId, role, depth) {
      if (seen.has(pid)) return;            // also stops dependency cycles
      seen.add(pid);
      const v = await pickVersion(pid, versionId);
      if (!v || v.project_id !== pid) { unresolved.push({ projectId: pid, reason: `No version for Minecraft ${mc}${loader ? ` with ${loader[0].toUpperCase()}${loader.slice(1)}` : ''}.` }); return; }
      let f;
      try { f = checkFile((v.files || []).find((x) => x.primary) || (v.files || [])[0], type); } catch (err) { unresolved.push({ projectId: pid, reason: err.message }); return; }
      const dest = safeJoin(folderOf(instDir, type), f.filename);
      let present = false;
      try {
        await fsp.stat(dest);
        const algo = f.sha512 ? 'sha512' : 'sha1';
        if (await hashFile(dest, algo) === f[algo]) present = true;
        else conflicts.push({ projectId: pid, reason: `A different file named ${f.filename} is already in the folder. Remove it first.` });
      } catch { /* not there yet */ }
      items.push({ projectId: pid, versionId: String(v.id), versionNumber: String(v.version_number || ''), channel: String(v.version_type || ''), role, ...f, dest, present });
      for (const dep of v.dependencies || []) {
        if (!dep || !dep.project_id || !ID_RE.test(String(dep.project_id))) continue;
        if (dep.dependency_type === 'incompatible') {
          if (installedProjects.has(dep.project_id)) conflicts.push({ projectId: dep.project_id, reason: `${f.filename} cannot be used together with ${installedProjects.get(dep.project_id).split('/').pop()}.` });
          optional.push({ projectId: dep.project_id, kind: 'incompatible' });
        } else if (dep.dependency_type === 'optional') optional.push({ projectId: dep.project_id, kind: 'optional' });
        else if (dep.dependency_type === 'required') {
          if (installedProjects.has(dep.project_id)) continue;      // already there
          if (depth >= 4) { unresolved.push({ projectId: dep.project_id, reason: 'Too many nested dependencies.' }); continue; }
          await add(dep.project_id, dep.version_id || null, 'dependency', depth + 1);
        }
      }
    }
    for (const root of roots) await add(root, roots.length === 1 ? o.versionId || null : null, 'main', 0);   // a dependency shared by several mods is added once

    // incompatible with something we are about to install
    const planned = new Set(items.map((i) => i.projectId));
    for (const o2 of optional) if (o2.kind === 'incompatible' && planned.has(o2.projectId)) conflicts.push({ projectId: o2.projectId, reason: 'Two of the selected files declare they are incompatible.' });

    // titles for display (one request)
    const ids = [...new Set([...items.map((i) => i.projectId), ...unresolved.map((u) => u.projectId), ...optional.map((x) => x.projectId)])];
    const titles = new Map();
    if (ids.length) {
      try { for (const p of (await api(`/projects?ids=${encodeURIComponent(JSON.stringify(ids))}`, { ttl: TTL.project, signal })).data || []) titles.set(p.id, String(p.title || p.id)); } catch { /* titles are optional */ }
    }
    const t = (id) => titles.get(id) || id;
    const id = crypto.randomBytes(8).toString('hex');
    plans.set(id, { type, mc, loader, instDir, items, createdAt: Date.now() });
    if (plans.size > 20) plans.delete(plans.keys().next().value);
    const canInstall = items.length > 0 && !unresolved.length && !conflicts.length;
    return {
      id, type, mc, loader, canInstall,
      items: items.map((i) => ({ projectId: i.projectId, title: t(i.projectId), versionNumber: i.versionNumber, channel: i.channel, filename: i.filename, size: i.size, role: i.role, present: i.present })),
      unresolved: unresolved.map((u) => ({ ...u, title: t(u.projectId) })), conflicts: conflicts.map((c) => ({ ...c, title: t(c.projectId) })),
      optional: optional.filter((x) => !planned.has(x.projectId)).map((x) => ({ ...x, title: t(x.projectId) })),
      destination: `${TYPES[type].folder}/`,
    };
  }

  /* ---------- install: downloads are verified; a failure removes what this run added ---------- */
  async function install(planId, { signal = new AbortController().signal, onProgress = () => {} } = {}) {
    const p = plans.get(planId);
    if (!p || Date.now() - p.createdAt > 15 * 60e3) throw bad('This install plan expired. Open the project and try again.');
    plans.delete(planId);
    const todo = p.items.filter((i) => !i.present);
    const created = [];
    for (const i of todo) { try { await fsp.stat(i.dest); } catch { created.push(i.dest); } }
    const state = { phase: 'Downloading', filesDone: 0, filesTotal: todo.length, bytesDone: 0, bytesTotal: todo.reduce((s, i) => s + i.size, 0) };
    const send = () => onProgress({ planId, ...state });
    send();
    try {
      await fsp.mkdir(folderOf(p.instDir, p.type), { recursive: true });
      await installer.pool(todo.map((i) => ({ kind: 'content', url: i.url, sha512: i.sha512, sha1: i.sha1, size: i.size, dest: i.dest })), signal, (n) => { state.bytesDone += n; send(); }, () => { state.filesDone++; send(); });
      if (signal.aborted) throw new Cancelled('Cancelled');
      const m = await readManifest(p.instDir);
      for (const i of p.items) m.files[key(p.type, i.filename)] = { projectId: i.projectId, versionId: i.versionId, versionNumber: i.versionNumber, sha512: i.sha512, sha1: i.sha1, role: i.role, installedAt: new Date().toISOString() };
      await writeManifest(p.instDir, m);
    } catch (err) {
      for (const f of created) await fsp.rm(f, { force: true });       // nothing half-installed is left behind
      throw err;
    }
    state.phase = 'Done'; send();
    return { installed: p.items.map((i) => i.filename) };
  }

  /* ---------- managing installed files ---------- */
  async function installed({ type, instDir }) {
    checkType(type);
    const dir = folderOf(instDir, type);
    let names = [];
    try { names = await fsp.readdir(dir); } catch { return []; }
    const m = await readManifest(instDir);
    const out = [];
    for (const name of names) {
      const isOff = type === 'mod' && /\.jar\.disabled$/i.test(name);
      const base = isOff ? name.replace(/\.disabled$/i, '') : name;
      if (!TYPES[type].ext.test(base)) continue;
      let st; try { st = await fsp.stat(path.join(dir, name)); } catch { continue; }
      if (!st.isFile()) continue;
      const info = m.files[key(type, base)];
      out.push({ filename: base, enabled: !isOff, size: st.size, managed: Boolean(info), projectId: info ? info.projectId : null, versionNumber: info ? info.versionNumber : null });
    }
    return out.sort((a, b) => a.filename.localeCompare(b.filename));
  }

  async function locate(type, instDir, filename) {
    if (typeof filename !== 'string' || !FILE_RE.test(filename) || filename.includes('..')) throw bad('Invalid file name.');
    const dir = folderOf(instDir, type);
    const names = await fsp.readdir(dir).catch(() => []);
    const hit = names.find((n) => n === filename || n === `${filename}.disabled`);
    if (!hit) throw bad('That file is not in the folder anymore.');
    return { dir, current: path.join(dir, hit), isOff: hit.endsWith('.disabled') };
  }

  async function toggle({ instDir, filename }) {
    const { dir, current, isOff } = await locate('mod', instDir, filename);
    const target = path.join(dir, isOff ? filename : `${filename}.disabled`);
    try { await fsp.stat(target); throw bad('A file with the target name already exists.'); } catch (e) { if (e instanceof InstallError) throw e; }
    await fsp.rename(current, target);
  }

  async function removeFile({ type, instDir, filename }) {
    checkType(type);
    const { current } = await locate(type, instDir, filename);
    await fsp.unlink(current);
    const m = await readManifest(instDir);
    delete m.files[key(type, filename)];
    await writeManifest(instDir, m);
  }

  // Project ids of everything Renzo Client installed into this instance (for "already installed" checks).
  async function installedIds(instDir) {
    const m = await readManifest(instDir);
    return new Set(Object.values(m.files).map((f) => f.projectId).filter(Boolean));
  }

  async function gameVersions() {
    const r = await api('/tag/game_version', { ttl: TTL.tags });
    if (!Array.isArray(r.data)) throw bad('Modrinth sent an unexpected Minecraft version list.');
    return r.data.filter((v) => v && v.version && v.version_type === 'release').map((v) => String(v.version));
  }

  function packLoader(dependencies) {
    if (dependencies['fabric-loader']) return 'fabric';
    if (dependencies.neoforge) return 'neoforge';
    if (dependencies['quilt-loader']) return 'quilt';
    if (dependencies.forge) return 'forge';
    return 'vanilla';
  }

  function checkPackFile(file) {
    if (!file || !installer.urlOk(String(file.url))) throw bad('Blocked: a modpack download address is not an official Modrinth address.');
    const filename = String(file.filename || '');
    if (!/^[A-Za-z0-9._ -]{1,150}\.mrpack$/i.test(filename) || filename.includes('..')) throw bad('Modrinth offered an unusual modpack file name, so it was refused.');
    const hashes = file.hashes || {};
    const sha512 = /^[0-9a-f]{128}$/i.test(String(hashes.sha512)) ? String(hashes.sha512).toLowerCase() : null;
    const sha1 = /^[0-9a-f]{40}$/i.test(String(hashes.sha1)) ? String(hashes.sha1).toLowerCase() : null;
    if (!sha512 && !sha1) throw bad('Modrinth published no checksum for this modpack, so it was refused.');
    if (!Number.isInteger(file.size) || file.size <= 0 || file.size > MAX_FILE) throw bad('The modpack file size looks wrong, so it was refused.');
    return { filename, url: String(file.url), sha512, sha1, size: file.size };
  }

  async function installModpack({ projectId, versionId, mc, loader, instancesRoot, signal = new AbortController().signal, onProgress = () => {}, prepareRuntime = async () => {} }) {
    const id = checkId(projectId);
    const gameVersion = checkMc(mc);
    const selectedLoader = checkLoader(loader, 'modpack');
    if (!instancesRoot) throw bad('No modpack instance folder.');
    const version = versionId
      ? (await api(`/version/${checkId(versionId)}`, { ttl: TTL.versions, signal })).data
      : (await api(`/project/${id}/version?${versionQuery('modpack', gameVersion, selectedLoader)}`, { ttl: TTL.versions, signal })).data
        .find((v) => compatible(v, gameVersion, selectedLoader));
    if (!version || version.project_id !== id || !compatible(version, gameVersion, selectedLoader)) throw bad(`No ${selectedLoader} modpack release is available for Minecraft ${gameVersion}.`);
    const packFile = checkPackFile((version.files || []).find((f) => f.primary) || (version.files || [])[0]);
    const key = `modpack-${id}-${String(version.id)}`;
    if (!/^[A-Za-z0-9._-]{1,180}$/.test(key)) throw bad('Modrinth returned an invalid modpack version id.');
    const target = path.join(instancesRoot, key);
    try { await fsp.access(target); throw bad('This modpack release is already installed. Open Installed Modpacks to launch or remove it.'); }
    catch (err) { if (err instanceof InstallError) throw err; if (err.code !== 'ENOENT') throw err; }

    await fsp.mkdir(instancesRoot, { recursive: true });
    const stage = path.join(instancesRoot, `.${key}.partial-${crypto.randomBytes(6).toString('hex')}`);
    const state = { id, phase: 'Downloading modpack manifest', filesDone: 0, filesTotal: 1, bytesDone: 0, bytesTotal: packFile.size };
    const send = () => onProgress({ ...state });
    const addBytes = (n) => { state.bytesDone += n; send(); };
    send();
    try {
      await fsp.mkdir(stage, { recursive: false });
      const archive = path.join(stage, 'source.mrpack');
      await installer.pool([{ kind: 'modpack', ...packFile, dest: archive }], signal, addBytes, () => { state.filesDone++; send(); });
      if (signal.aborted) throw new Cancelled('Cancelled');
      const zip = readZip(await fsp.readFile(archive), { entry: 100 * 1024 * 1024, total: 512 * 1024 * 1024 });
      await fsp.rm(archive, { force: true });
      const indexEntry = zip.find((entry) => entry.name === 'modrinth.index.json');
      if (!indexEntry || indexEntry.data.length > 8 * 1024 * 1024) throw bad('This modpack has no valid Modrinth index.');
      let index;
      try { index = JSON.parse(indexEntry.data.toString('utf8')); } catch { throw bad('This modpack contains an invalid Modrinth index.'); }
      if (index.formatVersion !== 1 || !index.dependencies || index.dependencies.minecraft !== gameVersion || !Array.isArray(index.files)) {
        throw bad('This modpack index is incomplete or does not match the selected Minecraft version.');
      }
      if (index.files.length > MAX_PACK_FILES) throw bad('This modpack contains too many files to install safely.');
      if (packLoader(index.dependencies) !== selectedLoader) throw bad(`This release requires ${packLoader(index.dependencies)}, not ${selectedLoader}.`);
      await prepareRuntime(index.dependencies, signal);
      const gameDir = path.join(stage, 'game');
      await fsp.mkdir(gameDir, { recursive: true });
      const planned = new Map();
      for (const item of index.files) {
        if (!item || typeof item.path !== 'string' || item.path.includes('\\') || item.path.includes(':')) throw bad('The modpack contains an unsafe file path.');
        if (item.env && item.env.client === 'unsupported') continue;
        const dest = safeJoin(gameDir, item.path);
        const hashes = item.hashes || {};
        const sha1 = /^[0-9a-f]{40}$/i.test(String(hashes.sha1)) ? String(hashes.sha1).toLowerCase() : null;
        if (!sha1 || !Number.isInteger(item.fileSize) || item.fileSize < 0 || item.fileSize > MAX_FILE) throw bad(`The modpack has invalid checksum or size information for ${item.path}.`);
        if (!Array.isArray(item.downloads) || !item.downloads.length || !item.downloads.some((url) => installer.urlOk(String(url)))) throw bad(`No trusted download is available for ${item.path}.`);
        const destKey = dest.toLowerCase();
        if (planned.has(destKey)) throw bad('The modpack lists the same destination more than once.');
        planned.set(destKey, { kind: 'pack-file', url: String(item.downloads.find((url) => installer.urlOk(String(url)))), sha1, size: item.fileSize, dest });
      }
      const overrides = [];
      const overridePaths = new Set();
      let overrideBytes = 0;
      for (const entry of zip) {
        const prefix = entry.name.startsWith('overrides/') ? 'overrides/' : entry.name.startsWith('client-overrides/') ? 'client-overrides/' : null;
        if (!prefix || entry.name.endsWith('/')) continue;
        const rel = entry.name.slice(prefix.length);
        if (!rel) continue;
        const dest = safeJoin(gameDir, rel);
        const destKey = dest.toLowerCase();
        if (planned.has(destKey) || overridePaths.has(destKey)) throw bad(`The modpack's overrides conflict with another file (${rel}).`);
        overrideBytes += entry.data.length;
        if (overrideBytes > 256 * 1024 * 1024) throw bad('The modpack overrides are too large to install safely.');
        overridePaths.add(destKey);
        overrides.push({ dest, data: entry.data });
      }
      state.phase = 'Downloading modpack files';
      state.filesTotal += planned.size;
      state.bytesTotal += [...planned.values()].reduce((sum, item) => sum + item.size, 0);
      if (state.bytesTotal + overrideBytes > MAX_PACK_BYTES) throw bad('This modpack is too large to install safely (over 10 GB).');
      send();
      await installer.pool([...planned.values()], signal, addBytes, () => { state.filesDone++; send(); });
      if (signal.aborted) throw new Cancelled('Cancelled');
      state.phase = 'Installing overrides';
      send();
      for (const item of overrides) {
        await fsp.mkdir(path.dirname(item.dest), { recursive: true });
        await fsp.writeFile(item.dest, item.data, { flag: 'wx' });
        state.filesDone++;
        state.bytesDone += item.data.length;
        state.filesTotal++;
        state.bytesTotal += item.data.length;
        send();
      }
      const marker = {
        complete: true, key, projectId: id, projectTitle: String(version.name || id), versionId: String(version.id),
        versionNumber: String(version.version_number || ''), name: String(index.name || version.name || id),
        mc: gameVersion, loader: selectedLoader, loaderVersion: index.dependencies[`${selectedLoader}-loader`] || index.dependencies[selectedLoader] || null,
        gameDir: 'game', installedAt: new Date().toISOString(),
      };
      await fsp.writeFile(path.join(stage, 'frost-modpack.json'), JSON.stringify(marker, null, 2));
      await fsp.rename(stage, target);
      state.phase = 'Done'; send();
      return marker;
    } catch (err) {
      await fsp.rm(stage, { recursive: true, force: true });
      throw err;
    }
  }

  async function listModpacks(instancesRoot) {
    let names = [];
    try { names = await fsp.readdir(instancesRoot); } catch (err) { if (err.code === 'ENOENT') return []; throw err; }
    const out = [];
    for (const name of names.filter((n) => n.startsWith('modpack-'))) {
      try {
        const dir = path.join(instancesRoot, name);
        const marker = JSON.parse(await fsp.readFile(path.join(dir, 'frost-modpack.json'), 'utf8'));
        if (marker.complete === true && marker.key === name && marker.gameDir === 'game') out.push(marker);
      } catch { /* incomplete folders are not exposed as installed packs */ }
    }
    return out.sort((a, b) => String(b.installedAt).localeCompare(String(a.installedAt)));
  }

  async function getModpack(instancesRoot, key) {
    if (typeof key !== 'string' || !/^modpack-[A-Za-z0-9._-]{1,180}$/.test(key)) throw bad('Invalid modpack instance.');
    const found = (await listModpacks(instancesRoot)).find((p) => p.key === key);
    if (!found) throw bad('This modpack is not installed.');
    return { ...found, dir: path.join(instancesRoot, key), gameDirPath: path.join(instancesRoot, key, 'game') };
  }

  async function removeModpack(instancesRoot, key) {
    const pack = await getModpack(instancesRoot, key);
    await fsp.rm(pack.dir, { recursive: true, force: false });
    return pack;
  }

  // Full details for the Content Browser: description text, every version for the chosen Minecraft version / loaders, with changelogs.
  async function details(o) {
    const type = checkType(o.type); const id = checkId(o.id); const mc = o.mc ? checkMc(o.mc) : null;
    const loaders = Array.isArray(o.loaders) ? o.loaders.filter((l) => KNOWN_LOADERS.has(l)).slice(0, 8) : [];
    const force = Boolean(o.force);
    const vq = {};
    if (mc) vq.game_versions = JSON.stringify([mc]);
    if (loaders.length && !TYPES[type].tag && TYPES[type].needsLoader !== false) vq.loaders = JSON.stringify(loaders);
    else if (TYPES[type].tag) vq.loaders = JSON.stringify([TYPES[type].tag]);
    const [p, vs, team] = await Promise.all([
      api(`/project/${id}`, { ttl: TTL.project, force }),
      api(`/project/${id}/version${Object.keys(vq).length ? `?${q(vq)}` : ''}`, { ttl: TTL.versions, force }),
      api(`/project/${id}/members`, { ttl: TTL.project, force }).catch(() => ({ data: [] })),
    ]);
    const d = p.data || {};
    const owner = (Array.isArray(team.data) ? team.data : []).find((m) => m.role === 'Owner') || (team.data || [])[0];
    const slug = String(d.slug || '');
    return {
      project: {
        source: 'modrinth', id: String(d.id), title: String(d.title || ''), description: String(d.description || ''), body: String(d.body || '').slice(0, 20000), icon: safeIcon(d.icon_url),
        author: owner && owner.user ? String(owner.user.username || '') : '', downloads: num(d.downloads), followers: num(d.followers),
        categories: (d.categories || []).filter((c) => !KNOWN_LOADERS.has(c)), loaders: (d.loaders || []).filter((l) => KNOWN_LOADERS.has(l)), gameVersions: (d.game_versions || []).slice(-40),
        updated: d.updated || null, published: d.published || null, type: d.project_type || null,
        url: `https://modrinth.com/${d.project_type || 'mod'}/${encodeURIComponent(slug || String(d.id))}`,
      },
      versions: (Array.isArray(vs.data) ? vs.data : []).slice(0, 40).map((v) => ({ ...mapVersion(v), changelog: String(v.changelog || '').slice(0, 4000),
        dependencies: (v.dependencies || []).filter((x) => x && x.project_id && ID_RE.test(String(x.project_id))).map((x) => ({ projectId: String(x.project_id), kind: String(x.dependency_type || '') })).slice(0, 20) })),
    };
  }

  // Newest compatible release for a project, or null. Used by update checks.
  async function latestVersion({ type, id, mc, loader, force = false }) {
    checkType(type); checkId(id); checkMc(mc);
    const vq = versionQuery(type, mc, loader && TYPES[type].needsLoader ? loader : null);
    const list = (await api(`/project/${id}/version${vq ? `?${vq}` : ''}`, { ttl: TTL.versions, force })).data;
    const ok = (Array.isArray(list) ? list : []).filter((v) => v.project_id === id && compatible(v, mc, loader && TYPES[type].needsLoader ? loader : null));
    const v = ok.find((x) => x.version_type === 'release') || ok[0];
    return v ? mapVersion(v) : null;
  }

  // Which project does this file belong to? (by sha1, Modrinth's own index). Null if unknown.
  async function identify(sha1) {
    if (!/^[0-9a-f]{40}$/.test(String(sha1))) return null;
    try {
      const v = (await api(`/version_file/${sha1}`, { ttl: TTL.project })).data;
      if (!(v && v.project_id && ID_RE.test(String(v.project_id)))) return null;
      const f = (v.files || []).find((x) => x && x.hashes && x.hashes.sha1 === sha1);
      const file = f && typeof f.url === 'string' && f.hashes.sha512 && Number.isInteger(f.size) ? { url: f.url, sha1, sha512: f.hashes.sha512, size: f.size, filename: String(f.filename || '') } : null;
      return { projectId: String(v.project_id), versionId: String(v.id), versionNumber: String(v.version_number || ''), file };
    } catch { return null; }
  }

  return { details, latestVersion, identify, readManifest, writeManifest, manifestKey: key, folderOf, search, categories, project, plan, install, installed, installedIds, toggle, removeFile, gameVersions, installModpack, listModpacks, getModpack, removeModpack, _cache: cache };
}

module.exports = { createModrinth, buildFacets, mapHit, TYPES };
