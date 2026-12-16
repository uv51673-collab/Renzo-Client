'use strict';
const assert = require('assert');
const { EventEmitter } = require('events');
const { createPresence } = require('../rpc');

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const clients = [];
let failNextLogin = true;
let passed = 0;
const logs = [];
const check = (condition, message) => { assert(condition, message); passed += 1; };
const equal = (actual, expected, message) => { assert.strictEqual(actual, expected, message); passed += 1; };
const deepEqual = (actual, expected, message) => { assert.deepStrictEqual(actual, expected, message); passed += 1; };

class FakeClient extends EventEmitter {
  constructor(options) {
    super();
    this.clientId = options.clientId;
    this.activities = [];
    this.clearCount = 0;
    this.destroyCount = 0;
    this.hangClearActivity = false;
    this.failActivity = false;
    this.user = {
      setActivity: (activity) => {
        this.activities.push(activity);
        return this.failActivity ? Promise.reject(new Error('Discord rejected the activity.')) : Promise.resolve();
      },
      clearActivity: () => {
        this.clearCount += 1;
        return this.hangClearActivity ? new Promise(() => {}) : Promise.resolve();
      },
    };
    clients.push(this);
  }

  login() {
    if (failNextLogin) {
      failNextLogin = false;
      return Promise.reject(new Error('Discord is unavailable.'));
    }
    setImmediate(() => {
      this.emit('connected');
      this.emit('ready');
    });
    return Promise.resolve();
  }

  destroy() {
    this.destroyCount += 1;
    return Promise.resolve();
  }
}

