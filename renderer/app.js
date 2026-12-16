// Renzo Client renderer - UI only. All data comes from the main process through window.frost.
'use strict';

const NAV = [
  { id: 'home', label: 'Home', short: 'Home', icon: 'home', ready: true },
  { id: 'versions', label: 'Versions', short: 'Versions', icon: 'versions', ready: true },
  { id: 'instances', label: 'Instances', short: 'Instances', icon: 'instances', ready: true },
  { id: 'mods', label: 'Mods', short: 'Mods', icon: 'mods' },
  { id: 'performance', label: 'Performance', short: 'Speed', icon: 'speed', ready: true, hidden: true },
  { id: 'skins', label: 'Skins', short: 'Skins', icon: 'skins' },
  { id: 'accounts', label: 'Accounts', short: 'Accounts', icon: 'accounts', ready: true, hidden: true },
  { id: 'servers', label: 'Server Manager', short: 'Servers', icon: 'servers', ready: true, hidden: true },
  { id: 'crash', label: 'Crash Analyzer', short: 'Crashes', icon: 'crash', ready: true, hidden: true },
  { id: 'settings', label: 'Settings', short: 'Settings', icon: 'settings', hidden: true },
  { id: 'about', label: 'About Renzo Client', short: 'About', icon: 'about', ready: true, hidden: true },
];

const PHASE_OF = {};

// Pages that group several content types as tabs.
const TABBED = {
  mods: {
    phase: 'Phase 4',
    tabs: [
      { id: 'mods', label: 'Mods', live: 'mr', mrType: 'mod', text: 'Search and install real mods from Modrinth.' },
      { id: 'modpacks', label: 'Modpacks', live: 'mr', mrType: 'modpack', text: 'Browse Modrinth modpacks and install them as isolated instances.' },
      { id: 'resourcepacks', label: 'Resource Packs', live: 'mr', mrType: 'resourcepack', text: 'Find and install resource packs from Modrinth.' },
      { id: 'shaders', label: 'Shader Packs', live: 'mr', mrType: 'shader', text: 'Find and install shader packs from Modrinth. Shaders need a compatible mod and GPU.' },
    ],
  },
  skins: {
    phase: 'Phase 5',
    tabs: [
      { id: 'skins', label: 'Skins', live: true, text: 'Import skin PNG files, preview them, and choose one per profile.' },
      { id: 'capes', label: 'Capes', live: 'capes', text: 'Import cape textures, preview them, and choose one per profile.' },
    ],
  },
};


const circ = (cx, cy, r) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const ICONS = {
  play: 'M7 4l13 8-13 8z',
  versions: 'M4 6h16M4 12h16M4 18h10',
  instances: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  mods: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5',
  modpacks: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
  resourcepacks: 'M4 5h16v14H4zM4 17l5-4 4 3 3-2 4 3' + circ(9, 10, 1.5),
  shaders: circ(12, 12, 4) + 'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4',
  skins: circ(12, 8, 4) + 'M4 20c0-4 4-6 8-6s8 2 8 6',
  capes: 'M5 3v18M5 4h13l-3 4 3 4H5',
  accounts: 'M3 6h18v12H3z' + circ(9, 12, 2) + 'M14 10h4M14 14h4',
  servers: 'M3 4h18v7H3zM3 13h18v7H3zM7 7.5h.01M7 16.5h.01',
  crash: 'M12 3l10 18H2zM12 10v5M12 18h.01',
  settings: 'M4 6h10M18 6h2M4 12h2M10 12h10M4 18h12' + circ(16, 6, 2) + circ(8, 12, 2) + circ(18, 18, 2),
  about: circ(12, 12, 9) + 'M12 11v6M12 7.5h.01',
  min: 'M5 12h14', max: 'M5 5h14v14H5z', close: 'M6 6l12 12M18 6L6 18',
  chevron: 'M6 9l6 6 6-6', plus: 'M12 5v14M5 12h14', check: 'M5 12l5 5 9-10',
  user: circ(12, 8, 4) + 'M4 20c0-4 4-6 8-6s8 2 8 6',
  memory: 'M4 7h16v10H4zM8 7v10M12 7v10M16 7v10',
  speed: 'M13 3L5 14h6l-1 7 8-11h-6z',
};

const SVG_NS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
  return el;
}
function icon(name) {
  const svg = svgEl('svg', { class: 'ic', viewBox: '0 0 24 24', 'aria-hidden': 'true' });
  const lu = window.LUCIDE && window.LUCIDE[name];
  if (lu) lu.forEach(([tag, attrs]) => svg.append(svgEl(tag, attrs)));
  else svg.append(svgEl('path', { d: ICONS[name] }));
  return svg;
}

const store = {
  get selectedVersion() { try { return localStorage.getItem('frost.selectedVersion'); } catch { return null; } },
  get recents() { try { return JSON.parse(localStorage.getItem('frost.recents') || '[]').filter((x) => typeof x === 'string'); } catch { return []; } },
  get loaders() { try { return JSON.parse(localStorage.getItem('frost.loaders') || '{}'); } catch { return {}; } },
  saveLoaders(map) { try { localStorage.setItem('frost.loaders', JSON.stringify(map)); } catch { /* storage unavailable */ } },
  select(id) {
    try {
      localStorage.setItem('frost.selectedVersion', id);
      const list = [id, ...this.recents.filter((x) => x !== id)].slice(0, 5);
      localStorage.setItem('frost.recents', JSON.stringify(list));
    } catch { /* storage unavailable */ }
    if (typeof refreshJavaNeed === 'function') setTimeout(() => { refreshJavaNeed(); refreshInstalled(id); fetchFabricInfo(id); }, 0);
  },
};

const state = {
  info: null,
  manifest: null,
  manifestError: null,
  loadingManifest: false,
  filter: 'release',
  query: '',
  detailId: null,
  homeError: null,
  tabs: {},
  profiles: [],
  selectedProfileId: null,
  skinCache: {},
  capeCache: {},
  angle: -28,
  java: { runtimes: null, loading: false, error: null, problems: [] },
  need: null,
  settings: null,
  install: null,
  installed: {},
  game: null,
  loaders: {},
  fabricInfo: {},
  homeTop: { hits: null, loading: false, error: null, fetchedAt: null, fromCache: false, key: null },
};

// DOM helper: builds elements without innerHTML, so metadata can never inject markup.
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

function fmtDate(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'Unknown' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

// Anything unexpected is written to the log (so it can be diagnosed) and the user is told calmly, at most every few seconds.
let lastProblem = 0;
function reportProblem(what) {
  try { window.frost.log(String(what)); } catch { /* the bridge itself is gone */ }
  if (Date.now() - lastProblem < 5000) return;
  lastProblem = Date.now();
  toast('Something went wrong. It was saved in the log (Crash Analyzer, Open log folder).');
}
window.addEventListener('error', (e) => reportProblem(`${e.message} at ${e.filename || ''}:${e.lineno || ''}`));
window.addEventListener('unhandledrejection', (e) => reportProblem((e.reason && e.reason.stack) || e.reason));

let toastTimer = null;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}


/* ---------- Profiles (data lives in the main process) ---------- */
function applyDb(db) {
  state.profiles = Array.isArray(db && db.profiles) ? db.profiles : [];
  state.selectedProfileId = (db && db.selectedId) || null;
}
async function loadSkins() {
  for (const p of state.profiles) {
    if (p.skin && !state.skinCache[p.skin.file]) {
      const r = await window.frost.skins.data(p.id);
      if (r.ok) state.skinCache[r.file] = { url: r.url, w: r.w, h: r.h };
    }
    if (p.cape && !state.capeCache[p.cape.file]) {
      const r = await window.frost.capes.data(p.id);
      if (r.ok) state.capeCache[r.file] = { url: r.url, w: r.w, h: r.h, frames: r.frames, ms: r.ms };
    }
  }
}
const currentProfile = () => state.profiles.find((p) => p.id === state.selectedProfileId) || null;
const skinFor = (p) => (p && p.skin && state.skinCache[p.skin.file]) || null;
// The cape's frame time comes from the profile (it can change without the image changing); the image data is cached by file.
const capeFor = (p) => { const c = p && p.cape && state.capeCache[p.cape.file]; return c ? { ...c, ms: p.cape.ms } : null; };

