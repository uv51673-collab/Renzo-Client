// Runs every test file and prints a summary:  npm test
'use strict';
const { spawnSync } = require('child_process');
const path = require('path');
const files = ['install_test.js', 'fabric_test.js', 'launch_test.js', 'modrinth_test.js', 'content_test.js', 'pause_menu_test.js', 'title_menu_test.js', 'java_install_test.js', 'sysboost_test.js', 'fps_graph_test.js', 'modpack_export_test.js', 'modrinth_ipc_test.js', 'modpack_test.js', 'profiles_test.js', 'java_settings_test.js', 'java_cache_test.js', 'player3d_test.js', 'backup_test.js', 'instances_test.js', 'instance_files_test.js', 'wiring_test.js', 'crash_test.js', 'splash_test.js', 'launch_anim_test.js', 'updater_test.js', 'playtime_test.js', 'javaauto_test.js', 'frost_mod_test.js', 'ingame_skin_test.js', 'modpack_ui_test.js'];
const env = { ...process.env, NODE_PATH: path.join(__dirname, 'mocks', 'node_modules') };
let failed = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, ['--require', path.join(__dirname, 'mocks', 'use-mock.js'), path.join(__dirname, f)], { env, encoding: 'utf8' });
  const last = (r.stdout || '').trim().split('\n').filter((l) => /passed/.test(l)).pop() || (r.stderr || 'no output').split('\n')[0];
  console.log(`${r.status === 0 ? 'OK  ' : 'FAIL'} ${f.padEnd(26)} ${last.trim()}`);
  if (r.status !== 0) { failed++; (r.stdout || '').split('\n').filter((l) => l.startsWith('FAIL')).forEach((l) => console.log('     ' + l)); }
}
console.log(failed ? `\n${failed} test file(s) failed` : '\nAll test files passed');
process.exit(failed ? 1 : 0);
