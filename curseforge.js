'use strict';
// CurseForge (official API v1): search, project details, files, and the safe file choice for an install.
// The API key is never in the app's code: it comes from the user's own settings file or an environment variable and is only used here, in the
// main process. With no key the functions say so clearly (code "nokey") instead of returning anything made up.
const GAME_ID = 432;
const CLASS = { mod: 6, resourcepack: 12, shader: 6552, datapack: 6945, world: 17 };
const LOADER_ID = { forge: 1, fabric: 4, quilt: 5, neoforge: 6 };
const SORT = { relevance: 1, updated: 3, downloads: 6, newest: 11 };      // CurseForge sortField numbers
const DOMAIN = 'https://api.curseforge.com';
const TTL = { search: 5 * 60e3, mod: 10 * 60e3, files: 5 * 60e3, cats: 60 * 60e3 };
const REL = { 1: 'release', 2: 'beta', 3: 'alpha' };

class CurseForgeError extends Error { constructor(msg, code) { super(msg); this.code = code || 'error'; } }

const posInt = (n) => Number.isSafeInteger(n) && n > 0;
const checkId = (id) => { const n = Number(id); if (!posInt(n)) throw new CurseForgeError('Invalid CurseForge project id.', 'bad'); return n; };
const MC_RE = /^[A-Za-z0-9._ -]{1,64}$/;
const num = (n) => (Number.isFinite(n) ? n : null);
const safeImg = (u) => (typeof u === 'string' && /^https:\/\/media\.forgecdn\.net\//.test(u) && u.length < 400 ? u : null);

// CurseForge descriptions are HTML: keep readable text only (no markup is ever shown or run).
function htmlToText(html) {
  return String(html || '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr)>/gi, '\n').replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n').trim().slice(0, 20000);
}

function mapMod(m) {
  const authors = Array.isArray(m.authors) ? m.authors : [];
  return {
    source: 'curseforge', id: String(m.id), slug: String(m.slug || ''), title: String(m.name || ''), description: String(m.summary || ''),
    author: authors[0] ? String(authors[0].name || '') : '', icon: safeImg(m.logo && (m.logo.thumbnailUrl || m.logo.url)), downloads: num(m.downloadCount),
    categories: (Array.isArray(m.categories) ? m.categories : []).map((c) => String(c.name || '')).filter(Boolean).slice(0, 4),
    loaders: [...new Set((m.latestFilesIndexes || []).map((i) => Object.keys(LOADER_ID).find((k) => LOADER_ID[k] === i.modLoader)).filter(Boolean))],
    versions: [...new Set((m.latestFilesIndexes || []).map((i) => i.gameVersion).filter((v) => typeof v === 'string' && /^\d/.test(v)))].slice(0, 6),
    dateModified: m.dateModified || null, type: null,
    url: m.links && /^https:\/\/www\.curseforge\.com\//.test(String(m.links.websiteUrl || '')) ? String(m.links.websiteUrl) : null,
  };
}

function mapFile(f) {
  const sha1 = ((f.hashes || []).find((h) => h.algo === 1) || {}).value;
  return {
    id: String(f.id), name: String(f.displayName || f.fileName || ''), versionNumber: String(f.displayName || f.fileName || ''), channel: REL[f.releaseType] || 'release',
    date: f.fileDate || null, downloads: num(f.downloadCount), gameVersions: (f.gameVersions || []).filter((v) => /^\d/.test(String(v))),
    loaders: (f.gameVersions || []).map((v) => String(v).toLowerCase()).filter((v) => LOADER_ID[v]), size: num(f.fileLength), filename: String(f.fileName || ''),
    sha1: /^[0-9a-f]{40}$/i.test(String(sha1)) ? String(sha1).toLowerCase() : null, url: typeof f.downloadUrl === 'string' ? f.downloadUrl : null,
    dependencies: (f.dependencies || []).filter((d) => posInt(d.modId)).map((d) => ({ projectId: String(d.modId), kind: d.relationType === 3 ? 'required' : d.relationType === 2 ? 'optional' : d.relationType === 5 ? 'incompatible' : 'other' })),
  };
}

function createCurseForge({ getKey, fetchImpl = fetch, base = DOMAIN, retryMs = 1500 }) {
  const cache = new Map();
  const inflight = new Map();

  async function api(pathAndQuery, { ttl, signal } = {}) {
    const key = typeof getKey === 'function' ? await getKey() : getKey;
    if (!key) throw new CurseForgeError('CurseForge needs an API key. Add yours in the filter panel (get one free at console.curseforge.com).', 'nokey');
    const hit = cache.get(pathAndQuery);
    if (hit && Date.now() - hit.at < ttl) return hit.data;
    if (inflight.has(pathAndQuery)) return inflight.get(pathAndQuery);
    const run = (async () => {
      for (let attempt = 1; ; attempt++) {
        const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 20000);
        const onAbort = () => ctrl.abort(); if (signal) signal.addEventListener('abort', onAbort);
        try {
          const res = await fetchImpl(`${base}${pathAndQuery}`, { signal: ctrl.signal, headers: { 'x-api-key': key, Accept: 'application/json', 'User-Agent': 'RenzoClient' } });
          if (res.status === 401 || res.status === 403) throw new CurseForgeError('CurseForge rejected the API key. Check that it is correct and still active.', 'badkey');
          if (res.status === 429) { if (attempt < 3) { await new Promise((r) => setTimeout(r, retryMs * attempt)); continue; } throw new CurseForgeError('CurseForge is busy right now (too many requests). Wait a minute and try again.', 'busy'); }
          if (res.status === 404) throw new CurseForgeError('Not found on CurseForge.', 'notfound');
          if (!res.ok) throw new CurseForgeError(`CurseForge answered HTTP ${res.status}.`, 'http');
          const data = await res.json();
          cache.set(pathAndQuery, { at: Date.now(), data });
          if (cache.size > 300) cache.delete(cache.keys().next().value);
          return data;
        } catch (err) {
          if (err instanceof CurseForgeError) throw err;
          throw new CurseForgeError(ctrl.signal.aborted && !(signal && signal.aborted) ? 'CurseForge did not answer in time. Check your connection and retry.' : 'Could not reach CurseForge. Check your connection and retry.', 'network');
        } finally { clearTimeout(timer); if (signal) signal.removeEventListener('abort', onAbort); }
      }
    })();
    inflight.set(pathAndQuery, run);
    try { return await run; } finally { inflight.delete(pathAndQuery); }
  }
  const q = (o) => Object.entries(o).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');

  async function check() { await api(`/v1/games/${GAME_ID}`, { ttl: 0 }); return true; }   // used to verify a newly entered key

  async function categories(type) {
    if (!CLASS[type]) throw new CurseForgeError('Unknown content type.', 'bad');
    const d = await api(`/v1/categories?${q({ gameId: GAME_ID, classId: CLASS[type] })}`, { ttl: TTL.cats });
    return (Array.isArray(d.data) ? d.data : []).filter((c) => posInt(c.id) && c.classId === CLASS[type] && c.parentCategoryId === CLASS[type]).map((c) => ({ id: c.id, name: String(c.name), slug: String(c.slug || '') }));
  }

  async function search(o, signal) {
    const classId = CLASS[o.type]; if (!classId) throw new CurseForgeError('Unknown content type.', 'bad');
    const mc = o.mc && MC_RE.test(o.mc) && !o.mc.includes('..') ? o.mc : '';
    const loaders = (Array.isArray(o.loaders) ? o.loaders : []).map((l) => LOADER_ID[l]).filter(Boolean);
    const catIds = (Array.isArray(o.categoryIds) ? o.categoryIds : []).filter(posInt).slice(0, 10);
    const offset = Number.isInteger(o.offset) && o.offset >= 0 && o.offset <= 9950 ? o.offset : 0;
    const limit = Number.isInteger(o.limit) && o.limit >= 1 && o.limit <= 50 ? o.limit : 20;
    const params = {
      gameId: GAME_ID, classId, searchFilter: typeof o.query === 'string' ? o.query.slice(0, 100) : '', gameVersion: mc,
      sortField: SORT[o.sort] || SORT.downloads, sortOrder: 'desc', index: offset, pageSize: limit,
    };
    if (o.type === 'mod' && loaders.length === 1) params.modLoaderType = loaders[0];
    else if (o.type === 'mod' && loaders.length > 1) params.modLoaderTypes = JSON.stringify(loaders);
    if (catIds.length === 1) params.categoryId = catIds[0]; else if (catIds.length > 1) params.categoryIds = JSON.stringify(catIds);
    const d = await api(`/v1/mods/search?${q(params)}`, { ttl: TTL.search, signal });
    if (!Array.isArray(d.data)) throw new CurseForgeError('CurseForge sent an unexpected answer.', 'bad');
    const pg = d.pagination || {};
    return { hits: d.data.map((m) => ({ ...mapMod(m), type: o.type })), total: num(pg.totalCount) || 0, offset: num(pg.index) || 0 };
  }

  async function files(id, { mc, loader, signal } = {}) {
    const pid = checkId(id);
    const params = { pageSize: 50 };
    if (mc) { if (!MC_RE.test(mc)) throw new CurseForgeError('Invalid Minecraft version.', 'bad'); params.gameVersion = mc; }
    if (loader && LOADER_ID[loader]) params.modLoaderType = LOADER_ID[loader];
    const d = await api(`/v1/mods/${pid}/files?${q(params)}`, { ttl: TTL.files, signal });
    return (Array.isArray(d.data) ? d.data : []).map(mapFile);
  }

  async function details({ id, type, mc, loaders, signal }) {
    const pid = checkId(id);
    const [m, desc] = await Promise.all([api(`/v1/mods/${pid}`, { ttl: TTL.mod, signal }), api(`/v1/mods/${pid}/description`, { ttl: TTL.mod, signal }).catch(() => ({ data: '' }))]);
    const fs = await files(pid, { mc, loader: type === 'mod' && loaders && loaders.length === 1 ? loaders[0] : null, signal });
    const base = mapMod(m.data || {});
    return { project: { ...base, type, body: htmlToText(desc.data), followers: null, published: m.data && m.data.dateCreated || null, updated: base.dateModified,
      gameVersions: base.versions, loaders: base.loaders }, versions: fs.slice(0, 40) };
  }

  // Newest release file that fits Minecraft version (and loader for mods). null if none.
  async function pickFile(id, { mc, loader, type, fileId, signal }) {
    const list = (await files(id, { mc, loader: type === 'mod' ? loader : null, signal })).filter((f) => f.gameVersions.includes(mc) && (type !== 'mod' || !loader || f.loaders.includes(loader)));
    if (fileId) return list.find((f) => f.id === String(fileId)) || null;
    return list.sort((a, b) => String(b.date).localeCompare(String(a.date))).find((f) => f.channel === 'release') || list.sort((a, b) => String(b.date).localeCompare(String(a.date)))[0] || null;
  }

  return { check, categories, search, files, details, pickFile, _cache: cache };
}

module.exports = { createCurseForge, CurseForgeError, CLASS, LOADER_ID, mapMod, mapFile, htmlToText };
