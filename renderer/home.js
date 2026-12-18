// Renzo Client Home page. Loaded before app.js and uses its helpers (h, icon, state, store, ...) at call time.
// Everything shown here comes from real launcher state: the selected version, the installed check, Java status,
// the saved server list and an on-demand server check. Nothing is made up.
'use strict';

// Release notes shown in "What's new". Update this list when you publish a new version.
const RENZO_NOTES = [
  { version: '0.1.30', title: 'Renzo Client v0.1.30', text: 'New Freelook module in the Renzo menu (Player): hold a key (Left Alt by default) to look around with a smooth camera without turning your character. Settings: smoothness, hold/toggle, third person.' },
  { version: '0.1.29', title: 'Renzo Client v0.1.29', text: 'Discord status no longer shows your in-game name. The side badge is the server icon, or the Minecraft grass block when the server has no icon.' },
  { version: '0.1.28', title: 'Renzo Client v0.1.28', text: 'Discord status: the Minecraft badge now also shows while you are in the main menu.' },
  { version: '0.1.27', title: 'Renzo Client v0.1.27', text: 'Discord status wording now reads like a launcher status: "Playing Singleplayer" or "Playing <server>", then "On Minecraft <version> · <your name>".' },
  { version: '0.1.26', title: 'Renzo Client v0.1.26', text: 'Discord status: the Renzo logo is now always the big picture; the server icon (or the Minecraft logo) sits next to it as the small badge.' },
  { version: '0.1.25', title: 'Renzo Client v0.1.25', text: 'Better Discord status: shows the server you are playing on (with its icon when it has one, otherwise the Minecraft logo), your in-game name, and a button to join the Renzo Discord. Needs the Renzo mod to know the server.' },
  { version: '0.1.24', title: 'Renzo Client v0.1.24', text: 'Smoother launcher: no more flicker when the page refreshes (the fade-in only plays when you change page), fewer redraws at startup and when the game status changes, and lighter long lists.' },
  { version: '0.1.23', title: 'Renzo Client v0.1.23', text: 'The Renzo mod now also builds for Minecraft 26.1 (26.1, 26.1.1, 26.1.2), which uses Mojang names and Java 25.' },
  { version: '0.1.22', title: 'Renzo Client v0.1.22', text: 'The Renzo mod is now built for every Minecraft 1.21.x version (1.21 to 1.21.11) where it compiles.' },
  { version: '0.1.21', title: 'Renzo Client v0.1.21', text: 'FPS graph on the Performance page: the Renzo mod records your real average FPS every 10 seconds of play, and the launcher draws it with a marker for FPS Boost and the before and after averages.' },
  { version: '0.1.20', title: 'Renzo Client v0.1.20', text: 'Main menu: the Renzo logo and name now sit right above the buttons (like the reference), and the Discord card text is one clean line.' },
  { version: '0.1.19', title: 'Renzo Client v0.1.19', text: 'Main menu: black glass buttons (purple border only on hover) and a bigger Renzo logo.' },
  { version: '0.1.18', title: 'Renzo Client v0.1.18', text: 'Main menu: back to the snowy aurora background (the vanilla panorama is gone again); the new layout, purple buttons and logos stay.' },
  { version: '0.1.17', title: 'Renzo Client v0.1.17', text: 'Main menu: the Discord logo and the Renzo logo are now drawn in the right place (they were shifted up).' },
  { version: '0.1.16', title: 'Renzo Client v0.1.16', text: 'In-game main menu: the background is now Minecraft\'s real rotating 3D panorama (no picture), darker violet glass buttons, and your player name chip at the top right.' },
  { version: '0.1.15', title: 'Renzo Client v0.1.15', text: 'Main menu restyled like FASTCLIENT: purple buttons, clean Inter font, the Renzo logo and name on top without the Minecraft logo. Linux files are included again.' },
  { version: '0.1.14', title: 'Renzo Client v0.1.14', text: 'New in-game main menu layout (mod 0.9.0): Singleplayer, Multiplayer, Realms and Mods, a Discord card, Options and the Renzo menu at the top right, Quit Game at the bottom, and a slowly drifting aurora background.' },
  { version: '0.1.13', title: 'Renzo Client v0.1.13', text: 'FPS Boost now has an optional Windows boost: while Minecraft runs it uses the High performance power plan (the old plan returns when the game closes) and tells Windows to use the strong GPU for it. One click undo, no restart, no admin rights. Also: buttons to open the official NVIDIA, AMD and Intel driver pages, and cape import now lives in Skins > Capes.' },
  { version: '0.1.12', title: 'Renzo Client v0.1.12', text: 'The right Java is now downloaded together with every Minecraft version you install (checked download, kept for next time), so there is nothing to set up. The manual Java picker is gone from Settings and Home.' },
  { version: '0.1.11', title: 'Renzo Client v0.1.11', text: 'New FPS Boost button (Home shortcut and Performance page): lowers costly game settings with an undo backup and picks Sodium, Lithium, FerriteCore, Entity Culling, ImmediatelyFast and ModernFix for you to review and install. Chat is not touched.' },
  { version: '0.1.10', title: 'Renzo Client v0.1.10', text: 'Cleaner in-game main menu: a dark purple header card with the logo and tagline, flat buttons that light up purple only on hover or keyboard focus, clear focus ring, matching icons and tidier footer spacing.' },
  { version: '0.1.9', title: 'Renzo Client v0.1.9', text: 'Fixes the in-game main menu: Multiplayer no longer opens Realms or Mods by mistake, the Mod Menu "Mods" button is back, and the menu uses fewer draw calls so clicks respond faster.' },
  { version: '0.1.8', title: 'Renzo Client v0.1.8', text: 'Content browser for mods, resource packs, shaders and data packs (Modrinth and CurseForge), Update all mods, export an instance as a Modrinth or CurseForge modpack, a new Home with the snowy aurora background and a cape button, and a Renzo main menu in game (needs the mod 0.8.0).' },
  { version: '0.1.6', title: 'Renzo Client v0.1.6', text: 'One-click Windows installer: run it once and Renzo Client installs for you (no admin rights, no wizard), opens right away and adds a desktop shortcut.' },
  { version: '0.1.5', title: 'Renzo Client v0.1.5', text: 'More FPS without mods: Fast mode now also gives the game a higher CPU priority, uses compact objects on Java 25 and turns on threaded OpenGL on Linux. Also includes the Ubuntu .deb self-update, newest Fabric loader and automatic Java updates.' },
  { version: '0.1.4', title: 'Renzo Client v0.1.4', text: 'Ubuntu .deb installs can now update themselves: the launcher finds a newer release, downloads it, checks it and installs it with your system password prompt. Click the version number in the sidebar to check any time.' },
  { version: '0.1.3', title: 'Renzo Client v0.1.3', text: 'The Renzo mod is now built for Minecraft 1.21.11, 1.21.10 and 1.21.9, and the right one is installed on Fabric launch. Animated capes: import a PNG with frames stacked top to bottom, preview it in 3D and set the speed (in Minecraft the first frame shows for now). Newest Minecraft (26.x) can be installed and launched, Fabric launches update the loader to the newest stable one, and Java is kept up to date automatically (Java 25 for new versions, rechecked weekly). Backup cancel no longer leaves a half-written file.' },
  { version: '0.1.2', title: 'Renzo Client v0.1.2', text: 'Fabric launches now install the Renzo mod (Right Shift menu) that matches your Minecraft 1.21.x version, plus Fabric API, automatically. New instance page with Content, Worlds, Gallery and Files tabs.' },
  { version: '0.1.1', title: 'Renzo Client v0.1.1', text: 'New account panel on the avatar, a skin card on Home, icon-only Home button, and New instance and Settings buttons at the bottom of the sidebar.' },
  { version: '0.1.0', title: 'Renzo Client', text: 'Auto-updates, one-click Modrinth modpack install, and Fabric API plus the Renzo mod set up when you launch with Fabric.' },
];

