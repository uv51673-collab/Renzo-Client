'use strict';
// Content Browser backend: one set of calls over Modrinth and CurseForge (search, details, install, update, remove, installed detection)
// for ONE chosen instance. Every file goes into that instance's folder; the window only sends an instance key, never a path.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { InstallError, Cancelled, safeJoin, hashFile, readZip } = require('./install');
const { CurseForgeError } = require('./curseforge');

const KEY_RE = /^(vanilla|fabric)-([A-Za-z0-9._-]{1,64})$/;
const SOURCES = new Set(['modrinth', 'curseforge']);
const TYPES = {
  mod: { folder: 'mods', ext: /\.jar$/i },
  resourcepack: { folder: 'resourcepacks', ext: /\.zip$/i },
  shader: { folder: 'shaderpacks', ext: /\.zip$/i },
  datapack: { folder: 'datapacks', ext: /\.zip$/i },      // inside <world>/
  world: { folder: 'saves', ext: /\.zip$/i },
};
const SORTS = new Set(['downloads', 'relevance', 'updated', 'newest']);
const FILE_RE = /^[A-Za-z0-9._+()\[\] -]{1,150}$/;
const WORLD_RE = /^[^\\/:*?"<>|\u0000-\u001f]{1,100}$/;
const MAX_FILE = 300 * 1024 * 1024;
const MAX_WORLD_UNZIPPED = 700 * 1024 * 1024;

// The 19 categories of the filter panel. Modrinth uses these ids directly; CurseForge names are matched to its live category list.
const CATEGORIES = [
  ['adventure', 'Adventure', ['adventure']], ['cursed', 'Cursed', ['cursed']], ['decoration', 'Decoration', ['decoration', 'building']],
  ['economy', 'Economy', ['economy']], ['equipment', 'Equipment', ['equipment', 'armor tools and weapons', 'armor, tools, and weapons']], ['food', 'Food', ['food', 'food and cooking']],
  ['game-mechanics', 'Game Mechanics', ['game-mechanics', 'game mechanics', 'mc-miscellaneous']], ['library', 'Library', ['library', 'library / api', 'api and library']], ['magic', 'Magic', ['magic']],
  ['management', 'Management', ['management', 'server utility']], ['minigame', 'Minigame', ['minigame', 'mini game', 'minigames']], ['mobs', 'Mobs', ['mobs']],
  ['optimization', 'Optimization', ['optimization', 'performance']], ['social', 'Social', ['social', 'cosmetic']], ['storage', 'Storage', ['storage']],
  ['technology', 'Technology', ['technology']], ['transportation', 'Transportation', ['transportation', 'transport']], ['utility', 'Utility', ['utility', 'utility & qol', 'utility and qol']],
  ['worldgen', 'Worldgen', ['worldgen', 'world gen', 'world generation']],
];

const bad = (m) => new InstallError(m);

function createContent({ mr, cf, installer, instancesRoot }) {
  /* ---------- the target instance ---------- */
  function instance(key) {
    const m = typeof key === 'string' ? KEY_RE.exec(key) : null;
    if (!m) throw bad('Unknown instance.');
    const mc = m[2];
    if (mc.includes('..')) throw bad('Unknown instance.');
    return { key, loader: m[1], mc, dir: path.join(instancesRoot(), key) };
  }
  async function worldDir(inst, world) {
    if (typeof world !== 'string' || !WORLD_RE.test(world) || world === '.' || world === '..') throw bad('Choose a world first.');
    const dir = safeJoin(path.join(inst.dir, 'saves'), world);
    let st; try { st = await fsp.stat(dir); } catch { throw bad('That world does not exist in this instance.'); }
    if (!st.isDirectory()) throw bad('That world does not exist in this instance.');
    return dir;
  }
  // folder that holds the manifest + the type's own subfolder
  async function baseDir(inst, type, world) { return type === 'datapack' ? worldDir(inst, world) : inst.dir; }
  const typeOf = (t) => { if (!TYPES[t]) throw bad('Unknown content type.'); return t; };
  const sourceOf = (s) => { if (!SOURCES.has(s)) throw bad('Unknown source.'); return s; };

  /* ---------- categories ---------- */
  async function categories({ source, type }) {
    sourceOf(source); typeOf(type);
    if (source === 'modrinth') {
      if (type === 'world') return CATEGORIES.map(([id, label]) => ({ id, label, enabled: false }));
      const have = new Set((await mr.categories(type)).map((c) => c.name));
      return CATEGORIES.map(([id, label]) => ({ id, label, enabled: have.has(id) }));
    }
    const live = await cf.categories(type);
    return CATEGORIES.map(([id, label, aliases]) => {
      const hit = live.find((c) => aliases.includes(c.slug.toLowerCase()) || aliases.includes(c.name.toLowerCase()));
      return { id, label, enabled: Boolean(hit), providerId: hit ? hit.id : null };
    });
  }

  /* ---------- search ---------- */
  async function search(f) {
    const source = sourceOf(f.source); const type = typeOf(f.type);
    const sort = SORTS.has(f.sort) ? f.sort : 'downloads';
    const offset = Number.isInteger(f.offset) && f.offset >= 0 ? f.offset : 0;
    const loaders = Array.isArray(f.loaders) ? f.loaders.filter((l) => typeof l === 'string') : [];
    const cats = Array.isArray(f.categories) ? f.categories.filter((c) => typeof c === 'string').slice(0, 8) : [];
    if (source === 'modrinth') {
      if (type === 'world') return { hits: [], total: 0, offset: 0, unsupported: 'Modrinth does not host worlds. Switch the source to CurseForge to browse worlds.' };
      const r = await mr.search({ type, query: f.query, mc: f.mc || null, loaders: type === 'mod' ? loaders : null, categories: cats, sort, offset, limit: 20, force: false });
      return { hits: r.hits.map((h) => ({ ...h, source: 'modrinth', type, url: `https://modrinth.com/${type === 'datapack' ? 'datapack' : type}/${encodeURIComponent(h.slug || h.id)}` })), total: r.total, offset: r.offset };
    }
    const catMap = cats.length ? await categories({ source, type }) : [];
    const categoryIds = cats.map((c) => (catMap.find((x) => x.id === c) || {}).providerId).filter(Boolean);
    if (cats.length && !categoryIds.length) return { hits: [], total: 0, offset: 0 };
    const r = await cf.search({ type, query: f.query, mc: f.mc || null, loaders: type === 'mod' ? loaders : [], categoryIds, sort, offset, limit: 20 });
    return r;
  }

  async function details(o) {
    const source = sourceOf(o.source); const type = typeOf(o.type);
    const loaders = Array.isArray(o.loaders) ? o.loaders : [];
    if (source === 'modrinth') return mr.details({ type, id: o.id, mc: o.mc || null, loaders });
    return cf.details({ id: o.id, type, mc: o.mc || null, loaders });
  }

  /* ---------- what is installed ---------- */
  // Everything Renzo recorded for this instance and type, plus the files that are there (matched by project id from the manifest).
  async function installed({ key, type, world }) {
    typeOf(type);
    const inst = instance(key);
    if (type === 'world') {
      const m = await mr.readManifest(inst.dir);
      return { items: Object.entries(m.files).filter(([k]) => k.startsWith('world/')).map(([k, v]) => ({ filename: k.slice(6), projectId: v.projectId, source: v.source || 'modrinth', versionId: v.versionId || null, versionNumber: v.versionNumber || null, enabled: true, managed: true })) };
    }
    const base = await baseDir(inst, type, world);
    const m = await mr.readManifest(base);
    const dir = path.join(base, TYPES[type].folder);
    let names = []; try { names = await fsp.readdir(dir); } catch { /* no folder yet */ }
    const out = [];
    for (const name of names) {
      const off = /\.disabled$/i.test(name);
      const real = off ? name.replace(/\.disabled$/i, '') : name;
      if (!TYPES[type].ext.test(real)) continue;
      let st; try { st = await fsp.stat(path.join(dir, name)); } catch { continue; }
      if (!st.isFile()) continue;
      const info = m.files[mr.manifestKey(type, real)];
      out.push({ filename: real, enabled: !off, size: st.size, managed: Boolean(info), projectId: info ? info.projectId : null, source: info ? (info.source || (String(info.projectId).startsWith('cf:') ? 'curseforge' : 'modrinth')) : null, versionId: info ? info.versionId || null : null, versionNumber: info ? info.versionNumber || null : null });
    }
    return { items: out.sort((a, b) => a.filename.localeCompare(b.filename)) };
  }

  // Files that were not installed by Renzo: ask Modrinth who they are by checksum and remember the answer (no guessing from names).
  async function detect({ key, type, world }) {
    typeOf(type);
    if (type === 'world') return { items: (await installed({ key, type, world })).items, found: 0 };
    const inst = instance(key);
    const base = await baseDir(inst, type, world);
    const cur = (await installed({ key, type, world })).items.filter((i) => !i.managed && i.enabled).slice(0, 80);
    let found = 0;
    if (cur.length) {
      const m = await mr.readManifest(base);
      let next = 0;
      const work = async () => {
        for (;;) {
          const i = cur[next++]; if (!i) return;
          let id = null;
          try { id = await mr.identify(await hashFile(path.join(base, TYPES[type].folder, i.filename), 'sha1')); } catch { /* unreadable file: leave it */ }
          if (id) { m.files[mr.manifestKey(type, i.filename)] = { projectId: id.projectId, versionId: id.versionId, versionNumber: id.versionNumber, source: 'modrinth', role: 'detected', installedAt: new Date().toISOString() }; found++; }
        }
      };
      await Promise.all([work(), work(), work()]);
      if (found) await mr.writeManifest(base, m);
    }
    return { items: (await installed({ key, type, world })).items, found };
  }

  /* ---------- installing ---------- */
  const phase = (emit, name, extra = {}) => emit({ phase: name, ...extra });

  async function installModrinth(o, inst, base, { signal, emit }) {
    const type = o.type;
    phase(emit, 'Preparing download', { percent: 0 });
    const plan = await mr.plan({ type, projectId: o.id, versionId: o.versionId || null, mc: inst.mc, loader: type === 'mod' ? inst.loader : null, instDir: base }, signal);
    if (!plan.items.length || plan.unresolved.length || plan.conflicts.length) {
      const why = [...plan.unresolved.map((u) => `${u.title}: ${u.reason}`), ...plan.conflicts.map((c) => `${c.title}: ${c.reason}`)].join(' ');
      throw bad(why || `No version of this project works with Minecraft ${inst.mc}${type === 'mod' ? ` and ${inst.loader}` : ''}.`);
    }
    if (plan.items.every((i) => i.present) && !o.allowSame) throw bad('Already installed.');
    const hasDeps = plan.items.some((i) => i.role === 'dependency' && !i.present);
    const names = plan.items.filter((i) => !i.present).map((i) => i.filename);
    const r = await mr.install(plan.id, { signal, onProgress: (p) => {
      const pct = p.bytesTotal ? Math.floor(100 * p.bytesDone / p.bytesTotal) : 0;
      phase(emit, p.phase === 'Done' ? 'Finalising' : hasDeps ? 'Installing dependencies' : 'Downloading', { percent: pct });
    } });
    return { files: r.installed, added: names, dependencies: plan.items.filter((i) => i.role === 'dependency' && !i.present).map((i) => i.title) };
  }

  async function installCurseforge(o, inst, base, { signal, emit }) {
    const type = o.type;
    phase(emit, 'Preparing download', { percent: 0 });
    const m = await mr.readManifest(base);
    const have = new Map(Object.entries(m.files).filter(([, v]) => v.projectId).map(([k, v]) => [v.projectId, k]));
    const items = []; const problems = []; const seen = new Set();
    const loader = type === 'mod' ? inst.loader : null;
    async function add(id, fileId, role, depth) {
      const pid = `cf:${id}`;
      if (seen.has(pid)) return; seen.add(pid);
      if (role === 'dependency' && have.has(pid)) return;
      const file = await cf.pickFile(id, { mc: inst.mc, loader, type, fileId, signal });
      if (!file) { problems.push(`${role === 'main' ? 'This project' : `Dependency ${id}`} has no file for Minecraft ${inst.mc}${loader ? ` with ${loader}` : ''}.`); return; }
      if (!file.url) { problems.push(`${file.name}: the author only allows downloading on CurseForge itself. Open the project page and download it there.`); return; }
      const name = file.filename;
      if (!FILE_RE.test(name) || name.includes('..') || !TYPES[type].ext.test(name)) { problems.push(`CurseForge offered an unusual file name (${name.slice(0, 60)}), so it was refused.`); return; }
      if (!file.sha1) { problems.push(`${file.name}: CurseForge published no checksum for this file, so it was refused.`); return; }
      if (!Number.isInteger(file.size) || file.size <= 0 || file.size > MAX_FILE) { problems.push(`${file.name}: the file size looks wrong, so it was refused.`); return; }
      if (!installer.urlOk(file.url)) { problems.push(`${file.name}: the download address is not an official CurseForge address.`); return; }
      const folder = type === 'world' ? path.join(inst.dir, '.renzo-tmp') : path.join(base, TYPES[type].folder);
      const dest = safeJoin(folder, name);
      let present = false;
      try { await fsp.stat(dest); if (await hashFile(dest, 'sha1') === file.sha1) present = true; else problems.push(`A different file named ${name} is already in the folder. Remove it first.`); } catch { /* not there */ }
      items.push({ projectId: pid, id, role, file, dest, present, name });
      if (type === 'world') return;
      for (const d of file.dependencies) {
        if (d.kind === 'incompatible' && have.has(`cf:${d.projectId}`)) problems.push(`${name} cannot be used together with an installed mod (project ${d.projectId}).`);
        else if (d.kind === 'required') { if (depth >= 3) problems.push('Too many nested dependencies.'); else await add(Number(d.projectId), null, 'dependency', depth + 1); }
      }
    }
    await add(Number(o.id), o.versionId || null, 'main', 0);
    if (problems.length || !items.length) throw bad(problems.join(' ') || `No version of this project works with Minecraft ${inst.mc}.`);
    const todo = items.filter((i) => !i.present);
    if (!todo.length) throw bad('Already installed.');
    const hasDeps = todo.some((i) => i.role === 'dependency');
    const created = []; for (const i of todo) { try { await fsp.stat(i.dest); } catch { created.push(i.dest); } }
    const st = { done: 0, total: todo.reduce((s, i) => s + i.file.size, 0) };
    try {
      await fsp.mkdir(path.dirname(todo[0].dest), { recursive: true });
      await installer.pool(todo.map((i) => ({ kind: 'content', url: i.file.url, sha1: i.file.sha1, size: i.file.size, dest: i.dest })), signal, (n) => { st.done += n; phase(emit, hasDeps ? 'Installing dependencies' : 'Downloading', { percent: st.total ? Math.max(0, Math.floor(100 * st.done / st.total)) : 0 }); }, () => {});
      if (signal.aborted) throw new Cancelled('Cancelled');
      phase(emit, 'Verifying file', { percent: 100 });
      if (type === 'world') {
        phase(emit, 'Installing content', { percent: 100 });
        const worldName = await extractWorld(todo[0].dest, inst, o.title);
        await fsp.rm(todo[0].dest, { force: true });
        const mm = await mr.readManifest(inst.dir);
        mm.files[mr.manifestKey('world', worldName)] = { projectId: todo[0].projectId, source: 'curseforge', versionId: todo[0].file.id, versionNumber: todo[0].file.name, role: 'main', installedAt: new Date().toISOString() };
        await mr.writeManifest(inst.dir, mm);
        return { files: [worldName], added: [worldName], dependencies: [] };
      }
      const mm = await mr.readManifest(base);
      for (const i of items) mm.files[mr.manifestKey(type, i.name)] = { projectId: i.projectId, source: 'curseforge', versionId: i.file.id, versionNumber: i.file.name, sha1: i.file.sha1, role: i.role, installedAt: new Date().toISOString() };
      await mr.writeManifest(base, mm);
    } catch (err) {
      for (const f of created) await fsp.rm(f, { force: true });          // nothing half-installed stays
      throw err;
    }
    return { files: items.map((i) => i.name), added: todo.map((i) => i.name), dependencies: todo.filter((i) => i.role === 'dependency').map((i) => i.name) };
  }

  // A world zip becomes saves/<world folder>. Paths are checked, nothing existing is overwritten (a free name is chosen instead).
  async function extractWorld(zipFile, inst, fallbackName) {
    const entries = readZip(await fsp.readFile(zipFile), { entry: 256 * 1024 * 1024, total: MAX_WORLD_UNZIPPED });
    const levels = entries.map((e) => e.name.replace(/\\/g, '/')).filter((n) => /(^|\/)level\.dat$/.test(n)).sort((a, b) => a.split('/').length - b.split('/').length);
    if (!levels.length) throw bad('This download is not a Minecraft world (no level.dat inside).');
    const prefix = levels[0].slice(0, -'level.dat'.length);          // '' or 'World Name/'
    const base = prefix ? prefix.split('/').filter(Boolean).pop() : String(fallbackName || path.basename(zipFile, '.zip'));
    const clean = String(base).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 80) || 'World';
    const saves = path.join(inst.dir, 'saves');
    await fsp.mkdir(saves, { recursive: true });
    let name = clean; let n = 2;
    for (;;) { try { await fsp.stat(path.join(saves, name)); name = `${clean} (${n++})`; } catch { break; } }
    const root = safeJoin(saves, name);
    try {
      for (const e of entries) {
        const n2 = e.name.replace(/\\/g, '/');
        if (!n2.startsWith(prefix) || n2.endsWith('/')) continue;
        const rel = n2.slice(prefix.length);
        if (!rel || rel.includes('..') || rel.includes(':')) throw bad('The world contains an unsafe file path.');
        const dest = safeJoin(root, rel);
        await fsp.mkdir(path.dirname(dest), { recursive: true });
        await fsp.writeFile(dest, e.data, { flag: 'wx' });
      }
    } catch (err) { await fsp.rm(root, { recursive: true, force: true }); throw err; }
    return name;
  }

  async function install(o, ctx) {
    const source = sourceOf(o.source); const type = typeOf(o.type);
    const inst = instance(o.key);
    if (type === 'mod' && inst.loader !== 'fabric') throw bad(`This instance is ${inst.loader === 'vanilla' ? 'Vanilla' : inst.loader}. Mods need a Fabric instance.`);
    if (o.mc && o.mc !== inst.mc) throw bad(`This instance is Minecraft ${inst.mc}, so content for ${o.mc} cannot be installed here.`);
    if (type === 'world' && source === 'modrinth') throw bad('Modrinth does not host worlds.');
    const base = await baseDir(inst, type, o.world);
    await fsp.mkdir(inst.dir, { recursive: true });
    const r = source === 'modrinth' ? await installModrinth(o, inst, base, ctx) : await installCurseforge(o, inst, base, ctx);
    ctx.emit({ phase: 'Completed', percent: 100 });
    return r;
  }

  /* ---------- updates ---------- */
  // For installed, tracked projects: is there a newer compatible version? (Modrinth projects.)
  async function checkUpdates({ key, type, world, projects }) {
    typeOf(type);
    const inst = instance(key);
    const list = (await installed({ key, type, world })).items.filter((i) => i.managed && i.source !== 'curseforge' && (!Array.isArray(projects) || projects.includes(i.projectId))).slice(0, 40);
    const out = [];
    let next = 0;
    const work = async () => {
      for (;;) {
        const i = list[next++]; if (!i) return;
        try {
          const v = await mr.latestVersion({ type, id: i.projectId, mc: inst.mc, loader: inst.loader, force: true });
          if (v && i.versionId && v.id !== i.versionId) out.push({ projectId: i.projectId, filename: i.filename, current: i.versionNumber, latest: v.versionNumber, latestId: v.id });
        } catch { /* skip this one */ }
      }
    };
    await Promise.all([work(), work(), work()]);
    return { updates: out };
  }

  // Install the newer version; only when it worked is the old file removed (the old one stays until then).
  async function update(o, ctx) {
    const type = typeOf(o.type); const inst = instance(o.key);
    const base = await baseDir(inst, type, o.world);
    const before = (await installed({ key: o.key, type, world: o.world })).items.filter((i) => i.projectId === (o.source === 'curseforge' ? `cf:${o.id}` : o.id));
    if (!before.length) throw bad('This project is not installed here.');
    if (mr._cache) mr._cache.clear();                      // plan against the freshest version list
    const r = await install({ ...o, versionId: o.versionId || null }, ctx);
    const keep = new Set(r.files);
    for (const old of before) if (!keep.has(old.filename)) { await mr.removeFile({ type, instDir: base, filename: old.filename }).catch(() => {}); }
    return r;
  }

  async function remove({ key, type, world, filename }) {
    typeOf(type);
    if (type === 'world') throw bad('Worlds hold your progress, so they are never deleted from here. Open the worlds folder to remove one yourself.');
    const inst = instance(key);
    const base = await baseDir(inst, type, world);
    await mr.removeFile({ type: type === 'datapack' ? 'datapack' : type, instDir: base, filename });
    return installed({ key, type, world });
  }

  async function worlds(key) {
    const inst = instance(key);
    let names = []; try { names = await fsp.readdir(path.join(inst.dir, 'saves'), { withFileTypes: true }); } catch { return { items: [] }; }
    const out = [];
    for (const e of names) {
      if (!e.isDirectory() || !WORLD_RE.test(e.name)) continue;
      try { await fsp.stat(path.join(inst.dir, 'saves', e.name, 'level.dat')); out.push(e.name); } catch { /* not a world */ }
    }
    return { items: out.sort() };
  }

  return { instance, categories, search, details, installed, detect, install, update, checkUpdates, remove, worlds, _extractWorld: extractWorld, CATEGORIES };
}

module.exports = { createContent, CATEGORIES, KEY_RE, CurseForgeError };
