#!/usr/bin/env python3
"""Uploads every jar in mod/out/ (made by tools/build-mods.sh) to Modrinth and CurseForge.
A site is used only when both its token (env MODRINTH_TOKEN / CURSEFORGE_TOKEN) and its project id (env MODRINTH_ID / CURSEFORGE_ID) are set.
  python tools/publish-mod.py <mod_version> <release|beta|alpha> <changelog>
Nothing is invented: it stops on the first error from either site.
"""
import glob, json, os, re, sys, requests

modv, rtype, changelog = sys.argv[1], sys.argv[2], sys.argv[3]
if rtype not in ('release', 'beta', 'alpha'):
    sys.exit('Bad release type.')
MR_TOKEN, MR_ID = os.environ.get('MODRINTH_TOKEN'), os.environ.get('MODRINTH_ID')
CF_TOKEN, CF_ID = os.environ.get('CURSEFORGE_TOKEN'), os.environ.get('CURSEFORGE_ID')
UA = {'User-Agent': 'renzo-client/publish-mod (github.com/uv51673-collab/renzo-client)'}
jars = sorted(glob.glob('mod/out/frost-nametag-*.jar'))
if not jars:
    sys.exit('No jars in mod/out/.')

def mc_of(path):
    m = re.search(r'\+mc([0-9][0-9A-Za-z.\-]*)\.jar$', path)
    if not m:
        sys.exit(f'Cannot read the Minecraft version from {path}')
    return m.group(1)

def modrinth(path, mc):
    if not (MR_TOKEN and MR_ID):
        return
    data = {
        'name': f'Renzo Menu {modv} for Minecraft {mc}', 'version_number': f'{modv}+mc{mc}', 'changelog': changelog,
        'dependencies': [{'project_id': 'P7dR8mSH', 'dependency_type': 'required'}],   # Fabric API
        'game_versions': [mc], 'version_type': rtype, 'loaders': ['fabric'], 'featured': False,
        'project_id': MR_ID, 'file_parts': ['file'], 'primary_file': 'file',
    }
    with open(path, 'rb') as f:
        r = requests.post('https://api.modrinth.com/v2/version', headers={**UA, 'Authorization': MR_TOKEN},
                          data={'data': json.dumps(data)}, files={'file': (os.path.basename(path), f, 'application/java-archive')}, timeout=120)
    print('Modrinth', mc, r.status_code, r.text[:300])
    r.raise_for_status()

def curseforge(path, mc):
    if not (CF_TOKEN and CF_ID):
        return
    h = {**UA, 'X-Api-Token': CF_TOKEN}
    versions = requests.get('https://minecraft.curseforge.com/api/game/versions', headers=h, timeout=60)
    versions.raise_for_status()
    ids = {v['name']: v['id'] for v in versions.json()}
    gv = [ids[mc]] if mc in ids else []
    for name in ('Fabric', 'Client', 'Java 21'):
        if name in ids:
            gv.append(ids[name])
    if not gv or mc not in ids:
        print(f'CurseForge: Minecraft {mc} is not a known game version there, skipped.')
        return
    meta = {'changelog': changelog, 'changelogType': 'text', 'displayName': f'Renzo Menu {modv} for Minecraft {mc}', 'gameVersions': gv, 'releaseType': rtype,
            'relations': {'projects': [{'slug': 'fabric-api', 'type': 'requiredDependency'}]}}
    with open(path, 'rb') as f:
        r = requests.post(f'https://minecraft.curseforge.com/api/projects/{CF_ID}/upload-file', headers=h,
                          data={'metadata': json.dumps(meta)}, files={'file': (os.path.basename(path), f)}, timeout=120)
    print('CurseForge', mc, r.status_code, r.text[:300])
    r.raise_for_status()

for jar in jars:
    mc = mc_of(jar)
    print(f'== {os.path.basename(jar)} (Minecraft {mc})')
    modrinth(jar, mc)
    curseforge(jar, mc)
print('Done.')
