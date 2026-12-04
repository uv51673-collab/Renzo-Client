# Adds the Discord RPC calls to main.js. Safe: it only changes main.js if every anchor is found, and keeps main.js.bak.
import sys, shutil
src = open('main.js').read()
if 'rpc.js' in src or "require('./rpc')" in src:
    print('Already patched.'); sys.exit(0)
edits = [
  ("const { createFabric } = require('./fabric');", "const { createFabric } = require('./fabric');\nconst rpc = require('./rpc');"),
  ("app.whenReady().then(createWindow);", "app.whenReady().then(() => { createWindow(); rpc.start(); });\napp.on('before-quit', () => rpc.stop());"),
  ("      lastStatus = st;\n", "      lastStatus = st;\n      if (st.state === 'starting' || st.state === 'running') rpc.game(id, loader); else if (st.state === 'exited' || st.state === 'crashed' || st.state === 'failed') rpc.idle();\n"),
]
missing = [a for a, _ in edits if a not in src]
if missing:
    print('NOT patched. Could not find:'); [print('  ', m) for m in missing]; sys.exit(1)
shutil.copy('main.js', 'main.js.bak')
for a, b in edits: src = src.replace(a, b, 1)
open('main.js', 'w').write(src)
print('main.js patched (backup: main.js.bak)')
