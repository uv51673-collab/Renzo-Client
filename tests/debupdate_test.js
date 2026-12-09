// .deb update: version compare, release/asset checks, download + checksum, install flow. Network, pkexec and restart are fakes.
const fs = require('fs'); const os = require('os'); const path = require('path');
const du = require('../debupdate');
let fail = 0; const t = (n, c, x = '') => { if (!c) fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  ' + x : ''}`); };
const REPO = { owner: 'uv51673-collab', repo: 'renzo-client' };
const SUM = 'a'.repeat(64);
const rel = (over = {}, asset = {}) => ({ tag_name: 'v0.1.4', draft: false, prerelease: false, assets: [{ name: 'RenzoClient.deb', size: 10, digest: `sha256:${SUM}`, browser_download_url: 'https://github.com/uv51673-collab/Renzo-Client/releases/download/v0.1.4/RenzoClient.deb', ...asset }], ...over });
(async () => {
  t('deb install = packaged linux under /opt or /usr, not AppImage', du.isDebInstall({ isPackaged: true }, {}, 'linux', '/opt/Renzo Client/renzo') && du.isDebInstall({ isPackaged: true }, {}, 'linux', '/usr/lib/renzo/renzo')
    && !du.isDebInstall({ isPackaged: true }, { APPIMAGE: '/x' }, 'linux', '/opt/a') && !du.isDebInstall({ isPackaged: false }, {}, 'linux', '/opt/a') && !du.isDebInstall({ isPackaged: true }, {}, 'win32', '/opt/a') && !du.isDebInstall({ isPackaged: true }, {}, 'linux', '/tmp/.mount_x/renzo'));
  t('versions compare numerically', du.newer('0.1.10', '0.1.9') && du.newer('v1.0.0', '0.9.9') && !du.newer('0.1.3', '0.1.3') && !du.newer('0.1.2', '0.1.3') && !du.newer('abc', '0.1.3') && !du.newer('0.1.4-beta', '0.1.3'));
  t('asset: good release picked with its sha256', du.pickAsset(rel(), REPO) && du.pickAsset(rel(), REPO).sha256 === SUM && du.pickAsset(rel(), REPO).version === '0.1.4');
  t('asset: draft / prerelease / odd tag refused', !du.pickAsset(rel({ draft: true }), REPO) && !du.pickAsset(rel({ prerelease: true }), REPO) && !du.pickAsset(rel({ tag_name: 'nightly' }), REPO));
  t('asset: missing or bad digest refused', !du.pickAsset(rel({}, { digest: null }), REPO) && !du.pickAsset(rel({}, { digest: 'sha256:xyz' }), REPO));
  t('asset: other host or other repo refused', !du.pickAsset(rel({}, { browser_download_url: 'https://evil.example/RenzoClient.deb' }), REPO) && !du.pickAsset(rel({}, { browser_download_url: 'https://github.com/someone/else/releases/download/v0.1.4/RenzoClient.deb' }), REPO));
  t('hosts: github ok, look-alikes blocked', du.hostOk('https://github.com/a') && du.hostOk('https://objects.githubusercontent.com/a') && !du.hostOk('https://github.com.evil.example/a') && !du.hostOk('http://github.com/a'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deb-'));
  fs.writeFileSync(path.join(tmp, 'app-update.yml'), 'owner: foo\nrepo: bar_\nprovider: github\n');
  t('repo read from app-update.yml, bad file -> fallback', du.readRepo(tmp).repo === 'bar_' && du.readRepo('/nonexistent').repo === 'renzo-client');

  const mk = (o = {}) => { const states = []; let relaunched = 0; const u = du.createDebUpdater({ version: '0.1.3', dir: path.join(tmp, 'up'), repo: REPO, send: (s) => states.push(s), fetchJson: async () => rel(), download: async () => SUM, install: async () => ({ ok: true }), relaunch: () => { relaunched++; }, ...o }); return { u, states, relaunched: () => relaunched }; };
  let m = mk(); let s = await m.u.check(false);
  t('newer release -> available', s.status === 'available' && s.version === '0.1.4');
  m = mk({ fetchJson: async () => rel({ tag_name: 'v0.1.3' }) }); s = await m.u.check(false);
  t('same version -> stays quiet (idle)', s.status === 'idle');
  s = await m.u.check(true);
  t('manual check, same version -> uptodate', s.status === 'uptodate');
  m = mk({ fetchJson: async () => { throw new Error('offline'); } }); s = await m.u.check(false);
  t('background check offline -> quiet', s.status === 'idle' && !s.message);
  s = await m.u.check(true);
  t('manual check offline -> error with a message', s.status === 'error' && /offline/.test(s.message));

  m = mk(); await m.u.check(false);
  let r = await m.u.download();
  t('download ok -> ready with a file', r.ok && m.u.get().status === 'ready' && m.u.get().file.endsWith('RenzoClient-0.1.4.deb'));
  t('progress states were sent', m.states.some((x) => x.status === 'downloading'));
  r = await m.u.install();
  t('install ok -> restarts the launcher', r.ok && m.relaunched() === 1 && m.u.get().status === 'installing');

  m = mk({ download: async () => 'b'.repeat(64) }); await m.u.check(false); r = await m.u.download();
  t('wrong checksum -> refused, file removed', !r.ok && m.u.get().status === 'error' && /checksum/.test(m.u.get().message) && !fs.existsSync(path.join(tmp, 'up', 'RenzoClient-0.1.4.deb')));
  m = mk({ download: async () => { throw new Error('reset'); } }); await m.u.check(false); r = await m.u.download();
  t('download error -> calm message', !r.ok && /Download failed/.test(m.u.get().message));
  r = await mk().u.download();
  t('download before any check -> clear answer', !r.ok);
  r = await mk().u.install();
  t('install before download -> refused', !r.ok);

  m = mk({ install: async () => ({ ok: false, cancelled: true }) }); await m.u.check(false); await m.u.download(); r = await m.u.install();
  t('cancelled password prompt -> no restart, shows the manual command', !r.ok && /cancelled/.test(r.message) && /sudo apt install/.test(r.message) && m.relaunched() === 0 && m.u.get().status === 'ready');
  let opened = null; m = mk({ install: async () => ({ ok: false, noPkexec: true }), openFolder: (f) => { opened = f; } }); await m.u.check(false); await m.u.download(); r = await m.u.install();
  t('no pkexec -> shows the file and the manual command', !r.ok && opened && /sudo apt install/.test(r.message));
  console.log(fail ? `\n${fail} FAILED` : '\ndebupdate: all passed'); process.exit(fail ? 1 : 0);
})();
