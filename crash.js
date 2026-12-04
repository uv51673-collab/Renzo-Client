'use strict';
// Crash Analyzer: reads Minecraft logs and crash reports, hides secrets, and explains known problems with the evidence.
// It only READS text. It never runs anything that a log, a mod or a server suggests, and never uploads a thing.
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');

const MAX_READ = 512 * 1024;
const MAX_LINES = 3000;

// "class file version 65.0" means Java 21 (version minus 44).
const javaFor = (classVersion) => Math.round(Number(classVersion)) - 44;

function redact(text, extra = []) {
  let t = String(text);
  const home = os.homedir();
  if (home && home.length > 3) t = t.split(home).join('~');
  for (const e of extra) if (e && e.length > 3) t = t.split(e).join('<hidden>');
  return t
    .replace(/(--accessToken\s+)\S+/gi, '$1<hidden>')
    .replace(/(accessToken["':= ]+)[A-Za-z0-9._-]{8,}/gi, '$1<hidden>')
    .replace(/(token:)[A-Za-z0-9._-]{8,}/gi, '$1<hidden>')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]{8,}/gi, '$1<hidden>')
    .replace(/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, '<email hidden>');
}

const lineOf = (text, re) => { const m = re.exec(text); if (!m) return null; const s = text.lastIndexOf('\n', m.index) + 1; const e = text.indexOf('\n', m.index); return text.slice(s, e === -1 ? undefined : e).trim().slice(0, 240); };

// Each rule: a regex, and what to tell the user. status "confirmed" = the log contains the exact error; "possible" = a hint.
const RULES = [
  { re: /UnsupportedClassVersionError[^\n]*?class file version (\d+(?:\.\d+)?)/i, status: 'confirmed', confidence: 'high',
    problem: (m) => `Java is too old for this game or mod (needs Java ${javaFor(m[1])} or newer)`, next: (m) => `Open Settings, add or pick Java ${javaFor(m[1])} (or newer), press Rescan, then launch again.` },
  { re: /java\.lang\.OutOfMemoryError|GC overhead limit exceeded/i, status: 'confirmed', confidence: 'high',
    problem: () => 'Minecraft ran out of memory', next: () => 'Open Settings and raise the memory a little (this PC has a limit), close other programs, or remove some mods and lower the render distance.' },
  { re: /Could not reserve enough space for (?:\d+KB )?object heap|Invalid maximum heap size|Invalid initial heap size/i, status: 'confirmed', confidence: 'high',
    problem: () => 'The memory setting is too big for this PC (or for a 32-bit Java)', next: () => 'Open Settings, lower the memory, and make sure the Java you use is 64-bit.' },
  { re: /Error: Could not find or load main class|ClassNotFoundException: net\.minecraft\.client\.main\.Main/i, status: 'confirmed', confidence: 'high',
    problem: () => 'Part of the game files is missing or damaged', next: () => 'Install this version again from the Versions page (it checks every file).' },
  { re: /(?:FileNotFoundException|NoSuchFileException)[^\n]*(?:libraries|assets|versions)/i, status: 'confirmed', confidence: 'medium',
    problem: () => 'A game file is missing', next: () => 'Install this version again from the Versions page.' },
  { re: /Mod '[^']+' \([^)]+\)[^\n]*requires[^\n]*of minecraft[^\n]*(?:which is missing|but only)/i, status: 'confirmed', confidence: 'high',
    problem: () => 'A mod was made for a different Minecraft version', next: () => 'On the Mods page, remove that mod and install the release that matches your Minecraft version.' },
  { re: /Mod '[^']+' \([^)]+\)[^\n]*requires (?:version )?(\d+)[^\n]*? of java[^\n]*(?:which is missing|but only)/i, status: 'confirmed', confidence: 'high',
    problem: (m) => `A mod needs Java ${m[1]} or newer`, next: (m) => `Open Settings, add or pick Java ${m[1]} (or newer), press Rescan, then launch again.` },
  { re: /Mod '[^']+' \([^)]+\)[^\n]*(?:requires|depends)(?![^\n]*of (?:minecraft|java)\b)[^\n]*(?:which is missing|is missing)/i, status: 'confirmed', confidence: 'high',
    problem: () => 'A mod needs another mod that is not installed', next: () => 'On the Mods page, search for the mod named in the evidence (often "Fabric API") and install it.' },
  { re: /Incompatible mods? (?:found|set)|Some of your mods are incompatible/i, status: 'confirmed', confidence: 'high',
    problem: () => 'Fabric reports mods that do not fit together', next: () => 'Read the "Unmet dependency" lines in the log, then add what is missing or remove the mod it names.' },
  { re: /duplicate mod|provided by multiple|loaded more than once/i, status: 'possible', confidence: 'medium',
    problem: () => 'The same mod may be installed twice', next: () => 'Open Mods, Installed, and remove the extra copy (keep the newest).' },
  { re: /MixinTransformerError|Mixin apply (?:for mod )?[^\n]* failed|InvalidInjectionException|Mixin transformation of [^\n]* failed/i, status: 'possible', confidence: 'medium',
    problem: () => 'A mod does not work with this game version or another mod (Mixin error)', next: () => 'Disable the most recently added mod (Mods, Installed, Disable), launch again, and repeat to find the one that causes it.' },
  { re: /NoClassDefFoundError|NoSuchMethodError|NoSuchFieldError/i, status: 'possible', confidence: 'medium',
    problem: () => 'A mod is missing a library or was built for another version', next: () => 'Check that your mods match this Minecraft version and Fabric, and that Fabric API is installed.' },
  { re: /GLFW error 6554[23]|Unable to initialize GLFW|Failed to create window|GLXBadFBConfig|Pixel format not accepted/i, status: 'possible', confidence: 'medium',
    problem: () => 'The graphics system could not start (OpenGL)', next: () => 'Your graphics card or driver may be too old for this Minecraft version. Try an older Minecraft version, update the graphics driver, or try again after a restart.' },
];

