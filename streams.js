'use strict';
// Safe file writing for big downloads, backups and restores.
// Without this, a full disk or a missing permission could crash the app (nobody listening for the error) or make it wait forever.
const { once } = require('events');

const MESSAGE = 'Writing to disk failed (the disk may be full, or there is no permission).';
const friendly = (err) => new Error(err && err.code === 'ENOSPC' ? 'The disk is full.' : err && (err.code === 'EACCES' || err.code === 'EPERM') ? 'No permission to write there.' : MESSAGE);

function guard(out) { out.on('error', () => {}); return out; }   // the error is reported through write()/end(), never as a crash

// Waits for `event`; if the stream closes first (an error closed it) that is a failure.
async function waitFor(out, event, okAfterClose) {
  const ac = new AbortController();
  const a = once(out, event, { signal: ac.signal });
  const b = once(out, 'close', { signal: ac.signal }).then(() => { if (!okAfterClose()) throw friendly(out.errored); });
  a.catch(() => {}); b.catch(() => {});                          // the loser must never become an unhandled rejection
  try { await Promise.race([a, b]); } catch (err) { throw err && err.name === 'AbortError' ? err : friendly(err); } finally { ac.abort(); }
}

async function write(out, buf) {
  if (out.destroyed) throw friendly(out.errored);
  if (!out.write(buf)) await waitFor(out, 'drain', () => false);
}

async function end(out) {
  if (out.destroyed && !out.writableFinished) throw friendly(out.errored);
  out.end();
  await waitFor(out, 'finish', () => out.writableFinished);
}

module.exports = { guard, write, end, friendly };
