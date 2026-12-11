// Content Browser: find and install mods, resource packs, shaders, data packs and worlds into ONE instance.
// Real data only: Modrinth and CurseForge through window.frost.content (the CurseForge key never reaches this file).
// Opened from the instance page's "Add" button; Back returns to the same instance page and tab. Loaded before app.js.
'use strict';

const CB_TYPES = [['mod', 'Mods'], ['resourcepack', 'Resource Packs'], ['shader', 'Shaders'], ['datapack', 'Data Packs'], ['world', 'Worlds']];
const CB_SORTS = [['downloads', 'Downloads'], ['relevance', 'Relevance'], ['updated', 'Updated'], ['newest', 'Newest']];
const CB_LOADERS = [['fabric', 'Fabric'], ['legacy-fabric', 'Legacy Fabric'], ['babric', 'Babric'], ['ornithe', 'Ornithe'], ['forge', 'Forge'], ['neoforge', 'NeoForge'], ['quilt', 'Quilt']];
const CB_PAGE = 20;
const cb = {
  open: false, key: null, mc: null, loader: null, source: 'modrinth', type: 'mod', mcSel: '', loaders: new Set(), cats: new Set(), sort: 'downloads', view: 'grid', query: '',
  hits: [], total: 0, loading: false, error: null, unsupported: null, token: 0, timer: null, versions: null, catList: [], catError: null, cfKey: null,
  installed: new Map(), updates: new Map(), world: '', worlds: [], busy: null, detail: null, drawer: false, failed: new Map(), keyBusy: false,
};
const cbN = (n) => (Number.isFinite(n) ? new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n) : '');
const cbItem = () => (typeof inst !== 'undefined' && inst.list || []).find((x) => x.key === cb.key);
const cbId = (x) => (x.source === 'curseforge' ? `cf:${x.id}` : x.id);
const cbQ = (s) => document.querySelector(s);
const cbMsg = (r) => (r && r.error) || 'Something went wrong.';

function cbOpen(it) {
  clearTimeout(cb.timer);
  Object.assign(cb, {
    open: true, key: it.key, mc: it.mc, loader: it.loader, source: cb.source || 'modrinth', type: 'mod', mcSel: it.mc, loaders: new Set(it.loader === 'fabric' ? ['fabric'] : []), cats: new Set(),
    sort: 'downloads', query: '', hits: [], total: 0, error: null, unsupported: null, installed: new Map(), updates: new Map(), world: '', worlds: [], busy: null, detail: null, drawer: false, failed: new Map(),
  });
  if (!cb.versions) window.frost.content.gameVersions().then((r) => { if (r.ok) { cb.versions = r.versions; cbPaint(); } });
  window.frost.content.config().then((r) => { cb.cfKey = r.ok ? r.curseforge : false; cbPaint(); });
  window.frost.content.worlds(it.key).then((r) => { cb.worlds = r.ok ? r.items : []; cbPaint(); });
  render();
  cbLoadCats(); cbSearch(); cbLoadInstalled();
}
function cbClose() {
  clearTimeout(cb.timer); cb.token++; cb.open = false; cb.detail = null;
  if (typeof ip !== 'undefined' && ip.key === cb.key && typeof ipLoad === 'function') ipLoad(ip.tab);   // the instance page shows what was just installed
  render();
}

async function cbLoadCats() {
  const mine = `${cb.source}/${cb.type}`; cb.catList = []; cb.catError = null;
  const r = await window.frost.content.categories({ source: cb.source, type: cb.type });
  if (mine !== `${cb.source}/${cb.type}`) return;
  if (r.ok) cb.catList = r.categories; else cb.catError = cbMsg(r);
  cbPaint();
}
async function cbLoadInstalled() {
  const o = { key: cb.key, type: cb.type, world: cb.type === 'datapack' ? cb.world : undefined };
  const mine = JSON.stringify(o);
  cb.installed = new Map(); cb.updates = new Map();
  if (cb.type === 'datapack' && !cb.world) { cbPaint(); return; }
  const r = await window.frost.content.installed(o);
  if (mine !== JSON.stringify({ key: cb.key, type: cb.type, world: cb.type === 'datapack' ? cb.world : undefined })) return;
  if (r.ok) for (const i of r.items) if (i.projectId) cb.installed.set(i.projectId, i);
  cbPaint();
  if (r.ok && cb.type !== 'world') {
    const u = await window.frost.content.updates(o);
    if (u.ok && mine === JSON.stringify({ key: cb.key, type: cb.type, world: cb.type === 'datapack' ? cb.world : undefined })) { for (const x of u.updates) cb.updates.set(x.projectId, x); cbPaint(); }
  }
}

