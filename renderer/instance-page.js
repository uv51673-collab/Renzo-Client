// Instance page: header, stats, and four tabs (Content, Worlds, Gallery, Files) for one instance, with a News panel on the right.
// Every list is read from the instance's real folder through window.frost.instfiles. Loaded before app.js; uses its helpers at call time.
'use strict';

const ip = { key: null, tab: 'content', q: '', wq: '', fq: '', content: null, worlds: null, shots: null, files: null, sub: '', play: null, backups: null, size: null, err: {} };
const IP_TABS = [['content', 'Content'], ['worlds', 'Worlds'], ['gallery', 'Gallery'], ['files', 'Files']];

const ipSize = (b) => (b == null ? '' : b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(0)} KB` : b < 1073741824 ? `${(b / 1048576).toFixed(b >= 10485760 ? 0 : 1)} MB` : `${(b / 1073741824).toFixed(1)} GB`);
const ipDate = (iso) => { const d = iso && new Date(iso); return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '-'; };
const ipItem = () => (inst.list || []).find((x) => x.key === ip.key);

function ipOpen(key) {
  Object.assign(ip, { key, tab: 'content', q: '', wq: '', fq: '', content: null, worlds: null, shots: null, files: null, sub: '', play: null, backups: null, size: null, err: {} });
  ipLoadHeader();
  ipLoad('content');
  render();
}
function ipClose() { ip.key = null; render(); }

async function ipLoadHeader() {
  const key = ip.key;
  const [pt, bk, sz] = await Promise.all([window.frost.playtime.get(), window.frost.instances.backups(key), window.frost.instances.size(key)]);
  if (ip.key !== key) return;
  ip.play = pt && pt.ok ? (pt.byKey && pt.byKey[key]) || 0 : null;
  ip.backups = bk && bk.ok ? bk.items.length : null;
  ip.size = sz && sz.ok ? sz.bytes : null;
  render();
}

async function ipLoad(tab, force) {
  const key = ip.key;
  const done = (name, val, res) => { if (ip.key !== key) return; if (res && res.ok === false) { ip.err[name] = res.error; ip[name] = []; } else { ip.err[name] = null; ip[name] = val; } render(); };
  if (tab === 'content') {
    if (ip.content && !force) return;
    const [m, p] = await Promise.all([window.frost.instfiles.content({ key, kind: 'mods' }), window.frost.instfiles.content({ key, kind: 'resourcepacks' })]);
    done('content', m.ok && p.ok ? [...m.items.map((x) => ({ ...x, kind: 'mods' })), ...p.items.map((x) => ({ ...x, kind: 'resourcepacks' }))] : [], m.ok ? p : m);
  } else if (tab === 'worlds') {
    if (ip.worlds && !force) return;
    const r = await window.frost.instfiles.worlds(key); done('worlds', r.items, r);
  } else if (tab === 'gallery') {
    if (ip.shots && !force) return;
    const r = await window.frost.instfiles.screenshots(key); if (r.ok) ip.shotTotal = r.total; done('shots', r.items, r);
  } else if (tab === 'files') {
    if (ip.files && !force) return;
    const r = await window.frost.instfiles.files({ key, sub: ip.sub }); done('files', r.items, r);
  }
}

function ipFolder(sub) { return window.frost.instfiles.openFolder({ key: ip.key, sub }).then((r) => { if (!r.ok) toast(r.error); }); }

function ipPlay(it) {
  if (!it.installed || gameBusy()) return;
  instUse(it);
  launchGame();
}

/* ---------- Small building blocks ---------- */
function ipIconBtn(name, label, onclick, extra) {
  return h('button', { class: `ip-ico ${extra || ''}`, 'aria-label': label, title: label, onclick }, icon(name));
}
function ipSearch(value, placeholder, oninput) {
  const input = h('input', { class: 'ip-search-in', type: 'search', placeholder, 'aria-label': placeholder, value, oninput: (e) => oninput(e.target.value) });
  return h('label', { class: 'ip-search' }, icon('search'), input);
}
function ipEmpty(text) { return h('div', { class: 'ip-empty' }, text); }
function ipLoading() { return h('div', { class: 'skeleton' }); }

/* ---------- Tabs ---------- */
function ipContentTab(it) {
  const list = h('div', { class: 'ip-list' });
  const paint = () => {
    const f = (ip.content || []).filter((x) => !ip.q || x.name.toLowerCase().includes(ip.q.toLowerCase()));
    list.replaceChildren(...(!ip.content ? [ipLoading()] : f.length ? f.map((x) => ipContentRow(it, x)) : [ipEmpty(ip.content.length ? 'Nothing matches your search.' : 'No mods or resource packs in this instance yet. Use "Add" to find some.')]));
  };
  paint();
  return h('div', {},
    h('div', { class: 'ip-tools' },
      ipSearch(ip.q, 'Search mods and packs', (v) => { ip.q = v; paint(); }),
      ipIconBtn('refresh', 'Refresh', () => { ip.content = null; ipLoad('content', true); render(); }),
      h('button', { class: 'btn', onclick: () => { ip.exp = ip.exp ? null : { name: `${it.loader === 'fabric' ? 'Fabric' : 'Vanilla'} ${it.mc} pack`, version: '1.0.0', format: 'modrinth', busy: false, result: null }; render(); } }, icon('download'), 'Export'),
      h('button', { class: 'btn ip-upd-btn', onclick: () => ipUpdOpen(it) }, icon('refresh'), 'Update all'),
      h('button', { class: 'btn primary ip-add', onclick: () => cbOpen(it) }, icon('plus'), 'Add')),
    ip.exp ? ipExportPanel(it) : null,
    ip.upd ? ipUpdatePanel(it) : null,
    ip.err.content ? h('div', { class: 'note error' }, ip.err.content) : null,
    list);
}

/* Update all mods: checks Modrinth for newer versions of the managed mods, then updates them one by one with the same backend as the single Update button. */
async function ipUpdOpen(it) {
  if (ip.upd && ip.upd.phase === 'running') return;
  if (typeof gameBusy === 'function' && gameBusy()) { toast('Close Minecraft first, then update the mods.'); return; }
  ip.upd = { phase: 'checking', list: [], done: 0, failed: [], cur: '' }; render();
  const u = ip.upd;
  const r = await window.frost.content.updates({ key: it.key, type: 'mod' });
  if (ip.upd !== u) return;
  if (!r.ok) { u.phase = 'error'; u.msg = r.error || 'Could not check for updates.'; } else { u.list = r.updates || []; u.phase = u.list.length ? 'ready' : 'none'; }
  render();
}
async function ipUpdRun(it) {
  const u = ip.upd; if (!u || u.phase !== 'ready') return;
  u.phase = 'running'; u.done = 0; u.failed = []; render();
  for (const x of u.list) {
    u.cur = x.filename; render();
    const r = await window.frost.content.update({ key: it.key, source: 'modrinth', type: 'mod', id: String(x.projectId), title: x.filename });
    if (!r.ok) u.failed.push(`${x.filename}: ${r.error || 'failed'}`);
    u.done++;
  }
  u.phase = 'finished'; ip.content = null; ipLoad('content', true); render();
  toast(u.failed.length ? `${u.list.length - u.failed.length} updated, ${u.failed.length} failed.` : 'All mods updated.');
}
function ipUpdatePanel(it) {
  const u = ip.upd;
  const body = u.phase === 'checking' ? h('p', { class: 'muted' }, 'Checking Modrinth for newer versions…')
    : u.phase === 'error' ? h('div', { class: 'note error' }, u.msg)
    : u.phase === 'none' ? h('p', {}, 'All your mods are up to date.')
    : u.phase === 'running' ? h('p', {}, `Updating ${Math.min(u.done + 1, u.list.length)} of ${u.list.length}: ${u.cur}`)
    : u.phase === 'finished' ? h('div', {}, h('p', {}, `${u.list.length - u.failed.length} of ${u.list.length} updated.`), ...u.failed.map((f) => h('div', { class: 'note error' }, f)))
    : h('div', {}, h('p', {}, `${u.list.length} mod${u.list.length === 1 ? '' : 's'} can be updated:`),
      h('ul', { class: 'ip-upd-list' }, ...u.list.map((x) => h('li', {}, h('b', {}, x.filename), h('small', {}, ` ${x.current || '?'} → ${x.latest || '?'}`)))));
  return h('div', { class: 'panel ip-exp ip-upd' },
    h('h2', {}, 'Update all mods'),
    body,
    h('div', { class: 'actions' },
      u.phase === 'ready' ? h('button', { class: 'btn primary', onclick: () => ipUpdRun(it) }, `Update all (${u.list.length})`) : null,
      h('button', { class: 'btn', disabled: u.phase === 'running', onclick: () => { ip.upd = null; render(); } }, 'Close')),
    h('p', { class: 'footer-note' }, 'Only mods installed from Modrinth can be checked. The old file is removed only after the new one downloaded.'));
}

function ipExportPanel(it) {
  const e = ip.exp;
  const field = (label, key, hint) => h('label', { class: 'ip-exp-f' }, h('span', {}, label), h('input', { class: 'input', value: e[key], 'aria-label': label, oninput: (ev) => { e[key] = ev.target.value; } }), hint ? h('small', { class: 'muted' }, hint) : null);
  const fmt = (id, label, about) => h('button', { class: 'perf-profile', 'aria-pressed': String(e.format === id), onclick: () => { e.format = id; render(); } }, h('b', {}, label), h('small', {}, about));
  const go = async () => {
    e.busy = true; e.result = null; render();
    const r = await window.frost.content.exportPack({ key: it.key, format: e.format, name: e.name, version: e.version });
    e.busy = false; e.result = r.ok ? (r.cancelled ? null : r) : { error: r.error };
    if (r.ok && !r.cancelled) toast('Modpack saved.');
    render();
  };
  const r = e.result;
  return h('div', { class: 'panel ip-exp' },
    h('h3', {}, 'Export this instance as a modpack'),
    h('p', { class: 'muted' }, 'Makes one file you can upload to Modrinth or CurseForge. Your worlds, screenshots and settings file are never included.'),
    h('div', { class: 'perf-profiles' }, fmt('modrinth', 'Modrinth (.mrpack)', 'Mods found on Modrinth are linked, the rest is packed inside'), fmt('curseforge', 'CurseForge (.zip)', 'Mods installed from CurseForge are linked, the rest is packed inside')),
    h('div', { class: 'ip-exp-row' }, field('Pack name', 'name'), field('Pack version', 'version', 'Letters, numbers and . _ + -')),
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', disabled: e.busy, onclick: go }, e.busy ? 'Building the pack…' : 'Choose where to save'), h('button', { class: 'btn', onclick: () => { ip.exp = null; render(); } }, 'Close')),
    r && r.error ? h('div', { class: 'note error' }, r.error) : null,
    r && r.file ? h('div', { class: 'note' }, `Saved: ${r.file}. ${r.listed} files are linked, ${r.overrides} are packed inside.`, r.notes && r.notes.length ? h('div', { class: 'muted' }, r.notes.join('; ')) : null) : null);
}

function ipContentRow(it, x) {
  const isMod = x.kind === 'mods';
  const sw = h('button', { class: `ip-switch${x.enabled ? ' on' : ''}`, role: 'switch', 'aria-checked': String(x.enabled), 'aria-label': `${x.enabled ? 'Turn off' : 'Turn on'} ${x.name}`,
    onclick: async () => {
      const r = await window.frost.instfiles.toggle({ key: it.key, kind: x.kind, file: x.file });
      if (!r.ok) { toast(r.error); return; }
      x.file = r.file; x.enabled = r.enabled; render();
    } }, h('i', {}));
  return h('div', { class: `ip-row${x.enabled ? '' : ' off'}` },
    h('span', { class: 'ip-thumb' }, icon(isMod ? 'mods' : 'resourcepacks')),
    h('div', { class: 'ip-main' }, h('b', {}, x.name), h('small', {}, `${isMod ? 'Mod' : 'Resource pack'} · ${ipSize(x.size)} · ${x.enabled ? 'On' : 'Off'}`)),
    sw,
    ipIconBtn('pencil', 'Show in folder', () => ipFolder(isMod ? 'mods' : 'resourcepacks')),
    ipIconBtn('trash', `Delete ${x.name}`, async () => {
      const r = await window.frost.instfiles.remove({ key: it.key, kind: x.kind, file: x.file });
      if (!r.ok) { toast(r.error); return; }
      if (!r.cancelled) { ip.content = ip.content.filter((y) => y !== x); toast('Deleted.'); render(); ipLoadHeader(); }
    }, 'danger'));
}

function ipTable(cols, rows, empty) {
  if (!rows.length) return ipEmpty(empty);
  return h('div', { class: 'ip-table', role: 'table' },
    h('div', { class: 'ip-tr head', role: 'row' }, ...cols.map((c) => h('span', { role: 'columnheader' }, c))),
    ...rows);
}

function ipWorldsTab(it) {
  const body = h('div', {});
  const paint = () => {
    const f = (ip.worlds || []).filter((w) => !ip.wq || w.name.toLowerCase().includes(ip.wq.toLowerCase()));
    body.replaceChildren(!ip.worlds ? ipLoading() : ipTable(['World', 'Game mode', 'Size', 'Last played', ''], f.map((w) => h('div', { class: 'ip-tr', role: 'row' },
      h('span', { class: 'ip-name' }, icon('worlds'), w.name), h('span', {}, w.mode || '-'), h('span', {}, ipSize(w.size)), h('span', {}, ipDate(w.lastPlayed)),
      h('span', { class: 'ip-acts' },
        ipIconBtn('play', `Play ${it.mc} (opens the instance, then pick ${w.name})`, () => ipPlay(it)),
        ipIconBtn('folder', 'Show worlds folder', () => ipFolder('saves')))
    )), ip.worlds.length ? 'No world matches your filter.' : 'No worlds yet. Play this instance and create one.'));
  };
  paint();
  return h('div', {},
    h('div', { class: 'ip-tools' }, ipSearch(ip.wq, 'Filter worlds', (v) => { ip.wq = v; paint(); }),
      ipIconBtn('folder', 'Open worlds folder', () => ipFolder('saves')),
      ipIconBtn('refresh', 'Refresh', () => { ip.worlds = null; ipLoad('worlds', true); render(); }),
      h('button', { class: 'btn primary ip-add', onclick: () => ipFolder('saves') }, 'Browse worlds')),
    ip.err.worlds ? h('div', { class: 'note error' }, ip.err.worlds) : null, body);
}

function ipGalleryTab() {
  const shots = ip.shots;
  return h('div', {},
    h('div', { class: 'ip-tools' }, h('span', { class: 'ip-grow' }, shots && shots.length ? `${ip.shotTotal || shots.length} screenshot${(ip.shotTotal || shots.length) === 1 ? '' : 's'}${ip.shotTotal > shots.length ? ` (showing the latest ${shots.length})` : ''}` : ''),
      ipIconBtn('folder', 'Open screenshots folder', () => ipFolder('screenshots')),
      ipIconBtn('refresh', 'Refresh', () => { ip.shots = null; ipLoad('gallery', true); render(); })),
    ip.err.shots ? h('div', { class: 'note error' }, ip.err.shots) : null,
    !shots ? ipLoading() : shots.length ? h('div', { class: 'ip-gallery' }, ...shots.map((s) => h('button', { class: 'ip-shot', title: s.name, 'aria-label': `Open screenshot ${s.name}`, onclick: () => ipShotDialog(s) },
      s.url ? h('img', { src: s.url, alt: '', loading: 'lazy' }) : h('span', { class: 'muted' }, 'Too large to preview'), h('small', {}, ipDate(s.modified)))))
      : ipEmpty('No screenshots yet. Press F2 in-game to capture a screenshot.'));
}

function ipShotDialog(s) {
  const dlg = instDialog(s.name);
  dlg.body.append(s.url ? h('img', { class: 'ip-shot-big', src: s.url, alt: s.name }) : h('p', { class: 'muted' }, 'This screenshot is too large to preview. Open the screenshots folder to see it.'));
  dlg.setButtons(h('button', { class: 'btn', onclick: () => ipFolder('screenshots') }, 'Open folder'), h('button', { class: 'btn primary', onclick: () => dlg.close() }, 'Close'));
}

function ipFilesTab() {
  const body = h('div', {});
  const go = (sub) => { ip.sub = sub; ip.files = null; ipLoad('files', true); render(); };
  const paint = () => {
    const f = (ip.files || []).filter((x) => !ip.fq || x.name.toLowerCase().includes(ip.fq.toLowerCase()));
    const up = ip.sub ? [h('div', { class: 'ip-tr', role: 'row' }, h('button', { class: 'ip-name link', onclick: () => go(ip.sub.split('/').slice(0, -1).join('/')) }, icon('back'), '..'), h('span', {}), h('span', {}))] : [];
    body.replaceChildren(!ip.files ? ipLoading() : ipTable(['Name', 'Size', 'Modified'], [...up, ...f.map((x) => h('div', { class: 'ip-tr', role: 'row' },
      x.dir ? h('button', { class: 'ip-name link', onclick: () => go(ip.sub ? `${ip.sub}/${x.name}` : x.name) }, icon('folder'), x.name) : h('span', { class: 'ip-name' }, icon('file'), x.name),
      h('span', {}, x.dir ? '-' : ipSize(x.size)), h('span', {}, ipDate(x.modified))))], 'This folder is empty.'));
  };
  paint();
  return h('div', {},
    h('div', { class: 'ip-tools' }, ipSearch(ip.fq, 'Filter files', (v) => { ip.fq = v; paint(); }),
      h('span', { class: 'ip-crumb ip-grow' }, `/${ip.sub}`),
      ipIconBtn('folder', 'Open instance folder', () => ipFolder('')),
      ipIconBtn('refresh', 'Refresh', () => { ip.files = null; ipLoad('files', true); render(); })),
    ip.err.files ? h('div', { class: 'note error' }, ip.err.files) : null, body);
}

/* ---------- Page ---------- */
function ipStat(label, value) { return h('div', { class: 'ip-stat' }, h('small', {}, label), h('b', {}, value)); }

function ipMoreMenu(it) {
  const old = document.getElementById('ip-menu'); if (old) { old.remove(); return; }
  const btn = document.getElementById('ip-more');
  const r = btn.getBoundingClientRect();
  const item = (label, fn, cls) => h('button', { class: `ip-menu-item ${cls || ''}`, role: 'menuitem', onclick: () => { menu.remove(); fn(); } }, label);
  const menu = h('div', { class: 'ip-menu', id: 'ip-menu', role: 'menu' },
    item('Back up...', () => instBackupDialog(it)), item('Backups...', () => instBackupsDialog(it)), item('Open folder', () => ipFolder('')),
    item('Delete instance...', async () => { await instDelete(it); if (!(inst.list || []).some((x) => x.key === ip.key)) ipClose(); }, 'danger'));
  menu.style.top = `${Math.round(r.bottom + 6)}px`; menu.style.left = `${Math.max(8, Math.round(r.right - 190))}px`;
  document.body.append(menu);
  const off = (e) => { if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener('pointerdown', off, true); } };
  setTimeout(() => document.addEventListener('pointerdown', off, true), 0);
}

function ipNews() {
  const notes = typeof RENZO_NOTES !== 'undefined' ? RENZO_NOTES : [];
  return h('section', { class: 'r-card ip-side' }, h('div', { class: 'r-card-in' },
    h('h2', {}, icon('megaphone'), 'News'),
    ...notes.slice(0, 3).map((n) => h('div', { class: 'ip-news' }, renzoImg('update-thumb.webp', 'ip-news-img', 64, 48), h('div', {}, h('b', {}, n.title), h('small', {}, `Version ${n.version}`))))));
}

function ipSideCard(it) {
  return h('section', { class: 'r-card ip-side' }, h('div', { class: 'r-card-in' },
    h('h2', {}, icon('package'), 'This instance'),
    h('div', { class: 'ip-kv' }, h('span', {}, 'Folder size'), h('b', {}, ip.size == null ? '...' : ipSize(ip.size))),
    h('div', { class: 'ip-kv' }, h('span', {}, 'Backups'), h('b', {}, ip.backups == null ? '...' : String(ip.backups))),
    h('div', { class: 'ip-kv' }, h('span', {}, 'Mods / packs'), h('b', {}, `${it.counts.mods} / ${it.counts.resourcepacks}`)),
    h('button', { class: 'r-wide', disabled: !it.hasFolder, onclick: () => instBackupDialog(it) }, 'Back up now')));
}

function instancePage(it) {
  const fabric = it.loader === 'fabric';
  const playing = gameBusy() && state.game && state.game.id === it.mc;
  const status = !it.installed ? 'Not installed' : playing ? 'Playing' : 'Ready to play';
  const tabBody = ip.tab === 'content' ? ipContentTab(it) : ip.tab === 'worlds' ? ipWorldsTab(it) : ip.tab === 'gallery' ? ipGalleryTab() : ipFilesTab();
  const setTab = (id) => { ip.tab = id; ipLoad(id); render(); };
  return h('div', { class: 'ip' },
    h('button', { class: 'ip-back', onclick: ipClose }, icon('back'), 'Back'),
    h('div', { class: 'ip-grid' },
      h('div', { class: 'ip-left' },
        h('section', { class: 'r-card ip-head' }, h('div', { class: 'r-card-in ip-head-in' },
          h('span', { class: 'ip-logo' }, h('img', { src: '../assets/renzo/logo-64.png', alt: '' })),
          h('div', { class: 'ip-title' },
            h('div', { class: 'ip-tags' }, h('span', { class: 'tag' }, fabric ? 'Fabric' : 'Vanilla'), h('span', { class: 'tag' }, `MC ${it.mc}`), it.installed ? null : h('span', { class: 'tag warn' }, 'Version not installed')),
            h('h1', {}, `Minecraft ${it.mc}`)),
          h('button', { class: 'ip-play', disabled: !it.installed || gameBusy(), onclick: () => ipPlay(it) }, icon('play'), playing ? 'Playing' : 'Play'))),
        h('div', { class: 'ip-stats' },
          ipStat('STATUS', status), ipStat('LAST PLAYED', it.lastPlayed ? instDay(it.lastPlayed) : 'Never played'),
          ipStat('PLAYTIME', ip.play == null ? '...' : homeDur(ip.play)),
          h('div', { class: 'ip-stat-btns' },
            h('button', { class: 'btn', onclick: () => { location.hash = '#settings'; } }, icon('sliders'), 'Instance Settings'),
            h('button', { class: 'ip-ico', id: 'ip-more', 'aria-label': 'More', 'aria-haspopup': 'menu', title: 'More', onclick: () => ipMoreMenu(it) }, icon('more')))),
        h('div', { class: 'ip-tabs', role: 'tablist', 'aria-label': 'Instance content' }, ...IP_TABS.map(([id, label]) => h('button', {
          class: 'ip-tab', role: 'tab', id: `ip-tab-${id}`, 'aria-selected': String(ip.tab === id), 'aria-controls': 'ip-panel', tabindex: ip.tab === id ? '0' : '-1', onclick: () => setTab(id),
          onkeydown: (e) => { const i = IP_TABS.findIndex((t) => t[0] === id); const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null; if (n != null) { e.preventDefault(); setTab(IP_TABS[(n + IP_TABS.length) % IP_TABS.length][0]); setTimeout(() => { const b = document.getElementById(`ip-tab-${ip.tab}`); if (b) b.focus(); }, 0); } },
        }, label))),
        h('div', { class: 'ip-panel', id: 'ip-panel', role: 'tabpanel', 'aria-labelledby': `ip-tab-${ip.tab}` }, tabBody)),
      h('aside', { class: 'ip-right' }, ipNews(), ipSideCard(it))));
}
