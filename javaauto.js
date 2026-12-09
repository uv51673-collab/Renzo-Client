// Gets the Java that a Minecraft version needs when this PC does not have it (first time only, then it is kept).
// Source: Eclipse Temurin (Adoptium). The download is checked against the SHA-256 that Adoptium publishes, and is only
// accepted from Adoptium / GitHub release hosts. Nothing is installed system-wide: it goes into Renzo Client's own java folder.
'use strict';
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const API_HOST = 'api.adoptium.net';
const DOWNLOAD_HOSTS = ['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com', 'api.adoptium.net', 'adoptium.net'];
const ALLOWED_MAJORS = new Set([8, 11, 16, 17, 21, 25]);   // Adoptium publishes these; Mojang's runtimes use 8, 16, 17, 21
const hostOk = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && DOWNLOAD_HOSTS.some((h) => x.hostname === h || x.hostname.endsWith(`.${h}`)); } catch { return false; } };

function platformInfo(platform = process.platform, arch = process.arch) {
  const os = platform === 'win32' ? 'windows' : platform === 'linux' ? 'linux' : null;
  const cpu = arch === 'x64' ? 'x64' : arch === 'arm64' ? 'aarch64' : null;
  return os && cpu ? { os, cpu } : null;
}

// The newest Temurin build with the same or higher "major" that Mojang asks for. Newer Javas run older Minecraft fine, but
// we ask for exactly what Mojang needs, which is the most compatible choice.
function pickMajor(need) {
  const n = Number(need);
  if (!Number.isInteger(n) || n < 1) return null;
  for (const m of [...ALLOWED_MAJORS].sort((a, b) => a - b)) if (m >= n) return m;
  return null;
}

// The Java we recommend for a game that needs `need`: the newest LTS that is safe for it. 26.x and 1.20.5+ (need 21+) run on
// Java 25, 1.18-1.20.4 (need 17) on 21. Older versions (8, 16) keep exactly what Mojang asks, because newer Java breaks them.
function recommendedMajor(need) {
  const n = Number(need);
  if (!Number.isInteger(n) || n < 1) return null;
  if (n >= 21) return n <= 25 ? 25 : null;
  if (n >= 17) return 21;
  return pickMajor(n);
}
const REFRESH_MS = 7 * 24 * 3600 * 1000;

async function defaultJson(url, userAgent) {
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': userAgent, Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Adoptium answered HTTP ${res.status}.`);
    return await res.json();
  } finally { clearTimeout(timer); }
}

// Streams the file to disk (following redirects only to allowed hosts), returns its SHA-256.
async function defaultDownload(url, dest, { userAgent, onProgress }) {
  let cur = url;
  for (let hop = 0; hop < 5; hop++) {
    if (!hostOk(cur)) throw new Error('Blocked: the download is not on an official Adoptium/GitHub address.');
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

// tar ships with Ubuntu and with Windows 10/11 (it reads .zip too).
function defaultExtract(archive, destDir) {
  return new Promise((resolve, reject) => {
    execFile('tar', ['-xf', archive, '-C', destDir, '--strip-components=1'], { timeout: 180000, windowsHide: true }, (err, _o, se) => (err ? reject(new Error(`Could not unpack Java: ${String(se || err.message).slice(0, 200)}`)) : resolve()));
  });
}

async function ensure({ major, dir, userAgent = 'RenzoClient', platform, arch, fetchJson = defaultJson, download = defaultDownload, extract = defaultExtract, onProgress, exeName, refresh = false, now = Date.now() }) {
  const want = pickMajor(major);
  if (!want) return { ok: false, error: `No downloadable Java ${major} is available.` };
  const pi = platformInfo(platform, arch);
  if (!pi) return { ok: false, error: 'Automatic Java download is not available for this system. Install Java manually (see Settings).' };
  const final = path.join(dir, `temurin-${want}`);
  const exe = exeName || (pi.os === 'windows' ? 'java.exe' : 'java');
  const have = fs.existsSync(path.join(final, 'bin', exe));
  const stampFile = path.join(final, '.renzo-java.json');
  const readStamp = () => { try { return JSON.parse(fs.readFileSync(stampFile, 'utf8')); } catch { return {}; } };
  const reuse = (extra = {}) => ({ ok: true, major: want, path: path.join(final, 'bin', exe), reused: true, ...extra });
  if (have && !refresh) return reuse();
  if (have && refresh && now - (Number(readStamp().checkedAt) || 0) < REFRESH_MS) return reuse();   // checked within the last week
  const tmp = path.join(dir, `.temurin-${want}-tmp-${process.pid}`);
  try {
    const url = `https://${API_HOST}/v3/assets/latest/${want}/hotspot?architecture=${pi.cpu}&image_type=jre&os=${pi.os}&vendor=eclipse`;
    const list = await fetchJson(url, userAgent);
    const release = String((Array.isArray(list) && list[0] && list[0].release_name) || '');
    if (have && release && readStamp().release === release) { try { fs.writeFileSync(stampFile, JSON.stringify({ release, checkedAt: now })); } catch { /* only a note */ } return reuse(); }   // already the newest build
    const pkg = Array.isArray(list) && list[0] && list[0].binary && list[0].binary.package;
    const sum = pkg && String(pkg.checksum || '').toLowerCase();
    if (!pkg || !hostOk(pkg.link) || !/^[0-9a-f]{64}$/.test(sum) || !/\.(tar\.gz|zip)$/.test(String(pkg.name || ''))) return { ok: false, error: 'Adoptium sent an answer we do not trust, so nothing was downloaded.' };
    await fsp.rm(tmp, { recursive: true, force: true }); await fsp.mkdir(tmp, { recursive: true });
    const archive = path.join(tmp, pkg.name);
    const got = await download(pkg.link, archive, { userAgent, onProgress });
    if (String(got).toLowerCase() !== sum) return { ok: false, error: 'The downloaded Java did not match its checksum, so it was not used.' };
    const unpack = path.join(tmp, 'x'); await fsp.mkdir(unpack);
    await extract(archive, unpack);
    if (!fs.existsSync(path.join(unpack, 'bin', exe))) return { ok: false, error: 'The Java package had an unexpected layout.' };
    const aside = `${final}.old-${process.pid}`;
    await fsp.rm(aside, { recursive: true, force: true });
    if (have) await fsp.rename(final, aside);                    // keep the working copy until the new one is in place
    try { await fsp.rename(unpack, final); } catch (e) { if (have) await fsp.rename(aside, final).catch(() => {}); throw e; }
    await fsp.rm(aside, { recursive: true, force: true }).catch(() => {});
    try { fs.writeFileSync(path.join(final, '.renzo-java.json'), JSON.stringify({ release, checkedAt: now })); } catch { /* only a note */ }
    return { ok: true, major: want, path: path.join(final, 'bin', exe), updated: have };
  } catch (err) {
    if (have) return reuse({ refreshError: String((err && err.message) || err).slice(0, 200) });   // an update that fails never breaks the Java we already have
    return { ok: false, error: `Could not get Java ${want} automatically: ${String((err && err.message) || err).slice(0, 200)}` };
  } finally { await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {}); }
}

module.exports = { ensure, pickMajor, recommendedMajor, platformInfo, hostOk };
