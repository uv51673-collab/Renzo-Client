'use strict';
// Java runtime detection (main process). Only runs `java -version` on files found in well-known places.
// No shell is ever used, so file names can never become commands.
const { app } = require('electron');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

const WIN = process.platform === 'win32';
const EXE = WIN ? 'java.exe' : 'java';
let PROBE_TIMEOUT_MS = 20000;   // an old PC can need many seconds to start Java while the launcher is also starting
const MOJANG_HOSTS = new Set(['launchermeta.mojang.com', 'piston-meta.mojang.com', 'piston-data.mojang.com']);

// "1.8.0_392" -> 8, "17.0.9" -> 17, "21" -> 21, "25-ea" -> 25
function parseJavaVersion(text) {
  const m = /version "(\d+)(?:\.(\d+))?(?:\.(\d+))?([^"]*)"/.exec(String(text));
  if (!m) return null;
  const first = Number(m[1]);
  const major = first === 1 ? Number(m[2] || 0) : first;
  if (!Number.isInteger(major) || major < 1 || major > 99) return null;
  const version = [m[1], m[2], m[3]].filter((x) => x !== undefined).join('.') + (m[4] || '');
  return { major, version, is64: /64-Bit/i.test(String(text)) };
}

async function listDir(dir) {
  try { return (await fsp.readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory() || e.isSymbolicLink()).map((e) => path.join(dir, e.name)); } catch { return []; }
}

async function candidates() {
  const out = [];
  if (process.env.JAVA_HOME) out.push(path.join(process.env.JAVA_HOME, 'bin', EXE));
  for (const dir of (process.env.PATH || '').split(path.delimiter)) if (dir) out.push(path.join(dir, EXE));
  const homes = [];
  const own = path.join(app.getPath('userData'), 'java');          // runtimes the user unpacked for Renzo Client
  homes.push(...await listDir(own));
  if (WIN) {
    for (const pf of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean)) {
      for (const vendor of ['Java', 'Eclipse Adoptium', 'Microsoft', 'Zulu', 'Amazon Corretto', 'BellSoft']) homes.push(...await listDir(path.join(pf, vendor)));
    }
  } else {
    for (const base of ['/usr/lib/jvm', '/opt/java', '/opt', path.join(os.homedir(), '.sdkman', 'candidates', 'java')]) homes.push(...await listDir(base));
  }
  for (const h of homes) { out.push(path.join(h, 'bin', EXE)); out.push(path.join(h, 'jre', 'bin', EXE)); }
  return out;
}

// Resolves to { info } when Java answered, or { error } with the reason (so we can show it and never guess).
function probe(file) {
  return new Promise((resolve) => {
    execFile(file, ['-version'], { timeout: PROBE_TIMEOUT_MS, windowsHide: true, maxBuffer: 64 * 1024 }, (err, stdout, stderr) => {
      const info = parseJavaVersion(`${stderr}\n${stdout}`);
      if (info) return resolve({ info });
      if (err && err.killed) return resolve({ error: `no answer within ${Math.round(PROBE_TIMEOUT_MS / 1000)} seconds` });
      resolve({ error: err ? String(err.code || err.message) : 'output was not a Java version' });
    });
  });
}

// Remembers what each Java file answered, keyed by its path, size and modified time, so starting the launcher does not
// have to start every Java again (each start costs 0.3-3 seconds). Rescan (force) always asks the real files again.
const probeCacheFile = () => path.join(app.getPath('userData'), 'java-cache.json');
function loadProbeCache() {
  try {
    const raw = JSON.parse(fs.readFileSync(probeCacheFile(), 'utf8'));
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch { return {}; }
}
function saveProbeCache(obj) {
  try {
    fs.mkdirSync(path.dirname(probeCacheFile()), { recursive: true });
    const tmp = `${probeCacheFile()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(obj));
    fs.renameSync(tmp, probeCacheFile());
  } catch { /* the cache is only a speed-up */ }
}
const validInfo = (i) => i && Number.isInteger(i.major) && i.major >= 1 && i.major < 100 && typeof i.version === 'string' && typeof i.is64 === 'boolean';

let cache = null;
let inflight = null;
let lastScan = { errors: [], candidates: 0 };
function detect(force) {
  if (cache && !force) return Promise.resolve(cache);
  if (inflight && !force) return inflight;                 // a scan is already running (e.g. the early one at startup): share it
  const p = scan(Boolean(force)).finally(() => { if (inflight === p) inflight = null; });
  if (!force) inflight = p;
  return p;
}
async function scan(force) {
  const seen = new Set();
  const files = [];
  for (const c of await candidates()) {
    try {
      const real = await fsp.realpath(c);
      if (seen.has(real)) continue;
      const st = await fsp.stat(real);
      if (!st.isFile()) continue;
      await fsp.access(real, fs.constants.X_OK);
      seen.add(real);
      files.push({ real, stamp: `${st.size}:${Math.round(st.mtimeMs)}` });
    } catch { /* not a usable file */ }
  }
  const runtimes = [];
  const errors = [];
  const old = force ? {} : loadProbeCache();
  const fresh = {};
  const todo = [];
  for (const f of files) {
    const hit = old[f.real];
    if (hit && hit.stamp === f.stamp && validInfo(hit.info)) { runtimes.push({ path: f.real, ...hit.info }); fresh[f.real] = hit; } else todo.push(f);
  }
  for (let i = 0; i < todo.length; i += 2) {         // at most 2 probes at once (gentle on old PCs)
    const batch = await Promise.all(todo.slice(i, i + 2).map(async (f) => ({ f, r: await probe(f.real) })));
    for (const { f, r } of batch) {
      if (r.info) { runtimes.push({ path: f.real, ...r.info }); fresh[f.real] = { stamp: f.stamp, info: r.info }; } else errors.push({ path: f.real, error: r.error });
    }
  }
  saveProbeCache(fresh);
  runtimes.sort((a, b) => b.major - a.major || a.path.localeCompare(b.path));
  lastScan = { errors, candidates: files.length };
  cache = errors.length ? null : runtimes;          // never remember an incomplete scan: the next call scans again
  return runtimes;
}

function isAllowedMojangUrl(u) {
  try { const x = new URL(u); return x.protocol === 'https:' && MOJANG_HOSTS.has(x.hostname); } catch { return false; }
}

// Mojang's version file says which Java it needs. Very old versions have no field: the official launcher uses Java 8 for them.
function parseRequired(json) {
  const jv = json && json.javaVersion;
  if (jv && Number.isInteger(jv.majorVersion) && jv.majorVersion > 0 && jv.majorVersion < 100) return { major: jv.majorVersion, source: 'mojang' };
  return { major: 8, source: 'default' };
}

const needCache = new Map();
async function fetchRequired(id, url, userAgent) {
  if (needCache.has(id)) return needCache.get(id);
  if (!isAllowedMojangUrl(url)) throw new Error('Blocked: version file is not on an official Mojang address.');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': userAgent } });
    if (!res.ok) throw new Error(`Mojang answered HTTP ${res.status}.`);
    const result = parseRequired(await res.json());
    needCache.set(id, result);
    return result;
  } finally { clearTimeout(timer); }
}

const scanReport = () => lastScan;
const _setProbeTimeout = (ms) => { PROBE_TIMEOUT_MS = ms; };

module.exports = { scanReport, _setProbeTimeout, parseJavaVersion, parseRequired, isAllowedMojangUrl, detect, fetchRequired };
