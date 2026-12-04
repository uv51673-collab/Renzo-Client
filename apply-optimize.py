# Frost Client speed-up patch. Run from the launcher folder (the one with main.js):   python3 apply-optimize.py
# All-or-nothing: if any anchor is missing nothing is changed. Backups go to *.bak-opt. Safe to run twice.
import os, shutil, sys

def edits():
    return {
    'launch.js': [
      ("// opts: { root, vjson, marker, gameDir, playerName, memoryMB, javaPath, launcherVersion, env }",
"""// Tuned Java flags for a smoother game (fewer lag spikes from garbage collection). Only added when asked for (opts.tune).
// Java 17+ gets the full G1 set; older Java gets a light, safe set; unknown Java gets nothing.
function tuneFlags(major, memoryMB) {
  if (!Number.isInteger(major) || major < 8 || !Number.isInteger(memoryMB) || memoryMB < 256) return [];
  const xms = `-Xms${Math.min(1024, memoryMB)}M`;                    // start with a sane heap so it does not keep resizing
  if (major < 17) return [xms, '-XX:+UseG1GC', '-XX:+ParallelRefProcEnabled', '-XX:MaxGCPauseMillis=50', '-XX:+DisableExplicitGC'];
  const f = [xms, '-XX:+UnlockExperimentalVMOptions', '-XX:+UseG1GC', '-XX:+ParallelRefProcEnabled', '-XX:MaxGCPauseMillis=37', '-XX:+DisableExplicitGC',
    '-XX:G1NewSizePercent=30', '-XX:G1MaxNewSizePercent=40', '-XX:G1ReservePercent=20', '-XX:G1HeapWastePercent=5', '-XX:G1MixedGCCountTarget=4',
    '-XX:InitiatingHeapOccupancyPercent=15', '-XX:G1MixedGCLiveThresholdPercent=90', '-XX:G1RSetUpdatingPauseTimePercent=5',
    '-XX:SurvivorRatio=32', '-XX:MaxTenuringThreshold=1', '-XX:+PerfDisableSharedMem'];
  if (memoryMB >= 1024) f.push('-XX:G1HeapRegionSize=8M');
  return f;
}

// opts: { root, vjson, marker, gameDir, playerName, memoryMB, javaPath, javaMajor, tune, launcherVersion, env }"""),
      ("  jvm.unshift(`-Xmx${o.memoryMB}M`);",
       "  if (o.tune) jvm.unshift(...tuneFlags(o.javaMajor, o.memoryMB));\n  jvm.unshift(`-Xmx${o.memoryMB}M`);                  // always first"),
      ("module.exports = { offlineUuid, buildCommand,", "module.exports = { offlineUuid, tuneFlags, buildCommand,"),
    ],
    'settings.js': [
      ("  return { memoryMB: mem, javaPath, limits: lim };", "  return { memoryMB: mem, javaPath, fastFlags: raw.fastFlags !== false, limits: lim };"),
      ("JSON.stringify({ memoryMB: s.memoryMB, javaPath: s.javaPath }, null, 2)", "JSON.stringify({ memoryMB: s.memoryMB, javaPath: s.javaPath, fastFlags: s.fastFlags }, null, 2)"),
      ("  if (patch && 'javaPath' in patch) {", """  if (patch && 'fastFlags' in patch) {
    if (typeof patch.fastFlags !== 'boolean') return { ok: false, error: 'Invalid value for fast mode.' };
    cur.fastFlags = patch.fastFlags;
  }
  if (patch && 'javaPath' in patch) {"""),
    ],
    'java.js': [
      ("let cache = null;\nlet lastScan = { errors: [], candidates: 0 };\nasync function detect(force) {\n  if (cache && !force) return cache;\n",
"""// Remembers what each Java file answered, keyed by its path, size and modified time, so starting the launcher does not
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
"""),
      ("      seen.add(real);\n      files.push(real);", "      seen.add(real);\n      files.push({ real, stamp: `${st.size}:${Math.round(st.mtimeMs)}` });"),
      ("""  const runtimes = [];
  const errors = [];
  for (let i = 0; i < files.length; i += 2) {       // at most 2 probes at once (gentle on old PCs)
    const batch = await Promise.all(files.slice(i, i + 2).map(async (f) => ({ f, r: await probe(f) })));
    for (const { f, r } of batch) { if (r.info) runtimes.push({ path: f, ...r.info }); else errors.push({ path: f, error: r.error }); }
  }""",
"""  const runtimes = [];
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
  saveProbeCache(fresh);"""),
    ],
    'main.js': [
      ("backgroundColor: '#0b1118',", "backgroundColor: '#0b1118',\n    show: false,                 // shown once the first page is painted: no white flash, feels faster"),
      ("sandbox: true,", "sandbox: true,\n      spellcheck: false,         // saves memory and start-up work: there is nothing to spell-check"),
      ("win.loadFile(path.join(__dirname, 'renderer', 'index.html'));", "win.once('ready-to-show', () => win.show());\n  setTimeout(() => { if (!win.isDestroyed() && !win.isVisible()) win.show(); }, 4000);   // never stay hidden if the event is missed\n  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));"),
      ("javaPath: pick.runtime.path, launcherVersion: app.getVersion() });", "javaPath: pick.runtime.path, javaMajor: pick.runtime.major, tune: cfg.fastFlags, launcherVersion: app.getVersion() });"),
      ('@WHEN', None),   # handled below: works with or without the Discord RPC / single-instance changes
    ],
    'renderer/app.js': [
      ("function settingsPage() {\n  return h('div', {}, h('h1', {}, 'Settings'), h('p', { class: 'sub' }, 'Java and memory for Minecraft. More settings arrive in later phases.'),\n    h('div', { class: 'settings-grid' }, javaPanel(), memoryPanel()));",
"""function perfPanel() {
  const s = state.settings;
  if (!s) return h('div', { class: 'panel' }, h('h2', {}, 'Performance'), h('div', { class: 'skeleton' }));
  const on = s.fastFlags !== false;
  return h('div', { class: 'panel' },
    h('h2', {}, 'Performance'),
    h('p', { class: 'muted' }, 'Fast mode starts Minecraft with tuned Java settings (the G1 garbage collector). This means fewer lag spikes and smoother frame times. Java 17 or newer gets the full set, older Java a lighter one.'),
    h('p', { class: 'muted' }, 'Turn it off if a modpack tells you to use its own Java flags.'),
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => saveSettings({ fastFlags: !on }, on ? 'Fast mode is off.' : 'Fast mode is on.') }, on ? 'Fast mode: On (click to turn off)' : 'Fast mode: Off (click to turn on)')),
  );
}

function settingsPage() {
  return h('div', {}, h('h1', {}, 'Settings'), h('p', { class: 'sub' }, 'Java, memory and performance for Minecraft. More settings arrive in later phases.'),
    h('div', { class: 'settings-grid' }, javaPanel(), memoryPanel(), perfPanel()));"""),
    ],
    }

