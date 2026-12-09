'use strict';
// Builds the Java command for an installed Minecraft version and runs it. No shell is ever involved:
// the command is an argument list, so names and file paths can never turn into extra commands.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const streams = require('./streams');
const { rulesAllow, safeJoin, checkId, currentOs } = require('./install');

// Offline players get the same id vanilla Minecraft derives from the name (not an account, not authenticated).
function offlineUuid(name) {
  const b = crypto.createHash('md5').update(`OfflinePlayer:${name}`).digest();
  b[6] = (b[6] & 0x0f) | 0x30;
  b[8] = (b[8] & 0x3f) | 0x80;
  return b.toString('hex');
}

const substitute = (str, vars) => String(str).replace(/\$\{([a-z_]+)\}/g, (_, k) => (k in vars ? String(vars[k]) : ''));

function collectArgs(list, vars, env) {
  const out = [];
  for (const a of list || []) {
    if (typeof a === 'string') out.push(substitute(a, vars));
    else if (a && rulesAllow(a.rules, env)) for (const v of Array.isArray(a.value) ? a.value : [a.value]) out.push(substitute(v, vars));
  }
  return out;
}

// Tuned Java flags for a smoother game (fewer lag spikes from garbage collection). Only added when asked for (opts.tune).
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
  if (major >= 25) f.push('-XX:+UseCompactObjectHeaders');       // Java 25 product feature (JEP 519): smaller objects, less memory traffic
  return f;
}

// Extra environment for the game process (added to the normal one). Linux: Mesa's threaded OpenGL, a free FPS gain on Intel/AMD
// drivers and ignored by everything else. Never touches system settings.
function gameEnv(platform = process.platform) {
  return platform === 'linux' ? { mesa_glthread: 'true' } : {};
}

// Gives the game process a slightly higher CPU priority than normal programs. Where the OS does not allow it
// (Linux without root), nothing happens. Returns true if it was applied.
function raisePriority(pid, osMod = require('os')) {
  try { osMod.setPriority(pid, osMod.constants.priority.PRIORITY_ABOVE_NORMAL); return true; } catch { return false; }
}

// opts: { root, vjson, marker, gameDir, playerName, memoryMB, javaPath, javaMajor, tune, launcherVersion, env }
function buildCommand(o) {
  const { root, vjson, marker } = o;
  const env = o.env || currentOs();
  const id = checkId(marker.id);
  const classpathFiles = marker.classpath.map((rel) => safeJoin(root, rel));
  const nativesDir = marker.nativesDir ? safeJoin(root, marker.nativesDir) : path.join(root, 'versions', id, 'natives');
  const vars = {
    auth_player_name: o.playerName, auth_uuid: offlineUuid(o.playerName), auth_access_token: '0', auth_xuid: '', clientid: '',
    user_type: 'legacy', user_properties: '{}', version_name: id, version_type: vjson.type || 'release',
    game_directory: o.gameDir, assets_root: path.join(root, 'assets'), game_assets: path.join(root, 'assets', 'virtual', 'legacy'),
    assets_index_name: marker.assetIndexId, natives_directory: nativesDir, launcher_name: 'FrostClient', launcher_version: o.launcherVersion || '0',
    classpath: classpathFiles.join(path.delimiter), classpath_separator: path.delimiter, library_directory: path.join(root, 'libraries'),
  };
  let jvm; let game;
  if (vjson.arguments) {
    jvm = collectArgs(vjson.arguments.jvm, vars, env);
    game = collectArgs(vjson.arguments.game, vars, env);
  } else {   // old versions
    game = String(vjson.minecraftArguments || '').split(' ').filter(Boolean).map((a) => substitute(a, vars));
    jvm = [`-Djava.library.path=${nativesDir}`, '-cp', vars.classpath];
  }
  const lc = vjson.logging && vjson.logging.client;
  if (lc && lc.argument && lc.file && lc.file.id) jvm.push(substitute(lc.argument, { path: safeJoin(path.join(root, 'assets', 'log_configs'), String(lc.file.id)) }));
  if (o.tune) jvm.unshift(...tuneFlags(o.javaMajor, o.memoryMB));
  jvm.unshift(`-Xmx${o.memoryMB}M`);                  // always first
  return { command: o.javaPath, args: [...jvm, vjson.mainClass, ...game], classpathFiles };
}

