// Real playtime tracking (main process). A session starts when Minecraft reports "running" and ends when it exits or crashes.
// Stored in one small JSON file. While a game runs, a heartbeat keeps "seen" fresh, so if the launcher itself dies
// the next start closes that session at the last heartbeat instead of losing it or counting hours that never happened.
'use strict';
const fs = require('fs');
const path = require('path');

const MIN_SESSION_SEC = 5;      // ignore blips (a game that dies right away is not "playtime")
const KEEP_DAYS = 90;

const dayKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

function create({ file, now = Date.now, heartbeatMs = 60000, setIntervalFn = setInterval, clearIntervalFn = clearInterval }) {
  let data = { version: 1, totalSec: 0, sessions: 0, longestSec: 0, days: {}, byKey: {}, active: null, last: null };
  let timer = null;

  function save() {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.tmp-${process.pid}`;
      fs.writeFileSync(tmp, JSON.stringify(data));
      fs.renameSync(tmp, file);
    } catch { /* never block playing because stats could not be saved */ }
  }

  // Add [fromMs, toMs) to the per-day totals, splitting at local midnight.
  function addToDays(fromMs, toMs) {
    let t = fromMs;
    while (t < toMs) {
      const d = new Date(t);
      const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
      const end = Math.min(next, toMs);
      const k = dayKey(t);
      data.days[k] = (data.days[k] || 0) + Math.round((end - t) / 1000);
      t = end;
    }
  }

  function close(endMs) {
    const a = data.active;
    data.active = null;
    if (!a) return null;
    const end = Math.max(a.since, endMs);
    const sec = Math.round((end - a.since) / 1000);
    if (sec < MIN_SESSION_SEC) return null;
    data.totalSec += sec; data.sessions += 1; data.longestSec = Math.max(data.longestSec, sec);
    data.byKey[a.key] = (data.byKey[a.key] || 0) + sec;
    data.last = { key: a.key, sec, at: new Date(end).toISOString() };
    addToDays(a.since, end);
    const cutoff = dayKey(end - KEEP_DAYS * 86400000);
    for (const k of Object.keys(data.days)) if (k < cutoff) delete data.days[k];
    return sec;
  }

  function stopTimer() { if (timer) { clearIntervalFn(timer); timer = null; } }

  function load() {
    try {
      const j = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (j && j.version === 1) data = { ...data, ...j, days: j.days || {}, byKey: j.byKey || {} };
    } catch { /* first run or unreadable file: start fresh */ }
    if (data.active) { close(data.active.seen || data.active.since); save(); }   // the launcher died mid-game: count up to the last heartbeat
  }

  function start(key) {
    if (data.active) { close(now()); }
    stopTimer();
    data.active = { key: String(key), since: now(), seen: now() };
    save();
    timer = setIntervalFn(() => { if (data.active) { data.active.seen = now(); save(); } }, heartbeatMs);
    if (timer && timer.unref) timer.unref();
  }

  function stop() {
    stopTimer();
    const sec = close(now());
    save();
    return sec;
  }

  function summary() {
    const t = now();
    const live = data.active ? Math.max(0, Math.round((t - data.active.since) / 1000)) : 0;
    const days = [];
    for (let i = 6; i >= 0; i--) { const k = dayKey(t - i * 86400000); days.push({ date: k, sec: data.days[k] || 0 }); }
    const k0 = dayKey(t);
    days[6].sec += data.active ? Math.round((t - Math.max(data.active.since, new Date(new Date(t).getFullYear(), new Date(t).getMonth(), new Date(t).getDate()).getTime())) / 1000) : 0;
    return {
      totalSec: data.totalSec + live, weekSec: days.reduce((n, d) => n + d.sec, 0), sessions: data.sessions + (live >= MIN_SESSION_SEC ? 1 : 0),
      longestSec: Math.max(data.longestSec, live), days, today: k0, playingNow: Boolean(data.active), last: data.last,
      byKey: data.byKey,
    };
  }

  load();
  return { start, stop, summary };
}

module.exports = { create, dayKey, MIN_SESSION_SEC };
