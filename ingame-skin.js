'use strict';
// Shows the selected profile's skin inside the game (Fabric instances), through the mod CustomSkinLoader.
// Runs right before the game starts. It never touches the network itself: installing the mod goes through the
// launcher's own Modrinth plan/install code (checksum verified), and only after the user says yes.
//  - the skin PNG is copied to <instance>/CustomSkinLoader/LocalSkin/skins/<profile name>.png  (CustomSkinLoader's documented local folder)
//  - the cape (if any) goes to .../LocalSkin/capes/<profile name>.png the same way
//  - the mod's own config file is never created or rewritten, except: if it already exists and lists "LocalSkin" below
//    online sources, that one entry is moved to the top (a backup is kept) so a same-named online account cannot win.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const CSL_PROJECT_ID = 'idMHQ4n2';          // CustomSkinLoader on Modrinth (the title is checked again before anything is installed)
const NAME_RE = /^[A-Za-z0-9_]{3,16}$/;
const SKIN_FILE_RE = /^[A-Za-z0-9._-]{1,80}\.png$/;

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const isCsl = (m) => m.projectId === CSL_PROJECT_ID || /^customskinloader/i.test(m.filename);

async function readJson(file, fallback) { try { return JSON.parse(await fsp.readFile(file, 'utf8')); } catch (_) { return fallback; } }
async function writeAtomic(file, data) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fsp.writeFile(tmp, data); await fsp.rename(tmp, file);
}

async function askToInstall(d) {
  const res = await d.dialog.showMessageBox(d.parent || null, {
    type: 'question', buttons: ['Install skin mod', 'Not now', "Don't ask again"], defaultId: 0, cancelId: 1, title: 'Show your skin in the game?',
    message: 'Show your skin inside Minecraft?',
    detail: 'With an offline profile, Minecraft cannot show a custom skin on its own. Renzo Client can add the mod "CustomSkinLoader" (a small file from Modrinth, checksum verified) to this Fabric instance.\n\nOnly you will see your skin. Other players on a server will not.',
  });
  return ['yes', 'no', 'never'][res.response] || 'no';
}

async function installCsl(d, gameDir, mc) {
  if (d.getJob()) return { ok: false, message: 'Another installation is running, so the skin mod was not added.' };
  const mr = d.getMr();
  const plan = await mr.plan({ type: 'mod', projectId: CSL_PROJECT_ID, mc, loader: 'fabric', instDir: gameDir }, new AbortController().signal);
  if (!plan.canInstall) {
    const why = [...(plan.unresolved || []), ...(plan.conflicts || [])].map((x) => x.reason).join(' ') || 'It cannot be installed here.';
    return { ok: false, message: `The skin mod cannot be installed for Minecraft ${mc}. ${why}` };
  }
  const main = (plan.items || []).find((i) => i.projectId === CSL_PROJECT_ID);
  if (!main || !/custom\s*skin\s*loader/i.test(main.title || '')) return { ok: false, message: 'The skin mod did not match what was expected, so nothing was installed.' };
  const ctrl = new AbortController();
  d.setJob({ id: 'content', ctrl });
  try { await mr.install(plan.id, { signal: ctrl.signal }); } finally { d.setJob(null); }
  return { ok: true, message: `Installed ${main.title} ${main.versionNumber}.` };
}

async function syncSkin(d, gameDir, profile) {
  if (!NAME_RE.test(profile.name)) return { ok: false, message: 'Profile name is not valid for a skin file.' };
  if (!SKIN_FILE_RE.test(profile.skin.file)) return { ok: false, message: 'Skin file name is not valid.' };
  const src = path.join(d.skinDir, profile.skin.file);
  const buf = await fsp.readFile(src);
  const base = path.join(gameDir, 'CustomSkinLoader');
  const dest = path.join(base, 'LocalSkin', 'skins', `${profile.name}.png`);
  const recFile = path.join(base, '.frost-skins.json');
  const rec = await readJson(recFile, {});
  let current = null; try { current = await fsp.readFile(dest); } catch (_) { /* not there yet */ }
  if (current && sha(current) === sha(buf)) return { ok: true, message: 'Skin already in place.' };
  if (current && rec[profile.name] !== sha(current)) {
    return { ok: false, message: `A different skin file named ${profile.name}.png is already in the instance (not made by Renzo Client), so it was left alone.` };
  }
  await writeAtomic(dest, buf);
  rec[profile.name] = sha(buf);
  await writeAtomic(recFile, JSON.stringify(rec, null, 2));
  return { ok: true, message: `Skin copied for ${profile.name}.` };
}