async function act(promise, okMsg) {
  const r = await promise;
  if (!r.ok) { toast(r.error); return r; }
  if (r.db) applyDb(r.db);
  await loadSkins();
  render();
  if (okMsg && !r.cancelled) toast(okMsg);
  return r;
}

function askName({ title, initial = '', confirm }) {
  return new Promise((resolve) => {
    const prevFocus = document.activeElement;
    const input = h('input', { class: 'input wide', type: 'text', maxlength: '16', value: initial, 'aria-label': 'Profile name', autocomplete: 'off', spellcheck: 'false' });
    const hint = h('div', { class: 'hint' }, '3 to 16 letters, numbers or underscores.');
    const close = (val) => {
      back.remove();
      document.removeEventListener('keydown', onKey, true);
      if (prevFocus && prevFocus.focus) prevFocus.focus();
      resolve(val);
    };
    const submit = () => {
      const v = input.value.trim();
      if (!/^[A-Za-z0-9_]{3,16}$/.test(v)) { hint.textContent = 'Use 3 to 16 letters, numbers or underscores (no spaces).'; hint.className = 'hint bad'; return; }
      close(v);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(null); }
      else if (e.key === 'Enter' && document.activeElement === input) { e.preventDefault(); submit(); }
    };
    const back = h('div', { class: 'modal-back', onclick: (e) => { if (e.target === back) close(null); } },
      h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        h('h2', {}, title), input, hint,
        h('div', { class: 'actions end' },
          h('button', { class: 'btn', onclick: () => close(null) }, 'Cancel'),
          h('button', { class: 'btn primary', onclick: submit }, confirm))));
    document.addEventListener('keydown', onKey, true);
    document.body.append(back);
    input.focus();
    input.select();
  });
}

async function addProfile() {
  const name = await askName({ title: 'New profile', confirm: 'Create' });
  if (name) await act(window.frost.profiles.create(name), `Profile ${name} created.`);
}
async function renameProfile(p) {
  const name = await askName({ title: 'Rename profile', initial: p.name, confirm: 'Save' });
  if (name && name !== p.name) await act(window.frost.profiles.rename(p.id, name), 'Profile renamed.');
}
const deleteProfile = (p) => act(window.frost.profiles.remove(p.id), `Profile ${p.name} deleted.`);
const selectProfile = (id) => act(window.frost.profiles.select(id));
const importSkin = (p) => act(window.frost.skins.import(p.id), 'Skin saved.');
const importCape = (p) => act(window.frost.capes.import(p.id), 'Cape saved.');

/* ---------- Java and memory ---------- */
async function loadSettings() { const s = await window.frost.settings.get(); state.settings = s && s.limits ? s : null; }

async function detectJava(force) {
  state.java.loading = true;
  render();
  const r = await window.frost.java.detect(force);
  state.java.loading = false;
  if (r.ok) { state.java.runtimes = r.runtimes; state.java.problems = r.problems || []; state.java.error = null; } else state.java.error = r.error;
  render();
}

async function refreshJavaNeed() {
  const id = store.selectedVersion;
  if (!id) { state.need = null; render(); return; }
  state.need = { id, loading: true };
  render();
  const r = await window.frost.java.required(id);
  if (store.selectedVersion !== id) return;
  state.need = r.ok ? { id, major: r.major, source: r.source } : { id, error: r.error };
  render();
}

async function saveSettings(patch, okMsg) {
  const r = await window.frost.settings.set(patch);
  if (!r.ok) { toast(r.error); await loadSettings(); render(); return; }
  state.settings = r.settings;
  render();
  if (okMsg) toast(okMsg);
}

// Which Java would be used: the one the user picked, otherwise the closest one that is new enough.
function javaChoice() {
  const rts = state.java.runtimes;
  if (!rts) return null;
  const picked = state.settings && state.settings.javaPath && rts.find((x) => x.path === state.settings.javaPath);
  if (picked) return picked;
  const need = state.need && state.need.major;
  if (!need) return rts[0] || null;
  const fits = rts.filter((x) => x.major >= need).sort((a, b) => Number(b.is64) - Number(a.is64) || a.major - b.major);
  return fits[0] || null;
}

function javaStatus() {
  const rts = state.java.runtimes;
  if (state.java.loading && !rts) return { kind: 'loading', text: 'Java: checking...' };
  if (state.java.error) return { kind: 'warn', text: 'Java: scan failed' };
  if (!rts) return { kind: 'loading', text: 'Java: checking...' };
  if (!rts.length) return { kind: 'bad', text: 'No Java found' };
  const n = state.need;
  if (!n) return { kind: 'info', text: `Java ${rts[0].major} found` };
  if (n.loading) return { kind: 'loading', text: 'Java: checking version...' };
  if (n.error) return { kind: 'warn', text: 'Java need unknown (offline?)' };
  const ch = javaChoice();
  if (!ch) return { kind: 'bad', text: `Needs Java ${n.major}` };
  if (ch.major < n.major) return { kind: 'bad', text: `Needs Java ${n.major} (picked is ${ch.major})` };
  if (!ch.is64) return { kind: 'warn', text: `Java ${ch.major} is 32-bit` };
  if (n.major <= 8 && ch.major > 11) return { kind: 'warn', text: `Java ${ch.major} (older versions prefer 8)` };
  return { kind: 'ok', text: `Java ${ch.major} ready` };
}

/* ---------- Loaders (Vanilla / Fabric) ---------- */
const loaderFor = (id) => (state.loaders[id] === 'fabric' ? 'fabric' : 'vanilla');
const ik = (id) => `${id}|${loaderFor(id)}`;   // key for "is this version + loader installed"
const loaderLabel = (id) => (loaderFor(id) === 'fabric' ? 'Fabric' : 'Vanilla');

async function fetchFabricInfo(id) {
  if (!id || state.fabricInfo[id]) return;
  state.fabricInfo[id] = { loading: true };
  render();
  const r = await window.frost.loader.info(id);
  state.fabricInfo[id] = r.ok ? r : { error: r.error };
  if (r.ok && !r.available && loaderFor(id) === 'fabric') { state.loaders[id] = 'vanilla'; store.saveLoaders(state.loaders); }
  render();
  refreshInstalled(id);
}

function setLoader(id, loader) {
  state.loaders[id] = loader;
  store.saveLoaders(state.loaders);
  refreshInstalled(id);
  render();
}

/* ---------- Playing ---------- */
const gameBusy = () => Boolean(state.game && ['launching', 'preparing', 'starting', 'running'].includes(state.game.state));

async function launchGame() {
  const id = store.selectedVersion;
  const prof = currentProfile();
  if (!id || !prof) return;
  state.game = { state: 'launching', id };
  if (window.FrostLaunchAnim) window.FrostLaunchAnim.show(id);
  render();
  const r = await window.frost.game.launch(id, prof.id, loaderFor(id));
  if (!r.ok) { if (window.FrostLaunchAnim) window.FrostLaunchAnim.hide(); state.game = { state: 'failed', id, message: r.error }; render(); }
}

