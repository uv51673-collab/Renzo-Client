'use strict';
// Performance help: (1) lower costly game settings in options.txt, (2) check which speed-up mods exist for this version.
// Rules: Renzo Client only ever makes settings cheaper (never raises them), shows the change first, keeps a backup,
// and promises no fixed FPS. It does not touch the operating system or JVM flags.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

// cheaper: which direction is faster. bool settings: cheaper is false.
const RULES = {
  renderDistance: { kind: 'int', cheaper: 'lower', label: 'Render distance' },
  simulationDistance: { kind: 'int', cheaper: 'lower', label: 'Simulation distance' },
  entityDistanceScaling: { kind: 'float', cheaper: 'lower', label: 'Entity distance' },
  biomeBlendRadius: { kind: 'int', cheaper: 'lower', label: 'Biome blend' },
  mipmapLevels: { kind: 'int', cheaper: 'lower', label: 'Mipmap levels' },
  particles: { kind: 'int', cheaper: 'higher', label: 'Particles (0 all, 1 fewer, 2 minimal)' },
  graphicsMode: { kind: 'int', cheaper: 'lower', label: 'Graphics (0 fast, 1 fancy, 2 fabulous)' },
  fancyGraphics: { kind: 'bool', cheaper: 'false', label: 'Fancy graphics' },
  enableVsync: { kind: 'bool', cheaper: 'false', label: 'VSync (off can cause screen tearing)' },
};

const PROFILES = {
  balanced: { name: 'Balanced', about: 'A small saving, the game still looks normal.', values: { renderDistance: 10, simulationDistance: 8, particles: 1, entityDistanceScaling: 0.75, biomeBlendRadius: 1, mipmapLevels: 2 } },
  lowend: { name: 'Low-End PC', about: 'Bigger savings for an old PC. Looks simpler.', values: { renderDistance: 6, simulationDistance: 5, graphicsMode: 0, fancyGraphics: false, particles: 2, entityDistanceScaling: 0.5, biomeBlendRadius: 0, mipmapLevels: 0 } },
  performance: { name: 'Performance Focus', about: 'Lowest costs, VSync off. Looks plain, may tear.', values: { renderDistance: 8, simulationDistance: 6, graphicsMode: 0, fancyGraphics: false, particles: 2, entityDistanceScaling: 0.5, biomeBlendRadius: 0, mipmapLevels: 0, enableVsync: false } },
};

// Mods that are commonly used to speed Minecraft up. The Modrinth project ids pin each one to the real project.
const PERF_MODS = [
  { slug: 'sodium', id: 'AANobbMI', name: 'Sodium', what: 'Faster graphics (replaces the rendering engine)', suggest: ['lowend', 'balanced', 'performance'] },
  { slug: 'lithium', id: 'gvQqBUqZ', name: 'Lithium', what: 'Faster game logic (physics, mob AI, chunk work)', suggest: ['lowend', 'balanced', 'performance'] },
  { slug: 'ferrite-core', id: 'uXXizFIs', name: 'FerriteCore', what: 'Uses less memory', suggest: ['lowend', 'balanced', 'performance'] },
  { slug: 'entityculling', id: 'NNAgCjsB', name: 'Entity Culling', what: 'Skips drawing things you cannot see', suggest: ['lowend', 'performance'] },
  { slug: 'immediatelyfast', id: '5ZwdcRci', name: 'ImmediatelyFast', what: 'Faster menus and on-screen drawing', suggest: ['performance'] },
  { slug: 'modernfix', id: 'nmDcB62a', name: 'ModernFix', what: 'Less memory, faster loading, bug fixes', suggest: ['lowend', 'performance'] },
  { slug: 'dynamic-fps', id: 'LQ3K71Q1', name: 'Dynamic FPS', what: 'Saves power while the game window is in the background', suggest: [] },
];

/* ---------- options.txt ---------- */
function parseValue(rule, raw) {
  const v = String(raw).trim();
  if (rule.kind === 'bool') return v === 'true' ? true : v === 'false' ? false : undefined;
  if (rule.kind === 'int') return /^-?\d+$/.test(v) ? Number(v) : undefined;
  return /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : undefined;
}
const format = (rule, n) => (rule.kind === 'bool' ? String(n) : rule.kind === 'int' ? String(Math.round(n)) : String(n));
const isCheaper = (rule, now, target) => (rule.cheaper === 'lower' ? target < now : rule.cheaper === 'higher' ? target > now : target === false && now === true);

