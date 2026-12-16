// Performance page: lower costly game settings (shown first, backed up, undoable) and pick speed-up mods that really exist
// for the selected version. No FPS numbers are promised: results depend on the PC, the world and the other mods.
'use strict';

const perfUi = { profile: 'lowend', preview: null, previewKey: '', previewLoading: false, sys: null, fps: null, fpsKey: '', mods: null, modsKey: '', modsLoading: false, modsError: null, profiles: null, selected: new Set(), busy: false };
const PERF_PROFILES = [['lowend', 'Low-End PC', 'Bigger savings for an old PC. Looks simpler.'], ['balanced', 'Balanced', 'A small saving, the game still looks normal.'], ['performance', 'Performance Focus', 'Lowest costs, VSync off. Looks plain, may tear.']];

const perfKey = () => { const mc = store.selectedVersion; return mc ? `${mc}|${loaderFor(mc)}` : ''; };
mr.afterInstall = () => { perfUi.mods = null; perfUi.modsKey = ''; render(); };   // refresh "installed" marks after installing mods

async function perfLoadPreview() {
  const mc = store.selectedVersion;
  perfUi.previewKey = `${perfKey()}|${perfUi.profile}`; perfUi.previewLoading = true; perfUi.preview = null; render();
  const r = await window.frost.performance.preview({ mc, loader: loaderFor(mc), profile: perfUi.profile });
  perfUi.previewLoading = false;
  perfUi.preview = r.ok ? r.preview : { error: r.error };
  render();
}

async function perfLoadMods() {
  const mc = store.selectedVersion;
  perfUi.modsKey = mc; perfUi.modsLoading = true; perfUi.modsError = null; render();
  const r = await window.frost.performance.mods({ mc });
  perfUi.modsLoading = false;
  if (r.ok) { perfUi.mods = r.mods; perfUi.selected = new Set([...perfUi.selected].filter((id) => r.mods.some((m) => m.id === id && m.available && !m.installed))); } else perfUi.modsError = r.error;
  render();
}

async function perfApply() {
  const mc = store.selectedVersion;
  perfUi.busy = true; render();
  const r = await window.frost.performance.apply({ mc, loader: loaderFor(mc), profile: perfUi.profile });
  perfUi.busy = false;
  if (!r.ok) toast(r.error); else toast(r.result.changed ? `Settings changed (${r.result.changed}). Your old file is saved as ${r.result.backup}.` : 'Nothing to change: your settings are already as cheap or cheaper.');
  perfLoadPreview();
}

async function perfUndo() {
  const mc = store.selectedVersion;
  const r = await window.frost.performance.undo({ mc, loader: loaderFor(mc) });
  toast(r.ok ? 'Your previous settings are back.' : r.error);
  perfLoadPreview();
}

async function perfReview() {
  const tg = mrTarget('mod');
  if (!tg.ok) { toast(tg.text); return; }
  const ids = [...perfUi.selected];
  if (!ids.length) { toast('Tick at least one mod first.'); return; }
  toast('Checking compatibility and dependencies...');
  const r = await window.frost.performance.plan({ mc: tg.mc, ids });
  if (!r.ok) { toast(r.error); return; }
  mrPlanDialog('mod', r.plan, tg);
}

