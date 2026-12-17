'use strict';

const CLIENT_ID = '1576176463722451194';
const CLIENT_NAME = 'Renzo Client';
const LOGO_KEY = 'frost_logo';
const MC_KEY = 'minecraft';                       // Rich Presence art asset named "minecraft" (upload it in the Discord Developer Portal); used when a server has no icon
const DISCORD_URL = 'https://discord.gg/KSjCUWbBGz';
const POLL_MS = 5000;
const ICON_TIMEOUT_MS = 4000;
const HOST_RE = /^[A-Za-z0-9._-]{1,100}(?::\d{1,5})?$/;
const RETRY_DELAY_MS = 5000;
const MAX_RETRY_DELAY_MS = 60000;
const CONNECT_TIMEOUT_MS = 8000;
const STOP_TIMEOUT_MS = 1500;

const fs = require('fs');
const path = require('path');
const https = require('https');

// Reads renzo/presence.json that the Renzo mod writes ({mode: 'menu'|'single'|'server', address}). Anything odd -> null.
function readPresenceFile(gameDir) {
  try {
    const raw = fs.readFileSync(path.join(gameDir, 'renzo', 'presence.json'), 'utf8');
    if (raw.length > 2048) return null;
    const j = JSON.parse(raw);
    const mode = ['menu', 'single', 'server'].includes(j.mode) ? j.mode : null;
    if (!mode) return null;
    const address = typeof j.address === 'string' && HOST_RE.test(j.address) ? j.address : '';
    return { mode, address };
  } catch (e) { return null; }
}

function isPrivateHost(address) {
  const h = String(address).split(':')[0].toLowerCase();
  return !h || h === 'localhost' || /^(127|10|0)\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || !h.includes('.');
}

// True only if the public icon service really answers with an image for this server (so a broken picture never reaches Discord).
function iconWorks(url) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    try {
      const req = https.get(url, { timeout: ICON_TIMEOUT_MS, headers: { 'User-Agent': 'RenzoClient' } }, (res) => {
        const ok = res.statusCode === 200 && /^image\//i.test(String(res.headers['content-type'] || ''));
        res.resume(); finish(ok);
      });
      req.on('timeout', () => { req.destroy(); finish(false); });
      req.on('error', () => finish(false));
    } catch (e) { finish(false); }
  });
}