const cbFilters = () => ({
  source: cb.source, type: cb.type, query: cb.query.trim(), mc: cb.mcSel || null, loaders: [...cb.loaders], categories: [...cb.cats], sort: cb.sort,
});
function cbSearchSoon() { clearTimeout(cb.timer); cb.timer = setTimeout(() => cbSearch(), 300); }
async function cbSearch(append = false) {
  const token = ++cb.token;
  if (!append) { cb.hits = []; cb.total = 0; }
  cb.loading = true; cb.error = null; cb.unsupported = null; cbPaint();
  const r = await window.frost.content.search({ ...cbFilters(), offset: append ? cb.hits.length : 0 });
  if (token !== cb.token || !cb.open) return;                         // an older answer never overwrites a newer search
  cb.loading = false;
  if (!r.ok) cb.error = cbMsg(r);
  else { cb.hits = append ? cb.hits.concat(r.hits) : r.hits; cb.total = r.total || 0; cb.unsupported = r.unsupported || null; }
  cbPaint();
}
function cbReset() { cb.query = ''; cb.cats = new Set(); cb.loaders = new Set(cb.loader === 'fabric' && cb.type === 'mod' ? ['fabric'] : []); cb.mcSel = cb.mc; const q = cbQ('.cb-search'); if (q) q.value = ''; cbSearch(); cbPaint(); }

// Card state, computed from what is really installed in this instance.
function cbState(x) {
  const id = cbId(x);
  if (cb.busy && cb.busy.id === id) return { k: 'installing', label: cb.busy.phase || 'Installing' };
  if (cb.installed.has(id)) return cb.updates.has(id) ? { k: 'update', label: 'Update available' } : { k: 'installed', label: 'Installed' };
  if (cb.failed.has(id)) return { k: 'failed', label: 'Failed', why: cb.failed.get(id) };
  const why = cbIncompat();
  return why ? { k: 'incompat', label: 'Incompatible', why } : { k: 'ready', label: 'Install' };
}
function cbIncompat() {
  if (cb.mcSel && cb.mcSel !== cb.mc) return `This instance runs Minecraft ${cb.mc}. Switch the game version filter back to ${cb.mc}.`;
  if (cb.type === 'mod' && cb.loader !== 'fabric') return 'Mods need a Fabric instance.';
  if (cb.type === 'mod' && cb.loaders.size && !cb.loaders.has('fabric')) return 'Pick the Fabric loader: this instance uses Fabric.';
  if (cb.type === 'datapack' && !cb.world) return 'Choose a world for data packs first.';
  return null;
}

async function cbInstall(x, update = false) {
  const id = cbId(x);
  if (cb.busy) { toast('Another install is running.'); return; }
  cb.busy = { id, phase: 'Preparing download', percent: 0 }; cb.failed.delete(id); cbPaint();
  const off = window.frost.content.onProgress((p) => { if (cb.busy && p.source === x.source && String(p.id) === String(x.id)) { cb.busy.phase = p.phase; cb.busy.percent = p.percent; cbPaint(); } });
  const r = await window.frost.content[update ? 'update' : 'install']({ key: cb.key, source: x.source, type: cb.type, id: String(x.id), title: x.title, world: cb.type === 'datapack' ? cb.world : undefined });
  off(); cb.busy = null;
  if (r.ok) toast(`${x.title} ${update ? 'updated' : 'installed'}.`);
  else if (!r.cancelled) { cb.failed.set(id, cbMsg(r)); toast(cbMsg(r)); }
  await cbLoadInstalled();
  if (cb.type === 'world') window.frost.content.worlds(cb.key).then((w) => { cb.worlds = w.ok ? w.items : []; cbPaint(); });
}
async function cbRemove(x) {
  const i = cb.installed.get(cbId(x)); if (!i) return;
  const r = await window.frost.content.remove({ key: cb.key, type: cb.type, world: cb.type === 'datapack' ? cb.world : undefined, filename: i.filename });
  if (r.ok && !r.cancelled) toast(`${x.title} removed.`); else if (!r.ok && !r.cancelled) toast(cbMsg(r));
  await cbLoadInstalled();
}

