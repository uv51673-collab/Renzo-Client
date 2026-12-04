// Modrinth browsing UI for mods, modpacks, resource packs and shader packs.
'use strict';

const MR_SORTS = [
  { id: 'downloads', label: 'Most Downloaded', note: 'Ranked by all-time download count on Modrinth.' },
  { id: 'follows', label: 'Most Followed', note: 'Ranked by how many people follow the project on Modrinth.' },
  { id: 'updated', label: 'Recently Updated', note: 'Newest update first. Not a popularity ranking.' },
  { id: 'newest', label: 'Newest', note: 'Newest projects first. Not a popularity ranking.' },
];
const MR_RELEVANCE = { id: 'relevance', label: 'Best match', note: 'Best text match for your search.' };
const MR_NAMES = { mod: 'mods', modpack: 'modpacks', resourcepack: 'resource packs', shader: 'shader packs' };
const MR_LOADERS = ['fabric', 'forge', 'neoforge', 'quilt'];
const blankData = () => ({ hits: [], total: 0, loading: false, error: null, fetchedAt: null, fromCache: false, key: null });
const mr = {
  tab: { mod: 'browse', modpack: 'browse', resourcepack: 'browse', shader: 'browse' },
  f: {
    mod: { sort: 'downloads', query: '', category: '', compat: true },
    modpack: { sort: 'downloads', query: '', category: '', mc: '', loader: '' },
    resourcepack: { sort: 'downloads', query: '', category: '', compat: true },
    shader: { sort: 'downloads', query: '', category: '', compat: true },
  },
  data: { mod: blankData(), modpack: blankData(), resourcepack: blankData(), shader: blankData() },
  cats: {}, detail: null, installedList: {}, gameVersions: null, versionsLoading: false, versionsError: null,
  token: 0, lastTyped: 0, timer: null, progress: null, packInstalling: new Set(),
};
const fmtN = (n) => (Number.isFinite(n) ? new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n) : 'n/a');
const fmtSize = (b) => (Number.isFinite(b) ? (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`) : '');
const fmtDay = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }); };
const nice = (s) => String(s).replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
const loaderName = (s) => s === 'neoforge' ? 'NeoForge' : nice(s);

function mrRender() {
  render();
  if (Date.now() - mr.lastTyped < 1500) {
    const el = document.querySelector('.mr-search');
    if (el) { el.focus(); const n = el.value.length; el.setSelectionRange(n, n); }
  }
}

// Where files will go: the version + loader currently selected on the Versions page, only if it is really installed.
function mrTarget(type) {
  const mc = store.selectedVersion;
  if (!mc) return { ok: false, text: 'Choose a Minecraft version on the Versions page first.' };
  const loader = loaderFor(mc);
  if (type === 'mod' && loader !== 'fabric') return { ok: false, mc, text: `Mods need Fabric. On the Versions page choose Fabric for ${mc} and install it.` };
  if (state.installed[ik(mc)] !== true) return { ok: false, mc, text: `${loaderLabel(mc)} is not installed for Minecraft ${mc} yet. Install it on the Versions page.` };
  return { ok: true, mc, loader, label: `Minecraft ${mc} · ${loaderLabel(mc)}` };
}

const mrKey = (type) => JSON.stringify([mr.f[type], type === 'modpack' ? null : store.selectedVersion, type === 'modpack' || !store.selectedVersion ? null : loaderFor(store.selectedVersion)]);

async function mrSearch(type, { append = false, force = false } = {}) {
  const f = mr.f[type];
  const d = mr.data[type];
  const mc = store.selectedVersion;
  const token = ++mr.token;
  d.loading = true; d.error = null; d.key = mrKey(type);
  if (!append) d.hits = [];
  mrRender();
  const r = await window.frost.modrinth.search({
    type, sort: f.query.trim() && f.sort === 'relevance' ? 'relevance' : f.sort, query: f.query.trim(), category: f.category || '',
    mc: type === 'modpack' ? f.mc || null : f.compat && mc ? mc : null,
    loader: type === 'modpack' ? f.loader || null : type === 'mod' && f.compat && mc ? loaderFor(mc) : null,
    offset: append ? d.hits.length : 0, force,
  });
  if (token !== mr.token) return;          // an newer search replaced this one
  d.loading = false;
  if (!r.ok) d.error = r.error;
  else { d.hits = append ? [...d.hits, ...r.hits] : r.hits; d.total = r.total; d.fetchedAt = r.fetchedAt; d.fromCache = r.fromCache; }
  mrRender();
}

async function mrLoadCategories(type) {
  if (mr.cats[type]) return;
  mr.cats[type] = [];
  const r = await window.frost.modrinth.categories(type);
  if (r.ok) { mr.cats[type] = r.categories; mrRender(); }
}

async function mrLoadGameVersions() {
  if (mr.gameVersions || mr.versionsLoading) return;
  mr.versionsLoading = true; mr.versionsError = null;
  const r = await window.frost.modrinth.gameVersions();
  mr.versionsLoading = false;
  if (r.ok) mr.gameVersions = r.versions;
  else mr.versionsError = r.error;
  mrRender();
}

async function mrOpenDetail(type, id) {
  mr.detail = { type, id, loading: true };
  mrRender();
  const mc = type === 'modpack' ? mr.f.modpack.mc || null : store.selectedVersion;
  const loader = type === 'mod' ? 'fabric' : type === 'modpack' ? mr.f.modpack.loader || null : null;
  const r = await window.frost.modrinth.project({ id, type, mc, loader });
  if (!mr.detail || mr.detail.id !== id) return;
  mr.detail = r.ok ? { type, id, project: r.project, versions: r.versions, fetchedAt: r.fetchedAt } : { type, id, error: r.error };
  mrRender();
}

async function mrLoadInstalled(type) {
  if (type === 'modpack') {
    const r = await window.frost.modrinth.modpackInstalled();
    mr.installedList[type] = r.ok ? r.items : [];
    mr.installedError = r.ok ? null : r.error;
    mrRender();
    return;
  }
  const tg = mrTarget(type);
  if (!tg.ok) { mr.installedList[type] = []; return; }
  const r = await window.frost.modrinth.installed({ type, mc: tg.mc, loader: tg.loader });
  mr.installedList[type] = r.ok ? r.items : [];
  mrRender();
}

/* ---------- install plan dialog (built by hand so it survives page redraws) ---------- */
async function mrPlan(type, projectId, versionId) {
  const tg = mrTarget(type);
  if (!tg.ok) { toast(tg.text); return; }
  toast('Checking compatibility and dependencies...');
  const r = await window.frost.modrinth.plan({ type, projectId, versionId, mc: tg.mc, loader: tg.loader });
  if (!r.ok) { toast(r.error); return; }
  mrPlanDialog(type, r.plan, tg);
}

function mrPlanDialog(type, plan, tg) {
  const prev = document.activeElement;
  const total = plan.items.filter((i) => !i.present).reduce((s, i) => s + (i.size || 0), 0);
  const fill = h('div', { class: 'install-fill' });
  const bar = h('div', { class: 'install-bar', role: 'progressbar', 'aria-label': 'Install progress' }, fill);
  const label = h('small', { class: 'muted' }, '');
  const progress = h('div', { class: 'mr-progress' }, bar, label);
  progress.style.display = 'none';
  const note = h('div', { class: 'hint' }, '');
  let busy = false;
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey, true); mr.progress = null; if (prev && prev.focus) prev.focus(); };
  const onKey = (e) => { if (e.key === 'Escape' && !busy) { e.preventDefault(); close(); } };
  const installBtn = h('button', { class: 'btn primary', disabled: !plan.canInstall, onclick: async () => {
    busy = true; installBtn.disabled = true; cancelBtn.textContent = 'Stop'; progress.style.display = '';
    mr.progress = (p) => {
      const pct = p.bytesTotal ? Math.min(100, (p.bytesDone / p.bytesTotal) * 100) : 0;
      fill.style.width = `${pct}%`;
      label.textContent = `${p.filesDone} / ${p.filesTotal} files · ${fmtSize(p.bytesDone)} of ${fmtSize(p.bytesTotal)}`;
    };
    const r = await window.frost.modrinth.install(plan.id);
    busy = false;
    if (r.ok) { close(); toast(`Installed ${r.installed.length} file${r.installed.length === 1 ? '' : 's'}.`); mr.installedList[type] = null; mrLoadInstalled(type); if (typeof mr.afterInstall === 'function') mr.afterInstall(); }
    else if (r.cancelled) { close(); toast('Installation stopped. Nothing was left behind.'); }
    else { installBtn.disabled = false; cancelBtn.textContent = 'Close'; progress.style.display = 'none'; note.className = 'hint bad'; note.textContent = `Install failed: ${r.error}`; }
  } }, 'Install');
  const cancelBtn = h('button', { class: 'btn', onclick: () => { if (busy) window.frost.install.cancel(); else close(); } }, 'Cancel');
  const row = (i) => h('li', {}, h('b', {}, i.title), ' ', h('span', { class: 'muted' }, `${i.versionNumber} · ${i.filename}`), ' ',
    i.role === 'dependency' ? h('span', { class: 'tag' }, 'required by it') : null,
    i.channel && i.channel !== 'release' ? h('span', { class: 'tag warn' }, i.channel) : null,
    i.present ? h('span', { class: 'tag ok' }, 'already there') : h('span', { class: 'muted' }, fmtSize(i.size)));
  const back = h('div', { class: 'modal-back', onclick: (e) => { if (e.target === back && !busy) close(); } },
    h('div', { class: 'modal wide', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Install' },
      h('h2', {}, `Install into ${tg.label}`),
      h('ul', { class: 'plan-list' }, ...plan.items.map(row)),
      plan.items.length ? h('small', { class: 'muted' }, `Goes into ${plan.destination} · ${fmtSize(total) || '0 KB'} to download. Every file is checked against Modrinth's checksum before it is kept.`) : null,
      plan.unresolved.length ? h('div', { class: 'note error' }, h('b', {}, 'Cannot install: '), plan.unresolved.map((u) => `${u.title}: ${u.reason}`).join(' ')) : null,
      plan.conflicts.length ? h('div', { class: 'note error' }, h('b', {}, 'Conflict: '), plan.conflicts.map((c) => `${c.title}: ${c.reason}`).join(' ')) : null,
      plan.optional.filter((o) => o.kind === 'optional').length ? h('small', { class: 'muted' }, `Optional, not installed: ${plan.optional.filter((o) => o.kind === 'optional').map((o) => o.title).join(', ')}.`) : null,
      progress, note,
      h('div', { class: 'actions end' }, cancelBtn, installBtn)));
  document.addEventListener('keydown', onKey, true);
  document.body.append(back);
  installBtn.focus();
}