(async () => {
  const errors = [];
  const presence = createPresence({
    Client: FakeClient,
    retryDelayMs: 10,
    connectTimeoutMs: 30,
    stopTimeoutMs: 10,
    onError: (message) => errors.push(message),
    onLog: (message) => logs.push(message),
  });

  presence.start();
  await delay(35);
  check(clients.length >= 2, 'retries when Discord is unavailable');
  check(errors.includes('Discord is unavailable.'), 'reports an unavailable Discord connection');
  check(logs.some((message) => /Connecting to Discord IPC/.test(message)), 'logs the IPC connection attempt');

  const connected = clients[clients.length - 1];
  equal(connected.clientId, '1576176463722451194', 'uses the configured Discord Application ID');
  check(logs.includes('Discord IPC connection established.'), 'logs a successful IPC connection');
  check(logs.includes('Discord RPC ready; applying current presence.'), 'logs the ready event');
  const launcherActivity = connected.activities[0];
  deepEqual(
    { details: launcherActivity.details, state: launcherActivity.state, largeImageKey: launcherActivity.largeImageKey },
    { details: 'Browsing Renzo Client', state: 'Ready to play', largeImageKey: 'frost_logo' },
  );
  equal(launcherActivity.name, undefined, 'does not send an unsupported activity name field');
  equal(connected.activities[0].largeImageText, 'Renzo Client');
  equal(connected.activities[0].startTimestamp, undefined);
  check(logs.some((message) => /Presence updated: Browsing Renzo Client/.test(message)), 'logs successful launcher activity application');

  const startedAt = Date.now() - 15000;
  presence.game('1.21.1', startedAt);
  await delay(0);
  const gameActivity = connected.activities[1];
  equal(gameActivity.details, 'Playing Minecraft');
  equal(gameActivity.state, 'On Minecraft 1.21.1');
  equal(gameActivity.largeImageKey, 'frost_logo');
  equal(gameActivity.smallImageKey, 'minecraft', 'Minecraft logo badge while the game runs');
  equal(gameActivity.startTimestamp, startedAt);

  connected.failActivity = true;
  presence.game('1.21.2', startedAt);
  await delay(0);
  check(errors.includes('Discord rejected the activity.'), 'reports rejected activity updates even after earlier connection errors');
  connected.failActivity = false;

  presence.idle();
  await delay(0);
  equal(connected.activities[3].details, 'Browsing Renzo Client');
  equal(connected.activities[3].state, 'Ready to play');

  connected.emit('disconnected');
  check(errors.includes('Discord IPC connection disconnected.'), 'reports IPC disconnection');
  presence.game('1.20.4', startedAt);
  await delay(25);
  const reconnected = clients[clients.length - 1];
  check(reconnected !== connected);
  equal(reconnected.activities[0].details, 'Playing Minecraft');
  equal(reconnected.activities[0].state, 'On Minecraft 1.20.4');
  equal(reconnected.activities[0].startTimestamp, startedAt);

  reconnected.hangClearActivity = true;
  await presence.stop();
  equal(reconnected.clearCount, 1, 'clears presence before exit');
  equal(reconnected.destroyCount, 1, 'closes the RPC client on exit');
  check(errors.some((message) => /Clearing presence timed out/.test(message)), 'reports an RPC cleanup timeout');
  const clientCount = clients.length;
  reconnected.emit('disconnected');
  await delay(20);
  equal(clients.length, clientCount, 'does not reconnect after stop');

  const invalidErrors = [];
  const beforeInvalidId = clients.length;
  createPresence({
    Client: FakeClient,
    clientId: 'not-an-application-id',
    onError: (message) => invalidErrors.push(message),
  }).start();
  await delay(0);
  equal(clients.length, beforeInvalidId, 'does not attempt IPC with a malformed Application ID');
  check(invalidErrors.some((message) => /Invalid Discord Application ID/.test(message)), 'reports an invalid Application ID');

  // --- server / singleplayer / icon fallback / IGN ---
  {
    let where = { mode: 'server', address: 'play.example.net' };
    let iconOk = true; const asked = [];
    const mk = () => { const before = clients.length; return before; };
    failNextLogin = false;
    const p2 = createPresence({
      Client: FakeClient, retryDelayMs: 5, connectTimeoutMs: 30, stopTimeoutMs: 10, pollMs: 15,
      readPresence: () => where, checkIcon: async (url) => { asked.push(url); return iconOk; },
      onError: () => {}, onLog: () => {},
    });
    p2.start(); await delay(20);
    const c = clients[clients.length - 1];
    p2.game('1.21.1', Date.now(), { player: 'RenzoTheGoat', gameDir: '/x' });
    await delay(60);
    const act = c.activities[c.activities.length - 1];
    equal(act.details, 'Playing play.example.net', 'shows the server address');
    equal(act.state, 'On Minecraft 1.21.1 \u00b7 RenzoTheGoat', 'shows the player name and version');
    equal(act.largeImageKey, 'frost_logo', 'the Renzo logo is always the big image');
    equal(act.smallImageKey, 'https://api.mcsrvstat.us/icon/play.example.net', 'uses the server icon as the side badge when it really loads');
    equal(act.buttons[0].url, 'https://discord.gg/KSjCUWbBGz', 'has the Discord button');
    check(asked.length === 1, 'asks for the icon once per server');
    iconOk = false; where = { mode: 'server', address: 'other.example.org:25570' };
    await delay(60);
    const act2 = c.activities[c.activities.length - 1];
    equal(act2.details, 'Playing other.example.org:25570', 'switches to the next server');
    equal(act2.largeImageKey, 'frost_logo', 'Renzo logo stays big');
    equal(act2.smallImageKey, 'minecraft', 'falls back to the Minecraft logo when the icon does not load');
    where = { mode: 'single', address: '' };
    await delay(60);
    equal(c.activities[c.activities.length - 1].details, 'Playing Singleplayer', 'shows singleplayer');
    where = { mode: 'server', address: '192.168.1.5:25565' };
    await delay(60);
    const act3 = c.activities[c.activities.length - 1];
    equal(act3.smallImageKey, 'minecraft', 'never asks the web for a private address icon');
    check(!asked.some((u) => /192\.168/.test(u)), 'no web request for a private address');
    where = { mode: 'server', address: 'bad host!' };
    await delay(40);
    p2.idle(); await p2.stop();
  }
  {
    const { readPresenceFile, isPrivateHost } = require('../rpc');
    const fs = require('fs'); const os = require('os'); const path = require('path');
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'rpc-'));
    equal(readPresenceFile(d), null, 'no file means no info');
    fs.mkdirSync(path.join(d, 'renzo'));
    fs.writeFileSync(path.join(d, 'renzo', 'presence.json'), JSON.stringify({ mode: 'server', address: 'mc.hypixel.net' }));
    deepEqual(readPresenceFile(d), { mode: 'server', address: 'mc.hypixel.net' }, 'reads a valid file');
    fs.writeFileSync(path.join(d, 'renzo', 'presence.json'), JSON.stringify({ mode: 'server', address: 'a b;rm -rf' }));
    deepEqual(readPresenceFile(d), { mode: 'server', address: '' }, 'drops an unsafe address');
    fs.writeFileSync(path.join(d, 'renzo', 'presence.json'), '{nope');
    equal(readPresenceFile(d), null, 'ignores broken JSON');
    check(isPrivateHost('localhost') && isPrivateHost('10.0.0.2:25565') && isPrivateHost('myserver') && !isPrivateHost('play.example.net'), 'private host detection');
  }

  console.log(`${passed} passed, 0 failed`);
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