/* ---------- views ---------- */
function cbAction(x, big) {
  const s = cbState(x);
  const b = (txt, cls, fn, dis, title) => h('button', { class: `btn ${cls || ''} cb-act`, disabled: Boolean(dis), title: title || null, onclick: (e) => { e.stopPropagation(); fn(); } }, txt);
  if (s.k === 'installing') return h('div', { class: 'cb-prog', role: 'status' }, h('span', {}, `${s.label}${cb.busy.percent ? ` ${Math.round(cb.busy.percent)}%` : '…'}`), h('i', {}, (() => { const bar = h('b', {}); bar.style.width = `${Math.max(4, cb.busy.percent || 0)}%`; return bar; })()), b('Cancel', '', () => window.frost.content.cancel()));
  if (s.k === 'installed') return h('div', { class: 'cb-done' }, h('span', { class: 'cb-ok' }, icon('check'), 'Installed'), big ? b('Remove', 'danger', () => cbRemove(x)) : null);
  if (s.k === 'update') return b('Update', 'primary', () => cbInstall(x, true));
  if (s.k === 'incompat') return b('Incompatible', '', () => {}, true, s.why);
  if (s.k === 'failed') return h('div', { class: 'cb-fail' }, h('span', { title: s.why }, icon('alert'), 'Failed'), b('Retry', 'primary', () => cbInstall(x)));
  return b('Install', 'primary', () => cbInstall(x), cb.type === 'datapack' && !cb.world, null);
}

