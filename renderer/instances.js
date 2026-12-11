// Instances page: one card per Minecraft version + loader, with backup, restore, open folder, delete.
// Loaded before app.js; uses its helpers (h, toast, state, store, loaderFor, render, refreshInstalled).
'use strict';

const inst = { list: null, loading: false, error: null, sizes: {}, progress: null };
const CAT_INFO = [
  ['worlds', 'Worlds', 'Your saved games'],
  ['mods', 'Mods', 'Mod files and Renzo Client\'s mod list'],
  ['resourcepacks', 'Resource packs', ''],
  ['shaders', 'Shader packs', ''],
  ['settings', 'Settings', 'config folder and options.txt'],
];
const instSize = (b) => (b >= 1073741824 ? `${(b / 1073741824).toFixed(1)} GB` : `${Math.max(0.1, b / 1048576).toFixed(b >= 10485760 ? 0 : 1)} MB`);
const instDay = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? 'unknown' : d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); };

async function instLoad() {
  inst.loading = true; inst.error = null;
  const r = await window.frost.instances.list();
  inst.loading = false;
  if (r.ok) inst.list = r.items; else inst.error = r.error;
  render();
}

async function instShowSize(key) {
  inst.sizes[key] = '...'; render();
  const r = await window.frost.instances.size(key);
  inst.sizes[key] = r.ok ? instSize(r.bytes) : 'unknown';
  render();
}

function instUse(it) {
  state.loaders[it.mc] = it.loader;
  store.saveLoaders(state.loaders);
  store.select(it.mc);
  refreshInstalled(it.mc);
  toast(`Selected Minecraft ${it.mc} · ${it.loader === 'fabric' ? 'Fabric' : 'Vanilla'}.`);
  render();
}

