/* Search or jump to (Ctrl+K / Cmd+K). Pages, the "New instance" action and the instances you already have. Nothing is fetched. */
const palette = { el: null, items: [], idx: 0, prev: null };

function paletteItems() {
  const out = [];
  const pages = [['home', 'Home'], ['versions', 'Versions'], ['instances', 'Instances'], ['mods', 'Mods'], ['skins', 'Skins and capes'], ['settings', 'Settings'],
    ['accounts', 'Accounts'], ['servers', 'Server Manager'], ['performance', 'Performance'], ['crash', 'Crash Analyzer'], ['about', 'About Renzo Client']];
  for (const [id, label] of pages) out.push({ kind: 'Page', label, icon: id === 'skins' ? 'user' : 'arrow', run: () => { location.hash = `#${id}`; } });
  out.push({ kind: 'Action', label: 'New instance', icon: 'plus', run: () => { newInstanceDialog(); } });
  for (const it of (typeof homeInst !== 'undefined' && homeInst.list) || []) {
    out.push({ kind: 'Instance', label: `${it.mc} ${it.loader === 'fabric' ? 'Fabric' : it.loader === 'vanilla' ? 'Vanilla' : it.loader}`, icon: 'instances', run: () => { location.hash = '#instances'; if (typeof ipOpen === 'function') ipOpen(it.key); } });
  }
  return out;
}

function paletteClose() {
  if (!palette.el) return;
  palette.el.remove(); palette.el = null;
  if (palette.prev && palette.prev.focus) palette.prev.focus();
}

function paletteOpen() {
  if (palette.el) { paletteClose(); return; }
  palette.prev = document.activeElement;
  palette.items = paletteItems();
  palette.idx = 0;
  const list = h('div', { class: 'pal-list', role: 'listbox', 'aria-label': 'Results' });
  const input = h('input', { class: 'pal-input', type: 'text', placeholder: 'Search or jump to...', 'aria-label': 'Search or jump to', autocomplete: 'off', spellcheck: 'false' });
  let shown = [];
  const run = (it) => { paletteClose(); if (it) it.run(); };
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    shown = palette.items.filter((it) => !q || it.label.toLowerCase().includes(q) || it.kind.toLowerCase().includes(q)).slice(0, 40);
    if (palette.idx >= shown.length) palette.idx = Math.max(0, shown.length - 1);
    list.replaceChildren(...(shown.length ? shown.map((it, i) => h('button', {
      class: `pal-item${i === palette.idx ? ' sel' : ''}`, role: 'option', 'aria-selected': String(i === palette.idx), onclick: () => run(it), onmousemove: () => { if (palette.idx !== i) { palette.idx = i; draw(); } },
    }, icon(it.icon), h('span', {}, it.label), h('small', {}, it.kind))) : [h('p', { class: 'pal-empty' }, 'Nothing matches.')]));
  };
  input.addEventListener('input', () => { palette.idx = 0; draw(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); palette.idx = Math.min(shown.length - 1, palette.idx + 1); draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); palette.idx = Math.max(0, palette.idx - 1); draw(); }
    else if (e.key === 'Enter') { e.preventDefault(); run(shown[palette.idx]); }
  });
  const back = h('div', { class: 'pal-back', onclick: (e) => { if (e.target === back) paletteClose(); } },
    h('div', { class: 'pal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Search or jump to' }, input, list, h('div', { class: 'pal-foot' }, h('span', {}, 'Up/Down to move'), h('span', {}, 'Enter to open'), h('span', {}, 'Esc to close'))));
  palette.el = back;
  document.body.append(back);
  draw();
  input.focus();
}

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); paletteOpen(); }
  else if (e.key === 'Escape' && palette.el) { e.preventDefault(); paletteClose(); }
}, true);