// Newest stable Minecraft version a modpack release lists (so the version dropdown is optional).
function mrPackMc(version) {
  const all = (version && version.gameVersions) || [];
  const stable = all.filter((v) => /^\d+\.\d+(\.\d+)?$/.test(v));
  const pool = stable.length ? stable : all;
  const num = (s) => String(s).split('.').map(Number);
  return pool.length ? pool.slice().sort((a, b) => { const x = num(a), y = num(b); for (let i = 0; i < 3; i++) { const d = (y[i] || 0) - (x[i] || 0); if (d) return d; } return 0; })[0] : '';
}

function mrInstallPack(project, version) {
  const f = mr.f.modpack;
  const mc = f.mc || mrPackMc(version);
  const loader = f.loader || version.loaders.find((item) => MR_LOADERS.includes(item))
    || (version.loaders.includes('minecraft') || !version.loaders.length ? 'vanilla' : null);
  if (!mc) { toast('This release does not say which Minecraft version it is for. Pick a version in the filter first.'); return; }
  if (!loader) { toast('Choose a mod loader before installing this modpack.'); return; }
  const key = `${project.id}:${version.id}`;
  if (mr.packInstalling.has(key)) return;
  mr.packInstalling.add(key);
  const prev = document.activeElement;
  const fill = h('div', { class: 'install-fill' });
  const bar = h('div', { class: 'install-bar', role: 'progressbar', 'aria-label': 'Modpack installation progress' }, fill);
  const phase = h('small', { class: 'muted' }, 'Preparing...');
  const label = h('small', { class: 'muted' }, '');
  const progress = h('div', { class: 'mr-progress' }, phase, bar, label);
  const note = h('div', { class: 'hint' }, `Installing ${project.title} for Minecraft ${mc} · ${loaderName(loader)} into a separate instance.`);
  const closeButton = h('button', { class: 'btn', onclick: () => window.frost.install.cancel() }, 'Cancel');
  const installButton = h('button', { class: 'btn primary', disabled: true }, 'Installing...');
  const close = () => {
    back.remove();
    document.removeEventListener('keydown', onKey, true);
    mr.progress = null;
    mr.packInstalling.delete(key);
    if (prev && prev.focus) prev.focus();
  };
  let busy = true;
  const onKey = (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    if (!busy) close();
  };
  const back = h('div', { class: 'modal-back' },
    h('div', { class: 'modal wide', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Install modpack' },
      h('h2', {}, `Installing ${project.title}`), h('p', { class: 'muted' }, `Minecraft ${mc} · ${loaderName(loader)}`), progress, note,
      h('div', { class: 'actions end' }, closeButton, installButton)));
  document.addEventListener('keydown', onKey, true);
  document.body.append(back);
  mr.progress = (p) => {
    phase.textContent = p.phase || 'Installing...';
    const pct = p.bytesTotal ? Math.min(100, (p.bytesDone / p.bytesTotal) * 100) : 0;
    fill.style.width = `${pct}%`;
    label.textContent = `${p.filesDone || 0} / ${p.filesTotal || 0} files · ${fmtSize(p.bytesDone || 0)} of ${fmtSize(p.bytesTotal || 0)}`;
  };
  window.frost.modrinth.installModpack({ projectId: project.id, versionId: version.id, mc, loader }).then((r) => {
    mr.packInstalling.delete(key);
    busy = false;
    if (r.ok) {
      note.className = 'hint'; note.textContent = `${r.modpack.name} is installed in its own instance.`;
      closeButton.textContent = 'Close'; closeButton.onclick = close;
      installButton.textContent = 'Installed'; installButton.disabled = true;
      mr.installedList.modpack = null;
      mrLoadInstalled('modpack');
    } else {
      note.className = 'hint bad';
      note.textContent = r.cancelled ? 'Installation stopped. Temporary modpack files were removed.' : `Install failed: ${r.error}`;
      closeButton.textContent = 'Close'; closeButton.onclick = close;
      installButton.textContent = 'Install failed'; installButton.disabled = true;
      mr.progress = null;
    }
  }).catch((err) => {
    mr.packInstalling.delete(key);
    busy = false;
    mr.progress = null;
    note.className = 'hint bad'; note.textContent = `Install failed: ${err.message || err}`;
    closeButton.textContent = 'Close'; closeButton.onclick = close;
    installButton.textContent = 'Install failed';
  });
}

window.frost.modrinth.onProgress((p) => { if (mr.progress) mr.progress(p); });

/* ---------- views ---------- */
function mrCard(hit, type) {
  const icon_ = hit.icon ? h('img', { class: 'mr-icon', src: hit.icon, alt: '', loading: 'lazy', width: '48', height: '48' }) : h('span', { class: 'mr-icon blank' }, hit.title.slice(0, 1).toUpperCase());
  return h('article', { class: 'mr-card' },
    h('div', { class: 'mr-card-head' }, icon_, h('div', { class: 'mr-card-title' }, h('b', {}, hit.title), h('small', { class: 'muted' }, `by ${hit.author || 'unknown'}`))),
    h('p', { class: 'mr-desc' }, hit.description),
    h('div', { class: 'tags' }, ...hit.categories.map((c) => h('span', { class: 'tag' }, nice(c))), ...hit.loaders.slice(0, 3).map((l) => h('span', { class: 'tag ok' }, loaderName(l)))),
    h('small', { class: 'muted' }, `${fmtN(hit.downloads)} downloads${hit.versions.length ? ` · latest supported: ${hit.versions[hit.versions.length - 1]}` : ''}`),
    h('div', { class: 'actions' },
      type === 'modpack'
        ? h('button', { class: 'btn primary', onclick: () => mrOpenDetail(type, hit.id) }, 'Install')   // opens the releases list: pick a release there
        : h('button', { class: 'btn primary', onclick: () => mrPlan(type, hit.id, null) }, 'Install'),
      h('button', { class: 'btn', onclick: () => mrOpenDetail(type, hit.id) }, 'Details')));
}

function mrBrowse(type) {
  const f = mr.f[type]; const d = mr.data[type];
  if (!d.loading && d.key !== mrKey(type)) setTimeout(() => mrSearch(type), 0);
  mrLoadCategories(type);
  if (type === 'modpack') mrLoadGameVersions();
  const sorts = f.query.trim() ? [MR_RELEVANCE, ...MR_SORTS] : MR_SORTS;
  const active = sorts.find((s) => s.id === f.sort) || MR_SORTS[0];
  const setF = (patch) => { Object.assign(mr.f[type], patch); mr.data[type].key = null; mrRender(); };
  const search = h('input', { class: 'input mr-search', type: 'search', placeholder: `Search ${MR_NAMES[type]}`, 'aria-label': `Search ${MR_NAMES[type]}`, value: f.query,
    oninput: (e) => { f.query = e.target.value; mr.lastTyped = Date.now(); clearTimeout(mr.timer); mr.timer = setTimeout(() => { if (!f.query.trim() && f.sort === 'relevance') f.sort = 'downloads'; mr.data[type].key = null; mrRender(); }, 400); } });
  const select = h('select', { class: 'input', 'aria-label': 'Category', onchange: (e) => setF({ category: e.target.value }) },
    h('option', { value: '' }, 'All categories'), ...(mr.cats[type] || []).map((c) => { const o = h('option', { value: c.name }, nice(c.name)); if (c.name === f.category) o.setAttribute('selected', ''); return o; }));
  const tg = type === 'modpack' ? null : mrTarget(type);
  const filters = type === 'modpack'
    ? [
      h('select', { class: 'input', 'aria-label': 'Minecraft version', onchange: (e) => setF({ mc: e.target.value }) },
        h('option', { value: '', selected: !f.mc }, 'All Minecraft versions'),
        ...(mr.gameVersions || []).map((v) => h('option', { value: v, selected: f.mc === v }, v))),
      h('select', { class: 'input', 'aria-label': 'Mod loader', onchange: (e) => setF({ loader: e.target.value }) },
        h('option', { value: '', selected: !f.loader }, 'All loaders'),
        ...MR_LOADERS.map((loader) => h('option', { value: loader, selected: f.loader === loader }, loaderName(loader)))),
    ]
    : [h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: f.compat, onchange: (e) => setF({ compat: e.target.checked }) }), ` Only for Minecraft ${store.selectedVersion || '?'}${type === 'mod' ? ' + Fabric' : ''}`)];
  const updated = d.fetchedAt ? `${d.fromCache ? 'Saved copy from' : 'Live from Modrinth,'} ${new Date(d.fetchedAt).toLocaleTimeString()}` : '';
  return h('div', {},
    h('div', { class: 'toolbar' }, search, select, ...filters, h('button', { class: 'btn', onclick: () => mrSearch(type, { force: true }) }, 'Refresh')),
    type === 'modpack' && mr.versionsError ? h('div', { class: 'note error' }, `Could not load Minecraft versions: ${mr.versionsError}`, h('button', { class: 'btn', onclick: () => { mr.gameVersions = null; mrLoadGameVersions(); } }, 'Try again')) : null,
    h('div', { class: 'tabs small', role: 'tablist' }, ...sorts.map((s) => h('button', { class: 'tab', role: 'tab', 'aria-selected': String(s.id === active.id), onclick: () => setF({ sort: s.id }) }, s.label))),
    h('p', { class: 'muted mr-note' }, `${active.note} ${updated}`),
    d.error ? h('div', { class: 'note error' }, `Could not load from Modrinth: ${d.error}`, h('div', {}, h('button', { class: 'btn', onclick: () => mrSearch(type, { force: true }) }, 'Try again'))) : null,
    d.loading && !d.hits.length ? h('div', { class: 'mr-grid' }, ...Array.from({ length: 6 }, () => h('div', { class: 'mr-card skeleton-card' }))) : null,
    !d.loading && !d.error && !d.hits.length && d.key ? h('div', { class: 'note' }, `No ${MR_NAMES[type]} found. ${f.compat ? 'Try unticking the compatibility filter, or change the search.' : 'Try a different search.'}`) : null,
    d.hits.length ? h('div', { class: 'mr-grid' }, ...d.hits.map((x) => mrCard(x, type))) : null,
    d.hits.length && d.hits.length < d.total ? h('div', { class: 'actions center' }, h('button', { class: 'btn', disabled: d.loading, onclick: () => mrSearch(type, { append: true }) }, d.loading ? 'Loading...' : `Load more (${d.hits.length} of ${d.total})`)) : null,
    null);
}

