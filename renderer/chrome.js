// Sidebar chrome: skin avatar tile + account panel, Home/new-instance/settings buttons, "New instance" dialog and the Home skin card.
// Loaded before app.js; uses its helpers (h, icon, state, store, render, currentProfile, skinFor, ...) at call time.
'use strict';

const chromeUi = { open: false };

/* ---------- Skin head (face + hat layer from the real skin file) ---------- */
const chromeImgs = {};
function chromeImage(url) {
  if (!chromeImgs[url]) { const im = new Image(); im.src = url; chromeImgs[url] = im; }
  return chromeImgs[url];
}

function skinHead(p, px) {
  const wrap = h('span', { class: 'sk-head' });
  wrap.style.width = `${px}px`;
  wrap.style.height = `${px}px`;
  const skin = skinFor(p);
  if (!skin) { wrap.classList.add('none'); wrap.append(p ? p.name[0].toUpperCase() : '?'); return wrap; }
  const c = document.createElement('canvas');
  c.width = 8; c.height = 8;
  c.setAttribute('aria-hidden', 'true');
  const draw = (im) => {
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, 8, 8);
    g.drawImage(im, 8, 8, 8, 8, 0, 0, 8, 8);   // face
    g.drawImage(im, 40, 8, 8, 8, 0, 0, 8, 8);  // hat layer
  };
  const im = chromeImage(skin.url);
  if (im.complete && im.naturalWidth) draw(im); else im.addEventListener('load', () => draw(im), { once: true });
  wrap.append(c);
  return wrap;
}

/* ---------- Title-bar account chip and the left rail ---------- */
function chromeAvatarTile() {
  const cur = currentProfile();
  const chip = h('button', {
    class: `who acct-tile${chromeUi.open ? ' open' : ''}${cur ? '' : ' empty'}`, id: 'acct-tile', 'aria-haspopup': 'dialog', 'aria-expanded': String(chromeUi.open),
    'aria-label': cur ? `Account: ${cur.name}` : 'Create an account', title: cur ? cur.name : 'Create an account',
    onclick: () => { if (!currentProfile()) { addProfile(); return; } chromeUi.open = !chromeUi.open; render(); },
  }, cur ? skinHead(cur, 28) : h('span', { class: 'who-plus' }, icon('plus')),
  h('span', { class: 'who-tx' }, h('small', {}, cur ? 'Offline account' : 'No account'), h('b', {}, cur ? cur.name : 'Add account')),
  icon('chevron'));
  return chip;
}

/** Left rail: every entry is an icon with its label underneath, like the reference launcher. */
function chromeRail(current, items) {
  const link = (id, label, ic) => h('a', { class: 'rail-item', href: `#${id}`, 'aria-current': current === id ? 'page' : false, title: label }, icon(ic), h('span', {}, label));
  return [
    ...items.map((n) => link(n.id, n.id === 'home' ? 'Play' : n.short, n.id === 'home' ? 'play' : n.icon)),
    h('div', { class: 'rail-bottom' },
      h('button', { class: 'rail-item', 'aria-label': 'New instance', title: 'New instance', onclick: newInstanceDialog }, icon('plus'), h('span', {}, 'New')),
      link('settings', 'Settings', 'gear')),
  ];
}

/* ---------- Account panel ---------- */
function chromeAcctRow(p, active) {
  return h('div', { class: `acct-row${active ? ' active' : ''}` },
    h('span', { class: 'acct-face' }, skinHead(p, 40), active ? h('i', { class: 'dot', title: 'Active' }) : null),
    h('span', { class: 'acct-name' }, h('b', {}, p.name), h('small', {}, 'Offline account')),
    active
      ? h('button', { class: 'acct-act', 'aria-label': `Remove account ${p.name}`, title: 'Log out (removes this offline account)', onclick: () => { chromeUi.open = false; deleteProfile(p); } }, icon('logout'))
      : h('button', { class: 'acct-act', 'aria-label': `Switch to ${p.name}`, title: 'Switch to this account', onclick: () => { chromeUi.open = false; selectProfile(p.id); } }, icon('switch')));
}

function renderAcctPanel() {
  const old = document.getElementById('acct-pop');
  if (old) old.remove();
  const cur = currentProfile();
  if (!chromeUi.open || !cur) { chromeUi.open = false; return; }
  const others = state.profiles.filter((p) => p.id !== cur.id);
  const pop = h('div', { class: 'acct-pop', id: 'acct-pop', role: 'dialog', 'aria-label': 'Accounts' },
    chromeAcctRow(cur, true),
    others.length ? h('div', { class: 'acct-head' }, 'OTHER ACCOUNTS') : null,
    ...others.map((p) => chromeAcctRow(p, false)),
    h('button', { class: 'acct-add', onclick: () => { chromeUi.open = false; render(); addProfile(); } }, icon('plus'), 'Add account'));
  const tile = document.getElementById('acct-tile');
  if (tile) { const r = tile.getBoundingClientRect(); pop.style.right = `${Math.max(8, Math.round(innerWidth - r.right))}px`; pop.style.top = `${Math.round(r.bottom + 8)}px`; }
  document.querySelector('.app').append(pop);
}