// One click: cheapest safe settings (Performance Focus, backed up, undoable) + every available speed-up mod ready to review.
// ---- FPS graph: real numbers only (the Renzo mod writes renzo/fps.csv while you play) ----
async function perfLoadFps() {
  const mc = store.selectedVersion; if (!mc) return;
  perfUi.fpsKey = mc;
  const r = await window.frost.performance.fps({ mc, loader: loaderFor(mc) });
  perfUi.fps = r.ok ? { points: r.points, boostAt: r.boostAt } : { points: [], boostAt: null, error: r.error };
  render();
}
function fpsStats(points, boostAt) {
  const avg = (a) => (a.length ? Math.round(a.reduce((s, p) => s + p.avg, 0) / a.length) : null);
  const before = boostAt ? points.filter((p) => p.t < boostAt) : points, after = boostAt ? points.filter((p) => p.t >= boostAt) : [];
  const b = avg(before), a = avg(after);
  return { before: b, after: a, pct: b && a ? Math.round(((a - b) / b) * 100) : null, nBefore: before.length, nAfter: after.length };
}
function fpsGraph(points, boostAt) {
  const W = 640, H = 200, L = 40, R = 10, T = 12, B = 22, ns = 'http://www.w3.org/2000/svg';
  const mk = (n, at) => { const e = document.createElementNS(ns, n); for (const k of Object.keys(at || {})) e.setAttribute(k, String(at[k])); return e; };
  const svg = mk('svg', { viewBox: `0 0 ${W} ${H}`, class: 'fps-svg', role: 'img', 'aria-label': 'FPS over time' });
  const t0 = points[0].t, t1 = Math.max(points[points.length - 1].t, t0 + 1);
  const top = Math.max(30, Math.ceil(Math.max(...points.map((p) => p.avg)) / 20) * 20);
  const X = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - R), Y = (v) => T + (1 - v / top) * (H - T - B);
  for (let i = 0; i <= 4; i++) {
    const v = (top / 4) * i;
    svg.appendChild(mk('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), class: 'fps-grid' }));
    const tx = mk('text', { x: L - 6, y: Y(v) + 4, class: 'fps-ax', 'text-anchor': 'end' }); tx.textContent = String(Math.round(v)); svg.appendChild(tx);
  }
  svg.appendChild(mk('path', { d: points.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)},${Y(p.avg).toFixed(1)}`).join(' '), class: 'fps-line', fill: 'none' }));
  if (boostAt && boostAt > t0 && boostAt < t1) {
    svg.appendChild(mk('line', { x1: X(boostAt), x2: X(boostAt), y1: T, y2: H - B, class: 'fps-mark' }));
    const m = mk('text', { x: X(boostAt) + 4, y: T + 10, class: 'fps-ax' }); m.textContent = 'FPS Boost'; svg.appendChild(m);
  }
  return svg;
}
function perfFpsCard() {
  const f = perfUi.fps;
  if (!f) return h('div', { class: 'panel fps-card' }, h('h2', {}, 'FPS graph'), h('p', { class: 'muted' }, 'Loading…'));
  if (f.points.length < 2) {
    return h('div', { class: 'panel fps-card' }, h('h2', {}, 'FPS graph'),
      h('p', { class: 'muted' }, 'No numbers yet. Play in a world for about a minute with the Renzo mod (Fabric) and the graph fills itself. It shows the average FPS of every 10 seconds, only real play (no menus, not the first 20 seconds after joining).'));
  }
  const st = fpsStats(f.points, f.boostAt);
  const stat = (label, v) => h('div', { class: 'fps-stat' }, h('b', {}, v === null ? '–' : `${v} FPS`), h('small', { class: 'muted' }, label));
  return h('div', { class: 'panel fps-card' },
    h('h2', {}, 'FPS graph'),
    fpsGraph(f.points, f.boostAt),
    h('div', { class: 'fps-stats' }, stat(f.boostAt ? `Before FPS Boost (${st.nBefore} samples)` : `Average (${st.nBefore} samples)`, st.before),
      f.boostAt ? stat(`After FPS Boost (${st.nAfter} samples)`, st.after) : null,
      st.pct !== null ? h('div', { class: 'fps-stat' }, h('b', {}, `${st.pct > 0 ? '+' : ''}${st.pct}%`), h('small', { class: 'muted' }, 'change')) : null),
    h('small', { class: 'muted' }, 'Every point is a real 10-second average from your game. Where you stand in the world changes FPS a lot, so compare the same place. No number is guaranteed.'),
    h('button', { class: 'btn', onclick: perfLoadFps }, 'Refresh'));
}

async function perfLoadSys() { perfUi.sys = { supported: false, enabled: false }; const r = await window.frost.sys.info(); perfUi.sys = r.ok ? r : { supported: false, enabled: false }; render(); }
async function perfSysToggle(on) { const r = await window.frost.settings.set({ sysBoost: on }); if (r.ok) { perfUi.sys.enabled = on; toast(on ? 'Turned on: the High performance power plan and the strong GPU are used while Minecraft runs.' : 'Turned off.'); } else toast(r.error); render(); }
async function perfSysUndo() { const r = await window.frost.sys.undo(); toast(r.ok ? 'Windows settings are back as they were.' : 'Could not undo.'); perfLoadSys(); }

async function perfBoost() {
  const mc = store.selectedVersion;
  if (!mc) { toast('Choose a Minecraft version on the Versions page first.'); return; }
  if (gameBusy()) { toast('Close Minecraft first, then press FPS Boost.'); return; }
  const tg = mrTarget('mod');
  perfUi.busy = true; perfUi.profile = 'performance'; render();
  if (perfUi.sys && perfUi.sys.supported && !perfUi.sys.enabled) { const sr = await window.frost.settings.set({ sysBoost: true }); if (sr.ok) perfUi.sys.enabled = true; }
  const r = await window.frost.performance.apply({ mc, loader: loaderFor(mc), profile: 'performance' });
  perfUi.busy = false;
  toast(r.ok ? (r.result.changed ? `Game settings lowered (${r.result.changed}). You can undo below.` : 'Game settings were already cheap.') : r.error);
  perfUi.previewKey = '';
  if (!tg.ok) { render(); toast(tg.text); return; }
  const m = await window.frost.performance.mods({ mc });
  if (!m.ok) { render(); toast(m.error); return; }
  perfUi.mods = m.mods; perfUi.modsKey = mc;
  perfUi.selected = new Set(m.mods.filter((x) => x.available && !x.installed && x.id !== 'LQ3K71Q1').map((x) => x.id));
  render();
  if (!perfUi.selected.size) { toast('All speed-up mods are already installed.'); return; }
  perfReview();
}

function perfBoostCard(ready) {
  return h('div', { class: 'panel perf-boost' },
    h('div', {}, h('h2', {}, 'FPS Boost'),
      h('p', { class: 'muted' }, 'One click: lowers costly game settings (your old file is saved, undo any time) and picks the speed-up mods Sodium, Lithium, FerriteCore, Entity Culling, ImmediatelyFast and ModernFix for you to review. Chat and other settings are not touched.'),
      h('small', { class: 'muted' }, 'The gain depends on your PC and world: the graphics mod alone often doubles FPS on weak PCs, but no number is guaranteed.')),
    h('button', { class: 'btn primary', disabled: !ready || gameBusy() || perfUi.busy, onclick: perfBoost }, icon('speed'), 'FPS Boost'),
    perfSysRow());

function perfSysRow() {
  const sy = perfUi.sys;
  const link = (v, t) => h('button', { class: 'btn', onclick: () => window.frost.sys.driverPage(v) }, t);
  return h('div', { class: 'perf-sys' },
    sy && sy.supported ? h('label', { class: 'perf-sys-row' }, h('input', { type: 'checkbox', checked: Boolean(sy.enabled), onchange: (e) => perfSysToggle(e.target.checked) }),
      h('span', {}, h('b', {}, 'Windows boost while the game runs'), h('small', { class: 'muted' }, ' High performance power plan and the strong GPU for Minecraft. The old power plan comes back when the game closes. No restart, no admin rights.'))) : null,
    sy && sy.supported && sy.enabled ? h('button', { class: 'btn', onclick: perfSysUndo }, 'Undo Windows boost') : null,
    h('div', { class: 'perf-sys-row' }, h('span', { class: 'muted' }, 'Newest graphics driver (opens the official page):'), link('nvidia', 'NVIDIA'), link('amd', 'AMD'), link('intel', 'Intel')));
}
}

function perfSettingsPanel(ready) {
  const p = perfUi.preview;
  const cards = h('div', { class: 'perf-profiles' }, ...PERF_PROFILES.map(([id, name, about]) => h('button', { class: 'perf-profile', 'aria-pressed': String(perfUi.profile === id), onclick: () => { perfUi.profile = id; perfUi.previewKey = ''; render(); } }, h('b', {}, name), h('small', { class: 'muted' }, about))));
  let body;
  if (!ready) body = h('div', { class: 'note' }, 'Install this version on the Versions page first.');
  else if (perfUi.previewLoading || !p) body = h('div', { class: 'skeleton' });
  else if (p.error) body = h('div', { class: 'note error' }, p.error);
  else if (!p.hasFile) body = h('div', { class: 'note' }, p.message);
  else {
    body = h('div', {},
      p.changes.length
        ? h('table', { class: 'perf-table' }, h('thead', {}, h('tr', {}, h('th', {}, 'Setting'), h('th', {}, 'Now'), h('th', {}, 'Becomes'))),
          h('tbody', {}, ...p.changes.map((c) => h('tr', {}, h('td', {}, c.label), h('td', { class: 'muted' }, c.from), h('td', {}, h('b', {}, c.to))))))
        : h('div', { class: 'note' }, 'Nothing to change: your settings are already as cheap or cheaper than this profile.'),
      p.skipped.length ? h('small', { class: 'muted' }, `Left alone: ${p.skipped.map((s) => `${s.label.split(' (')[0]} (${s.reason})`).join('; ')}. `) : null,
      p.missing.length ? h('small', { class: 'muted' }, `Not used by this game version: ${p.missing.map((m) => m.label.split(' (')[0]).join(', ')}.`) : null);
  }
  const busyGame = gameBusy();
  return h('div', { class: 'panel' },
    h('h2', {}, '1. Game settings'),
    h('p', { class: 'muted' }, 'Renzo Client only lowers costly settings (never raises them), shows the change first, and saves your old settings file so you can undo.'),
    cards, body,
    busyGame ? h('div', { class: 'hint bad' }, 'Close Minecraft first: it rewrites its settings when it closes.') : null,
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary', disabled: !ready || busyGame || perfUi.busy || !p || !p.changes || !p.changes.length, onclick: perfApply }, 'Apply these changes'),
      h('button', { class: 'btn', disabled: !ready || busyGame || perfUi.busy, onclick: perfUndo }, 'Undo last change')),
    h('small', { class: 'muted' }, 'Custom: change the settings yourself in Minecraft (Options, Video Settings). Renzo Client will not touch them unless you apply a profile.'));
}

function perfModsPanel() {
  const tg = mrTarget('mod');
  const rows = perfUi.mods;
  let body;
  if (!tg.ok) body = h('div', { class: 'note' }, tg.text, h('div', {}, h('a', { class: 'btn', href: '#versions' }, 'Open Versions')));
  else if (perfUi.modsError) body = h('div', { class: 'note error' }, `Could not check Modrinth: ${perfUi.modsError}`, h('div', {}, h('button', { class: 'btn', onclick: perfLoadMods }, 'Try again')));
  else if (!rows) body = h('div', {}, ...Array.from({ length: 4 }, () => h('div', { class: 'skeleton' })));
  else {
    body = h('div', { class: 'mr-list' }, ...rows.map((m) => {
      const box = h('input', { type: 'checkbox', checked: perfUi.selected.has(m.id), disabled: !m.available || m.installed, 'aria-label': `Select ${m.name}`,
        onchange: (e) => { if (e.target.checked) perfUi.selected.add(m.id); else perfUi.selected.delete(m.id); render(); } });
      return h('label', { class: `mr-row${m.available ? '' : ' off'}` },
        h('span', { class: 'perf-pick' }, box, h('span', {}, h('b', {}, m.name), h('div', { class: 'muted' }, m.what))),
        m.installed ? h('span', { class: 'tag ok' }, 'Installed')
          : m.available ? h('span', { class: `tag ${m.channel === 'release' ? 'ok' : 'warn'}` }, `${m.version}${m.channel === 'release' ? '' : ` (${m.channel})`}`)
            : h('span', { class: 'tag warn', title: m.reason }, m.reason.length > 46 ? `${m.reason.slice(0, 44)}...` : m.reason));
    }));
  }
  const sugg = () => { const ids = (rows || []).filter((m) => m.available && !m.installed && m.suggest.includes(perfUi.profile)).map((m) => m.id); perfUi.selected = new Set(ids); render(); };
  return h('div', { class: 'panel' },
    h('h2', {}, '2. Speed-up mods'),
    h('p', { class: 'muted' }, `Each one is checked live on Modrinth for Minecraft ${store.selectedVersion || '?'} with Fabric. You choose what to install; nothing is added automatically.`),
    body,
    h('div', { class: 'actions' },
      h('button', { class: 'btn', disabled: !rows || !tg.ok, onclick: sugg }, `Tick the usual picks for ${(PERF_PROFILES.find((x) => x[0] === perfUi.profile) || [0, ''])[1]}`),
      h('button', { class: 'btn primary', disabled: !tg.ok || !perfUi.selected.size, onclick: perfReview }, `Review and install (${perfUi.selected.size})`)),
    h('small', { class: 'muted' }, 'Mods can still conflict with each other or with other mods. The review step shows dependencies and any conflict Modrinth knows about.'));
}

function performancePage() {
  const mc = store.selectedVersion;
  const head = [h('h1', {}, 'Performance'), h('p', { class: 'sub' }, 'Make Minecraft run smoother on this PC. Renzo Client cannot promise a number of frames per second: it depends on your PC, the world and your mods.')];
  if (!mc) return h('div', {}, ...head, h('div', { class: 'note' }, 'Choose a Minecraft version on the Versions page first.', h('div', {}, h('a', { class: 'btn', href: '#versions' }, 'Open Versions'))));
  const ready = state.installed[ik(mc)] === true;
  if (ready && perfUi.previewKey !== `${perfKey()}|${perfUi.profile}` && !perfUi.previewLoading) setTimeout(perfLoadPreview, 0);
  if (perfUi.modsKey !== mc && !perfUi.modsLoading) setTimeout(perfLoadMods, 0);
  if (perfUi.fpsKey !== mc) setTimeout(perfLoadFps, 0);
  if (!perfUi.sys) { perfUi.sys = { supported: false, enabled: false, loading: true }; setTimeout(perfLoadSys, 0); }
  return h('div', {}, ...head,
    h('div', { class: 'mr-target' }, `For: Minecraft ${mc} · ${loaderLabel(mc)}`),
    perfBoostCard(ready),
    perfFpsCard(),
    h('div', { class: 'settings-grid' }, perfSettingsPanel(ready), perfModsPanel()),
    h('div', { class: 'panel' }, h('h2', {}, '3. Things only you can do'),
      h('ul', { class: 'plan-list' },
        h('li', {}, 'Close other programs, especially web browsers with many tabs. This PC has little memory.'),
        h('li', {}, 'Use the memory slider in Settings (more is not always better on a small PC).'),
        h('li', {}, 'Use a 64-bit Java (Settings shows if yours is 32-bit).'),
        h('li', {}, 'Restart the PC if it has been on for days, and keep the graphics driver up to date.')),
      h('small', { class: 'muted' }, 'Renzo Client never changes your system settings, services or Java flags.')));
}
