// Runs every test file and prints a summary:  npm test
'use strict';
const { spawnSync } = require('child_process');
const path = require('path');
const files = ['install_test.js', 'fabric_test.js', 'launch_test.js', 'modrinth_test.js', 'modrinth_ipc_test.js', 'profiles_test.js', 'java_settings_test.js', 'player3d_test.js', 'backup_test.js', 'instances_test.js', 'crash_test.js', 'serverping_test.js', 'servers_test.js', 'performance_test.js', 'performance_ipc_test.js', 'streams_test.js', 'packaging_test.js', 'names_test.js'];
const env = { ...process.env, NODE_PATH: path.join(__dirname, 'mocks', 'node_modules') };
let failed = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, [...(f === 'names_test.js' ? ['--expose-internals'] : []), '--require', path.join(__dirname, 'mocks', 'use-mock.js'), path.join(__dirname, f)], { env, encoding: 'utf8' });
  const last = (r.stdout || '').trim().split('\n').filter((l) => /passed/.test(l)).pop() || (r.stderr || 'no output').split('\n')[0];
  console.log(`${r.status === 0 ? 'OK  ' : 'FAIL'} ${f.padEnd(26)} ${last.trim()}`);
  if (r.status !== 0) { failed++; (r.stdout || '').split('\n').filter((l) => l.startsWith('FAIL')).forEach((l) => console.log('     ' + l)); }
}
console.log(failed ? `\n${failed} test file(s) failed` : '\nAll test files passed');
process.exit(failed ? 1 : 0);
