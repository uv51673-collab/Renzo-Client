'use strict';

const CLIENT_ID = '1576176463722451194';
const CLIENT_NAME = 'Renzo Client';
const LOGO_KEY = 'frost_logo';
const RETRY_DELAY_MS = 5000;
const MAX_RETRY_DELAY_MS = 60000;
const CONNECT_TIMEOUT_MS = 8000;
const STOP_TIMEOUT_MS = 1500;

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
      return {
        ...activity,
        details: 'Playing Minecraft',
        state: `Version ${current.version}`,
        startTimestamp: current.startedAt,
      };
    }
    return {
      ...activity,
      details: 'Browsing Renzo Client',
      state: 'Ready to play',
    };
  }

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

  function game(version, startedAt) {
    const timestamp = Number(startedAt);
    current = {
      kind: 'game',
      version: String(version).slice(0, 32),
      startedAt: Number.isFinite(timestamp) ? timestamp : Date.now(),
    };
    log(`Minecraft ${current.version} started; updating Discord presence.`);
    if (!client) connect();
    apply();
  }

  function idle() {
    current = { kind: 'launcher' };
    log('Minecraft stopped; restoring launcher presence.');
    apply();
  }

  async function stop() {
    stopped = true;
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

module.exports = { createPresence };