function mrDetail(type) {
  const dt = mr.detail;
  const back = h('button', { class: 'btn', onclick: () => { mr.detail = null; mrRender(); } }, 'Back');
  if (dt.loading) return h('div', {}, back, h('div', { class: 'skeleton' }), h('div', { class: 'skeleton' }));
  if (dt.error) return h('div', {}, back, h('div', { class: 'note error' }, `Could not load this project: ${dt.error}`));
  const p = dt.project;
  const tg = type === 'modpack' ? { mc: mr.f.modpack.mc || null, loader: mr.f.modpack.loader || null } : mrTarget(type);
  const channel = (v) => h('span', { class: `tag ${v.channel === 'release' ? 'ok' : 'warn'}` }, v.channel || 'unknown');
  return h('div', { class: 'mr-detail' }, back,
    h('div', { class: 'mr-card-head big' }, p.icon ? h('img', { class: 'mr-icon big', src: p.icon, alt: '', width: '72', height: '72' }) : h('span', { class: 'mr-icon big blank' }, p.title.slice(0, 1)),
      h('div', {}, h('h1', {}, p.title), h('small', { class: 'muted' }, `by ${p.author || 'unknown'}`))),
    h('p', {}, p.description),
    h('dl', { class: 'kv' },
      h('dt', {}, 'Downloads'), h('dd', {}, fmtN(p.downloads)), h('dt', {}, 'Followers'), h('dd', {}, fmtN(p.followers)),
      h('dt', {}, 'Categories'), h('dd', {}, p.categories.map(nice).join(', ') || 'none listed'),
      h('dt', {}, 'Loaders'), h('dd', {}, p.loaders.map(loaderName).join(', ') || 'none listed'),
      h('dt', {}, 'Minecraft versions'), h('dd', {}, p.gameVersions.length ? `${p.gameVersions.join(', ')} (latest listed)` : 'none listed'),
      h('dt', {}, 'Client / server'), h('dd', {}, `${p.clientSide || 'unknown'} / ${p.serverSide || 'unknown'}`),
      h('dt', {}, 'Last updated'), h('dd', {}, fmtDay(p.updated) || 'unknown')),
    h('h2', {}, type === 'modpack' && tg.mc ? `Releases for Minecraft ${tg.mc}${tg.loader ? ` · ${loaderName(tg.loader)}` : ''}` : tg.mc ? `Releases for Minecraft ${tg.mc}${type === 'mod' ? ' with Fabric' : ''}` : 'Releases'),
    type === 'modpack' && !tg.mc ? h('p', { class: 'muted' }, 'Pick a release below. Its Minecraft version and loader are used automatically.') : null,
    dt.versions.length ? h('div', { class: 'mr-versions' }, ...dt.versions.map((v) => h('div', { class: 'mr-version' },
      h('div', {}, h('b', {}, v.name || v.versionNumber), ' ', channel(v), h('div', { class: 'muted' }, `${v.versionNumber}${type === 'modpack' ? ` · Minecraft ${(v.gameVersions || []).slice(-3).join(', ') || '?'}` : ''} · ${fmtDay(v.date)} · ${fmtSize(v.size)} · ${v.loaders.map(loaderName).join(', ')}`)),
      type === 'modpack'
        ? (() => {
          const releaseLoader = tg.loader || v.loaders.find((item) => MR_LOADERS.includes(item))
            || (v.loaders.includes('minecraft') || !v.loaders.length ? 'vanilla' : null);
          const supported = ['vanilla', 'fabric'].includes(releaseLoader);
          return h('button', {
            class: 'btn primary', disabled: !supported || mr.packInstalling.has(`${p.id}:${v.id}`),
            title: supported ? '' : 'Forge, NeoForge, and Quilt runtimes are not yet supported.',
            onclick: () => mrInstallPack(p, v),
          }, supported ? 'Install this release' : 'Runtime unavailable');
        })()
        : h('button', { class: 'btn primary', onclick: () => mrPlan(type, p.id, v.id) }, 'Install this release'))))
      : h('div', { class: 'note' }, `No release of this project is listed for Minecraft ${tg.mc || '?'}${type === 'mod' ? ' with Fabric' : ''}, so nothing can be installed here.`));
}