function cbIcon(x) { return x.icon ? h('img', { class: 'cb-ico', src: x.icon, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' }) : h('div', { class: 'cb-ico cb-ico-ph' }, icon('package')); }
function cbCard(x) {
  const prov = x.source === 'curseforge' ? 'CurseForge' : 'Modrinth';
  return h('article', { class: `cb-card cb-${cb.view}`, tabindex: '0', onclick: () => cbDetail(x), onkeydown: (e) => { if (e.key === 'Enter') cbDetail(x); } },
    cbIcon(x),
    h('div', { class: 'cb-meta' },
      h('div', { class: 'cb-t' }, h('b', {}, x.title), h('span', { class: 'cb-prov' }, prov)),
      h('div', { class: 'cb-by' }, x.author ? `by ${x.author}` : '', h('span', { class: 'cb-dl' }, icon('download'), cbN(x.downloads))),
      h('p', { class: 'cb-desc' }, x.description),
      h('div', { class: 'cb-tags' }, ...(x.categories || []).slice(0, 3).map((c) => h('span', { class: 'cb-tag' }, String(c).replace(/-/g, ' '))))),
    h('div', { class: 'cb-side' }, cbAction(x)));
}

function cbPaintResults() {
  const box = cbQ('.cb-results'); if (!box) return;
  const head = cbQ('.cb-count'); const name = (CB_TYPES.find((t) => t[0] === cb.type) || [0, 'Content'])[1];
  if (head) head.textContent = cb.loading && !cb.hits.length ? `${name}: searching…` : cb.error || cb.unsupported ? name : `${name} (${cb.total.toLocaleString('en')} results)`;
  const kids = [];
  if (cb.error) {
    const key = /key/i.test(cb.error) && cb.source === 'curseforge';
    kids.push(h('div', { class: 'note error cb-state' }, h('b', {}, key ? 'CurseForge is not set up' : 'Could not load content'), h('p', {}, cb.error), h('button', { class: 'btn', onclick: () => cbSearch() }, 'Try again')));
  } else if (cb.unsupported) kids.push(h('div', { class: 'note cb-state' }, cb.unsupported, h('div', {}, h('button', { class: 'btn', onclick: () => { cb.source = 'curseforge'; cbSourceChanged(); } }, 'Switch to CurseForge'))));
  else if (cb.type === 'datapack' && !cb.world) kids.push(h('div', { class: 'note cb-state' }, cb.worlds.length ? 'Choose the world these data packs should go into (top right), then pick a pack.' : 'This instance has no worlds yet. Create a world in Minecraft first: data packs install into a world.'));
  if (!cb.error && !cb.unsupported) {
    if (cb.loading && !cb.hits.length) for (let i = 0; i < 8; i++) kids.push(h('div', { class: 'cb-card cb-skel' }));
    else if (!cb.hits.length) kids.push(h('div', { class: 'note cb-state' }, 'No results. Try other words or press Clear to reset the filters.'));
    else kids.push(...cb.hits.map(cbCard));
  }
  const grid = h('div', { class: `cb-grid cb-${cb.view}` }, ...kids.filter((k) => !k.classList.contains('cb-state')));
  box.replaceChildren(...kids.filter((k) => k.classList.contains('cb-state')), grid,
    cb.hits.length && cb.hits.length < cb.total && !cb.error ? h('div', { class: 'cb-more' }, h('button', { class: 'btn', disabled: cb.loading, onclick: () => cbSearch(true) }, cb.loading ? 'Loading…' : 'Load more')) : null);
}

function cbChip(label, on, fn, dis, title) { return h('button', { class: 'chip cb-chip', 'aria-pressed': String(on), disabled: Boolean(dis), title: title || null, onclick: fn }, label); }
function cbSourceChanged() { cb.cats = new Set(); cbLoadCats(); cbSearch(); cbPaint(); }
function cbTypeChanged() { cb.cats = new Set(); cb.loaders = new Set(cb.type === 'mod' && cb.loader === 'fabric' ? ['fabric'] : []); cbLoadCats(); cbLoadInstalled(); cbSearch(); cbPaint(); }

function cbFilterPanel() {
  const verList = cb.versions ? (cb.versions.includes(cb.mc) ? cb.versions : [cb.mc, ...cb.versions]) : [cb.mc];
  const sel = h('select', { class: 'input cb-sel', 'aria-label': 'Game version', onchange: (e) => { cb.mcSel = e.target.value; cbSearch(); cbPaint(); } },
    h('option', { value: '' }, 'All versions'), ...verList.map((v) => h('option', { value: v, selected: v === cb.mcSel }, v === cb.mc ? `${v} (this instance)` : v)));
  const needKey = cb.source === 'curseforge' && cb.cfKey === false;
  const keyBox = needKey ? h('div', { class: 'cb-key' },
    h('p', {}, 'CurseForge needs a free API key (console.curseforge.com). It is stored only on this computer, never in the app files.'),
    h('input', { class: 'input', type: 'password', id: 'cb-key', placeholder: 'CurseForge API key', autocomplete: 'off', 'aria-label': 'CurseForge API key' }),
    h('button', { class: 'btn primary', disabled: cb.keyBusy, onclick: async () => {
      const v = cbQ('#cb-key').value.trim(); if (!v) return; cb.keyBusy = true; cbPaint();
      const r = await window.frost.content.setKey(v); cb.keyBusy = false;
      if (r.ok) { cb.cfKey = true; toast('CurseForge key saved.'); cbSearch(); cbLoadCats(); } else toast(cbMsg(r));
      cbPaint();
    } }, cb.keyBusy ? 'Checking…' : 'Save key')) : null;
  const isMod = cb.type === 'mod';
  return h('aside', { class: `cb-filters${cb.drawer ? ' open' : ''}`, 'aria-label': 'Filters' },
    h('div', { class: 'cb-fhead' }, h('b', {}, 'Filters'), h('button', { class: 'btn', onclick: cbReset }, 'Clear'), h('button', { class: 'btn cb-close', 'aria-label': 'Close filters', onclick: () => { cb.drawer = false; cbPaint(); } }, icon('x'))),
    h('div', { class: 'cb-fscroll' },
      h('section', {}, h('h4', {}, 'Source'), h('div', { class: 'cb-chips' },
        cbChip('Modrinth', cb.source === 'modrinth', () => { cb.source = 'modrinth'; cbSourceChanged(); }), cbChip('CurseForge', cb.source === 'curseforge', () => { cb.source = 'curseforge'; cbSourceChanged(); })), keyBox),
      h('section', {}, h('h4', {}, 'Content type'), h('div', { class: 'cb-chips' }, ...CB_TYPES.map(([id, label]) => cbChip(label, cb.type === id, () => { cb.type = id; cbTypeChanged(); }, id === 'world' && cb.source === 'modrinth', id === 'world' && cb.source === 'modrinth' ? 'Worlds are only on CurseForge' : null)))),
      h('section', {}, h('h4', {}, 'Game version'), sel),
      isMod ? h('section', {}, h('h4', {}, 'Mod loaders'), h('div', { class: 'cb-chips' }, ...CB_LOADERS.map(([id, label]) => cbChip(label, cb.loaders.has(id), () => { cb.loaders.has(id) ? cb.loaders.delete(id) : cb.loaders.add(id); cbSearch(); cbPaint(); })))) : null,
      h('section', {}, h('h4', {}, 'Categories'), cb.catError ? h('p', { class: 'muted' }, cb.catError) : null,
        h('div', { class: 'cb-chips' }, ...cb.catList.map((c) => cbChip(c.label, cb.cats.has(c.id), () => { cb.cats.has(c.id) ? cb.cats.delete(c.id) : cb.cats.add(c.id); cbSearch(); cbPaint(); }, !c.enabled, c.enabled ? null : `${cb.source === 'modrinth' ? 'Modrinth' : 'CurseForge'} has no such category here`))))));
}

function cbHeader() {
  const it = cbItem();
  const worldSel = cb.type === 'datapack' ? h('select', { class: 'input cb-sel', 'aria-label': 'World', onchange: (e) => { cb.world = e.target.value; cbLoadInstalled(); cbPaint(); } },
    h('option', { value: '' }, cb.worlds.length ? 'Choose a world…' : 'No worlds yet'), ...cb.worlds.map((w) => h('option', { value: w, selected: w === cb.world }, w))) : null;
  return h('div', { class: 'cb-top' },
    h('div', {}, h('h1', {}, 'Content Browser'), h('p', { class: 'sub' }, 'Browse and install content for your instance.')),
    h('div', { class: 'cb-inst', title: it ? `Minecraft ${cb.mc} · ${cb.loader}` : '' }, icon('layers'), h('span', {}, `Fabric ${cb.mc}`.replace('Fabric', cb.loader === 'fabric' ? 'Fabric' : 'Vanilla')), worldSel));
}

function cbBar() {
  const input = h('input', { class: 'input cb-search', type: 'search', placeholder: 'Search for content…', value: cb.query, 'aria-label': 'Search', oninput: (e) => { cb.query = e.target.value; cbSearchSoon(); },
    onkeydown: (e) => { if (e.key === 'Enter') { clearTimeout(cb.timer); cbSearch(); } } });
  return h('div', { class: 'cb-bar' }, h('div', { class: 'cb-sbox' }, icon('search'), input),
    h('button', { class: 'btn cb-fbtn', onclick: () => { cb.drawer = true; cbPaint(); } }, icon('filter'), 'Filters'));
}
function cbSortBar() {
  return h('div', { class: 'cb-sort' }, h('b', { class: 'cb-count' }, ''),
    h('div', { class: 'cb-right' },
      h('select', { class: 'input cb-sel', 'aria-label': 'Sort by', onchange: (e) => { cb.sort = e.target.value; cbSearch(); } }, ...CB_SORTS.map(([id, l]) => h('option', { value: id, selected: id === cb.sort }, `Sort: ${l}`))),
      h('button', { class: 'btn cb-vbtn', 'aria-pressed': String(cb.view === 'grid'), 'aria-label': 'Grid view', onclick: () => { cb.view = 'grid'; cbPaint(); } }, icon('grid')),
      h('button', { class: 'btn cb-vbtn', 'aria-pressed': String(cb.view === 'list'), 'aria-label': 'List view', onclick: () => { cb.view = 'list'; cbPaint(); } }, icon('list'))));
}

// Repaint only the parts that change, so the search box keeps focus and the scroll position.
function cbPaint() {
  if (!cb.open) return;
  const root = cbQ('.cb'); if (!root) return;
  if (cb.detail) { cbPaintDetail(); }
  const f = cbQ('.cb-filters'); if (f) f.replaceWith(cbFilterPanel());
  const top = cbQ('.cb-top'); if (top) top.replaceWith(cbHeader());
  const s = cbQ('.cb-sort'); if (s) { const n = cbSortBar(); s.replaceWith(n); }
  cbPaintResults();
  const back = cbQ('.cb-scrim'); if (back) back.classList.toggle('show', cb.drawer);
}

async function cbDetail(x) {
  cb.detail = { x, data: null, error: null, loading: true }; cbPaintDetail();
  const r = await window.frost.content.details({ source: x.source, type: cb.type, id: String(x.id), mc: cb.mcSel || null, loaders: [...cb.loaders] });
  if (!cb.detail || cb.detail.x !== x) return;
  cb.detail.loading = false; if (r.ok) cb.detail.data = r; else cb.detail.error = cbMsg(r);
  cbPaintDetail();
}
function cbPaintDetail() {
  const old = cbQ('.cb-detail');
  if (!cb.detail) { if (old) old.remove(); const m = cbQ('.cb-main'); if (m) m.hidden = false; return; }
  const { x, data, error, loading } = cb.detail; const p = data && data.project;
  const url = (p && p.url) || x.url;
  const node = h('div', { class: 'cb-detail' },
    h('button', { class: 'btn', onclick: () => { cb.detail = null; cbPaintDetail(); } }, icon('back'), 'Back to results'),
    h('div', { class: 'cb-dhead' }, cbIcon(x), h('div', { class: 'cb-meta' }, h('h2', {}, x.title), h('div', { class: 'cb-by' }, x.author ? `by ${x.author}` : '', h('span', { class: 'cb-dl' }, icon('download'), `${cbN(x.downloads)} downloads`), h('span', { class: 'cb-prov' }, x.source === 'curseforge' ? 'CurseForge' : 'Modrinth')), h('p', {}, x.description)),
      h('div', { class: 'cb-side' }, cbAction(x, true), url ? h('a', { class: 'btn', href: url, target: '_blank', rel: 'noopener noreferrer' }, icon('external'), `Open on ${x.source === 'curseforge' ? 'CurseForge' : 'Modrinth'}`) : null)),
    loading ? h('div', { class: 'skeleton' }) : error ? h('div', { class: 'note error' }, error, h('div', {}, h('button', { class: 'btn', onclick: () => cbDetail(x) }, 'Try again'))) : h('div', { class: 'cb-dbody' },
      h('section', {}, h('h3', {}, 'Description'), h('div', { class: 'cb-text' }, p && p.body ? p.body : x.description || 'No description.')),
      h('section', {}, h('h3', {}, 'Versions'), data.versions.length ? h('div', { class: 'cb-vers' }, ...data.versions.slice(0, 15).map((v) => h('details', { class: 'cb-ver' },
        h('summary', {}, h('b', {}, v.name || v.versionNumber), h('span', { class: 'muted' }, ` ${v.channel || ''} · ${(v.gameVersions || []).slice(-3).join(', ')} · ${v.date ? new Date(v.date).toLocaleDateString() : ''}`)),
        v.dependencies && v.dependencies.length ? h('p', { class: 'muted' }, `Dependencies: ${v.dependencies.map((d) => `${d.kind || 'dependency'} ${d.projectId}`).join(', ')}`) : null,
        h('div', { class: 'cb-text' }, v.changelog || 'No changelog.')))) : h('p', { class: 'muted' }, 'No version matches your filters.'))));
  if (old) old.replaceWith(node); else cbQ('.cb').append(node);
  const m = cbQ('.cb-main'); if (m) m.hidden = true;
}

function contentBrowserPage() {
  const wrap = h('div', { class: 'cb' },
    h('button', { class: 'btn cb-back', onclick: cbClose }, icon('back'), 'Back to instance'),
    h('div', { class: 'cb-layout' },
      h('div', { class: 'cb-main' }, cbHeader(), cbBar(), cbSortBar(), h('div', { class: 'cb-results', onscroll: null })),
      cbFilterPanel()),
    h('div', { class: `cb-scrim${cb.drawer ? ' show' : ''}`, onclick: () => { cb.drawer = false; cbPaint(); } }));
  setTimeout(() => { cbPaintResults(); if (cb.detail) cbPaintDetail(); }, 0);
  return wrap;
}