// A small dialog built by hand so it survives page redraws. Returns { close, body, setButtons }.
function instDialog(title, onClose) {
  const prev = document.activeElement;
  const body = h('div', { class: 'dialog-body' });
  const actions = h('div', { class: 'actions end' });
  const back = h('div', { class: 'modal-back', onclick: (e) => { if (e.target === back && !api.locked) api.close(); } },
    h('div', { class: 'modal wide', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('h2', {}, title), body, actions));
  const onKey = (e) => { if (e.key === 'Escape' && !api.locked) { e.preventDefault(); api.close(); } };
  const api = {
    locked: false, body,
    close() { back.remove(); document.removeEventListener('keydown', onKey, true); inst.progress = null; if (prev && prev.focus) prev.focus(); if (onClose) onClose(); },
    setButtons(...btns) { actions.replaceChildren(...btns); },
  };
  document.addEventListener('keydown', onKey, true);
  document.body.append(back);
  return api;
}

function instProgressBar(dlg) {
  const fill = h('div', { class: 'install-fill' });
  const label = h('small', { class: 'muted' }, '');
  const phase = h('div', { class: 'muted' }, 'Starting...');
  const wrap = h('div', { class: 'mr-progress' }, phase, h('div', { class: 'install-bar', role: 'progressbar', 'aria-label': 'Progress' }, fill), label);
  inst.progress = (p) => {
    phase.textContent = p.phase;
    fill.style.width = `${p.bytesTotal ? Math.min(100, (p.bytesDone / p.bytesTotal) * 100) : 0}%`;
    label.textContent = `${p.filesDone} / ${p.filesTotal} files · ${instSize(p.bytesDone)} of ${instSize(p.bytesTotal)}`;
  };
  dlg.body.append(wrap);
  return wrap;
}

function instCheckboxes(choices, defaults) {
  const boxes = choices.map(([id, label, note, count]) => {
    const input = h('input', { type: 'checkbox', checked: defaults.includes(id) });
    return { id, input, row: h('label', { class: 'check-row' }, input, h('span', {}, h('b', {}, label), count !== undefined ? ` (${count})` : '', note ? h('small', { class: 'muted' }, ` ${note}`) : null)) };
  });
  return { rows: boxes.map((b) => b.row), chosen: () => boxes.filter((b) => b.input.checked).map((b) => b.id) };
}

function instBackupDialog(it) {
  const dlg = instDialog(`Back up Minecraft ${it.mc} · ${it.loader === 'fabric' ? 'Fabric' : 'Vanilla'}`);
  const counts = { worlds: it.counts.worlds, mods: it.counts.mods, resourcepacks: it.counts.resourcepacks, shaders: it.counts.shaders };
  const cb = instCheckboxes(CAT_INFO.map(([id, l, n]) => [id, l, n, counts[id]]), CAT_INFO.map((c) => c[0]));
  const result = h('div', { class: 'hint' }, '');
  dlg.body.append(h('p', { class: 'muted' }, 'A backup is a normal .zip file in Renzo Client\'s backups folder. Choose what to include. Screenshots and logs are not included.'), ...cb.rows, result);
  const start = h('button', { class: 'btn primary', onclick: async () => {
    const cats = cb.chosen();
    if (!cats.length) { result.className = 'hint bad'; result.textContent = 'Choose at least one thing to back up.'; return; }
    dlg.locked = true; start.disabled = true; stop.textContent = 'Stop'; cb.rows.forEach((r) => { r.querySelector('input').disabled = true; });
    instProgressBar(dlg);
    const r = await window.frost.instances.backup({ key: it.key, mc: it.mc, categories: cats });
    dlg.locked = false;
    if (r.ok) { dlg.close(); toast(`Backup saved (${instSize(r.size)}, ${r.fileCount} files).`); return; }
    if (r.cancelled) { dlg.close(); toast('Backup stopped. Nothing was left behind.'); return; }
    dlg.close(); toast(`Backup failed: ${r.error}`);
  } }, 'Start backup');
  const stop = h('button', { class: 'btn', onclick: () => { if (dlg.locked) window.frost.install.cancel(); else dlg.close(); } }, 'Cancel');
  dlg.setButtons(stop, start);
  start.focus();
}

async function instRestoreDialog(it, b) {
  const dlg = instDialog('Restore from backup');
  const cb = instCheckboxes(CAT_INFO.filter((c) => b.categories.includes(c[0])).map(([id, l, n]) => [id, l, n]), b.categories);
  dlg.body.append(h('p', {}, h('b', {}, instDay(b.createdAt)), h('span', { class: 'muted' }, ` · ${instSize(b.size)}`)),
    h('p', { class: 'muted' }, 'Choose what to bring back. Your current files of that kind are not deleted: they are moved into a hidden folder inside the instance, and the backup\'s files take their place. Close Minecraft first. You will be asked to confirm.'), ...cb.rows);
  const start = h('button', { class: 'btn primary', onclick: async () => {
    const cats = cb.chosen();
    if (!cats.length) { toast('Choose at least one thing to restore.'); return; }
    dlg.locked = true; start.disabled = true; stop.textContent = 'Stop'; instProgressBar(dlg);
    const r = await window.frost.instances.restore({ key: it.key, name: b.name, categories: cats });
    dlg.locked = false; dlg.close();
    if (r.ok && r.cancelled) return;
    if (r.ok) { toast(`Restored ${r.restored.join(', ')}.${r.keptOldIn ? ` Your previous files are in the hidden folder ${r.keptOldIn}.` : ''}`); instLoad(); }
    else if (r.cancelled) toast('Restore stopped. Nothing was changed.');
    else toast(`Restore failed: ${r.error}`);
  } }, 'Restore...');
  const stop = h('button', { class: 'btn', onclick: () => { if (dlg.locked) window.frost.install.cancel(); else dlg.close(); } }, 'Cancel');
  dlg.setButtons(stop, start);
}

async function instBackupsDialog(it) {
  const dlg = instDialog(`Backups of Minecraft ${it.mc} · ${it.loader === 'fabric' ? 'Fabric' : 'Vanilla'}`);
  const listEl = h('div', { class: 'mr-list' }, h('div', { class: 'skeleton' }));
  dlg.body.append(listEl);
  dlg.setButtons(h('button', { class: 'btn', onclick: () => dlg.close() }, 'Close'));
  const fill = async () => {
    const r = await window.frost.instances.backups(it.key);
    if (!r.ok) { listEl.replaceChildren(h('div', { class: 'note error' }, r.error)); return; }
    if (!r.items.length) { listEl.replaceChildren(h('div', { class: 'note' }, 'No backups yet. Use "Back up" on the instance card.')); return; }
    listEl.replaceChildren(...r.items.map((b) => h('div', { class: 'mr-row' },
      h('div', {}, h('b', {}, instDay(b.createdAt)), h('div', { class: 'muted' }, `${instSize(b.size)}${b.fileCount ? ` · ${b.fileCount} files` : ''}${b.valid ? '' : ' · cannot be read'}`),
        h('div', { class: 'tags' }, ...b.categories.map((c) => h('span', { class: 'tag' }, (CAT_INFO.find((x) => x[0] === c) || [c, c])[1])))),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', disabled: !b.valid, onclick: () => { dlg.close(); instRestoreDialog(it, b); } }, 'Restore...'),
        h('button', { class: 'btn danger', onclick: async () => { const x = await window.frost.instances.deleteBackup({ key: it.key, name: b.name }); if (x.ok && !x.cancelled) { toast('Backup deleted.'); fill(); } else if (!x.ok) toast(x.error); } }, 'Delete')))));
  };
  fill();
}