function gamePanel() {
  const g = state.game;
  if (!g) return null;
  const dismiss = h('button', { class: 'btn', onclick: () => { state.game = null; render(); } }, 'Dismiss');
  if (g.state === 'launching' || g.state === 'starting') return h('div', { class: 'panel game-panel' }, h('b', {}, `Starting Minecraft ${g.id}...`), h('small', { class: 'muted' }, 'The game window can take a minute to appear on an older PC.'));
  if (g.state === 'running') {
    return h('div', { class: 'panel game-panel' },
      h('div', { class: 'install-head' }, h('b', {}, `Minecraft ${g.id} is running`), h('button', { class: 'btn danger', onclick: () => window.frost.game.stop() }, 'Stop game')),
      h('small', { class: 'muted' }, 'The game process started and is still alive. Keep Renzo Client open while you play. This is an offline profile: singleplayer works, servers that check accounts will not let you in.'));
  }
  if (g.state === 'exited') return h('div', { class: 'panel game-panel' }, h('b', {}, g.message || 'Minecraft closed.'), h('div', { class: 'actions' }, dismiss));
  return h('div', { class: 'note error game-panel' },
    h('b', {}, g.state === 'crashed' ? g.message : `Could not start Minecraft ${g.id}: ${g.message}`),
    g.tail && g.tail.length ? h('pre', { class: 'game-log' }, g.tail.join('\n')) : null,
    g.logFile ? h('small', { class: 'muted' }, `Full log: ${g.logFile}`) : null,
    h('div', { class: 'actions' }, dismiss));
}

/* ---------- Installing Minecraft ---------- */
const fmtMB = (b) => `${(b / 1048576).toFixed(b >= 104857600 ? 0 : 1)} MB`;

async function refreshInstalled(id) {
  if (!id) return;
  const key = ik(id);
  const r = await window.frost.install.status(id, loaderFor(id));
  if (r.ok && state.installed[key] !== r.installed) { state.installed[key] = r.installed; render(); }
}

async function startInstall(id) {
  if (state.install && state.install.running) { toast('An installation is already running.'); return; }
  const loader = loaderFor(id);
  state.install = { id, loader, running: true, phase: 'Starting...', filesDone: 0, filesTotal: 0, bytesDone: 0, bytesTotal: 0 };
  render();
  const r = await window.frost.install.start(id, loader);
  if (r.ok) { state.installed[`${id}|${loader}`] = true; state.install = null; toast(`Minecraft ${id}${loader === 'fabric' ? ' with Fabric' : ''} is installed.`); }
  else if (r.cancelled) { state.install = null; toast('Installation cancelled.'); }
  else state.install = { id, error: r.error };
  render();
}

function updateProgressUi() {
  const i = state.install;
  if (!i || !i.running) return;
  const pct = i.bytesTotal ? Math.min(100, (i.bytesDone / i.bytesTotal) * 100) : 0;
  document.querySelectorAll('.install-fill').forEach((el) => { el.style.width = `${pct}%`; });
  document.querySelectorAll('.install-label').forEach((el) => { el.textContent = `${i.filesDone} / ${i.filesTotal} files · ${fmtMB(i.bytesDone)} of ${fmtMB(i.bytesTotal)}`; });
}

function installPanel() {
  const i = state.install;
  if (!i) return null;
  if (i.error) {
    return h('div', { class: 'note error install-panel' }, `Could not install Minecraft ${i.id}: ${i.error}`, h('small', { class: 'muted' }, `Details are saved in ${state.info ? state.info.dataDir : 'the Renzo Client data folder'}/logs/frost.log`),
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => startInstall(i.id) }, 'Try again'), h('button', { class: 'btn', onclick: () => { state.install = null; render(); } }, 'Dismiss')));
  }
  const pct = i.bytesTotal ? Math.min(100, (i.bytesDone / i.bytesTotal) * 100) : 0;
  const fill = h('div', { class: 'install-fill' });
  fill.style.width = `${pct}%`;
  return h('div', { class: 'panel install-panel' },
    h('div', { class: 'install-head' }, h('b', {}, `Installing Minecraft ${i.id}${i.loader === 'fabric' ? ' with Fabric' : ''}`), h('button', { class: 'btn', onclick: () => window.frost.install.cancel() }, 'Cancel')),
    h('div', { class: 'muted' }, i.phase),
    h('div', { class: 'install-bar', role: 'progressbar', 'aria-label': 'Installation progress' }, fill),
    h('small', { class: 'muted install-label' }, `${i.filesDone} / ${i.filesTotal} files · ${fmtMB(i.bytesDone)} of ${fmtMB(i.bytesTotal)}`),
  );
}

async function loadManifest(force) {
  state.loadingManifest = true;
  state.manifestError = null;
  render();
  const res = await window.frost.getVersions(force);
  state.loadingManifest = false;
  if (res.ok) {
    state.manifest = res;
    if (!state.detailId) state.detailId = store.selectedVersion || res.latest.release;
  } else {
    state.manifest = null;
    state.manifestError = res.error;
  }
  render();
}

async function prefetchManifest(force) {
  state.homeError = null;
  const res = await window.frost.getVersions(force);
  if (res.ok) {
    state.manifest = res;
    if (!state.detailId) state.detailId = store.selectedVersion || res.latest.release;
  } else if (!state.manifest) {
    state.homeError = res.error;
  }
  render();
}

/* ---------- Title bar and rail ---------- */
function renderTopbar() {
  const ctl = (action, name, cls, label) => h('button', { class: `wc ${cls}`, 'aria-label': label, onclick: () => window.frost.windowControl(action) }, icon(name));
  const cur = currentProfile();
  document.getElementById('topbar').replaceChildren(
    h('div', { class: 'logo' }, h('img', { src: '../assets/renzo/logo-64.png', alt: '' }), 'RENZO CLIENT'),
    h('button', { class: 'tb-search', onclick: () => paletteOpen(), 'aria-label': 'Search or jump to' }, icon('search'), h('span', {}, 'Search or jump to...'), h('kbd', {}, 'Ctrl K')),
    h('button', { class: 'tb-ver', title: 'Selected Minecraft version (click to change)', onclick: () => { location.hash = '#versions'; } }, icon('versions'), h('span', {}, store.selectedVersion ? `${store.selectedVersion} · ${loaderLabel(store.selectedVersion)}` : 'Choose a version')),
    h('div', { class: 'top-right' },
      chromeAvatarTile(),
      ctl('minimize', 'min', '', 'Minimize'),
      ctl('maximize', 'max', '', 'Maximize or restore'),
      ctl('close', 'close', 'close', 'Close'),
    ),
  );
}

function renderNav(current) {
  document.getElementById('nav').replaceChildren(
    ...chromeRail(current, NAV.filter((n) => !n.hidden)),
    h('div', { class: 'ver' }, state.info ? `v${state.info.version}` : ''),
  );
  renderAcctPanel();
  const fv = document.getElementById('footver');
  if (fv) fv.textContent = state.info ? `v${state.info.version}` : '';
}

function profileCard() {
  const cur = currentProfile();
  return h('a', { class: 'me', href: '#accounts', title: 'Accounts and profiles' },
    h('span', { class: 'avatar' }, cur ? cur.name[0].toUpperCase() : '?'),
    h('span', {}, h('b', {}, cur ? cur.name : 'No profile'), h('small', {}, 'Offline profile')));
}

/* ---------- Home ---------- */
function rng(seed) { let x = seed; return () => (x = (x * 1664525 + 1013904223) % 4294967296) / 4294967296; }

