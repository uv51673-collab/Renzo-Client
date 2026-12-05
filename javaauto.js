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

async function ensure({ major, dir, userAgent = 'RenzoClient', platform, arch, fetchJson = defaultJson, download = defaultDownload, extract = defaultExtract, onProgress, exeName }) {
  const want = pickMajor(major);
  if (!want) return { ok: false, error: `No downloadable Java ${major} is available.` };
  const pi = platformInfo(platform, arch);
  if (!pi) return { ok: false, error: 'Automatic Java download is not available for this system. Install Java manually (see Settings).' };
  const final = path.join(dir, `temurin-${want}`);
  const exe = exeName || (pi.os === 'windows' ? 'java.exe' : 'java');
  if (fs.existsSync(path.join(final, 'bin', exe))) return { ok: true, major: want, path: path.join(final, 'bin', exe), reused: true };
  const tmp = path.join(dir, `.temurin-${want}-tmp-${process.pid}`);
  try {
    const url = `https://${API_HOST}/v3/assets/latest/${want}/hotspot?architecture=${pi.cpu}&image_type=jre&os=${pi.os}&vendor=eclipse`;
    const list = await fetchJson(url, userAgent);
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
    await fsp.rm(final, { recursive: true, force: true });
    await fsp.rename(unpack, final);
    return { ok: true, major: want, path: path.join(final, 'bin', exe) };
  } catch (err) {
    return { ok: false, error: `Could not get Java ${want} automatically: ${String((err && err.message) || err).slice(0, 200)}` };
  } finally { await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {}); }
}

module.exports = { ensure, pickMajor, platformInfo, hostOk };
