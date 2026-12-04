const fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..');
let ok=0,bad=0; const t=(n,c,x='')=>{c?ok++:bad++;console.log(c?'PASS':'FAIL',n,c?'':x)};
const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
const patterns=pkg.build.files;
// a small version of electron-builder's matching: "*.js" (root only), "dir/**", exact names
const included=(rel)=>{ let inc=false; for(const p of patterns){ const neg=p.startsWith('!'); const q=neg?p.slice(1):p; const hit=q.endsWith('/**')?rel.startsWith(q.slice(0,-2)):q.startsWith('*.')?(!rel.includes('/')&&rel.endsWith(q.slice(1))):q===rel; if(hit) inc=!neg; } return inc; };
const rootJs=fs.readdirSync(root).filter(n=>n.endsWith('.js'));
t('main entry file exists and is packaged',fs.existsSync(path.join(root,pkg.main))&&included(pkg.main));
let missing=[];
for(const f of rootJs){ const src=fs.readFileSync(path.join(root,f),'utf8'); for(const m of src.matchAll(/require\('\.\/([A-Za-z0-9_-]+)(\.js)?'\)/g)){ const target=m[1]+'.js'; if(!fs.existsSync(path.join(root,target))) missing.push(`${f} needs ${target} which does not exist`); else if(!included(target)) missing.push(`${f} needs ${target} which would NOT be packaged`); } }
t('every local require in the main process resolves to a file that goes into the app',missing.length===0,missing.join('; '));
t('every root script itself is packaged',rootJs.every(included),rootJs.filter(f=>!included(f)).join());
const html=fs.readFileSync(path.join(root,'renderer','index.html'),'utf8'); const scripts=[...html.matchAll(/<script src="([^"]+)"/g)].map(m=>m[1]);
t('every script the page loads exists and is packaged',scripts.every(s=>fs.existsSync(path.join(root,'renderer',s))&&included('renderer/'+s)),scripts.join());
t('the page loads helper scripts before app.js (they use each other at run time)',scripts[scripts.length-1]==='app.js'&&scripts.length>=7);
t('tests, source images and zips are NOT packaged',!included('tests/run-all.js')&&!included('assets/source/frost_logo_original.png')&&!patterns.some(p=>/zip|tests/.test(p)));
const png=fs.readFileSync(path.join(root,'assets','icon.png')); const w=png.readUInt32BE(16),h=png.readUInt32BE(20);
t('app icon exists and is at least 256x256 (needed for the .deb and Windows installer)',png.slice(1,4).toString()==='PNG'&&w>=256&&h>=256,`${w}x${h}`);
t('Linux target is a .deb named RenzoClient.deb and the Windows installer is named RenzoClient-Setup.exe',pkg.build.linux.target.includes('deb')&&/RenzoClient\.\$\{ext\}/.test(pkg.build.linux.artifactName)&&/RenzoClient-Setup/.test(pkg.build.win.artifactName));
t('electron is pinned to an exact version (so a later release cannot break the app)',/^\d+\.\d+\.\d+$/.test(pkg.devDependencies.electron)&&/^\d+\.\d+\.\d+$/.test(pkg.devDependencies['electron-builder']));
t('the author email is set before building a .deb (placeholder is reported, not hidden)',typeof pkg.author==='object'&&Boolean(pkg.author.email));
console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad?1:0);