function scene() {
  const s = svgEl('svg', { class: 'scene', viewBox: '0 0 1000 560', preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': 'true' });
  const grad = (tag, id, attrs, stops) => {
    const g = svgEl(tag, { id, ...attrs });
    stops.forEach(([o, c, op]) => g.append(svgEl('stop', { offset: o, 'stop-color': c, 'stop-opacity': op })));
    return g;
  };
  const defs = svgEl('defs');
  defs.append(
    grad('linearGradient', 'sky', { x1: 0, y1: 0, x2: 0, y2: 1 }, [[0, '#0a1024', 1], [0.55, '#14214f', 1], [1, '#21408a', 1]]),
    grad('linearGradient', 'au1', { x1: 0, y1: 0, x2: 0, y2: 1 }, [[0, '#4be3b0', 0], [0.4, '#4be3b0', 0.3], [1, '#4be3b0', 0]]),
    grad('linearGradient', 'au2', { x1: 0, y1: 0, x2: 0, y2: 1 }, [[0, '#8b7bff', 0], [0.4, '#8b7bff', 0.3], [1, '#8b7bff', 0]]),
    grad('radialGradient', 'glow', { cx: 0.5, cy: 0.5, r: 0.5 }, [[0, '#5fd4ff', 0.45], [0.6, '#38b8f7', 0.14], [1, '#38b8f7', 0]]),
  );
  s.append(defs, svgEl('rect', { width: 1000, height: 560, fill: 'url(#sky)' }));

  const rnd = rng(7);
  for (let i = 0; i < 46; i++) {
    s.append(svgEl('circle', { cx: Math.round(rnd() * 1000), cy: Math.round(rnd() * 300), r: (0.6 + rnd() * 0.9).toFixed(1), fill: '#ffffff', opacity: (0.2 + rnd() * 0.6).toFixed(2) }));
  }
  s.append(
    svgEl('path', { d: 'M-20 170C160 60 300 230 470 120S760 70 1020 150L1020 330C800 270 650 340 470 280S160 330 -20 300Z', fill: 'url(#au1)' }),
    svgEl('path', { d: 'M-20 230C200 140 380 280 560 190S860 180 1020 240L1020 380C820 330 640 400 460 350S180 390 -20 360Z', fill: 'url(#au2)' }),
    svgEl('polygon', { points: '0,420 90,330 170,390 260,290 350,380 450,310 540,390 640,300 740,385 840,320 920,380 1000,330 1000,560 0,560', fill: '#17275c' }),
    svgEl('polygon', { points: '260,290 235,325 262,318', fill: '#6a8fd6', opacity: 0.6 }),
    svgEl('polygon', { points: '640,300 618,335 642,328', fill: '#6a8fd6', opacity: 0.6 }),
    svgEl('polygon', { points: '450,310 432,340 452,334', fill: '#6a8fd6', opacity: 0.45 }),
    svgEl('polygon', { points: '0,470 110,400 210,450 320,385 430,455 540,405 650,460 770,395 880,455 1000,415 1000,560 0,560', fill: '#101d49' }),
    svgEl('polygon', { points: '0,520 140,470 260,510 400,480 520,520 660,480 800,515 1000,485 1000,560 0,560', fill: '#0b1536' }),
    svgEl('circle', { cx: 500, cy: 290, r: 270, fill: 'url(#glow)' }),
  );
  [['120,150 150,110 170,170 140,190', 0.22], ['860,210 890,170 905,230 880,250', 0.18], ['90,330 105,300 120,345', 0.15],
    ['905,360 925,330 940,370', 0.15], ['310,90 325,60 340,100', 0.2], ['700,100 716,70 732,115', 0.2]]
    .forEach(([pts, op]) => s.append(svgEl('polygon', { points: pts, fill: '#9be7ff', opacity: op })));
  s.append(svgEl('ellipse', { cx: 500, cy: 505, rx: 230, ry: 26, fill: '#9be7ff', opacity: 0.1 }));
  return s;
}

function pickVersion(id) {
  store.select(id);
  state.detailId = id;
  toast(`Selected Minecraft ${id}.`);
  render();
}

const ANGLE = { left: 26, center: -14, right: -26 };

function homeSlots() {
  const sel = currentProfile();
  if (!sel) return [null, null, null];
  const others = state.profiles.filter((p) => p !== sel).slice(0, 2);
  return [others[0] || null, sel, others[1] || null];
}

function charSlot(profile, pos) {
  const cls = `char ${pos === 'center' ? 'center' : 'side'}${profile && profile.id === state.selectedProfileId ? ' sel' : ''}`;
  if (!profile) {
    return h('button', { class: `${cls} empty`, 'aria-label': 'Add a profile', onclick: addProfile },
      h('div', { class: 'char-body' }, Player3D.build({ skin: null, model: 'classic', angle: ANGLE[pos] }).el),
      h('span', { class: 'char-name' }, icon('plus'), 'Add a profile'));
  }
  const skin = skinFor(profile);
  return h('button', { class: cls, 'aria-label': `Select profile ${profile.name}`, onclick: () => selectProfile(profile.id) },
    h('div', { class: 'char-body' }, Player3D.build({ skin, model: profile.model, angle: ANGLE[pos], cape: capeFor(profile) }).el, h('span', { class: 'plate' })),
    h('span', { class: 'char-name' }, profile.name),
    skin ? null : h('span', { class: 'char-sub' }, 'No skin yet'));
}

/* ---------- Home: Top mods (real data from Modrinth) ---------- */
const homeTopKey = () => `${store.selectedVersion || ''}`;

async function loadHomeTop(force) {
  const ht = state.homeTop;
  const key = homeTopKey();
  const mc = store.selectedVersion;
  ht.loading = true; ht.key = key; ht.error = null;
  render();
  const r = await window.frost.modrinth.search({ type: 'mod', sort: 'downloads', mc: mc || null, loader: 'fabric', offset: 0, force: Boolean(force) });
  if (ht.key !== key) return;                       // the selected version changed meanwhile
  ht.loading = false;
  if (r.ok) { ht.hits = (r.hits || []).slice(0, 5); ht.fetchedAt = r.fetchedAt; ht.fromCache = r.fromCache; } else ht.error = r.error;
  render();
}

function homeTopPanel() {
  const ht = state.homeTop;
  if (ht.key !== homeTopKey() && !ht.loading) setTimeout(() => loadHomeTop(false), 0);
  const mc = store.selectedVersion;
  const compact = (n) => (Number.isFinite(n) ? new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n) : 'n/a');
  let body;
  if (ht.error) body = h('div', { class: 'note error' }, `Could not load from Modrinth: ${ht.error}`, h('div', {}, h('button', { class: 'btn', onclick: () => loadHomeTop(true) }, 'Try again')));
  else if (!ht.hits) body = h('div', {}, ...Array.from({ length: 4 }, () => h('div', { class: 'skeleton' })));
  else if (!ht.hits.length) body = h('div', { class: 'note' }, `No Fabric mods found for Minecraft ${mc || ''}.`);
  else {
    body = h('div', { class: 'top-list' }, ...ht.hits.map((m) => h('button', { class: 'top-row', onclick: () => { location.hash = '#mods'; mrOpenDetail('mod', m.id); } },
      m.icon ? h('img', { class: 'mr-icon small', src: m.icon, alt: '', loading: 'lazy', width: '36', height: '36' }) : h('span', { class: 'mr-icon small blank' }, m.title.slice(0, 1).toUpperCase()),
      h('span', { class: 'top-main' }, h('b', {}, m.title), h('small', { class: 'muted' }, `by ${m.author || 'unknown'}`)),
      h('small', { class: 'muted top-dl' }, `${compact(m.downloads)} downloads`))));
  }
  const stamp = ht.fetchedAt ? `${ht.fromCache ? 'Saved copy from' : 'Live from Modrinth,'} ${new Date(ht.fetchedAt).toLocaleTimeString()}` : '';
  return h('div', { class: 'panel' },
    h('div', { class: 'install-head' }, h('h2', {}, 'Top mods'), h('button', { class: 'btn', disabled: ht.loading, onclick: () => loadHomeTop(true) }, ht.loading ? 'Loading...' : 'Refresh')),
    h('small', { class: 'muted' }, `Most downloaded on Modrinth${mc ? ` for Minecraft ${mc} with Fabric` : ''}. ${stamp}`),
    body,
    h('div', { class: 'actions' }, h('a', { class: 'btn', href: '#mods' }, 'See all mods')));
}

function homePage() {
  if (typeof homeLoadInstances === "function") homeLoadInstances();   // the Ctrl+K palette lists these
  return legacyHomePage();   // the plain Home page; the themed Renzo Home (renzoHome in home.js) is switched off
}

function legacyHomePage() {
  const sel = store.selectedVersion;
  const prof = currentProfile();
  const go = () => {
    if (!sel) { location.hash = '#versions'; return; }
    if (state.installed[ik(sel)] !== true) { startInstall(sel); return; }
    if (!prof) { toast('Create a local profile first.'); return; }
    if (gameBusy()) { toast('Minecraft is already running or starting.'); return; }
    launchGame();
  };
  const [l, c, r] = homeSlots();

  const stage = h('section', { class: 'stage', 'aria-label': 'Launch' },
    scene(),
    h('img', { class: 'mascot', src: '../assets/frost_logo.png', alt: '' }),
    h('div', { class: 'stage-info' },
      h('div', { class: 'hero-label' }, 'Selected version'),
      h('div', { class: 'hero-ver' }, sel || 'Choose a version'),
      h('div', { class: 'tags' }, h('span', { class: 'tag' }, sel ? loaderLabel(sel) : 'Vanilla')),
      h('div', { class: 'hero-row' },
        h('a', { class: 'hero-prof', href: '#skins', title: 'Profiles and skins' }, icon('user'), prof ? `Playing as ${prof.name}` : 'No profile yet · add one')),
    ),
    h('div', { class: 'chars' }, charSlot(l, 'left'), charSlot(c, 'center'), charSlot(r, 'right')),
    h('div', { class: 'launch' },
      h('button', { class: 'go', onclick: go }, h('b', {}, 'Launch game'), h('small', {}, !sel ? 'Choose a version first' : state.installed[ik(sel)] !== true ? `Minecraft ${sel} · ${loaderLabel(sel)} · click to install` : gameBusy() ? 'Minecraft is running' : prof ? `Minecraft ${sel} · ${loaderLabel(sel)} · ${prof.name}` : `Minecraft ${sel} · no profile yet`)),
      h('button', { class: 'more', 'aria-label': 'Change version', onclick: () => { location.hash = '#versions'; } }, icon('chevron')),
    ),
  );

  const tile = (label, value, sub, onclick) => h('button', { class: 'tile', onclick }, h('small', {}, label), h('b', {}, value), h('span', {}, sub));
  const m = state.manifest;
  const tiles = m
    ? [
      tile('Latest release', m.latest.release, 'Select this version', () => pickVersion(m.latest.release)),
      tile('Latest snapshot', m.latest.snapshot, 'Select this version', () => pickVersion(m.latest.snapshot)),
      tile('Versions available', String(m.versions.length), 'Browse all versions', () => { location.hash = '#versions'; }),
    ]
    : [h('div', { class: 'note tiles-note' },
      state.homeError ? `Couldn't reach Mojang: ${state.homeError}` : 'Loading version info from Mojang...',
      state.homeError ? h('div', {}, h('button', { class: 'btn', onclick: () => prefetchManifest(true) }, 'Try again')) : null)];

  const step = (done, text) => h('li', { class: done ? 'done' : '' }, h('span', { class: 'dot' }, done ? icon('check') : null), text);
  const left = h('div', { class: 'col' },
    stage,
    installPanel(),
    gamePanel(),
    h('div', { class: 'tiles' }, ...tiles),
    h('div', { class: 'shortcuts', role: 'group', 'aria-label': 'Shortcuts' },
      ...[['instances', 'Instances', '#instances'], ['mods', 'Mods', '#mods'], ['user', 'Skins', '#skins'], ['versions', 'Versions', '#versions'], ['speed', 'FPS Boost', '#performance'], ['gear', 'Settings', '#settings']].map(([ic, t, href]) => h('a', { class: 'short', href }, icon(ic), t))),
    h('div', { class: 'two' },
      h('div', { class: 'panel' }, h('h2', {}, 'Getting started'),
        h('ul', { class: 'steps' },
          step(Boolean(sel), 'Pick a Minecraft version'),
          step(state.profiles.length > 0, 'Create a local profile'),
          step(state.profiles.some((p) => p.skin), 'Add a skin (optional)'),
          step(Boolean(sel && state.installed[ik(sel)]), 'Install the version'),
          step(Boolean(state.game && ['running', 'exited'].includes(state.game.state)), 'Launch and play'),
        )),
      homeTopPanel(),
    ),
  );

  const recents = store.recents;
  const gb = state.info && state.info.totalMemMB ? `${(state.info.totalMemMB / 1024).toFixed(1)} GB RAM installed` : 'RAM size unknown';
  const right = h('div', { class: 'col' },
    h('a', { class: 'card', href: '#versions' }, h('span', { class: 'ico' }, icon('versions')), h('span', {}, h('b', {}, 'Minecraft version'), h('small', {}, sel || 'Choose one'))),
    h('a', { class: 'card', href: '#settings' }, h('span', { class: 'ico' }, icon('memory')), h('span', {}, h('b', {}, 'Game memory'), h('small', {}, state.settings ? `${(state.settings.memoryMB / 1024).toFixed(1)} GB of ${gb}` : gb))),
    h('a', { class: 'card', href: '#skins' }, h('span', { class: 'ico' }, icon('user')), h('span', {}, h('b', {}, 'Local profile'), h('small', {}, prof ? `${prof.name} · ${state.profiles.length} total` : 'None yet'))),
    h('div', { class: 'list-title' }, 'Recent versions'),
    recents.length
      ? recents.map((id) => h('button', { class: 'recent', onclick: () => pickVersion(id) }, id, h('small', {}, id === sel ? 'Selected' : 'Select')))
      : h('div', { class: 'note' }, 'Versions you select appear here.'),
  );

  return h('div', { class: 'home' }, left, right);
}

/* ---------- Skins ---------- */
function makeDraggable(wrap, p3d) {
  let drag = null;
  wrap.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, a: state.angle }; try { wrap.setPointerCapture(e.pointerId); } catch { /* the page re-rendered under the pointer */ } wrap.classList.add('dragging'); });
  wrap.addEventListener('pointermove', (e) => { if (drag) { state.angle = drag.a + (e.clientX - drag.x) * 0.7; p3d.setAngle(state.angle); } });
  const end = () => { drag = null; wrap.classList.remove('dragging'); };
  wrap.addEventListener('pointerup', end);
  wrap.addEventListener('pointercancel', end);
}