function mrInstalledModpacks() {
  if (mr.installedError) return h('div', { class: 'note error' }, `Could not load installed modpacks: ${mr.installedError}`, h('button', { class: 'btn', onclick: () => { mr.installedError = null; mr.installedList.modpack = null; mrLoadInstalled('modpack'); } }, 'Try again'));
  const list = mr.installedList.modpack;
  if (!list) { mrLoadInstalled('modpack'); return h('div', { class: 'skeleton' }); }
  if (!list.length) return h('div', { class: 'note' }, 'No installed modpacks yet. Browse Modrinth to find one.');
  return h('div', { class: 'mr-grid' }, ...list.map((pack) => h('article', { class: 'mr-card' },
    h('div', { class: 'mr-card-head' }, h('span', { class: 'mr-icon blank' }, pack.name.slice(0, 1).toUpperCase()),
      h('div', { class: 'mr-card-title' }, h('b', {}, pack.name), h('small', { class: 'muted' }, `${pack.versionNumber || pack.versionId} · ${fmtDay(pack.installedAt)}`))),
    h('p', { class: 'mr-desc' }, `Minecraft ${pack.mc} · ${loaderName(pack.loader)}${pack.loaderVersion ? ` ${pack.loaderVersion}` : ''}. Installed in an isolated folder.`),
    h('div', { class: 'tags' }, h('span', { class: 'tag ok' }, loaderName(pack.loader)), h('span', { class: 'tag' }, `Minecraft ${pack.mc}`)),
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary', disabled: !['vanilla', 'fabric'].includes(pack.loader), title: !['vanilla', 'fabric'].includes(pack.loader) ? 'This loader is not supported by the current launcher.' : '',
        onclick: async () => {
        const profile = currentProfile();
        if (!profile) { toast('Create a local profile before launching a modpack.'); return; }
        state.game = { state: 'launching', id: pack.mc };
        render();
        if (window.FrostLaunchAnim) window.FrostLaunchAnim.show(pack.mc);
        const r = await window.frost.game.launch(pack.mc, profile.id, pack.loader, pack.key);
        if (!r.ok && window.FrostLaunchAnim) window.FrostLaunchAnim.hide();
        if (!r.ok) { state.game = { state: 'failed', id: pack.mc, message: r.error }; render(); }
      } }, ['vanilla', 'fabric'].includes(pack.loader) ? 'Launch' : 'Unsupported loader'),
      h('button', { class: 'btn danger', onclick: async () => {
        const r = await window.frost.modrinth.removeModpack(pack.key);
        if (!r.ok) toast(`Could not remove modpack: ${r.error}`);
        else if (!r.cancelled) { mr.installedList.modpack = null; mrLoadInstalled('modpack'); toast('Modpack removed.'); }
      } }, 'Remove')))));
}

