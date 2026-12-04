'use strict';
// Minecraft "server list ping": asks a server who is online. Runs only when the user presses a button,
// with short timeouts and a size cap. The server's answer is treated as plain text, never as instructions.
const net = require('net');
const dns = require('dns');

const MAX_BYTES = 128 * 1024;
const HOST_RE = /^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/;

class PingError extends Error {}

function checkHost(host) {
  if (typeof host !== 'string' || !HOST_RE.test(host)) throw new PingError('The server address is not valid. Use a name like play.example.com or an IP address.');
  return host.toLowerCase();
}
function checkPort(port) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new PingError('The port must be a number from 1 to 65535.');
  return port;
}
// "host", "host:25566" -> { host, port }
function parseAddress(text) {
  const t = String(text || '').trim();
  const m = /^(.*?)(?::(\d{1,5}))?$/.exec(t);
  return { host: checkHost(m[1]), port: m[2] ? checkPort(Number(m[2])) : 25565, explicitPort: Boolean(m[2]) };
}

function writeVarInt(n) {
  const out = [];
  let v = n >>> 0;
  do { let b = v & 0x7F; v >>>= 7; if (v) b |= 0x80; out.push(b); } while (v);
  return Buffer.from(out);
}
function readVarInt(buf, offset = 0) {
  let value = 0;
  for (let i = 0; i < 5; i++) {
    if (offset + i >= buf.length) return null;               // need more bytes
    const b = buf[offset + i];
    value |= (b & 0x7F) << (7 * i);
    if (!(b & 0x80)) return { value: value >>> 0, size: i + 1 };
  }
  throw new PingError('The server sent something that is not a Minecraft answer.');
}
const packet = (id, payload = Buffer.alloc(0)) => { const body = Buffer.concat([writeVarInt(id), payload]); return Buffer.concat([writeVarInt(body.length), body]); };
const mcString = (s) => { const b = Buffer.from(s, 'utf8'); return Buffer.concat([writeVarInt(b.length), b]); };

// The description can be plain text or a nested {text, extra:[...]} object. Colour codes are removed.
function plainText(d, depth = 0) {
  if (depth > 6 || d == null) return '';
  if (typeof d === 'string') return d;
  if (Array.isArray(d)) return d.map((x) => plainText(x, depth + 1)).join('');
  let out = typeof d.text === 'string' ? d.text : '';
  if (Array.isArray(d.extra)) out += d.extra.map((x) => plainText(x, depth + 1)).join('');
  return out;
}
const cleanMotd = (s) => String(s).replace(/§./g, '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);

function parseStatus(json) {
  let d;
  try { d = JSON.parse(json); } catch { throw new PingError('The server sent an unreadable status.'); }
  if (!d || typeof d !== 'object') throw new PingError('The server sent an unreadable status.');
  const num = (n) => (Number.isFinite(n) && n >= 0 ? n : null);
  return {
    motd: cleanMotd(plainText(d.description)),
    version: d.version && typeof d.version.name === 'string' ? cleanMotd(d.version.name).slice(0, 60) : null,
    players: d.players ? { online: num(d.players.online), max: num(d.players.max) } : null,
  };
}

function connectAndAsk({ host, port, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host, port });
    let buf = Buffer.alloc(0);
    let status = null;
    let pingSentAt = 0;
    let done = false;
    const finish = (err, result) => { if (done) return; done = true; clearTimeout(deadline); clearTimeout(pongTimer); sock.destroy(); err ? reject(err) : resolve(result); };
    const deadline = setTimeout(() => finish(new PingError('No answer from the server in time.')), timeoutMs);
    let pongTimer = null;
    sock.on('error', (e) => finish(new PingError(e.code === 'ECONNREFUSED' ? 'The server refused the connection (is it running, and is the port right?).' : e.code === 'ENOTFOUND' ? 'That server name was not found.' : `Could not connect (${e.code || e.message}).`)));
    sock.on('close', () => { if (status) finish(null, { ...status, latencyMs: null }); else finish(new PingError('The server closed the connection without answering.')); });
    sock.on('connect', () => {
      sock.write(Buffer.concat([
        packet(0x00, Buffer.concat([writeVarInt(767), mcString(host), Buffer.from([port >> 8, port & 255]), writeVarInt(1)])),
        packet(0x00),
      ]));
    });
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (buf.length > MAX_BYTES) return finish(new PingError('The server sent far too much data, so it was ignored.'));
      try {
        for (;;) {
          const len = readVarInt(buf, 0);
          if (!len || buf.length < len.size + len.value) return;
          const body = buf.subarray(len.size, len.size + len.value);
          buf = buf.subarray(len.size + len.value);
          const id = readVarInt(body, 0);
          if (!id) throw new PingError('The server sent something that is not a Minecraft answer.');
          const rest = body.subarray(id.size);
          if (id.value === 0x00 && !status) {
            const sl = readVarInt(rest, 0);
            if (!sl || rest.length < sl.size + sl.value) throw new PingError('The server sent a broken status.');
            status = parseStatus(rest.subarray(sl.size, sl.size + sl.value).toString('utf8'));
            pingSentAt = Date.now();
            const payload = Buffer.alloc(8); payload.writeBigInt64BE(BigInt(pingSentAt));
            sock.write(packet(0x01, payload));
            pongTimer = setTimeout(() => finish(null, { ...status, latencyMs: null }), 2500);   // status is enough if no pong comes
          } else if (id.value === 0x01 && status) {
            return finish(null, { ...status, latencyMs: Math.max(1, Date.now() - pingSentAt) });
          } else throw new PingError('The server sent something unexpected.');
        }
      } catch (e) { finish(e instanceof PingError ? e : new PingError('The server sent something unreadable.')); }
    });
  });
}

// Real Minecraft looks up an SRV record when no port is typed; do the same, then fall back to the plain address.
async function ping({ host, port, explicitPort = false, timeoutMs = 5000, resolveSrv = (n) => dns.promises.resolveSrv(n) }) {
  host = checkHost(host); port = checkPort(port);
  let target = { host, port };
  if (!explicitPort && port === 25565) {
    try {
      const recs = await Promise.race([resolveSrv(`_minecraft._tcp.${host}`), new Promise((_, rej) => setTimeout(() => rej(new Error('srv timeout')), 2000))]);
      if (Array.isArray(recs) && recs[0] && HOST_RE.test(String(recs[0].name)) && Number.isInteger(recs[0].port)) target = { host: recs[0].name, port: recs[0].port };
    } catch { /* no SRV record: use the address as typed */ }
  }
  return connectAndAsk({ ...target, timeoutMs });
}

module.exports = { ping, parseAddress, parseStatus, checkHost, checkPort, writeVarInt, readVarInt, plainText, cleanMotd, PingError };