const CAPE_SPEEDS = [['Slow', 200], ['Normal', 100], ['Fast', 50]];
function capePanel(cur, cape) {
  const info = !cur.cape ? 'No cape yet. Use a PNG sheet: one 64x32 frame is a normal cape, several frames stacked top to bottom make an animated cape.'
    : cur.cape.frames > 1 ? `Animated cape · ${cur.cape.frames} frames · ${cur.cape.w}x${cur.cape.h} PNG` : `Static cape · ${cur.cape.w}x${cur.cape.h} PNG`;
  const speed = cur.cape && cur.cape.frames > 1
    ? h('div', { class: 'chips', role: 'group', 'aria-label': 'Animation speed' }, ...CAPE_SPEEDS.map(([label, ms]) => h('button', { class: 'chip', 'aria-pressed': String(cur.cape.ms === ms), onclick: () => act(window.frost.capes.setSpeed(cur.id, ms)) }, label)))
    : null;
  return h('div', { class: 'cape-panel', id: 'cape-panel' },
    h('h3', { class: 'h-flush center' }, 'Cape'),
    h('div', { class: 'toolbar center' },
      h('button', { class: 'btn', onclick: () => importCape(cur) }, cur.cape ? 'Replace cape' : 'Import cape (PNG)'),
      cur.cape ? h('button', { class: 'btn', onclick: () => act(window.frost.capes.remove(cur.id), 'Cape removed.') }, 'Remove cape') : null,
      speed),
    h('p', { class: 'footer-note center' }, info),
    cape && cape.frames > 1 ? h('p', { class: 'footer-note center' }, 'In the game the first frame is shown for now. Seeing the animation inside Minecraft needs the Renzo mod update.') : null);
}

