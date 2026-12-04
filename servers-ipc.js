'use strict';
// Saved server list (servers.json) and on-demand status checks. Nothing is ever checked in the background.
const fs = require('fs');
const crypto = require('crypto');
const sp = require('./serverping');

const MAX_SERVERS = 50;
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const cleanName = (s) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();

function checkName(name) {
  const n = cleanName(name);
  if (!n || n.length > 40) throw new sp.PingError('Give the server a name (1 to 40 characters).');
  return n;
}

function sanitize(raw) {
  const out = [];
  for (const s of Array.isArray(raw && raw.servers) ? raw.servers : []) {
    try {
      if (!s || !ID_RE.test(String(s.id))) continue;
      out.push({ id: s.id, name: checkName(s.name), host: sp.checkHost(s.host), port: sp.checkPort(s.port), explicitPort: Boolean(s.explicitPort), favorite: Boolean(s.favorite) });
    } catch { /* drop a damaged entry, keep the rest */ }
  }
  return out.slice(0, MAX_SERVERS);
}

function register(d) {
  const { ipcMain, dialog, BrowserWindow, file, logLine, describeError, ping = sp.ping } = d;
  const read = () => { try { return sanitize(JSON.parse(fs.readFileSync(file(), 'utf8'))); } catch { return []; } };
  const write = (servers) => { fs.mkdirSync(require('path').dirname(file()), { recursive: true }); const tmp = `${file()}.tmp`; fs.writeFileSync(tmp, JSON.stringify({ servers }, null, 2)); fs.renameSync(tmp, file()); };
  const sorted = (l) => [...l].sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name));
  const call = async (fn) => {
    try { return { ok: true, ...(await fn()) }; } catch (err) {
      if (err instanceof sp.PingError) return { ok: false, error: err.message };
      logLine(`servers: ${describeError(err)}`);
      return { ok: false, error: 'Something went wrong while saving. Check disk space and permissions.' };
    }
  };

  ipcMain.handle('servers:list', () => call(async () => ({ servers: sorted(read()) })));

  ipcMain.handle('servers:add', (_e, o) => call(async () => {
    const list = read();
    if (list.length >= MAX_SERVERS) throw new sp.PingError(`You can save up to ${MAX_SERVERS} servers.`);
    const a = sp.parseAddress(o && o.address);
    list.push({ id: crypto.randomUUID(), name: checkName(o && o.name), host: a.host, port: a.port, explicitPort: a.explicitPort, favorite: false });
    write(list);
    return { servers: sorted(list) };
  }));

  ipcMain.handle('servers:update', (_e, o) => call(async () => {
    const list = read();
    const s = list.find((x) => x.id === (o && o.id));
    if (!s) throw new sp.PingError('That server is not in the list anymore.');
    if (o.name !== undefined) s.name = checkName(o.name);
    if (o.address !== undefined) { const a = sp.parseAddress(o.address); s.host = a.host; s.port = a.port; s.explicitPort = a.explicitPort; }
    if (o.favorite !== undefined) s.favorite = Boolean(o.favorite);
    write(list);
    return { servers: sorted(list) };
  }));

  ipcMain.handle('servers:remove', (e, o) => call(async () => {
    const list = read();
    const s = list.find((x) => x.id === (o && o.id));
    if (!s) throw new sp.PingError('That server is not in the list anymore.');
    const res = await dialog.showMessageBox(BrowserWindow.fromWebContents(e.sender), {
      type: 'warning', buttons: ['Remove', 'Cancel'], defaultId: 1, cancelId: 1, title: 'Remove server',
      message: `Remove "${s.name}" from your list?`, detail: 'Only the entry in Renzo Client is removed. The server itself is not affected.',
    });
    if (res.response !== 0) return { cancelled: true, servers: sorted(list) };
    const left = list.filter((x) => x.id !== s.id);
    write(left);
    return { servers: sorted(left) };
  }));

  // A failed check is a normal answer ("offline"), not an app error.
  ipcMain.handle('servers:ping', (_e, o) => call(async () => {
    const s = read().find((x) => x.id === (o && o.id));
    if (!s) throw new sp.PingError('That server is not in the list anymore.');
    try { return { status: { online: true, ...(await ping({ host: s.host, port: s.port, explicitPort: s.explicitPort })), checkedAt: Date.now() } }; } catch (err) {
      if (err instanceof sp.PingError) return { status: { online: false, error: err.message, checkedAt: Date.now() } };
      throw err;
    }
  }));
}

module.exports = { register, sanitize };