function mrInstalled(type) {
  if (type === 'modpack') return mrInstalledModpacks();
  const tg = mrTarget(type);
  if (!tg.ok) return h('div', { class: 'note' }, tg.text);
  const list = mr.installedList[type];
  if (!list) { mrLoadInstalled(type); return h('div', { class: 'skeleton' }); }
  if (!list.length) return h('div', { class: 'note' }, `No ${MR_NAMES[type]} in this instance yet.`);
  const after = (r, msg) => { if (!r.ok) { toast(r.error); return; } if (r.items) mr.installedList[type] = r.items; if (msg && !r.cancelled) toast(msg); mrRender(); };
  return h('div', { class: 'mr-list' }, ...list.map((it) => h('div', { class: `mr-row${it.enabled ? '' : ' off'}` },
    h('div', {}, h('b', {}, it.filename), h('div', { class: 'muted' }, `${it.managed ? `Installed by Renzo Client${it.versionNumber ? ` · ${it.versionNumber}` : ''}` : 'Not installed by Renzo Client'} · ${fmtSize(it.size)}`)),
    h('div', { class: 'actions' },
      type === 'mod' ? h('span', { class: `tag ${it.enabled ? 'ok' : 'warn'}` }, it.enabled ? 'Enabled' : 'Disabled') : null,
      type === 'mod' ? h('button', { class: 'btn', onclick: async () => after(await window.frost.modrinth.toggle({ mc: tg.mc, loader: tg.loader, filename: it.filename }), it.enabled ? 'Mod disabled.' : 'Mod enabled.') }, it.enabled ? 'Disable' : 'Enable') : null,
      h('button', { class: 'btn danger', onclick: async () => after(await window.frost.modrinth.remove({ type, mc: tg.mc, loader: tg.loader, filename: it.filename }), 'File removed.') }, 'Remove')))));
}