function capesView() {
  const cur = currentProfile();
  if (!cur) {
    return h('div', { class: 'empty' }, h('span', { class: 'empty-ico' }, icon('capes')), h('b', {}, 'Create a profile first'),
      h('p', {}, 'A cape belongs to a local profile.'), h('button', { class: 'btn primary', onclick: addProfile }, 'New profile'));
  }
  const cape = capeFor(cur);
  const p3d = Player3D.build({ skin: skinFor(cur), model: cur.model, angle: state.capeAngle === undefined ? 180 : state.capeAngle, cape });
  const wrap = h('div', { class: 'p3d-wrap big', tabindex: '0', role: 'img', 'aria-label': `3D preview of ${cur.name} from behind. Drag to rotate.` }, p3d.el, h('span', { class: 'plate wide' }));
  const turn = (a) => { state.capeAngle = a; p3d.setAngle(a); };
  let drag = null;
  wrap.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, a: state.capeAngle === undefined ? 180 : state.capeAngle }; try { wrap.setPointerCapture(e.pointerId); } catch { /* re-rendered */ } });
  wrap.addEventListener('pointermove', (e) => { if (drag) turn(drag.a + (e.clientX - drag.x) * 0.7); });
  wrap.addEventListener('pointerup', () => { drag = null; });
  wrap.addEventListener('pointercancel', () => { drag = null; });
  return h('div', { class: 'panel preview' },
    h('div', { class: 'preview-head' }, h('div', {}, h('h2', { class: 'h-flush' }, `${cur.name}'s cape`), h('small', { class: 'muted' }, cur.cape ? 'Cape set' : 'No cape yet'))),
    wrap, capePanel(cur, cape));
}

function skinsView() {
  const cur = currentProfile();
  if (!cur) {
    return h('div', { class: 'empty' }, h('span', { class: 'empty-ico' }, icon('skins')), h('b', {}, 'Create your first profile'),
      h('p', {}, 'A local profile is a name for offline play. Add a skin to it to see your character here.'),
      h('button', { class: 'btn primary', onclick: addProfile }, 'New profile'));
  }
  const skin = skinFor(cur);
  const list = h('div', { class: 'panel prof-list' }, h('h2', {}, 'Profiles'),
    ...state.profiles.map((p) => h('button', { class: 'prof-row', 'aria-pressed': String(p.id === cur.id), onclick: () => selectProfile(p.id) }, h('b', {}, p.name), h('small', {}, p.skin ? 'Skin set' : 'No skin'))),
    h('button', { class: 'btn', onclick: addProfile }, icon('plus'), 'New profile'));

  const cape = capeFor(cur);
  const p3d = Player3D.build({ skin, model: cur.model, angle: state.angle, cape });
  const wrap = h('div', { class: 'p3d-wrap big', tabindex: '0', role: 'img', 'aria-label': `3D preview of ${cur.name}. Drag or use the arrow keys to rotate.` }, p3d.el, h('span', { class: 'plate wide' }));
  makeDraggable(wrap, p3d);
  wrap.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') { state.angle -= 15; p3d.setAngle(state.angle); } else if (e.key === 'ArrowRight') { state.angle += 15; p3d.setAngle(state.angle); }
  });
  const modelChip = (id, label) => h('button', { class: 'chip', 'aria-pressed': String(cur.model === id), onclick: () => act(window.frost.profiles.setModel(cur.id, id)) }, label);

  const preview = h('div', { class: 'panel preview' },
    h('div', { class: 'preview-head' },
      h('div', {}, h('h2', { class: 'h-flush' }, cur.name), h('small', { class: 'muted' }, skin ? `${skin.w}x${skin.h} PNG · ${cur.model} model` : 'No skin yet')),
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => renameProfile(cur) }, 'Rename'), h('button', { class: 'btn danger', onclick: () => deleteProfile(cur) }, 'Delete'))),
    wrap,
    h('div', { class: 'toolbar center' },
      h('button', { class: 'btn primary', onclick: () => importSkin(cur) }, cur.skin ? 'Replace skin' : 'Import skin (PNG)'),
      cur.skin ? h('button', { class: 'btn', onclick: () => act(window.frost.skins.remove(cur.id), 'Skin removed.') }, 'Remove skin') : null,
      h('div', { class: 'chips' }, modelChip('classic', 'Classic arms'), modelChip('slim', 'Slim arms'))),
    h('p', { class: 'footer-note center' }, h('a', { href: '#skins', onclick: () => { state.tabs.skins = 'capes'; } }, 'Capes have their own tab.')),
    h('p', { class: 'footer-note center' }, 'Drag to rotate, or use the arrow keys. This preview shows only in Renzo Client. Showing the skin inside Minecraft needs a skin mod, planned for Phase 5.'),
  );
  return h('div', { class: 'skins-grid' }, list, preview);
}

/* ---------- Versions ---------- */
function versionsPage() {
  const page = h('div', {}, h('h1', {}, 'Versions'), h('p', { class: 'sub' }, 'Official Minecraft versions from Mojang metadata.'));

  if (state.loadingManifest) {
    page.append(h('div', { class: 'panel' }, ...Array.from({ length: 8 }, () => h('div', { class: 'skeleton' }))));
    return page;
  }
  if (state.manifestError) {
    page.append(h('div', { class: 'note error' },
      `Could not load version metadata: ${state.manifestError}`,
      h('div', {}, h('button', { class: 'btn', onclick: () => loadManifest(true) }, 'Try again')),
    ));
    return page;
  }
  if (!state.manifest) return page;

  const q = state.query.trim().toLowerCase();
  const all = state.manifest.versions.filter((v) =>
    (state.filter === 'all' || v.type === state.filter || (state.filter === 'historical' && v.type.startsWith('old_'))) &&
    (!q || v.id.toLowerCase().includes(q)));
  const shown = all.slice(0, 300);

  const search = h('input', {
    class: 'input', type: 'search', placeholder: 'Search versions, e.g. 1.20.1', 'aria-label': 'Search versions', value: state.query,
    oninput: (e) => { state.query = e.target.value; renderKeepFocus(); },
  });
  const chip = (id, label) => h('button', { class: 'chip', 'aria-pressed': String(state.filter === id), onclick: () => { state.filter = id; render(); } }, label);

  page.append(h('div', { class: 'toolbar' },
    search,
    h('div', { class: 'chips' }, chip('release', 'Releases'), chip('snapshot', 'Snapshots'), chip('historical', 'Historical'), chip('all', 'All')),
    h('button', { class: 'btn', onclick: () => loadManifest(true) }, 'Refresh'),
  ));

  const list = h('div', { class: 'panel list', role: 'listbox', 'aria-label': 'Minecraft versions' },
    shown.length === 0 ? h('div', { class: 'note' }, 'No versions match. Clear the search or change the filter.') : null,
    ...shown.map((v) => h('button', {
      class: 'row', role: 'option', 'aria-selected': String(v.id === state.detailId),
      onclick: () => { state.detailId = v.id; if (state.installed[ik(v.id)] === undefined) refreshInstalled(v.id); fetchFabricInfo(v.id); render(); },
    }, h('span', {}, v.id, v.id === state.manifest.latest.release ? h('span', { class: 'tag tag-gap' }, 'Latest release') : null), h('small', {}, fmtDate(v.releaseTime)))),
    all.length > shown.length ? h('div', { class: 'footer-note' }, `Showing the first ${shown.length} of ${all.length}. Search to narrow the list.`) : null,
  );

  const ip = installPanel();
  if (ip) page.append(ip);
  page.append(h('div', { class: 'split' }, list, detailsPanel()));
  page.append(h('p', { class: 'footer-note' }, `Metadata fetched ${new Date(state.manifest.fetchedAt).toLocaleTimeString()}${state.manifest.fromCache ? ' (cached for up to 10 minutes; use Refresh for live data)' : ''}.`));
  return page;
}

