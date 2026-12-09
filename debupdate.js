'use strict';
// Update for the Linux .deb install. electron-updater cannot do this (a .deb needs the system package manager), so:
//   1. ask GitHub (public API, the same repo the installers come from) for the newest release,
//   2. download RenzoClient.deb only from GitHub hosts and check it against the sha256 GitHub publishes for that file,
//   3. install it with `pkexec apt-get install` (the normal system password prompt, no shell, the path is a plain argument),
//   4. restart the launcher.
// Nothing here can stop the launcher from starting: every problem becomes a state the update pill shows.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const API_HOST = 'api.github.com';
const DL_HOSTS = ['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'];
const NAME_RE = /^[A-Za-z0-9._-]{1,100}$/;
const hostOk = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && DL_HOSTS.some((h) => x.hostname === h || x.hostname.endsWith(`.${h}`)); } catch { return false; } };

// Only a packaged Linux app that is NOT an AppImage and lives under /opt or /usr is a .deb install.
function isDebInstall(app, env = process.env, platform = process.platform, exe = process.execPath) {
  return Boolean(app && app.isPackaged && platform === 'linux' && !env.APPIMAGE && /^\/(opt|usr)\//.test(String(exe)));
}

// "v0.1.3" -> [0,1,3]; null if it is not a plain version.
function parseVer(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v || '').trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
function newer(a, b) { const x = parseVer(a), y = parseVer(b); if (!x || !y) return false; for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; }

// Where releases live: electron-builder writes owner/repo into resources/app-update.yml. Falls back to the known repo.
function readRepo(resourcesPath, fallback = { owner: 'uv51673-collab', repo: 'renzo-client' }) {
  try {
    const t = fs.readFileSync(path.join(resourcesPath, 'app-update.yml'), 'utf8');
    const owner = (/^owner:\s*(\S+)/m.exec(t) || [])[1], repo = (/^repo:\s*(\S+)/m.exec(t) || [])[1];
    if (owner && repo && NAME_RE.test(owner) && NAME_RE.test(repo)) return { owner, repo };
  } catch { /* use the fallback */ }
  return fallback;
}

// The .deb of a release plus the sha256 GitHub shows for it. Anything that does not look right means "no update" (never a guess).
function pickAsset(release, { owner, repo }) {
  if (!release || release.draft || release.prerelease || !parseVer(release.tag_name)) return null;
  const a = (release.assets || []).find((x) => x && x.name === 'RenzoClient.deb');
  const sum = a && /^sha256:([0-9a-f]{64})$/.exec(String(a.digest || ''));
  if (!a || !sum || !hostOk(a.browser_download_url)) return null;
  const want = `/${owner}/${repo}/releases/download/`.toLowerCase();
  if (!new URL(a.browser_download_url).pathname.toLowerCase().startsWith(want)) return null;
  return { version: release.tag_name.replace(/^v/, ''), url: a.browser_download_url, sha256: sum[1], size: Number(a.size) || 0 };
}

async function defaultJson(url, userAgent) {
  if (new URL(url).hostname !== API_HOST) throw new Error('Blocked: not the GitHub API.');
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': userAgent, Accept: 'application/vnd.github+json' } });
    if (!res.ok) throw new Error(`GitHub answered HTTP ${res.status}.`);
    return await res.json();
  } finally { clearTimeout(timer); }
}

async function defaultDownload(url, dest, { userAgent, onProgress }) {
  let cur = url;
  for (let hop = 0; hop < 5; hop++) {
    if (!hostOk(cur)) throw new Error('Blocked: the download is not on an official GitHub address.');
    const res = await fetch(cur, { redirect: 'manual', headers: { 'User-Agent': userAgent } });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { cur = new URL(res.headers.get('location'), cur).toString(); continue; }
    if (!res.ok || !res.body) throw new Error(`Download failed (HTTP ${res.status}).`);
    const total = Number(res.headers.get('content-length')) || 0;
    const hash = crypto.createHash('sha256'); const out = fs.createWriteStream(dest); let got = 0;
    for await (const chunk of res.body) {
      hash.update(chunk); got += chunk.length;
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
      if (onProgress && total) onProgress(got / total);
    }
    await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
    return hash.digest('hex');
  }
  throw new Error('Too many redirects.');
}