// Cape: CustomSkinLoader reads LocalSkin/capes/<name>.png and cannot animate, so an animated sheet is cut down to its first frame
// (d.cropFrame(buf, width, height) -> PNG buffer). The Renzo mod can show the animation separately.
async function syncCape(d, gameDir, profile) {
  const cape = profile.cape;
  if (!NAME_RE.test(profile.name)) return { ok: false, message: 'Profile name is not valid for a cape file.' };
  if (!SKIN_FILE_RE.test(cape.file) || !d.capeDir) return { ok: false, message: 'Cape file name is not valid.' };
  let buf = await fsp.readFile(path.join(d.capeDir, cape.file));
  if (cape.frames > 1) {
    if (typeof d.cropFrame !== 'function') return { ok: false, message: 'Cannot cut the first frame out of the animated cape here.' };
    buf = await d.cropFrame(buf, cape.w, Math.floor(cape.w / 2));
  }
  const base = path.join(gameDir, 'CustomSkinLoader');
  const dest = path.join(base, 'LocalSkin', 'capes', `${profile.name}.png`);
  const recFile = path.join(base, '.frost-skins.json');
  const rec = await readJson(recFile, {});
  const key = `cape:${profile.name}`;
  let current = null; try { current = await fsp.readFile(dest); } catch (_) { /* not there yet */ }
  if (current && sha(current) === sha(buf)) return { ok: true, message: 'Cape already in place.' };
  if (current && rec[key] !== sha(current)) return { ok: false, message: `A different cape file named ${profile.name}.png is already in the instance (not made by Renzo Client), so it was left alone.` };
  await writeAtomic(dest, buf);
  rec[key] = sha(buf);
  await writeAtomic(recFile, JSON.stringify(rec, null, 2));
  return { ok: true, message: `Cape copied for ${profile.name}${cape.frames > 1 ? ' (first frame)' : ''}.` };
}

async function putLocalFirst(gameDir) {
  const file = path.join(gameDir, 'CustomSkinLoader', 'CustomSkinLoader.json');
  let text; try { text = await fsp.readFile(file, 'utf8'); } catch (_) { return null; }   // the mod creates it on its first start
  let cfg; try { cfg = JSON.parse(text); } catch (_) { return 'CustomSkinLoader.json could not be read, so its order was not changed.'; }
  if (!cfg || !Array.isArray(cfg.loadlist)) return null;
  const i = cfg.loadlist.findIndex((e) => e && e.name === 'LocalSkin');
  if (i <= 0) return null;                                  // missing, or already first
  const bak = `${file}.frost-backup`;
  try { await fsp.access(bak); } catch (_) { await fsp.writeFile(bak, text); }
  const [entry] = cfg.loadlist.splice(i, 1); cfg.loadlist.unshift(entry);
  await writeAtomic(file, JSON.stringify(cfg, null, 2));
  return 'Moved LocalSkin to the top of the skin sources.';
}

// d: { gameDir, mc, loader, profile, skinDir, userData, dialog, parent, getMr, getJob, setJob, logLine }
async function prepare(d) {
  const log = (m) => d.logLine && d.logLine(`in-game skin: ${m}`);
  if (d.loader !== 'fabric') return { skipped: 'vanilla' };                  // CustomSkinLoader needs a mod loader
  if (!d.profile || (!d.profile.skin && !d.profile.cape)) return { skipped: 'no-skin' };
  const prefFile = path.join(d.userData, 'ingame-skin.json');
  const prefs = await readJson(prefFile, {});
  const mr = d.getMr();
  let mods = await mr.installed({ type: 'mod', instDir: d.gameDir });
  let csl = mods.find((m) => isCsl(m));
  const auto = d.auto === true;                               // automatic mode: install the skin mod without asking (once per instance)
  const tried = prefs.autoTried || {};
  if (!csl && !prefs.neverAsk && !(auto && tried[d.gameDir])) {
    const answer = auto ? 'yes' : await askToInstall(d);
    if (answer === 'never') { await writeAtomic(prefFile, JSON.stringify({ ...prefs, neverAsk: true })); log('user chose not to be asked again'); return { skipped: 'never' }; }
    if (answer === 'yes') {
      try {
        const r = await installCsl(d, d.gameDir, d.mc); log(r.message);
        if (!r.ok && !auto) await d.dialog.showMessageBox(d.parent || null, { type: 'warning', buttons: ['OK'], title: 'Skin mod', message: 'The skin mod was not installed.', detail: r.message });
        mods = await mr.installed({ type: 'mod', instDir: d.gameDir }); csl = mods.find((m) => isCsl(m));
      } catch (err) { log(`install failed: ${err.message}`); if (!auto) await d.dialog.showMessageBox(d.parent || null, { type: 'warning', buttons: ['OK'], title: 'Skin mod', message: 'The skin mod was not installed.', detail: String(err.message).slice(0, 300) }); }
    }
  }
  if (auto && csl && !tried[d.gameDir]) { try { await writeAtomic(prefFile, JSON.stringify({ ...prefs, autoTried: { ...tried, [d.gameDir]: new Date().toISOString() } })); } catch { /* retried next launch */ } }
  if (!csl) return { skipped: 'no-mod' };
  if (!csl.enabled) { log('CustomSkinLoader is switched off in this instance, skin not copied'); return { skipped: 'mod-disabled' }; }
  if (d.profile.skin) {
    try { const r = await syncSkin(d, d.gameDir, d.profile); log(r.message); if (!r.ok) return { ok: false, message: r.message }; } catch (err) { log(`copy failed: ${err.message}`); return { ok: false, message: err.message }; }
  }
  if (d.profile.cape) {
    try { const r = await syncCape(d, d.gameDir, d.profile); log(r.message); } catch (err) { log(`cape copy failed: ${err.message}`); }
  }
  try { const m = await putLocalFirst(d.gameDir); if (m) log(m); } catch (err) { log(`config order not changed: ${err.message}`); }
  return { ok: true };
}

module.exports = { prepare, CSL_PROJECT_ID, syncSkin, syncCape, putLocalFirst };