function loaderChooser(id) {
  const fi = state.fabricInfo[id];
  const chip = (key, label, disabled) => h('button', { class: 'chip', disabled, 'aria-pressed': String(loaderFor(id) === key), onclick: () => setLoader(id, key) }, label);
  let hint = 'Checking Fabric...';
  if (fi && fi.error) hint = 'Could not check Fabric (offline?)';
  else if (fi && !fi.loading) hint = fi.available ? `Fabric loader ${fi.version}` : 'Fabric is not available for this version';
  const usable = Boolean(fi && fi.available);
  return h('div', { class: 'loader-row' }, h('div', { class: 'chips' }, chip('vanilla', 'Vanilla', false), chip('fabric', 'Fabric', !usable)), h('small', { class: 'muted' }, hint));
}

function detailsPanel() {
  const v = state.manifest.versions.find((x) => x.id === state.detailId);
  if (!v) return h('div', { class: 'panel' }, 'Select a version to see details.');
  const isSelected = store.selectedVersion === v.id;
  const typeLabel = { release: 'Release', snapshot: 'Snapshot', old_beta: 'Beta (historical)', old_alpha: 'Alpha (historical)' }[v.type] || v.type;
  return h('div', { class: 'panel' },
    h('h2', { class: 'h-flush' }, `Minecraft ${v.id}`),
    h('dl', { class: 'kv' },
      h('dt', {}, 'Type'), h('dd', {}, h('span', { class: 'tag' }, typeLabel)),
      h('dt', {}, 'Released'), h('dd', {}, fmtDate(v.releaseTime)),
      h('dt', {}, 'Installed'), h('dd', {}, state.installed[ik(v.id)] === true ? 'Yes, files verified' : state.installed[ik(v.id)] === false ? 'Not installed' : 'Checking...'),
      h('dt', {}, 'Loader'), h('dd', {}, loaderChooser(v.id)),
      h('dt', {}, 'Java'), h('dd', {}, state.need && state.need.id === v.id && state.need.major ? `Java ${state.need.major} needed` : 'Select this version to see which Java it needs'),
    ),
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary', onclick: () => { store.select(v.id); toast(`Selected Minecraft ${v.id}.`); render(); } }, isSelected ? 'Selected' : 'Select this version'),
      h('button', { class: 'btn', disabled: state.installed[ik(v.id)] === true || Boolean(state.install && state.install.running), onclick: () => startInstall(v.id) }, state.installed[ik(v.id)] === true ? 'Installed' : loaderFor(v.id) === 'fabric' ? 'Install with Fabric' : 'Install'),
    ),
  );
}

/* ---------- Settings ---------- */
function javaPanel() {
  const rts = state.java.runtimes;
  const n = state.need;
  const st = javaStatus();
  const choice = javaChoice();
  const needLine = !store.selectedVersion
    ? h('p', { class: 'muted' }, 'Pick a Minecraft version to see which Java it needs.')
    : !n || n.loading ? h('p', { class: 'muted' }, `Checking what Minecraft ${store.selectedVersion} needs...`)
      : n.error ? h('div', { class: 'note error' }, `Could not read the Java requirement: ${n.error}`, h('div', {}, h('button', { class: 'btn', onclick: refreshJavaNeed }, 'Try again')))
        : h('p', {}, h('b', {}, `Minecraft ${n.id} needs Java ${n.major}`), h('span', { class: 'muted' }, n.source === 'mojang' ? ' (from Mojang)' : ' (old version, Java 8 assumed)'));

  const row = (label, sub, selected, onclick, tags) => h('button', { class: 'rt-row', 'aria-pressed': String(selected), onclick },
    h('span', { class: 'rt-main' }, h('b', {}, label), ...tags), h('small', { class: 'rt-path' }, sub));
  const tag = (t, kind) => h('span', { class: `tag ${kind || ''}` }, t);

  const list = state.java.loading && !rts ? h('div', { class: 'skeleton' }) : [
    row('Automatic', choice ? `Uses Java ${choice.major}` : 'No matching Java found', !(state.settings && state.settings.javaPath), () => saveSettings({ javaPath: null }), []),
    ...(rts || []).map((r) => row(`Java ${r.major}`, r.path, Boolean(state.settings && state.settings.javaPath === r.path), () => saveSettings({ javaPath: r.path }),
      [tag(r.version), tag(r.is64 ? '64-bit' : '32-bit', r.is64 ? '' : 'warn'), n && n.major && r.major < n.major ? tag('too old', 'bad') : null])),
  ];

  const help = rts && st.kind === 'bad' ? h('div', { class: 'note' },
    h('strong', {}, 'No suitable Java yet. '),
    `Install a 64-bit Java ${n && n.major ? n.major : ''} runtime (JRE) from your system packages or adoptium.net. `,
    'No admin rights needed: unpack it into ', h('code', {}, `${state.info ? state.info.dataDir : 'the Renzo Client data folder'}/java/`),
    ' and press Rescan. Renzo Client never runs sudo for you, and cannot download Java yet.') : null;

  return h('div', { class: 'panel' },
    h('h2', {}, 'Java'), needLine,
    h('div', { class: 'status-line' }, h('span', { class: `tag ${st.kind}` }, st.text)),
    h('div', { class: 'rt-list' }, list),
    state.java.error ? h('div', { class: 'note error' }, state.java.error) : null,
    state.java.problems && state.java.problems.length ? h('div', { class: 'note' }, h('strong', {}, 'Some Java files did not answer: '), state.java.problems.map((p) => `${p.path} (${p.error})`).join('; '), ' Press Rescan to try again.') : null,
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => detectJava(true) }, state.java.loading ? 'Scanning...' : 'Rescan')),
    help,
  );
}

function memoryPanel() {
  const s = state.settings;
  if (!s) return h('div', { class: 'panel' }, h('h2', {}, 'Memory'), h('div', { class: 'skeleton' }));
  const L = s.limits;
  const fmt = (mb) => `${(mb / 1024).toFixed(2)} GB (${mb} MB)`;
  const value = h('div', { class: 'mem-value' }, fmt(s.memoryMB));
  const slider = h('input', {
    class: 'range', type: 'range', min: String(L.minMB), max: String(L.maxMB), step: '256', value: String(s.memoryMB), 'aria-label': 'Memory for Minecraft in megabytes',
    oninput: (e) => { value.textContent = fmt(Number(e.target.value)); },
    onchange: (e) => saveSettings({ memoryMB: Number(e.target.value) }),
  });
  return h('div', { class: 'panel' },
    h('h2', {}, 'Memory'),
    h('p', { class: 'muted' }, 'How much RAM Minecraft may use.'),
    value, slider,
    h('div', { class: 'range-ends' }, h('small', {}, `${L.minMB} MB`), h('small', {}, `${L.maxMB} MB max`)),
    h('p', { class: 'muted' }, `This PC has ${(L.totalMB / 1024).toFixed(1)} GB of RAM. Renzo Client allows at most 75% so the system and launcher keep enough. More memory helps with many mods or shaders, but too much can slow the whole PC.`),
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => saveSettings({ memoryMB: L.defaultMB }, 'Memory reset to recommended.') }, `Use recommended (${(L.defaultMB / 1024).toFixed(1)} GB)`)),
  );
}

function perfPanel() {
  const s = state.settings;
  if (!s) return h('div', { class: 'panel' }, h('h2', {}, 'Performance'), h('div', { class: 'skeleton' }));
  const on = s.fastFlags !== false;
  return h('div', { class: 'panel' },
    h('h2', {}, 'Performance'),
    h('p', { class: 'muted' }, 'Fast mode starts Minecraft with tuned Java settings (the G1 garbage collector). This means fewer lag spikes and smoother frame times. Java 17 or newer gets the full set, older Java a lighter one. It also gives the game a slightly higher CPU priority, turns on smaller objects on Java 25, and on Linux enables Mesa threaded OpenGL.'),
    h('p', { class: 'muted' }, 'Turn it off if a modpack tells you to use its own Java flags.'),
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => saveSettings({ fastFlags: !on }, on ? 'Fast mode is off.' : 'Fast mode is on.') }, on ? 'Fast mode: On (click to turn off)' : 'Fast mode: Off (click to turn on)')),
  );
}

