// Renzo Client Home page. Loaded before app.js and uses its helpers (h, icon, state, store, ...) at call time.
// Everything shown here comes from real launcher state: the selected version, the installed check, Java status,
// the saved server list and an on-demand server check. Nothing is made up.
'use strict';

// Release notes shown in "What's new". Update this list when you publish a new version.
const RENZO_NOTES = [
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

  const hero = h('section', { class: 'r-hero', 'aria-label': 'Launch' },
    renzoImg('hero.webp', 'r-hero-img', 1031, 266),
    h('div', { class: 'r-hero-shade' }),
    h('div', { class: 'r-hero-body' },
      h('div', { class: 'r-hero-title' }, h('span', {}, 'Renzo'), ' ', h('em', {}, 'Client')),
      h('div', { class: 'r-hero-sub' }, sub),
      h('div', { class: 'r-hero-row' },
        h('button', { class: 'r-launch', disabled: busy, onclick: go }, icon('play'), btnText),
        h('button', { class: 'r-pill', onclick: () => { location.hash = '#versions'; }, title: 'Change version' }, icon('layers'), sel || 'No version'),
        h('span', { class: 'r-pill static' }, icon('package'), sel ? loaderLabel(sel) : 'Vanilla'),
        h('span', { class: `r-pill static ${javaStatus().kind}` }, icon('cpu'), javaStatus().text),
      ),
    ),
  );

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
      row('cpu', 'Java', javaStatus().text, '#settings'),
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

  homeLoadServers();
  const list = homeSv.list || [];
  const s = list.find((x) => x.favorite) || list[0] || null;
  const st = s && homeSv.status && homeSv.status.id === s.id ? homeSv.status : null;
  let badge = null;
  let detail = 'Add a server in Server Manager to see it here.';
  if (s) {
    const addr = s.explicitPort ? `${s.host}:${s.port}` : s.host;
    detail = addr;
    if (homeSv.checking) badge = h('span', { class: 'r-badge' }, 'Checking...');
    else if (st) badge = h('span', { class: `r-badge ${st.online ? 'on' : 'off'}` }, st.online ? 'Online' : 'Offline');
  }
  const stText = st && st.online ? [st.players && st.players.online != null ? `${st.players.online}${st.players.max != null ? ` / ${st.players.max}` : ''} players` : null, st.latencyMs ? `${st.latencyMs} ms` : null].filter(Boolean).join(' · ') : st ? (st.error || 'Could not reach the server') : s ? 'Not checked yet' : '';
  const servers = h('section', { class: 'r-card r-servers' },
    h('div', { class: 'r-card-in' },
      h('h2', {}, icon('servers'), 'Your servers', badge),
      h('div', { class: 'r-news-row' },
        renzoImg('server-thumb.webp', 'r-thumb sm', 144, 82),
        h('div', {}, h('b', {}, s ? s.name : homeSv.error ? 'Server list unavailable' : homeSv.list ? 'No servers yet' : 'Loading...'), h('p', {}, detail), stText ? h('small', {}, stText) : null),
      ),
      s ? h('button', { class: 'r-wide', disabled: homeSv.checking, onclick: () => homeCheckServer(s) }, homeSv.checking ? 'Checking...' : 'Check status') : h('a', { class: 'r-wide', href: '#servers' }, 'Open Server Manager'),
    ),
  );

  homeLoadInstances();
  const insts = homeInst.list || [];
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const tile = (it) => {
    const isSel = it.mc === sel && (it.loader === 'fabric') === (loaderFor(it.mc) === 'fabric');
    return h('button', { class: `r-tile${isSel ? ' sel' : ''}`, onclick: () => { if (it.loader === 'fabric' || it.loader === 'vanilla') setLoader(it.mc, it.loader); pickVersion(it.mc); } },
      h('span', { class: 'r-tile-top' }, h('b', {}, it.mc), h('span', { class: 'r-badge' }, it.loader === 'fabric' ? 'Fabric' : it.loader === 'vanilla' ? 'Vanilla' : it.loader)),
      h('span', { class: 'r-tile-ago' }, icon('clock'), homeAgo(it.lastPlayed)),
      h('small', {}, `${plural(it.counts.worlds, 'world')} · ${plural(it.counts.mods, 'mod')}`),
      isSel ? h('span', { class: 'r-tile-sel' }, icon('check'), 'Selected') : null);
  };
  const cont = h('section', { class: 'r-card r-cont' },
    h('div', { class: 'r-card-in' },
      h('h2', {}, icon('clock'), 'Continue playing', h('a', { href: '#instances', class: 'r-more' }, 'All instances ', icon('arrow'))),
      insts.length ? h('div', { class: 'r-tiles' }, ...insts.slice(0, 4).map(tile))
        : h('p', { class: 'r-empty' }, homeInst.list ? 'No instances yet. Install a Minecraft version from Versions and it will show up here.' : 'Loading...')));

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
    h('div', { class: 'r-main' }, hero, installPanel(), gamePanel(), cont, h('div', { class: 'r-two' }, quick, setup)),
    h('div', { class: 'r-side' }, news, servers, playtimeCard, library),
  );
}