MARK = {'launch.js': 'function tuneFlags', 'settings.js': 'fastFlags', 'java.js': 'probeCacheFile', 'main.js': 'Warm up while the window loads', 'renderer/app.js': 'function perfPanel'}
WARM_LINES = """  // Warm up while the window loads: the Java list and Mojang's version list are ready (cached) when the pages ask for them.
  try { java.detect(false).then(() => { try { reportScan(); } catch { /* ignore */ } }).catch(() => {}); } catch { /* ignore */ }
  try { fetchManifest(false).catch(() => {}); } catch { /* ignore */ }"""
WHEN_PLAIN = "app.whenReady().then(createWindow);"
WHEN_RPC = "app.whenReady().then(() => { createWindow(); rpc.start(); });"
WHEN_LOCK = "app.whenReady().then(() => {"

def main():
    if not os.path.exists('main.js') or not os.path.exists('launch.js'):
        print('Run this inside the launcher folder (where main.js is).'); sys.exit(1)
    plan = {}
    for f, lst in edits().items():
        src = open(f).read()
        if MARK[f] in src and not (f == 'settings.js' and src.count('fastFlags') < 3):
            print(f'{f}: already patched, skipped'); continue
        for a, b in lst:
            if a == '@WHEN':
                if WHEN_RPC in src: a, b = WHEN_RPC, 'app.whenReady().then(() => {\n  createWindow();\n  rpc.start();\n' + WARM_LINES + '\n});'
                elif WHEN_PLAIN in src: a, b = WHEN_PLAIN, 'app.whenReady().then(() => {\n  createWindow();\n' + WARM_LINES + '\n});'
                elif src.count(WHEN_LOCK) == 1: a, b = WHEN_LOCK, WHEN_LOCK + '\n' + WARM_LINES
                else: print('main.js: could not find the app.whenReady line. Nothing changed.'); sys.exit(1)
            if a not in src:
                print(f'{f}: anchor not found, NOTHING was changed.\n  missing: {a[:70]!r}'); sys.exit(1)
            src = src.replace(a, b, 1)
        plan[f] = src
    for f, src in plan.items():
        shutil.copy(f, f + '.bak-opt')
        open(f, 'w').write(src)
        print(f'{f}: patched (backup {f}.bak-opt)')
    print('Done.' if plan else 'Nothing to do.')

main()