function settingsPage() {
  return h('div', {}, h('h1', {}, 'Settings'), h('p', { class: 'sub' }, 'Memory and performance for Minecraft. Java is downloaded for you together with each version.'),
    h('div', { class: 'settings-grid' }, memoryPanel(), perfPanel()));
}

/* ---------- Other pages ---------- */
function emptyState(iconName, title, phase, text) {
  return h('div', { class: 'empty' },
    h('span', { class: 'empty-ico' }, icon(iconName)),
    h('b', {}, title),
    h('span', { class: 'phase' }, `Not built yet - arrives in ${phase}`),
    h('p', {}, text),
  );
}

function tabbedPage(id) {
  const item = NAV.find((n) => n.id === id);
  const cfg = TABBED[id];
  const active = cfg.tabs.find((t) => t.id === state.tabs[id]) || cfg.tabs[0];
  return h('div', {},
    h('h1', {}, item.label),
    h('div', { class: 'tabs', role: 'tablist' }, ...cfg.tabs.map((t) => h('button', {
      class: 'tab', role: 'tab', 'aria-selected': String(t.id === active.id),
      onclick: () => { state.tabs[id] = t.id; render(); },
    }, t.label))),
    active.live === 'mr' ? mrContent(active.mrType) : active.live === 'capes' ? capesView() : active.live ? skinsView() : emptyState(item.icon, active.label, cfg.phase, active.text),
  );
}

function notReadyPage(id) {
  const item = NAV.find((n) => n.id === id);
  return h('div', {}, h('h1', {}, item.label), h('div', { class: 'tabs' }),
    emptyState(item.icon, item.label, PHASE_OF[id] || 'a later phase', 'This page is planned and will be added in that phase.'));
}

function accountsPage() {
  const cur = currentProfile();
  const rows = state.profiles.map((p) => h('div', { class: 'mr-row' },
    h('div', {}, h('b', {}, p.name), h('div', { class: 'muted' }, `${p.skin ? 'Has a skin' : 'No skin'} · ${p.model === 'slim' ? 'slim' : 'classic'} arms${cur && cur.id === p.id ? ' · in use' : ''}`)),
    h('div', { class: 'actions' },
      h('button', { class: 'btn', disabled: cur && cur.id === p.id, onclick: () => selectProfile(p.id) }, cur && cur.id === p.id ? 'In use' : 'Use'),
      h('button', { class: 'btn', onclick: () => renameProfile(p) }, 'Rename'),
      h('button', { class: 'btn danger', onclick: () => deleteProfile(p) }, 'Delete'))));
  return h('div', {}, h('h1', {}, 'Accounts'), h('p', { class: 'sub' }, 'Profiles you can play with, and what each kind can and cannot do.'),
    h('div', { class: 'settings-grid' },
      h('div', { class: 'panel' }, h('h2', {}, 'Local profiles (offline)'),
        h('p', { class: 'muted' }, 'A name used on this PC. It is not a Minecraft account. Singleplayer and servers that do not check accounts work; servers that check accounts will refuse it.'),
        rows.length ? h('div', { class: 'mr-list' }, ...rows) : h('div', { class: 'note' }, 'No profiles yet.'),
        h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: addProfile }, 'New profile'))),
      h('div', { class: 'panel' }, h('h2', {}, 'Microsoft account'),
        h('div', { class: 'note' }, h('strong', {}, 'Not available yet. '), 'Signing in with Microsoft needs Renzo Client to be registered with Microsoft first, and that has not been done. Renzo Client never asks for your Microsoft password.'),
        h('p', { class: 'muted' }, 'Until then, only local profiles work.'))));
}

function aboutPage() {
  const i = state.info;
  return h('div', {},
    h('h1', {}, 'About Renzo Client'),
    h('p', { class: 'sub' }, 'A lightweight Minecraft Java Edition launcher.'),
    h('div', { class: 'panel' },
      h('div', { class: 'logo' }, h('img', { src: '../assets/renzo/logo-64.png', alt: '' }), 'RENZO CLIENT'),
      h('dl', { class: 'kv' },
        h('dt', {}, 'Version'), h('dd', {}, i ? i.version : '...'),
        h('dt', {}, 'Made by'), h('dd', {}, 'Anmol Patel'),
        h('dt', {}, 'Platform'), h('dd', {}, i ? `${i.platform} ${i.arch}` : '...'),
        h('dt', {}, 'Electron'), h('dd', {}, i ? i.electron : '...'),
        h('dt', {}, 'Data folder'), h('dd', {}, i ? i.dataDir : '...'),
        h('dt', {}, 'Target platforms'), h('dd', {}, 'Ubuntu 20.04 x86_64, Windows 10, Windows 11 (not yet tested on all)'),
        h('dt', {}, 'Third-party data'), h('dd', {}, 'Minecraft version metadata comes from Mojang. Minecraft is a trademark of Mojang AB; Renzo Client is not affiliated with or endorsed by Mojang or Microsoft.'),
      ),
    ),
  );
}

/* ---------- Router ---------- */
const HASH_ALIAS = { modpacks: 'mods', resourcepacks: 'mods', shaders: 'mods', capes: 'skins' };
function currentId() {
  const raw = location.hash.slice(1);
  const id = HASH_ALIAS[raw] || raw;
  return NAV.some((n) => n.id === id) ? id : 'home';
}

let lastPage = null;
function render() {
  const id = currentId();
  renderTopbar();
  renderNav(id);
  const page = document.getElementById('page');
  const view = id === 'home' ? homePage() : id === 'versions' ? versionsPage() : id === 'about' ? aboutPage() : id === 'settings' ? settingsPage() : id === 'instances' ? instancesPage() : id === 'crash' ? crashPage() : id === 'servers' ? serversPage() : id === 'performance' ? performancePage() : id === 'accounts' ? accountsPage() : TABBED[id] ? tabbedPage(id) : notReadyPage(id);
  const scroll = lastPage === id ? page.scrollTop : 0;
  page.classList.toggle('enter', lastPage !== id);   // the fade-in plays only when you change page, not on every refresh
  page.replaceChildren(view);
  page.scrollTop = scroll;
  lastPage = id;
}

// Several things finish at about the same time (startup loads, game status). Drawing once per frame instead of once per event
// removes the repeated redraw flicker; code that needs the page drawn right now still calls render() directly.
let renderQueued = false;
function renderSoon() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; render(); });
}

function renderKeepFocus() {
  const pos = document.activeElement && document.activeElement.selectionStart;
  render();
  const input = document.querySelector('input[type="search"]');
  if (input) { input.focus(); if (pos != null) input.setSelectionRange(pos, pos); }
}

window.addEventListener('hashchange', () => {
  render();
  if (currentId() === 'versions' && !state.manifest && !state.loadingManifest) loadManifest(false);
});

window.frost.game.onStatus((st) => { state.game = st; renderSoon(); });

window.frost.install.onProgress((d) => {
  const i = state.install;
  if (!i || !i.running || i.id !== d.id) return;
  const phaseChanged = i.phase !== d.phase;
  Object.assign(i, d);
  if (phaseChanged) render(); else updateProgressUi();
});

(async function start() {
  state.loaders = store.loaders;
  const info = await window.frost.appInfo();
  state.info = info && info.version ? info : { name: 'Renzo Client', version: '?', platform: '?', arch: '', electron: '?', totalMemMB: 0, dataDir: '' };
  applyDb(await window.frost.profiles.list());
  render();
  loadSkins().then(renderSoon);
  loadSettings().then(renderSoon);
  detectJava(false);
  refreshJavaNeed();
  refreshInstalled(store.selectedVersion);
  fetchFabricInfo(store.selectedVersion);
  window.frost.game.state().then((st) => { if (st && st.state) { state.game = st; renderSoon(); } });
  if (currentId() === 'versions') loadManifest(false);
  else prefetchManifest(false);
})();
