'use strict';
// Puts the Renzo Client mod (Right Shift menu, HUD, nametag) into Fabric instances, right before the game starts.
//  - The mod jar ships INSIDE the launcher: assets/mods/<jar> + assets/mods/frost-mod.json (made by tools/bundle-frost-mod.py).
//  - The jar's sha256 is checked against the manifest before it is copied; a changed file is refused.
//  - It only touches files named frost-nametag-*.jar. A newer or equal version that is already there (a local build) is kept.
//  - A jar switched off in the Mods tab (…jar.disabled) is respected: it is not added again.
//  - The mod needs Fabric API. If it is missing it is installed through the launcher's own checksum-verified Modrinth code.
//  - Nothing in here can stop the game from starting: every problem is only logged.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const FABRIC_API_ID = 'P7dR8mSH';                    // Fabric API on Modrinth (title is checked again before installing)
const MOD_FILE_RE = /^frost-nametag-(\d+(?:\.\d+){0,3})(?:[-+][A-Za-z0-9._-]*)?\.jar$/;
const MC_RE = /^[A-Za-z0-9._-]{1,40}$/;

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const verOf = (name) => { const m = MOD_FILE_RE.exec(name); return m ? m[1].split('.').map(Number) : null; };
function cmpVer(a, b) { for (let i = 0; i < 4; i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return d; } return 0; }

const validEntry = (e) => e && typeof e.jar === 'string' && MOD_FILE_RE.test(e.jar) && /^[0-9a-f]{64}$/.test(String(e.sha256 || ''))
  && Array.isArray(e.mc) && e.mc.length > 0 && e.mc.every((v) => typeof v === 'string' && MC_RE.test(v));

// The manifest is { jars: [ { jar, sha256, mc: [...] }, ... ] } (one jar per Minecraft version) or the older single { jar, sha256, mc }.
// With a Minecraft version given, the jar built for exactly that version is chosen; without one, the first entry is used.
async function readBundle(appDir, mc) {
  const dir = path.join(appDir, 'assets', 'mods');
  let raw;
  try { raw = JSON.parse(await fsp.readFile(path.join(dir, 'frost-mod.json'), 'utf8')); } catch { return null; }
  const list = raw && Array.isArray(raw.jars) ? raw.jars : [raw];
  if (!list.length || !list.every(validEntry)) return { error: 'frost-mod.json is not valid.' };
  const man = mc === undefined ? list[0] : list.find((e) => e.mc.includes(mc));
  if (!man) return { none: true, available: [...new Set(list.flatMap((e) => e.mc))] };
  let buf;
  try { buf = await fsp.readFile(path.join(dir, man.jar)); } catch { return { error: `The bundled mod file ${man.jar} is missing.` }; }
  if (sha256(buf) !== man.sha256) return { error: 'The bundled mod file does not match its checksum, so it was not used.' };
  return { man, buf, version: verOf(man.jar) };
}

async function syncJar(bundle, gameDir) {
  const modsDir = path.join(gameDir, 'mods');
  await fsp.mkdir(modsDir, { recursive: true });
  const names = await fsp.readdir(modsDir);
  if (names.some((n) => /^frost-nametag-.*\.jar\.disabled$/.test(n))) return { state: 'disabled' };     // switched off by the user
  const existing = names.filter((n) => MOD_FILE_RE.test(n));
  const same = existing.find((n) => n === bundle.man.jar);
  if (same) {
    const cur = await fsp.readFile(path.join(modsDir, same));
    if (sha256(cur) === bundle.man.sha256) return { state: 'current' };
    return { state: 'kept-local' };                              // same version number but another build: a local build, leave it
  }
  const newer = existing.find((n) => cmpVer(verOf(n), bundle.version) >= 0);
  if (newer) return { state: 'kept-local', name: newer };
  const dest = path.join(modsDir, bundle.man.jar);
  const tmp = `${dest}.${process.pid}.tmp`;
  await fsp.writeFile(tmp, bundle.buf); await fsp.rename(tmp, dest);
  for (const old of existing) { try { await fsp.unlink(path.join(modsDir, old)); } catch { /* in use or gone */ } }
  return { state: 'installed', name: bundle.man.jar, replaced: existing };
}

async function ensureFabricApi(d) {
  const mr = d.getMr();
  const mods = await mr.installed({ type: 'mod', instDir: d.gameDir });
  if (mods.some((m) => m.projectId === FABRIC_API_ID || /^fabric-api/i.test(m.filename))) return { state: 'present' };
  if (d.getJob()) return { state: 'busy' };
  const plan = await mr.plan({ type: 'mod', projectId: FABRIC_API_ID, mc: d.mc, loader: 'fabric', instDir: d.gameDir }, new AbortController().signal);
  if (!plan.canInstall) return { state: 'cannot', why: [...(plan.unresolved || []), ...(plan.conflicts || [])].map((x) => x.reason).join(' ') || 'not available for this version' };
  const main = (plan.items || []).find((i) => i.projectId === FABRIC_API_ID);
  if (!main || !/fabric\s*api/i.test(main.title || '')) return { state: 'cannot', why: 'the download did not match Fabric API, so nothing was installed' };
  const ctrl = new AbortController();
  d.setJob({ id: 'content', ctrl });
  try { await mr.install(plan.id, { signal: ctrl.signal }); } finally { d.setJob(null); }
  return { state: 'installed', version: main.versionNumber };
}

// d: { gameDir, mc, loader, appDir, getMr, getJob, setJob, logLine }
async function prepare(d) {
  const log = (m) => { try { d.logLine && d.logLine(`frost mod: ${m}`); } catch { /* logging must never fail the launch */ } };
  if (d.loader !== 'fabric') return { skipped: 'vanilla' };
  const bundle = await readBundle(d.appDir, d.mc);
  if (!bundle) return { skipped: 'no-bundle' };
  if (bundle.error) { log(bundle.error); return { skipped: 'bad-bundle' }; }
  if (bundle.none) { log(`no Renzo mod is bundled for Minecraft ${d.mc} (available: ${bundle.available.join(', ')}); not added.`); return { skipped: 'other-version' }; }
  let jar;
  try { jar = await syncJar(bundle, d.gameDir); } catch (err) { log(`could not add the mod: ${err.message}`); return { skipped: 'copy-failed' }; }
  if (jar.state === 'installed') log(`added ${jar.name}${jar.replaced && jar.replaced.length ? ` (replaced ${jar.replaced.join(', ')})` : ''}.`);
  else if (jar.state === 'kept-local') log('a local build of the mod is already there (same or newer version), kept as it is.');
  else if (jar.state === 'disabled') { log('the mod is switched off in this instance, not added.'); return { jar: jar.state }; }
  let api = { state: 'skipped' };
  try { api = await ensureFabricApi(d); } catch (err) { log(`Fabric API check failed: ${err.message}`); api = { state: 'error' }; }
  if (api.state === 'installed') log(`installed Fabric API ${api.version}.`);
  else if (api.state === 'cannot') log(`Fabric API was not installed: ${api.why}`);
  else if (api.state === 'busy') log('another installation is running, Fabric API was not checked.');
  return { jar: jar.state, api: api.state };
}

module.exports = { prepare, readBundle, syncJar, ensureFabricApi, FABRIC_API_ID, MOD_FILE_RE };
