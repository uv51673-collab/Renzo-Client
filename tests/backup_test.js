const fs=require('fs'),path=require('path'),os=require('os'),{execFileSync}=require('child_process');
const B=require(__dirname+'/../backup.js');
let ok=0,bad=0; const t=(n,c,x='')=>{c?ok++:bad++;console.log(c?'PASS':'FAIL',n,c?'':x)};
const fail=async(fn)=>{try{await fn();return null}catch(e){return e}};
const base=path.join(os.tmpdir(),'frost-backup-test'); fs.rmSync(base,{recursive:true,force:true}); fs.mkdirSync(base,{recursive:true});
const mk=(dir,files)=>{ for(const [n,c] of Object.entries(files)){ const f=path.join(dir,n); fs.mkdirSync(path.dirname(f),{recursive:true}); fs.writeFileSync(f,c);} };
const py=(code,...args)=>execFileSync('python3',['-c',code,...args]).toString();
(async()=>{
 t('crc32 of "123456789" is the standard check value',B.crc32(Buffer.from('123456789'))===0xCBF43926);
 t('crc32 can be computed in pieces',B.crc32(Buffer.from('6789'),B.crc32(Buffer.from('12345')))===0xCBF43926);
 for(const bad of ['../x','a/../b','/abs','a\\b','C:/x','a//b','','a/./b','x\u0000y']) t('unsafe name refused: '+JSON.stringify(bad),(()=>{try{B.checkName(bad);return false}catch{return true}})());
 t('normal name accepted',B.checkName('saves/My World/region/r.0.0.mca')==='saves/My World/region/r.0.0.mca');

 // ---------- an instance to back up ----------
 const inst=path.join(base,'inst'); const big=Buffer.alloc(3*1024*1024); for(let i=0;i<big.length;i++) big[i]=(i*7)%251;
 mk(inst,{'saves/World One/level.dat':'LEVEL1','saves/World One/region/r.0.0.mca':big,'saves/World One/session.lock':'LOCK','saves/Ünï World/level.dat':'UNI','mods/sodium.jar':'SODIUM','mods/old.jar.disabled':'OFF','resourcepacks/pack.zip':'PACK','shaderpacks/sh.zip':'SH','config/a.json':'{"a":1}','options.txt':'fov:90','frost-installed.json':'{"files":{"mod/sodium.jar":{"projectId":"X"}}}','screenshots/s1.png':'PNG','.frost-before-restore-old/saves/x':'OLD','crash-reports/c.txt':'CRASH'});
 fs.symlinkSync('/etc',path.join(inst,'mods','linked-dir')); fs.symlinkSync('/etc/hostname',path.join(inst,'mods','linked-file.jar'));
 const out=path.join(base,'backups','b1.zip'); const events=[];
 const r=await B.createBackup({instDir:inst,categories:['worlds','mods','resourcepacks','shaders','settings'],outFile:out,meta:{instance:{mc:'9.9.9',loader:'fabric'}},onProgress:e=>events.push(e)});
 t('backup file created, reports size and file count',fs.existsSync(out)&&r.size===fs.statSync(out).size&&r.fileCount>=9,JSON.stringify(r));
 t('no .part file left',!fs.existsSync(out+'.part'));
 // cross-check with Python's real zip implementation
 const names=JSON.parse(py("import zipfile,sys,json;z=zipfile.ZipFile(sys.argv[1]);print(json.dumps(z.namelist()))",out));
 t('Python can open the zip and its CRCs are all correct',py("import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip())",out).trim()==='None');
 t('metadata entry comes first',names[0]==='frost-backup.json',JSON.stringify(names));
 t('worlds, mods, packs, shaders, config, options, manifest included',['saves/World One/level.dat','mods/sodium.jar','mods/old.jar.disabled','resourcepacks/pack.zip','shaderpacks/sh.zip','config/a.json','options.txt','frost-installed.json'].every(n=>names.includes(n)),JSON.stringify(names));
 t('unicode folder names survive',names.includes('saves/Ünï World/level.dat'));
 t('not included: screenshots, crash reports, old restore folders, session.lock, symlinks',!names.some(n=>/screenshots|crash-reports|\.frost-|session\.lock|linked/.test(n)),JSON.stringify(names));
 t('large file content is byte-identical inside the zip',py("import zipfile,sys,hashlib;z=zipfile.ZipFile(sys.argv[1]);print(hashlib.sha1(z.read('saves/World One/region/r.0.0.mca')).hexdigest())",out).trim()===require('crypto').createHash('sha1').update(big).digest('hex'));
 const meta=await B.readMeta(out); t('readMeta returns what was stored',meta&&meta.instance.mc==='9.9.9'&&meta.categories.length===5&&meta.app==='FrostClient');
 t('progress ends Done with all bytes',events[events.length-1].phase==='Done'&&events[events.length-1].bytesDone===events[events.length-1].bytesTotal,JSON.stringify(events[events.length-1]));
 // category choice
 const only=path.join(base,'backups','only-mods.zip'); await B.createBackup({instDir:inst,categories:['mods'],outFile:only});
 const n2=JSON.parse(py("import zipfile,sys,json;print(json.dumps(zipfile.ZipFile(sys.argv[1]).namelist()))",only)); t('only the chosen category is stored',n2.every(n=>n==='frost-backup.json'||n.startsWith('mods/')||n==='frost-installed.json')&&!n2.some(n=>n.startsWith('saves')));
 let e=await fail(()=>B.createBackup({instDir:inst,categories:[],outFile:path.join(base,'x.zip')})); t('no category chosen -> clear error',e&&/Choose what/.test(e.message));
 e=await fail(()=>B.createBackup({instDir:inst,categories:['bogus'],outFile:path.join(base,'x.zip')})); t('unknown category refused',Boolean(e));
 e=await fail(()=>B.createBackup({instDir:path.join(base,'empty'),categories:['worlds'],outFile:path.join(base,'x.zip')})); t('nothing to back up -> clear error, no file',e&&/nothing to back up/.test(e.message)&&!fs.existsSync(path.join(base,'x.zip')));
 e=await fail(()=>B.createBackup({instDir:inst,categories:['worlds','mods'],outFile:path.join(base,'x.zip'),maxEntries:3})); t('too many files -> clear error',e&&/Too many files/.test(e.message));
 const ac=new AbortController(); setTimeout(()=>ac.abort(),1); const cbk=path.join(base,'cancel.zip');
 mk(path.join(base,'bigworld'),{'saves/W/a.bin':Buffer.alloc(40*1024*1024,7)});
 e=await fail(()=>B.createBackup({instDir:path.join(base,'bigworld'),categories:['worlds'],outFile:cbk,signal:ac.signal})); t('cancel stops the backup and leaves no file',e instanceof B.Cancelled&&!fs.existsSync(cbk)&&!fs.existsSync(cbk+'.part'),e&&e.message);

 // ---------- restore round trip ----------
 mk(inst,{'saves/World One/level.dat':'CHANGED-AFTER-BACKUP','saves/Brand New World/level.dat':'NEW','mods/extra.jar':'EXTRA','options.txt':'fov:30'});
 fs.rmSync(path.join(inst,'saves/World One/region'),{recursive:true});
 const info=await B.inspect(out); t('inspect: lists categories present',['worlds','mods','resourcepacks','shaders','settings'].every(c=>info.categories.includes(c)));
 const rr=await B.restoreBackup({file:out,instDir:inst,categories:['worlds']});
 t('restore worlds: old data comes back',fs.readFileSync(path.join(inst,'saves/World One/level.dat'),'utf8')==='LEVEL1'&&fs.readFileSync(path.join(inst,'saves/World One/region/r.0.0.mca')).equals(big));
 t('restore reports what it kept',rr.restored[0]==='worlds'&&/^\.frost-before-restore-/.test(rr.keptOldIn));
 t('previous worlds are kept, not deleted',fs.readFileSync(path.join(inst,rr.keptOldIn,'saves/Brand New World/level.dat'),'utf8')==='NEW'&&fs.readFileSync(path.join(inst,rr.keptOldIn,'saves/World One/level.dat'),'utf8')==='CHANGED-AFTER-BACKUP');
 t('restoring worlds does not touch mods or settings',fs.existsSync(path.join(inst,'mods/extra.jar'))&&fs.readFileSync(path.join(inst,'options.txt'),'utf8')==='fov:30');
 t('unrelated folders are untouched (screenshots, crash reports)',fs.existsSync(path.join(inst,'screenshots/s1.png'))&&fs.existsSync(path.join(inst,'crash-reports/c.txt')));
 t('no temp folder left behind',!fs.readdirSync(inst).some(n=>n.startsWith('.frost-restore-tmp')));
 await B.restoreBackup({file:out,instDir:inst,categories:['mods','settings']});
 t('restore mods and settings from the same backup',!fs.existsSync(path.join(inst,'mods/extra.jar'))&&fs.readFileSync(path.join(inst,'mods/sodium.jar'),'utf8')==='SODIUM'&&fs.readFileSync(path.join(inst,'options.txt'),'utf8')==='fov:90'&&fs.readFileSync(path.join(inst,'frost-installed.json'),'utf8').includes('projectId'));
 e=await fail(()=>B.restoreBackup({file:only,instDir:inst,categories:['worlds']})); t('category not in the backup -> clear error',e&&/not in this backup/.test(e.message),e&&e.message);

 // ---------- damaged / hostile archives ----------
 const tamper=path.join(base,'tamper.zip'); const buf=fs.readFileSync(out); const idx=buf.indexOf(Buffer.from('LEVEL1')); 
 const copy=Buffer.from(buf); let flipAt=-1; // flip a byte inside a stored/compressed data area of a small file
 const idxI=await B.readIndex(out); const ent=idxI.entries.find(x=>x.name==='saves/World One/level.dat'); flipAt=ent.offset+30+Buffer.byteLength(ent.name)+Math.floor(ent.comp/2); copy[flipAt]^=0xFF; fs.writeFileSync(tamper,copy);
 const listingBefore=JSON.stringify(fs.readdirSync(inst).sort()); const before=fs.readFileSync(path.join(inst,'saves/World One/level.dat'),'utf8'); fs.writeFileSync(path.join(inst,'saves/World One/level.dat'),'MY-CURRENT-DATA');
 e=await fail(()=>B.restoreBackup({file:tamper,instDir:inst,categories:['worlds']})); t('corrupted backup is refused (checksum), nothing changed',e&&/damaged|checksum/.test(e.message)&&fs.readFileSync(path.join(inst,'saves/World One/level.dat'),'utf8')==='MY-CURRENT-DATA',e&&e.message);
 t('failed restore leaves no temp or "before" folders (folder list unchanged)',JSON.stringify(fs.readdirSync(inst).sort())===listingBefore,JSON.stringify(fs.readdirSync(inst)));
 fs.writeFileSync(path.join(inst,'saves/World One/level.dat'),before);
 const evil=path.join(base,'evil.zip');
 py("import zipfile,sys;z=zipfile.ZipFile(sys.argv[1],'w');z.writestr('saves/ok/level.dat','x');z.writestr('saves/../../escape.txt','BAD');z.close()",evil);
 e=await fail(()=>B.restoreBackup({file:evil,instDir:inst,categories:['worlds']})); t('archive with ../ in a name is refused',e&&/unsafe file name/.test(e.message)&&!fs.existsSync(path.join(base,'escape.txt'))&&!fs.existsSync(path.join(inst,'..','escape.txt')),e&&e.message);
 const evil2=path.join(base,'evil2.zip'); py("import zipfile,sys;z=zipfile.ZipFile(sys.argv[1],'w');z.writestr('/etc/cron.d/x','BAD');z.close()",evil2);
 e=await fail(()=>B.restoreBackup({file:evil2,instDir:inst,categories:['worlds']})); t('archive with an absolute path is refused',Boolean(e)&&/unsafe/.test(e.message));
 const evil3=path.join(base,'evil3.zip'); py("import zipfile,sys;z=zipfile.ZipFile(sys.argv[1],'w');z.writestr('saves\\\\..\\\\x','BAD');z.close()",evil3);
 e=await fail(()=>B.restoreBackup({file:evil3,instDir:inst,categories:['worlds']})); t('archive with backslash paths is refused',Boolean(e));
 const foreign=path.join(base,'foreign.zip'); py("import zipfile,sys;z=zipfile.ZipFile(sys.argv[1],'w');z.writestr('saves/W/level.dat','ok');z.writestr('evil.exe','BAD');z.writestr('mods/../mods/a.jar','x') if False else None;z.close()",foreign);
 const fi=await B.inspect(foreign); t('files outside the known folders are ignored and counted',fi.ignored===1&&fi.categories.join()==='worlds');
 await B.restoreBackup({file:foreign,instDir:inst,categories:['worlds']}); t('ignored files are never written',!fs.existsSync(path.join(inst,'evil.exe')));
 // size lie (zip bomb style): claims 100 bytes, really inflates to 1 MB
 const bomb=path.join(base,'bomb.zip'); execFileSync('python3',[__dirname+'/fixtures/make_size_lie.py',bomb]);
 e=await fail(()=>B.restoreBackup({file:bomb,instDir:inst,categories:['worlds']})); t('file larger than it claims is refused',e&&/larger than it claims/.test(e.message),e&&e.message);
 fs.writeFileSync(path.join(base,'notzip.zip'),'hello'.repeat(50)); e=await fail(()=>B.inspect(path.join(base,'notzip.zip'))); t('a file that is not a zip is refused',e&&/not a valid backup/.test(e.message));
 await B.restoreBackup({file:out,instDir:inst,categories:['worlds']});
 const cr=new AbortController(); cr.abort(); e=await fail(()=>B.restoreBackup({file:out,instDir:inst,categories:['worlds'],signal:cr.signal})); t('cancelled restore changes nothing and leaves no temp folder',e instanceof B.Cancelled&&fs.readFileSync(path.join(inst,'saves/World One/level.dat'),'utf8')==='LEVEL1'&&!fs.readdirSync(inst).some(n=>n.startsWith('.frost-restore-tmp')));
 console.log(`\n${ok} passed, ${bad} failed`); fs.rmSync(base,{recursive:true,force:true}); process.exit(bad?1:0);
})();