const homePt = { data: null, at: 0, loading: false };

async function homeLoadPlaytime() {
  if (homePt.loading || (homePt.data && Date.now() - homePt.at < 20000)) return;
  homePt.loading = true; homePt.at = Date.now();
  const r = await window.frost.playtime.get();
  homePt.loading = false; homePt.at = Date.now();
  homePt.data = r && r.ok ? r : { totalSec: 0, weekSec: 0, sessions: 0, longestSec: 0, days: [], playingNow: false };
  render();
}

function homeDur(sec) {
  const m = Math.floor(sec / 60);
  if (m < 1) return sec > 0 ? '<1 min' : '0 min';
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

const homeInst = { list: null, at: 0, loading: false };

async function homeLoadInstances() {
  if (homeInst.loading || (homeInst.list && Date.now() - homeInst.at < 20000)) return;
  homeInst.loading = true; homeInst.at = Date.now();
  const r = await window.frost.instances.list();
  homeInst.loading = false; homeInst.at = Date.now();
  homeInst.list = r && r.ok ? r.items : [];
  render();
}

function homeAgo(iso) {
  const t = Date.parse(iso || '');
  if (!t) return 'Never played';
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (m < 1) return 'Played just now';
  if (m < 60) return `Played ${m} min ago`;
  if (m < 1440) return `Played ${Math.round(m / 60)} h ago`;
  const d = Math.round(m / 1440);
  return d === 1 ? 'Played yesterday' : `Played ${d} days ago`;
}

const homeSv = { list: null, error: null, status: null, checking: false };

async function homeLoadServers() {
  if (homeSv.list || homeSv.loading) return;
  homeSv.loading = true;
  const r = await window.frost.servers.list();
  homeSv.loading = false;
  if (r && r.ok) homeSv.list = r.servers; else homeSv.error = (r && r.error) || 'Could not read the server list.';
  render();
}

async function homeCheckServer(s) {
  homeSv.checking = true; render();
  const r = await window.frost.servers.ping({ id: s.id });
  homeSv.checking = false;
  homeSv.status = r && r.ok ? { id: s.id, ...r.status } : { id: s.id, online: false, error: r && r.error };
  render();
}

function renzoImg(file, cls, w, h2) {
  const i = h('img', { src: `../assets/renzo/${file}`, alt: '', class: cls, draggable: 'false', decoding: 'async' });
  if (w) i.setAttribute('width', String(w));
  if (h2) i.setAttribute('height', String(h2));
  return i;
}

function homeGreeting(prof) {
  const hr = new Date().getHours();
  const part = hr < 5 ? 'Late night session' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  return `${part}, ${prof ? prof.name : 'player'}`;
}

// Community Discord invite. The card opens it in the user's browser (only discord.gg / discord.com https links are allowed, see links.js).
const RENZO_DISCORD = 'https://discord.gg/KSjCUWbBGz';

function homeDiscord() {
  const ic = h('span', { class: 'r-dc-ic' }, h('img', { class: 'r-dc-logo', src: '../assets/renzo/discord.png', alt: '', draggable: 'false' }));
  const body = [ic,
    h('span', { class: 'r-dc-tx' }, h('b', {}, 'Discord'), h('small', {}, RENZO_DISCORD ? 'Join the Renzo community' : 'Invite link coming soon')),
    h('span', { class: 'r-dc-join' }, 'Join')];
  if (!RENZO_DISCORD) return h('div', { class: 'r-discord off', 'aria-disabled': 'true' }, ...body);
  return h('button', { class: 'r-discord', 'aria-label': 'Join the Renzo Discord', title: RENZO_DISCORD, onclick: async () => { const r = await window.frost.openLink(RENZO_DISCORD); if (r && r.ok === false) toast(r.error || 'Could not open the link.'); } }, ...body);
}

const homeUi = { drop: false };
document.addEventListener('pointerdown', (e) => {
  if (!homeUi.drop) return;
  if (e.target.closest && e.target.closest('.r-split')) return;
  homeUi.drop = false; render();
}, true);

/* The big launch card: greeting, title, chips, split Launch button, instance tiles, and your skin standing next to it. */
function homeStage({ sel, prof, installed, busy, go, btnText, insts }) {
  const ptile = (it) => {
    const isSel = it.mc === sel && (it.loader === 'fabric') === (loaderFor(it.mc) === 'fabric');
    const ld = it.loader === 'fabric' ? 'Fabric' : it.loader === 'vanilla' ? 'Vanilla' : it.loader;
    return h('button', { class: `r-ptile${isSel ? ' sel' : ''}`, 'aria-pressed': String(isSel), title: 'Use this instance', onclick: () => { if (it.loader === 'fabric' || it.loader === 'vanilla') setLoader(it.mc, it.loader); pickVersion(it.mc); } },
      h('span', { class: 'r-pt-ic' }, icon('package')), h('span', { class: 'r-pt-tx' }, h('b', {}, it.mc), h('small', {}, `${ld} · ${homeAgo(it.lastPlayed)}`)), isSel ? icon('check') : null);
  };
  const ready = Boolean(sel && installed && !busy);
  const label = ready ? 'Launch game' : btnText;
  const gb = state.settings && state.settings.memoryMB ? `${(state.settings.memoryMB / 1024).toFixed(1)} GB` : null;
  const sub = !sel ? 'Pick a Minecraft version' : !installed ? `Renzo ${sel} · not installed yet` : busy ? 'Minecraft is running' : `Renzo ${sel} · ${loaderLabel(sel)} ${sel}`;
  const dropItem = (name, text, fn) => h('button', { class: 'r-drop-item', role: 'menuitem', onclick: () => { homeUi.drop = false; fn(); render(); } }, icon(name), text);
  const cur = sel && insts.find((it) => it.mc === sel);
  const split = h('div', { class: 'r-split' },
    h('button', { class: 'r-launch2', disabled: busy, onclick: go },
      h('span', { class: 'r-l2-ic' }, icon('play')), h('span', { class: 'r-l2-tx' }, h('b', {}, label.toUpperCase()), h('small', {}, sub))),
    h('button', { class: 'r-l2-more', 'aria-label': 'More launch options', 'aria-expanded': String(homeUi.drop), 'aria-haspopup': 'menu', onclick: () => { homeUi.drop = !homeUi.drop; render(); } }, icon('chevron')),
    homeUi.drop ? h('div', { class: 'r-drop', role: 'menu' },
      dropItem('layers', 'Change version', () => { location.hash = '#versions'; }),
      cur ? dropItem('instances', 'Open instance page', () => { location.hash = '#instances'; ipOpen(cur.key); }) : null,
      dropItem('plus', 'New instance', () => newInstanceDialog())) : null);

  const skin = !prof
    ? h('div', { class: 'r-stage-skin empty' }, h('button', { class: 'r-pill', onclick: addProfile }, icon('plus'), 'Create account'))
    : (() => {
      const p3d = Player3D.build({ skin: skinFor(prof), model: prof.model, angle: state.angle, cape: capeFor(prof) });
      const stg = h('div', { class: 'p3d-wrap r-stage-p3d', tabindex: '0', role: 'img', 'aria-label': `3D preview of ${prof.name}` }, p3d.el, h('span', { class: 'plate' }));
      makeDraggable(stg, p3d);
      return h('div', { class: 'r-stage-skin' }, h('span', { class: 'r-nameplate' }, prof.name), stg);
    })();

  return h('section', { class: 'r-stage', 'aria-label': 'Launch' },
    renzoImg('hero.webp', 'r-hero-img', 1031, 266),
    h('div', { class: 'r-hero-shade' }),
    h('div', { class: 'r-stage-main' },
      h('div', { class: 'r-hero-hello' }, homeGreeting(prof)),
      h('div', { class: 'r-stage-title' }, sel ? `Renzo ${sel}` : 'Renzo Client'),
      h('div', { class: 'r-chips' },
        h('button', { class: 'r-chip2', title: 'Change version', onclick: () => { location.hash = '#versions'; } }, icon('package'), sel ? `${loaderLabel(sel)} ${sel}` : 'No version'),
        gb ? h('span', { class: 'r-chip2 static' }, icon('memory'), gb) : null),
      split,
      h('a', { class: 'r-manage', href: '#mods' }, icon('package'), 'Manage mods & packs'),
      h('div', { class: 'r-ptiles' },
        ...insts.slice(0, 2).map(ptile),
        h('button', { class: 'r-ptile add', onclick: () => newInstanceDialog() }, icon('plus'), 'New instance'))),
    skin);
}

function renzoHome() {
  const sel = store.selectedVersion;
  const prof = currentProfile();
  const installed = Boolean(sel && state.installed[ik(sel)] === true);
  const go = () => {
    if (!sel) { location.hash = '#versions'; return; }
    if (!installed) { startInstall(sel); return; }
    if (!prof) { toast('Create a local profile first.'); location.hash = '#skins'; return; }
    if (gameBusy()) { toast('Minecraft is already running or starting.'); return; }
    launchGame();
  };
  const busy = gameBusy();
  const sub = !sel ? 'Choose a Minecraft version first' : !installed ? `Minecraft ${sel} · ${loaderLabel(sel)} · not installed yet` : busy ? 'Minecraft is running' : `Minecraft ${sel} · ${loaderLabel(sel)} · ready to play`;
  const btnText = !sel ? 'Choose version' : !installed ? 'Install' : busy ? 'Running' : 'Launch Minecraft';

  const shortcut = (hash, name, label) => h('a', { class: 'r-short', href: hash }, icon(name), h('span', {}, label));
  const recents = store.recents.filter((id) => id !== sel).slice(0, 3);
  const quick = h('section', { class: 'r-card r-quick' },
    renzoImg('landscape.webp', 'r-card-bg', 372, 159),
    h('div', { class: 'r-card-in' },
      h('h2', {}, icon('zap'), 'Quick Play'),
      h('div', { class: 'r-shorts' }, shortcut('#versions', 'versions', 'Versions'), shortcut('#instances', 'instances', 'Instances'), shortcut('#mods', 'mods', 'Mods'), shortcut('#servers', 'servers', 'Servers')),
      recents.length ? h('div', { class: 'r-recent' }, h('small', {}, 'Recent versions'), ...recents.map((id) => h('button', { class: 'r-chip', onclick: () => pickVersion(id) }, id))) : null,
    ),
  );

  const gb = state.info && state.info.totalMemMB ? `${(state.info.totalMemMB / 1024).toFixed(1)} GB` : 'unknown';
  const row = (name, label, value, hash) => h('a', { class: 'r-row', href: hash }, icon(name), h('span', {}, label), h('b', {}, value));
  const setup = h('section', { class: 'r-card r-setup' },
    renzoImg('enderman.webp', 'r-card-bg end', 301, 159),
    h('div', { class: 'r-card-in' },
      h('h2', {}, icon('settings'), 'Your setup'),
      row('memory', 'Game memory', state.settings ? `${(state.settings.memoryMB / 1024).toFixed(1)} GB of ${gb}` : `${gb} installed`, '#settings'),
      row('user', 'Profile', prof ? prof.name : 'None yet', '#skins'),
    ),
  );

  const note = RENZO_NOTES.find((n) => state.info && n.version === state.info.version) || RENZO_NOTES[0];
  const news = h('section', { class: 'r-card r-news' },
    h('div', { class: 'r-card-in' },
      h('h2', {}, icon('megaphone'), "What's new", h('a', { href: '#about', class: 'r-more' }, 'About ', icon('arrow'))),
      h('div', { class: 'r-news-row' },
        renzoImg('update-thumb.webp', 'r-thumb', 176, 131),
        h('div', {}, h('b', {}, `${note.title} v${note.version}`), h('p', {}, note.text)),
      ),
    ),
  );

  homeLoadInstances();
  const insts = homeInst.list || [];
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const stage = homeStage({ sel, prof, installed, busy, go, btnText, insts });

  homeLoadPlaytime();
  const pt = homePt.data;
  const maxDay = pt ? Math.max(1, ...pt.days.map((d) => d.sec)) : 1;
  const dayName = (iso) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(`${iso}T12:00:00`).getDay()];
  const bars = pt && pt.days.length ? h('div', { class: 'r-bars', role: 'img', 'aria-label': 'Playtime in the last 7 days' },
    ...pt.days.map((d) => { const fill = h('i', {}); fill.style.height = `${d.sec ? Math.max(6, Math.round(d.sec / maxDay * 100)) : 3}%`; return h('span', { class: d.sec ? 'on' : '', title: `${d.date}: ${homeDur(d.sec)}` }, fill, h('small', {}, dayName(d.date))); })) : null;
  const playtimeCard = h('section', { class: 'r-card r-play' },
    h('div', { class: 'r-card-in' },
      h('h2', {}, icon('clock'), 'Playtime', pt && pt.playingNow ? h('span', { class: 'r-badge on' }, 'Playing now') : null),
      ...(!pt ? [h('p', { class: 'r-empty' }, 'Loading...')] : [
        h('div', { class: 'r-big' }, homeDur(pt.totalSec), h('small', {}, 'total')),
        bars,
        h('div', { class: 'r-mini' }, h('span', {}, h('b', {}, homeDur(pt.weekSec)), 'last 7 days'), h('span', {}, h('b', {}, String(pt.sessions)), pt.sessions === 1 ? 'session' : 'sessions'), h('span', {}, h('b', {}, homeDur(pt.longestSec)), 'longest')),
        pt.sessions === 0 ? h('p', { class: 'r-empty' }, 'Starts counting from your next game.') : null,
      ])));

  const sum = (k) => insts.reduce((n, it) => n + (it.counts ? it.counts[k] : 0), 0);
  const stat = (name, k, label) => h('a', { class: 'r-stat', href: k === 'worlds' || k === 'mods' ? (k === 'mods' ? '#mods' : '#instances') : '#mods' }, icon(name), h('b', {}, String(sum(k))), h('span', {}, label));
  const library = h('section', { class: 'r-card r-lib' },
    h('div', { class: 'r-card-in' },
      h('h2', {}, icon('instances'), 'Your library'),
      h('div', { class: 'r-stats' }, stat('worlds', 'worlds', 'Worlds'), stat('mods', 'mods', 'Mods'), stat('resourcepacks', 'resourcepacks', 'Resource packs'), stat('shaders', 'shaders', 'Shaders'))));

  return h('div', { class: 'r-home' },
    h('div', { class: 'r-main' }, stage, installPanel(), gamePanel(), h('div', { class: 'r-two' }, quick, setup)),
    h('div', { class: 'r-side' }, homeDiscord(), news, playtimeCard, library),
  );
}