async function instDelete(it) {
  const r = await window.frost.instances.delete({ key: it.key, mc: it.mc });   // the native dialog inside asks before anything is removed
  if (r.ok && r.cancelled) return;
  if (r.ok) { toast(r.backedUp ? `Instance deleted. Backup saved first: ${r.backedUp}` : 'Instance deleted.'); instLoad(); }
  else if (r.cancelled) toast('Stopped. The instance was not deleted.');
  else toast(`Could not delete: ${r.error}`);
}

window.frost.instances.onProgress((p) => { if (inst.progress) inst.progress(p); });

function instCard(it) {
  const selected = store.selectedVersion === it.mc && loaderFor(it.mc) === it.loader;
  const c = it.counts;
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const size = inst.sizes[it.key];
  return h('article', { class: 'mr-card inst-card' },
    h('div', { class: 'inst-head' }, h('b', {}, `Minecraft ${it.mc}`), h('span', { class: `tag ${it.loader === 'fabric' ? 'ok' : ''}` }, it.loader === 'fabric' ? 'Fabric' : 'Vanilla'),
      selected ? h('span', { class: 'tag' }, 'Selected') : null, it.installed ? null : h('span', { class: 'tag warn' }, 'Version not installed')),
    h('div', { class: 'muted' }, it.hasFolder ? `${plural(c.worlds, 'world')} · ${plural(c.mods, 'mod file')} · ${plural(c.resourcepacks, 'resource pack')} · ${plural(c.shaders, 'shader pack')}` : 'No folder yet. It is created when you play or install something.'),
    h('small', { class: 'muted' }, `${it.lastPlayed ? `Last played ${instDay(it.lastPlayed)}` : 'Never played'}${size ? ` · ${size}` : ''}`),
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary', disabled: !it.installed || selected, onclick: () => instUse(it) }, selected ? 'In use' : 'Use'),
      h('button', { class: 'btn', onclick: () => ipOpen(it.key) }, 'Details'),
      h('button', { class: 'btn', onclick: async () => { const r = await window.frost.instances.open(it.key); if (!r.ok) toast(r.error); } }, 'Open folder'),
      size ? null : h('button', { class: 'btn', disabled: !it.hasFolder, onclick: () => instShowSize(it.key) }, 'Show size')),
    h('div', { class: 'actions' },
      h('button', { class: 'btn', disabled: !it.hasFolder, onclick: () => instBackupDialog(it) }, 'Back up'),
      h('button', { class: 'btn', onclick: () => instBackupsDialog(it) }, 'Backups'),
      h('button', { class: 'btn danger', disabled: !it.hasFolder, onclick: () => instDelete(it) }, 'Delete')));
}

function instancesPage() {
  if (typeof cb !== 'undefined' && cb.open) return contentBrowserPage();
  if (ip.key) { const cur = (inst.list || []).find((x) => x.key === ip.key); if (cur) return instancePage(cur); if (inst.list) ip.key = null; }
  if (!inst.list && !inst.loading && !inst.error) setTimeout(instLoad, 0);
  const head = [h('h1', {}, 'Instances'), h('p', { class: 'sub' }, 'Each Minecraft version and loader has its own folder with its own worlds, mods, packs and settings. Back them up before big changes.')];
  if (inst.error) return h('div', {}, ...head, h('div', { class: 'note error' }, `Could not read instances: ${inst.error}`, h('div', {}, h('button', { class: 'btn', onclick: instLoad }, 'Try again'))));
  if (!inst.list) return h('div', {}, ...head, h('div', { class: 'skeleton' }), h('div', { class: 'skeleton' }));
  return h('div', {}, ...head,
    h('div', { class: 'toolbar' }, h('button', { class: 'btn', onclick: instLoad }, 'Refresh')),
    inst.list.length ? h('div', { class: 'mr-grid' }, ...inst.list.map(instCard))
      : h('div', { class: 'note' }, 'No instances yet. Install a Minecraft version on the Versions page and it shows up here.'));
}
