'use strict';
// Turns one instance into a shareable modpack file, so it can be uploaded to Modrinth (.mrpack) or CurseForge (.zip).
//  - Modrinth pack: mods / resource packs / shader packs that exist on Modrinth (found by their checksum) are listed with their
//    official download link and checksums; everything else is packed into overrides/.
//  - CurseForge pack: files installed from CurseForge through the Content Browser are listed by project and file id;
//    everything else is packed into overrides/.
//  - config/ is always packed into overrides/. Worlds, screenshots, logs, options.txt and account files are never included.
// Pure Node (own small ZIP writer), no network except the checksum lookups the injected `identify` does.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const FOLDERS = [['mods', /\.jar$/i], ['resourcepacks', /\.zip$/i], ['shaderpacks', /\.zip$/i]];
const NAME_RE = /^[A-Za-z0-9._ ()+\-[\]]{1,150}$/;
const MAX_FILE = 200 * 1024 * 1024, MAX_TOTAL = 600 * 1024 * 1024, MAX_ENTRIES = 5000;
const SKIP_CONFIG = /(^|\/)(\.|.*\.(log|lock|tmp)$)/i;

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xFFFFFFFF; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

function zipBuffer(entries) {
  const locals = []; const centrals = []; let off = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8'); const raw = e.data;
    const packed = /\.(jar|zip|png|ogg)$/i.test(e.name) ? null : zlib.deflateRawSync(raw, { level: 6 });
    const useDeflate = packed && packed.length < raw.length; const body = useDeflate ? packed : raw; const method = useDeflate ? 8 : 0;
    const crc = crc32(raw);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(0x00210000, 10); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(0x00210000, 12); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, name, body); centrals.push(ch, name); off += 30 + name.length + body.length;
  }
  const cen = Buffer.concat(centrals);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cen.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cen, end]);
}

const hash = (buf, algo) => crypto.createHash(algo).update(buf).digest('hex');
async function listDir(dir) { try { return await fsp.readdir(dir, { withFileTypes: true }); } catch { return []; } }

async function walkConfig(root, rel = 'config', out = [], depth = 0) {
  if (depth > 6) return out;
  for (const e of await listDir(path.join(root, rel))) {
    const r = `${rel}/${e.name}`;
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) await walkConfig(root, r, out, depth + 1);
    else if (e.isFile() && !SKIP_CONFIG.test(r) && /^[^\\:]{1,200}$/.test(r) && !r.includes('..')) out.push(r);
  }
  return out;
}

function createExporter({ identify, readManifest, manifestKey }) {
  async function build({ instDir, mc, loader, loaderVersion, name, version, summary = '', format }) {
    if (format !== 'modrinth' && format !== 'curseforge') throw new Error('Unknown pack format.');
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(String(mc))) throw new Error('Bad Minecraft version.');
    if (!String(name || '').trim() || String(name).length > 60) throw new Error('Give the pack a name (up to 60 characters).');
    if (!/^[A-Za-z0-9._+-]{1,32}$/.test(String(version || ''))) throw new Error('The pack version may only use letters, numbers and . _ + -');
    if (loader === 'fabric' && !/^[0-9][A-Za-z0-9._+-]{0,30}$/.test(String(loaderVersion || ''))) throw new Error('The Fabric loader version of this instance is unknown.');
    const manifest = await readManifest(instDir);
    const entries = []; const listed = []; const notes = []; let total = 0;
    const addOverride = (rel, data) => { total += data.length; if (total > MAX_TOTAL || entries.length >= MAX_ENTRIES) throw new Error('This pack is too big to export (over 600 MB or 5000 files).'); entries.push({ name: `overrides/${rel}`, data }); };

    const cand = [];
    for (const [folder, ext] of FOLDERS) {
      for (const e of await listDir(path.join(instDir, folder))) {
        if (!e.isFile() || e.isSymbolicLink() || !ext.test(e.name)) continue;
        if (!NAME_RE.test(e.name)) { notes.push(`${folder}/${e.name}: skipped (unusual file name)`); continue; }
        cand.push({ folder, name: e.name, rel: `${folder}/${e.name}` });
      }
    }
    let next = 0;
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (;;) {
        const c = cand[next++]; if (!c) return;
        const full = path.join(instDir, c.rel); const st = await fsp.stat(full);
        if (st.size > MAX_FILE) { c.skip = 'bigger than 200 MB'; continue; }
        c.data = await fsp.readFile(full); c.sha1 = hash(c.data, 'sha1'); c.sha512 = hash(c.data, 'sha512');
        if (format === 'modrinth') { const id = await identify(c.sha1); c.mr = id && id.file && id.file.sha512 === c.sha512 ? id.file : null; }
        else { const m = manifest.files[manifestKey(c.folder === 'mods' ? 'mod' : c.folder === 'resourcepacks' ? 'resourcepack' : 'shader', c.name)];
          c.cf = m && m.source === 'curseforge' && /^cf:\d+$/.test(String(m.projectId)) && Number.isInteger(m.versionId) && (!m.sha1 || m.sha1 === c.sha1) ? { projectID: Number(String(m.projectId).slice(3)), fileID: m.versionId } : null; }
      }
    }));
    cand.sort((a, b) => a.rel.localeCompare(b.rel));
    for (const c of cand) {
      if (c.skip) { notes.push(`${c.rel}: skipped (${c.skip})`); continue; }
      if (c.mr) listed.push({ path: c.rel, hashes: { sha1: c.sha1, sha512: c.sha512 }, env: { client: 'required', server: 'required' }, downloads: [c.mr.url], fileSize: c.data.length });
      else if (c.cf) listed.push({ projectID: c.cf.projectID, fileID: c.cf.fileID, required: true, rel: c.rel });
      else addOverride(c.rel, c.data);
    }
    for (const rel of await walkConfig(instDir)) { const st = await fsp.stat(path.join(instDir, rel)); if (st.size <= 5 * 1024 * 1024) addOverride(rel, await fsp.readFile(path.join(instDir, rel))); }

    let meta;
    if (format === 'modrinth') {
      const dependencies = { minecraft: mc }; if (loader === 'fabric') dependencies['fabric-loader'] = loaderVersion;
      meta = { name: 'modrinth.index.json', data: Buffer.from(JSON.stringify({ formatVersion: 1, game: 'minecraft', versionId: version, name: String(name).trim(), summary, files: listed, dependencies }, null, 2)) };
    } else {
      meta = { name: 'manifest.json', data: Buffer.from(JSON.stringify({
        minecraft: { version: mc, modLoaders: loader === 'fabric' ? [{ id: `fabric-${loaderVersion}`, primary: true }] : [] },
        manifestType: 'minecraftModpack', manifestVersion: 1, name: String(name).trim(), version, author: '', overrides: 'overrides',
        files: listed.map(({ projectID, fileID, required }) => ({ projectID, fileID, required })),
      }, null, 2)) };
    }
    const listedCount = listed.length; const overridden = entries.length;
    return { buffer: zipBuffer([meta, ...entries]), listed: listedCount, overrides: overridden, notes, ext: format === 'modrinth' ? 'mrpack' : 'zip' };
  }
  return { build };
}

module.exports = { createExporter, zipBuffer, crc32 };