function mrContent(type) {
  const tg = type === 'modpack' ? null : mrTarget(type);
  const banner = type === 'modpack'
    ? h('div', { class: 'mr-target' }, 'Each pack installs into its own instance. Vanilla and Fabric runtimes are supported for installation and launch; Forge, NeoForge, and Quilt are listed for discovery but are not yet runnable in this launcher.')
    : tg.ok ? h('div', { class: 'mr-target' }, `Installing into: ${tg.label}`)
      : h('div', { class: 'note' }, tg.text, h('div', {}, h('a', { class: 'btn', href: '#versions' }, 'Open Versions')));
  if (mr.detail && mr.detail.type === type) return h('div', {}, banner, mrDetail(type));
  const sub = h('div', { class: 'chips mr-sub', role: 'tablist' }, ...[['browse', 'Browse'], ['installed', 'Installed']].map(([id, label]) => h('button', { class: 'chip', role: 'tab', 'aria-pressed': String(mr.tab[type] === id),
    onclick: () => { mr.tab[type] = id; if (id === 'installed') mr.installedList[type] = null; mrRender(); } }, label)));
  const shaderNote = type === 'shader' ? h('p', { class: 'muted' }, 'Shaders need a shader mod such as Iris and a graphics card that can run them. Renzo Client does not turn shaders on for you.') : null;
  return h('div', {}, banner, sub, shaderNote, mr.tab[type] === 'installed' ? mrInstalled(type) : mrBrowse(type));
}