// pkexec shows the system password dialog. 126 / 127 = dismissed, not allowed or not installed.
function defaultInstall(file) {
  return new Promise((resolve) => {
    execFile('pkexec', ['apt-get', 'install', '-y', file], { timeout: 600000, windowsHide: true, maxBuffer: 1024 * 1024 }, (err) => {
      if (!err) return resolve({ ok: true });
      if (err.code === 'ENOENT') return resolve({ ok: false, noPkexec: true });
      resolve({ ok: false, cancelled: err.code === 126 || err.code === 127, error: String(err.message || err).slice(0, 200) });
    });
  });
}

function createDebUpdater({ version, dir, repo, userAgent = 'RenzoClient', send = () => {}, fetchJson = defaultJson, download = defaultDownload, install = defaultInstall, relaunch = () => {}, openFolder = () => {} }) {
  let state = { status: 'idle', current: version, mode: 'auto' };
  let asset = null, busy = false;
  const set = (s) => { state = { current: version, mode: 'auto', ...s }; try { send(state); } catch { /* window gone */ } return state; };

  async function check(manual) {
    if (busy) return state;
    if (manual) set({ status: 'checking', manual: true });
    try {
      const rel = await fetchJson(`https://${API_HOST}/repos/${repo.owner}/${repo.repo}/releases/latest`, userAgent);
      const a = pickAsset(rel, repo);
      if (a && newer(a.version, version)) { asset = a; return set({ status: 'available', version: a.version, manual }); }
      return set({ status: manual ? 'uptodate' : 'idle', manual });
    } catch (err) {
      return set({ status: manual ? 'error' : 'idle', manual, message: manual ? `Could not check for updates: ${String(err.message || err).slice(0, 120)}` : undefined });
    }
  }

  async function downloadUpdate() {
    if (!asset) return { ok: false, message: 'No update to download. Check for updates first.' };
    if (busy) return { ok: false, message: 'Already working on it.' };
    busy = true;
    const file = path.join(dir, `RenzoClient-${asset.version}.deb`);
    try {
      await fsp.mkdir(dir, { recursive: true });
      let last = -1;
      set({ status: 'downloading', version: asset.version, progress: 0 });
      const got = await download(asset.url, file, { userAgent, onProgress: (p) => { const pc = Math.floor(p * 100); if (pc !== last) { last = pc; set({ status: 'downloading', version: asset.version, progress: pc }); } } });
      if (String(got).toLowerCase() !== asset.sha256) { await fsp.rm(file, { force: true }); set({ status: 'error', manual: true, message: 'The downloaded update did not match its checksum, so it was not used.' }); return { ok: false, message: 'Checksum mismatch.' }; }
      state = set({ status: 'ready', version: asset.version, file });
      return { ok: true };
    } catch (err) {
      await fsp.rm(file, { force: true }).catch(() => {});
      set({ status: 'error', manual: true, message: `Download failed: ${String(err.message || err).slice(0, 120)}` });
      return { ok: false, message: 'Download failed.' };
    } finally { busy = false; }
  }

  async function installUpdate() {
    if (state.status !== 'ready' || !state.file || !asset) return { ok: false, message: 'The update is not downloaded yet.' };
    if (busy) return { ok: false, message: 'Already working on it.' };
    busy = true;
    try {
      const r = await install(state.file);
      if (r.ok) { set({ status: 'installing', version: asset.version }); relaunch(); return { ok: true }; }
      if (r.noPkexec) { openFolder(state.file); return { ok: false, message: `Open ${path.basename(state.file)} (opened for you) with Software Install, or run: sudo apt install ${state.file}` }; }
      return { ok: false, message: r.cancelled ? `Install was cancelled. You can run: sudo apt install ${state.file}` : `Install failed. You can run: sudo apt install ${state.file}` };
    } finally { busy = false; }
  }

  return { get: () => state, check, download: downloadUpdate, install: installUpdate };
}

module.exports = { createDebUpdater, isDebInstall, parseVer, newer, readRepo, pickAsset, hostOk };