function createPresence(options = {}) {
  const clientId = options.clientId || CLIENT_ID;
  const retryDelayMs = options.retryDelayMs || RETRY_DELAY_MS;
  const connectTimeoutMs = options.connectTimeoutMs || CONNECT_TIMEOUT_MS;
  const stopTimeoutMs = options.stopTimeoutMs || STOP_TIMEOUT_MS;
  const onLog = options.onLog || ((message) => console.info(`Discord Rich Presence: ${message}`));
  const onError = options.onError || ((message) => console.error(`Discord Rich Presence: ${message}`));
  let client = null;
  let connectingClient = null;
  let ready = false;
  let stopped = false;
  let retryTimer = null;
  let retryCount = 0;
  let current = { kind: 'launcher' };
  const readPresence = options.readPresence || readPresenceFile;
  const checkIcon = options.checkIcon || iconWorks;
  const iconCache = new Map();           // address -> icon url or ''
  let pollTimer = null;
  let lastKey = '';

  function log(message) {
    onLog(message);
  }

  function report(error) {
    const message = error instanceof Error ? error.message : String(error);
    onError(message);
  }

  function getActivity() {
    const activity = {
      largeImageKey: LOGO_KEY,
      largeImageText: CLIENT_NAME,
    };
    if (current.kind === 'game') {
      const who = '';   // the in-game name is deliberately not shown
      const base = { ...activity, startTimestamp: current.startedAt, buttons: [{ label: 'Join the Renzo Discord', url: DISCORD_URL }] };
      const where = current.where;
      if (where && where.mode === 'server' && where.address) {
        const icon = iconCache.get(where.address);
        return {
          ...base,
          details: `Playing ${where.address}`,
          state: `On Minecraft ${current.version}${who}`,
          largeImageKey: LOGO_KEY,
          largeImageText: CLIENT_NAME,
          smallImageKey: icon || MC_KEY,
          smallImageText: where.address,
        };
      }
      if (where && where.mode === 'single') {
        return { ...base, details: 'Playing Singleplayer', state: `On Minecraft ${current.version}${who}`, largeImageKey: LOGO_KEY, largeImageText: CLIENT_NAME, smallImageKey: MC_KEY, smallImageText: `Minecraft ${current.version}` };
      }
      return { ...base, details: where && where.mode === 'menu' ? 'In the main menu' : 'Playing Minecraft', state: `On Minecraft ${current.version}${who}`, smallImageKey: MC_KEY, smallImageText: `Minecraft ${current.version}` };
    }
    return {
      ...activity,
      details: 'Browsing Renzo Client',
      state: 'Ready to play',
      buttons: [{ label: 'Join the Renzo Discord', url: DISCORD_URL }],
    };
  }

  async function resolveIcon(address) {
    if (iconCache.has(address)) return;
    iconCache.set(address, '');          // placeholder so we do not ask twice at the same time
    if (isPrivateHost(address)) return;
    const url = `https://api.mcsrvstat.us/icon/${encodeURIComponent(address)}`;
    if (await checkIcon(url)) iconCache.set(address, url);
  }

  async function pollGame() {
    if (current.kind !== 'game' || !current.gameDir) return;
    const where = readPresence(current.gameDir);
    if (!where) return;
    if (where.mode === 'server' && where.address) await resolveIcon(where.address);
    if (current.kind !== 'game') return;
    const key = `${where.mode}|${where.address}|${iconCache.get(where.address) || ''}`;
    if (key === lastKey) return;
    lastKey = key;
    current = { ...current, where };
    apply();
  }

  function startPolling() {
    stopPolling();
    lastKey = '';
    pollTimer = setInterval(() => { pollGame().catch(report); }, options.pollMs || POLL_MS);
    if (typeof pollTimer.unref === 'function') pollTimer.unref();
  }
  function stopPolling() { if (pollTimer) clearInterval(pollTimer); pollTimer = null; }

  function apply(target = client) {
    if (!target || target !== client || !ready) return;
    try {
      if (!target.user || typeof target.user.setActivity !== 'function') {
        report(new Error('Discord RPC became ready without an available user; presence was not applied.'));
        return;
      }
      const activity = getActivity();
      Promise.resolve(target.user.setActivity(activity))
        .then(() => log(`Presence updated: ${activity.details} (${activity.state}).`))
        .catch(report);
    } catch (error) {
      report(error);
    }
  }

  function scheduleRetry() {
    if (stopped || retryTimer) return;
    const delay = Math.min(retryDelayMs * (2 ** Math.min(retryCount, 4)), MAX_RETRY_DELAY_MS);
    retryCount += 1;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      connect();
    }, delay);
    if (typeof retryTimer.unref === 'function') retryTimer.unref();
  }

  async function connect() {
    if (stopped || client || connectingClient) return;

    if (!/^\d{17,20}$/.test(clientId)) {
      report(new Error(`Invalid Discord Application ID "${clientId}". Expected a 17-20 digit ID.`));
      return;
    }

    let target;
    try {
      const Client = options.Client || require('@xhayper/discord-rpc').Client;
      log(`Connecting to Discord IPC with Application ID ${clientId}.`);
      target = new Client({ clientId });
      client = target;
      connectingClient = target;
      ready = false;

      target.on('connected', () => {
        if (stopped || client !== target) return;
        log('Discord IPC connection established.');
      });
      target.on('ready', () => {
        if (stopped || client !== target) return;
        ready = true;
        retryCount = 0;
        log('Discord RPC ready; applying current presence.');
        apply(target);
      });
      target.on('ERROR', (error) => {
        const detail = error && (error.message || error.code)
          ? `${error.message || 'Discord RPC error'}${error.code ? ` (${error.code})` : ''}`
          : String(error);
        report(new Error(detail));
      });
      target.on('disconnected', () => {
        if (client !== target) return;
        client = null;
        ready = false;
        if (connectingClient === target) connectingClient = null;
        report(new Error('Discord IPC connection disconnected.'));
        scheduleRetry();
      });

      let timeout;
      try {
        await Promise.race([
          target.login(),
          new Promise((_, reject) => {
            timeout = setTimeout(() => reject(new Error('Connection timed out.')), connectTimeoutMs);
          }),
        ]);
      } finally {
        clearTimeout(timeout);
      }
    } catch (error) {
      if (client === target) {
        client = null;
        ready = false;
      }
      if (target) {
        try {
          await target.destroy();
        } catch (destroyError) {
          report(destroyError);
        }
      }
      report(error);
      scheduleRetry();
    } finally {
      if (connectingClient === target) connectingClient = null;
    }
  }

  function start() {
    stopped = false;
    log('Starting Discord Rich Presence.');
    connect();
  }

  function game(version, startedAt, info = {}) {
    const timestamp = Number(startedAt);
    current = {
      kind: 'game',
      version: String(version).slice(0, 32),
      startedAt: Number.isFinite(timestamp) ? timestamp : Date.now(),
      player: typeof info.player === 'string' ? info.player.slice(0, 32) : '',
      gameDir: typeof info.gameDir === 'string' ? info.gameDir : '',
      where: null,
    };
    startPolling();
    log(`Minecraft ${current.version} started; updating Discord presence.`);
    if (!client) connect();
    apply();
  }

  function idle() {
    current = { kind: 'launcher' };
    stopPolling();
    log('Minecraft stopped; restoring launcher presence.');
    apply();
  }

  async function stop() {
    stopped = true;
    stopPolling();
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;

    const target = client;
    client = null;
    connectingClient = null;
    ready = false;
    if (!target) return;

    try {
      if (target.user) await withTimeout(target.user.clearActivity(), 'Clearing presence timed out.');
    } catch (error) {
      report(error);
    }
    try {
      await withTimeout(target.destroy(), 'Closing the RPC connection timed out.');
    } catch (error) {
      report(error);
    }
  }

  function withTimeout(promise, message) {
    let timeout;
    return Promise.race([
      promise,
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error(message)), stopTimeoutMs);
      }),
    ]).finally(() => clearTimeout(timeout));
  }

  return { start, game, idle, stop };
}

module.exports = { createPresence, readPresenceFile, isPrivateHost };