// Only keys that already exist in the file are touched (so we know this game version uses them).
function diff(text, profileId) {
  const prof = PROFILES[profileId];
  if (!prof) throw new Error('Unknown profile.');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const changes = []; const skipped = []; const present = new Set();
  const out = lines.map((line) => {
    const m = /^([A-Za-z0-9_.]+):(.*)$/.exec(line);
    if (!m || !RULES[m[1]] || !(m[1] in prof.values)) return line;
    const key = m[1]; const rule = RULES[key]; present.add(key);
    const now = parseValue(rule, m[2]);
    if (now === undefined) { skipped.push({ key, label: rule.label, reason: 'value not understood, left alone' }); return line; }
    const target = prof.values[key];
    if (now === target) { skipped.push({ key, label: rule.label, reason: 'already set' }); return line; }
    if (!isCheaper(rule, now, target)) { skipped.push({ key, label: rule.label, reason: 'already cheaper than this profile' }); return line; }
    changes.push({ key, label: rule.label, from: format(rule, now), to: format(rule, target) });
    return `${key}:${format(rule, target)}`;
  });
  const missing = Object.keys(prof.values).filter((k) => !present.has(k)).map((k) => ({ key: k, label: RULES[k].label }));
  return { changes, skipped, missing, text: out.join(eol) };
}

const optionsFile = (instDir) => path.join(instDir, 'options.txt');
const NEED_FILE = 'There is no options.txt yet. Start the game once so Minecraft creates its settings, close it, then come back.';

async function preview(instDir, profileId) {
  let text;
  try { text = await fsp.readFile(optionsFile(instDir), 'utf8'); } catch { return { hasFile: false, message: NEED_FILE, changes: [], skipped: [], missing: [] }; }
  const d = diff(text, profileId);
  return { hasFile: true, changes: d.changes, skipped: d.skipped, missing: d.missing };
}

const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 23);
async function backups(instDir) { try { return (await fsp.readdir(instDir)).filter((n) => /^options\.txt\.frost-before-[0-9T-]+$/.test(n)).sort(); } catch { return []; } }
async function atomicWrite(file, text) { const tmp = `${file}.tmp`; await fsp.writeFile(tmp, text); await fsp.rename(tmp, file); }
async function prune(instDir) { const all = await backups(instDir); for (const n of all.slice(0, Math.max(0, all.length - 5))) await fsp.rm(path.join(instDir, n), { force: true }); }

async function apply(instDir, profileId) {
  let text;
  try { text = await fsp.readFile(optionsFile(instDir), 'utf8'); } catch { throw new Error(NEED_FILE); }
  const d = diff(text, profileId);
  if (!d.changes.length) return { changed: 0, backup: null };
  const backup = `options.txt.frost-before-${stamp()}`;
  await fsp.copyFile(optionsFile(instDir), path.join(instDir, backup), fs.constants.COPYFILE_EXCL);
  await atomicWrite(optionsFile(instDir), d.text);
  await prune(instDir);
  return { changed: d.changes.length, backup };
}

// Put back the settings from just before the newest change. The current file is kept as a backup too, so undo can be undone.
async function undo(instDir) {
  const all = await backups(instDir);
  if (!all.length) throw new Error('There is nothing to undo.');
  const newest = all[all.length - 1];
  const old = await fsp.readFile(path.join(instDir, newest), 'utf8');
  const keep = `options.txt.frost-before-${stamp()}`;
  try { await fsp.copyFile(optionsFile(instDir), path.join(instDir, keep), fs.constants.COPYFILE_EXCL); } catch { /* no current file */ }
  await atomicWrite(optionsFile(instDir), old);
  await fsp.rm(path.join(instDir, newest), { force: true });
  return { restoredFrom: newest };
}

/* ---------- mods: what really exists for this version ---------- */
// getProject({id,mc}) -> modrinth project() answer. Identity is checked: the real project must have the expected id and slug.
async function modStatus({ mc, getProject, installedIds }) {
  const have = installedIds || new Set();
  const out = [];
  for (let i = 0; i < PERF_MODS.length; i += 3) {
    const batch = await Promise.all(PERF_MODS.slice(i, i + 3).map(async (m) => {
      const base = { slug: m.slug, id: m.id, name: m.name, what: m.what, suggest: m.suggest };
      try {
        const r = await getProject({ id: m.id, mc });
        if (r.project.id !== m.id || r.project.slug !== m.slug) return { ...base, available: false, reason: 'Modrinth returned a different project than expected, so it was not offered.' };
        const best = r.versions.find((v) => v.channel === 'release') || r.versions[0];
        if (!best) return { ...base, available: false, reason: `No release for Minecraft ${mc} with Fabric.`, installed: have.has(m.id) };
        return { ...base, available: true, version: best.versionNumber, channel: best.channel, installed: have.has(m.id) };
      } catch (err) { return { ...base, available: false, reason: /Not found/.test(err.message) ? 'Not found on Modrinth.' : `Could not check: ${err.message}` }; }
    }));
    out.push(...batch);
  }
  return out;
}

module.exports = { RULES, PROFILES, PERF_MODS, diff, preview, apply, undo, backups, modStatus, NEED_FILE };