// Picks the Java to use: the one the user chose, otherwise the closest one that is new enough (64-bit first).
function chooseJava(runtimes, javaPath, needMajor, wantMajor) {
  if (javaPath) {
    const r = runtimes.find((x) => x.path === javaPath);
    if (r) return r.major >= needMajor ? { ok: true, runtime: r } : { ok: false, error: `Minecraft needs Java ${needMajor}, but the Java you picked is Java ${r.major}. Pick a newer Java in Settings.` };
  }
  const wanted = wantMajor ? runtimes.filter((x) => x.major === wantMajor && x.major >= needMajor).sort((a, b) => Number(b.is64) - Number(a.is64))[0] : null;
  if (wanted) return { ok: true, runtime: wanted };           // the recommended (newest safe) Java is there: use it
  const fits = runtimes.filter((x) => x.major >= needMajor).sort((a, b) => Number(b.is64) - Number(a.is64) || a.major - b.major);
  if (fits[0]) return { ok: true, runtime: fits[0] };
  return { ok: false, error: `Minecraft needs Java ${needMajor}, and no suitable Java was found. Open Settings to see how to add one.` };
}

class GameRunner {
  constructor(opts = {}) {
    this.aliveMs = opts.aliveMs || 5000;   // "running" is only claimed after the process has stayed alive this long
    this.proc = null;
    this.info = null;
  }

  get running() { return Boolean(this.proc); }

  start({ command, args, cwd, logFile, id, onStatus, boost = false }) {
    if (this.proc) return { ok: false, error: `Minecraft ${this.info.id} is already running.` };
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    fs.mkdirSync(cwd, { recursive: true });
    const log = streams.guard(fs.createWriteStream(logFile, { flags: 'w' }));
    const tail = [];
    let written = 0;
    let stopped = false;
    let settled = false;
    const push = (buf) => {
      if (written < 20 * 1024 * 1024) { log.write(buf); written += buf.length; }
      for (const line of buf.toString('utf8').split(/\r?\n/)) if (line) { tail.push(line.slice(0, 300)); if (tail.length > 40) tail.shift(); }
    };
    const emit = (state, extra = {}) => onStatus({ state, id, tail: tail.slice(-25), logFile, ...extra });
    let proc;
    try { proc = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, shell: false, env: boost ? { ...process.env, ...gameEnv() } : process.env }); if (boost && proc.pid) raisePriority(proc.pid); } catch (err) { log.end(); return { ok: false, error: `Could not start Java: ${err.message}` }; }
    this.proc = proc;
    this.info = { id, stop: () => { stopped = true; } };
    proc.stdout.on('data', push);
    proc.stderr.on('data', push);
    const timer = setTimeout(() => { if (this.proc === proc && !settled) emit('running', { pid: proc.pid }); }, this.aliveMs);
    const finish = (state, extra) => {
      if (settled) return;
      settled = true; clearTimeout(timer); this.proc = null; this.info = null;
      log.end(() => emit(state, extra));   // report the end only after the log file is completely written
    };
    proc.on('error', (err) => finish('failed', { message: `Java could not be started: ${err.message}` }));
    // Wait for the output pipes to close ('close') so the last log lines are never lost; 'exit' alone can come first.
    const done = (code, signal) => {
      if (stopped) finish('exited', { code, signal, message: 'Minecraft was stopped.' });
      else if (code === 0) finish('exited', { code, signal, message: 'Minecraft closed normally.' });
      else finish('crashed', { code, signal, message: `Minecraft stopped unexpectedly (${signal ? `signal ${signal}` : `exit code ${code}`}).` });
    };
    proc.on('exit', (code, signal) => { setTimeout(() => done(code, signal), 1500).unref(); });   // fallback if a pipe stays open
    proc.on('close', (code, signal) => done(code, signal));
    proc.on('spawn', () => emit('starting', { pid: proc.pid }));
    return { ok: true, pid: proc.pid };
  }

  stop() {
    const p = this.proc;
    if (!p) return false;
    this.info.stop();
    p.kill('SIGTERM');
    setTimeout(() => { if (this.proc === p) p.kill('SIGKILL'); }, 5000).unref();
    return true;
  }
}

module.exports = { offlineUuid, tuneFlags, gameEnv, raisePriority, buildCommand, chooseJava, collectArgs, GameRunner };
