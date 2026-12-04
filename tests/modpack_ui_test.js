'use strict';
// Modpack browse UI: the card has an Install button and a release's Minecraft version is picked automatically.
const fs = require('fs'), path = require('path'), vm = require('vm');
let ok = 0, bad = 0; const t = (n, c, x = '') => { c ? ok++ : bad++; console.log(c ? 'PASS' : 'FAIL', n, c ? '' : x); };
const calls = { project: [], install: [], toasts: [] };
const h = (tag, props, ...kids) => ({ tag, props: props || {}, kids: kids.flat(Infinity).filter((k) => k !== null && k !== undefined) });
const text = (n) => (typeof n === 'string' ? n : (n.kids || []).map(text).join(''));
const find = (n, f) => { if (!n || typeof n === 'string') return null; if (f(n)) return n; for (const k of n.kids || []) { const r = find(k, f); if (r) return r; } return null; };
const body = { appended: [], append(x) { this.appended.push(x); } };
const ctx = {
  h, console, Intl, Date, Set, Array, JSON, Number, String, Math, setTimeout, clearTimeout, toast: (m) => calls.toasts.push(m), render() {}, store: { selectedVersion: '1.21.1' }, loaderFor: () => 'fabric',
  document: { body, activeElement: null, addEventListener() {}, removeEventListener() {}, querySelector: () => null },
  window: { frost: { modrinth: { onProgress() {}, project: async (o) => { calls.project.push(o); return { ok: true, project: {}, versions: [] }; },
    installModpack: async (o) => { calls.install.push(o); return new Promise(() => {}); } }, install: { cancel() {} } } },
};
ctx.window.window = ctx.window; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'renderer', 'mods.js'), 'utf8') + '\n;this.__x = { mrCard, mrPackMc, mrInstallPack, mr };', ctx);
const { mrCard, mrPackMc, mrInstallPack, mr } = ctx.__x;
const hit = { id: 'P1', title: 'Pack', author: 'a', description: 'd', categories: ['adventure'], loaders: ['fabric'], versions: ['1.21.1'], downloads: 5 };

const card = mrCard(hit, 'modpack');
const btn = find(card, (n) => n.tag === 'button' && text(n) === 'Install');
t('modpack card has an Install button', Boolean(btn));
btn.props.onclick();
t('Install opens the pack releases (project lookup for that pack)', calls.project.length === 1 && calls.project[0].id === 'P1' && calls.project[0].type === 'modpack');
const modCard = mrCard(hit, 'mod'); const mb = find(modCard, (n) => n.tag === 'button' && text(n) === 'Install');
t('mod cards still have their own Install button', Boolean(mb));

t('mrPackMc picks the newest stable version', mrPackMc({ gameVersions: ['1.20.1', '1.21.1', '1.21', '24w14a'] }) === '1.21.1');
t('mrPackMc handles one version, none, and snapshots only', mrPackMc({ gameVersions: ['1.20.1'] }) === '1.20.1' && mrPackMc({ gameVersions: [] }) === '' && mrPackMc({}) === '' && mrPackMc({ gameVersions: ['24w14a'] }) === '24w14a');
t('mrPackMc compares numbers, not text (1.9 < 1.20)', mrPackMc({ gameVersions: ['1.9', '1.20'] }) === '1.20');

// Install without choosing a Minecraft version: it now uses the release's own version
mr.f.modpack.mc = ''; mr.f.modpack.loader = '';
mrInstallPack({ id: 'P1', title: 'Pack' }, { id: 'V1', loaders: ['fabric'], gameVersions: ['1.21.1'] });
t('install without filters uses the release Minecraft version and loader', calls.install.length === 1 && calls.install[0].mc === '1.21.1' && calls.install[0].loader === 'fabric' && calls.install[0].versionId === 'V1', JSON.stringify(calls.install));
t('no "choose a version" toast any more', calls.toasts.length === 0, calls.toasts.join('|'));
mrInstallPack({ id: 'P2', title: 'Pack2' }, { id: 'V2', loaders: ['fabric'], gameVersions: [] });
t('a release with no version info still asks, and installs nothing', calls.install.length === 1 && calls.toasts.length === 1);
mr.f.modpack.mc = '1.20.1';
mrInstallPack({ id: 'P3', title: 'Pack3' }, { id: 'V3', loaders: ['fabric'], gameVersions: ['1.21.1'] });
t('the dropdown choice still wins when it is set', calls.install.length === 2 && calls.install[1].mc === '1.20.1');
console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