document.addEventListener('pointerdown', (e) => {
  if (!chromeUi.open) return;
  if (e.target.closest && (e.target.closest('#acct-pop') || e.target.closest('#acct-tile'))) return;
  chromeUi.open = false; render();
}, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && chromeUi.open) { chromeUi.open = false; render(); } });

/* ---------- New instance dialog ---------- */
function chromeVersionGroups() {
  const vs = (state.manifest && state.manifest.versions) || [];
  return [
    ['Releases', vs.filter((v) => v.type === 'release')],
    ['Snapshots', vs.filter((v) => v.type === 'snapshot')],
    ['Older versions', vs.filter((v) => v.type === 'old_beta' || v.type === 'old_alpha')],
  ];
}

function newInstanceDialog() {
  const dlg = instDialog('New instance');
  let loader = 'vanilla';
  const make = async () => {
    const id = select.value;
    if (!id) return;
    dlg.close();
    setLoader(id, loader);
    store.select(id);
    location.hash = '#home';
    await startInstall(id);
    homeInst.at = 0; homeInst.list = null;
    instLoad();
    render();
  };
  const select = h('select', { class: 'input wide', 'aria-label': 'Minecraft version' });
  const note = h('small', { class: 'muted' }, '');
  const chips = h('div', { class: 'chips' });
  const create = h('button', { class: 'btn primary', onclick: make }, 'Create');
  const draw = () => {
    const mk = (id, label, off) => h('button', { class: 'chip', 'aria-pressed': String(loader === id), disabled: off, onclick: () => { loader = id; draw(); } }, label);
    const fi = state.fabricInfo[select.value];
    const fabricOff = !select.value || Boolean(fi && fi.available === false);
    if (loader === 'fabric' && fabricOff) loader = 'vanilla';
    chips.replaceChildren(mk('vanilla', 'Vanilla', false), mk('fabric', 'Fabric', fabricOff));
    note.textContent = fi && fi.available === false ? 'Fabric is not available for this version.' : '';
    create.disabled = !select.value;
  };
  const fill = () => {
    const keep = select.value || store.selectedVersion || (state.manifest && state.manifest.latest.release);
    select.replaceChildren(...chromeVersionGroups().filter(([, l]) => l.length).map(([name, l]) => {
      const g = document.createElement('optgroup'); g.label = name;
      l.forEach((v) => g.append(h('option', { value: v.id }, v.id)));
      return g;
    }));
    if (keep && [...select.options].some((o) => o.value === keep)) select.value = keep;
    draw();
    if (select.value) fetchFabricInfo(select.value).then(draw);
  };
  select.addEventListener('change', () => { draw(); if (select.value) fetchFabricInfo(select.value).then(draw); });
  dlg.body.append(
    h('p', { class: 'muted' }, 'Pick the Minecraft version for the new instance. It is downloaded and installed, then appears with your other instances.'),
    select, chips, note);
  dlg.setButtons(h('button', { class: 'btn', onclick: () => dlg.close() }, 'Cancel'), create);
  if (state.manifest) fill();
  else {
    select.append(h('option', { value: '' }, 'Loading versions...'));
    create.disabled = true;
    window.frost.getVersions(false).then((r) => {
      if (r && r.ok) { state.manifest = r; fill(); } else { note.textContent = `Could not load versions: ${(r && r.error) || 'unknown error'}`; }
    });
  }
  select.focus();
}

/* ---------- Home: skin card (replaces "Your servers") ---------- */
function chromeSkinCard() {
  const cur = currentProfile();
  let body;
  if (!cur) {
    body = [h('p', { class: 'r-empty' }, 'Create an account to set a skin.'), h('button', { class: 'r-wide', onclick: addProfile }, 'Create account')];
  } else {
    const skin = skinFor(cur);
    const p3d = Player3D.build({ skin, model: cur.model, angle: state.angle, cape: capeFor(cur) });
    const stage = h('div', { class: 'p3d-wrap skin-stage', tabindex: '0', role: 'img', 'aria-label': `3D preview of ${cur.name}` }, p3d.el, h('span', { class: 'plate' }));
    makeDraggable(stage, p3d);
    body = [
      h('div', { class: 'skin-row' }, stage,
        h('div', { class: 'skin-info' }, h('b', {}, cur.name), h('small', {}, skin ? `${skin.w}x${skin.h} PNG · ${cur.model === 'slim' ? 'slim' : 'classic'} arms` : 'No skin set yet'))),
      h('button', { class: 'r-wide', onclick: () => importSkin(cur) }, cur.skin ? 'Change skin' : 'Add skin'),
    ];
  }
  return h('section', { class: 'r-card r-skin' }, h('div', { class: 'r-card-in' }, h('h2', {}, icon('skins'), 'Your skin'), ...body));
}
