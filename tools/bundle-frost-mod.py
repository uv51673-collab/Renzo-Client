#!/usr/bin/env python3
"""Put a built Renzo mod jar into the launcher so it ships with it. Run it once per Minecraft version; each call ADDS that jar.
   python3 tools/bundle-frost-mod.py PATH/TO/frost-nametag-0.6.1+mc1.21.11.jar --mc 1.21.11 [--reset]
--reset first removes every jar bundled before (use it on the first call).
Run it in the launcher folder, then build the launcher (npm run dist:linux / dist:win)."""
import argparse, hashlib, json, os, re, shutil, sys

ap = argparse.ArgumentParser()
ap.add_argument('jar'); ap.add_argument('--mc', action='append', required=True, help='Minecraft version the jar was built for (repeat for more)')
ap.add_argument('--reset', action='store_true', help='remove the jars bundled before')
a = ap.parse_args()
name = os.path.basename(a.jar)
if not re.fullmatch(r'frost-nametag-\d+(?:\.\d+){0,3}(?:[-+][A-Za-z0-9._-]*)?\.jar', name) or name.endswith('-sources.jar'):
    sys.exit(f'{name}: expected the normal jar, like frost-nametag-0.5.0.jar (not -sources, not -dev).')
if not os.path.isfile(a.jar) or os.path.getsize(a.jar) < 1000: sys.exit('That jar file is missing or empty.')
if not os.path.exists('main.js'): sys.exit('Run this in the launcher folder (where main.js is).')
for v in a.mc:
    if not re.fullmatch(r'[A-Za-z0-9._-]{1,40}', v): sys.exit(f'Bad Minecraft version: {v}')
dest = os.path.join('assets', 'mods'); os.makedirs(dest, exist_ok=True)
man_file = os.path.join(dest, 'frost-mod.json')
jars = []
if not a.reset and os.path.exists(man_file):
    old = json.load(open(man_file))
    jars = old['jars'] if isinstance(old.get('jars'), list) else [old]
if a.reset:
    for f in os.listdir(dest):
        if f.startswith('frost-nametag-') and f.endswith('.jar'): os.remove(os.path.join(dest, f))
# a Minecraft version is served by one jar only: drop older entries for the same versions or the same file name
jars = [e for e in jars if e['jar'] != name and not set(e['mc']) & set(a.mc)]
shutil.copy(a.jar, os.path.join(dest, name))
sha = hashlib.sha256(open(a.jar, 'rb').read()).hexdigest()
jars.append({'jar': name, 'sha256': sha, 'mc': a.mc})
keep = {e['jar'] for e in jars}
for f in os.listdir(dest):
    if f.startswith('frost-nametag-') and f.endswith('.jar') and f not in keep: os.remove(os.path.join(dest, f))
json.dump({'jars': jars}, open(man_file, 'w'), indent=2)
print(f'Bundled {name} (sha256 {sha[:12]}...) for Minecraft {", ".join(a.mc)} into assets/mods/ ({len(jars)} jar(s) in total)')
