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
  equal(gameActivity.state, 'Version 1.21.1');
  equal(gameActivity.largeImageKey, 'frost_logo');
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
  equal(reconnected.activities[0].state, 'Version 1.20.4');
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

  console.log(`${passed} passed, 0 failed`);
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