function analyze(text) {
  const findings = [];
  for (const r of RULES) {
    const m = r.re.exec(text);
    if (!m) continue;
    findings.push({ problem: r.problem(m), status: r.status, confidence: r.confidence, evidence: lineOf(text, r.re), next: r.next(m) });
  }
  if (!findings.length) {
    const ev = lineOf(text, /(?:Exception|Error|FATAL)[^\n]*/);
    findings.push({ problem: 'No known problem was recognised', status: 'unknown', confidence: 'low', evidence: ev, next: ev ? 'This analyzer only knows a few common problems. Copy the diagnostic summary and ask for help with the evidence line above.' : 'The log has no error lines. If the game closes by itself, try again and watch the Home page for the exit code.' });
  }
  return findings;
}

async function tail(file) {
  const fh = await fsp.open(file, 'r');
  try {
    const { size } = await fh.stat();
    const len = Math.min(size, MAX_READ);
    const buf = Buffer.alloc(len);
    await fh.read(buf, 0, len, size - len);
    const lines = buf.toString('utf8').split(/\r?\n/);
    if (size > len) lines.shift();                       // first line may be cut in half
    return { text: lines.slice(-MAX_LINES).join('\n'), truncated: size > len, size };
  } finally { await fh.close(); }
}

const KEY_RE = /^(vanilla|fabric)-[A-Za-z0-9._-]{1,64}$/;
const FILE_RE = /^[A-Za-z0-9._-]{1,120}\.(txt|log)$/;

// id looks like "report|<instance>|<file>", "latest|<instance>|latest.log" or "frost|-|game-fabric-26.3.log"
function resolveId(id, { instancesRoot, logsRoot }) {
  const [kind, key, name] = String(id).split('|');
  if (!FILE_RE.test(name || '') || name.includes('..')) throw new Error('Invalid log name.');
  if (kind === 'frost') { if (!/^game-.*\.log$/.test(name)) throw new Error('Invalid log name.'); return path.join(logsRoot, name); }
  if (!KEY_RE.test(key || '') || key.includes('..')) throw new Error('Invalid instance.');
  if (kind === 'report') return path.join(instancesRoot, key, 'crash-reports', name);
  if (kind === 'latest' && name === 'latest.log') return path.join(instancesRoot, key, 'logs', 'latest.log');
  throw new Error('Invalid log.');
}

async function list({ instancesRoot, logsRoot }) {
  const items = [];
  const add = async (kind, key, name, file, label) => { try { const st = await fsp.stat(file); if (st.isFile()) items.push({ id: `${kind}|${key}|${name}`, kind, instance: key === '-' ? null : key, name, label, mtime: st.mtime.toISOString(), size: st.size }); } catch { /* gone */ } };
  try { for (const n of await fsp.readdir(logsRoot)) if (/^game-.*\.log$/.test(n)) await add('frost', '-', n, path.join(logsRoot, n), 'Last game run (Renzo Client)'); } catch { /* none */ }
  let insts = []; try { insts = (await fsp.readdir(instancesRoot, { withFileTypes: true })).filter((e) => e.isDirectory() && KEY_RE.test(e.name)).map((e) => e.name); } catch { /* none */ }
  for (const key of insts) {
    await add('latest', key, 'latest.log', path.join(instancesRoot, key, 'logs', 'latest.log'), 'Game log');
    try { for (const n of await fsp.readdir(path.join(instancesRoot, key, 'crash-reports'))) if (FILE_RE.test(n)) await add('report', key, n, path.join(instancesRoot, key, 'crash-reports', n), 'Crash report'); } catch { /* none */ }
  }
  return items.sort((a, b) => b.mtime.localeCompare(a.mtime));
}

async function analyzeFile(id, dirs, extraSecrets = []) {
  const file = resolveId(id, dirs);
  const { text, truncated, size } = await tail(file);
  const clean = redact(text, extraSecrets);
  return { id, name: path.basename(file), size, truncated, text: clean.split('\n').slice(-400).join('\n'), findings: analyze(clean) };
}

function summary({ report, app, system }) {
  const lines = [`Renzo Client diagnostic summary`, `App: ${app.version}  System: ${system}`, `Log: ${report.name}`, ''];
  report.findings.forEach((f, i) => lines.push(`${i + 1}. ${f.problem} [${f.status}, ${f.confidence} confidence]`, f.evidence ? `   Evidence: ${f.evidence}` : '', `   Next: ${f.next}`));
  lines.push('', '--- last log lines ---', ...report.text.split('\n').slice(-60));
  return lines.filter((l) => l !== '').join('\n');
}

module.exports = { redact, analyze, javaFor, tail, resolveId, list, analyzeFile, summary };
