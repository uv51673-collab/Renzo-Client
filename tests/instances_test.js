const fs=require('fs'),path=require('path'),os=require('os');
const R=require(__dirname+'/../instances-ipc.js'); const backup=require(__dirname+'/../backup.js');
let ok=0,bad=0; const t=(n,c,x='')=>{c?ok++:bad++;console.log(c?'PASS':'FAIL',n,c?'':x)};
const base=path.join(os.tmpdir(),'frost-inst-test'); fs.rmSync(base,{recursive:true,force:true});
const iroot=path.join(base,'instances'), broot=path.join(base,'backups'); fs.mkdirSync(iroot,{recursive:true});
const mk=(dir,files)=>{ for(const [n,c] of Object.entries(files)){ const f=path.join(dir,n); fs.mkdirSync(path.dirname(f),{recursive:true}); fs.writeFileSync(f,c);} };
const handlers={}; let job=null, running=false, answer=0, lastDialog=null, opened=[], openErr='';
const events=[]; const ev={sender:{isDestroyed:()=>false,send:(c,p)=>events.push([c,p])}};
R.register({ipcMain:{handle:(c,f)=>handlers[c]=f},dialog:{showMessageBox:async(_w,o)=>{lastDialog=o;return {response:typeof answer==='function'?answer(o):answer};}},BrowserWindow:{fromWebContents:()=>null},shell:{openPath:async(p)=>{opened.push(p);return openErr;}},
 getInstaller:()=>({listInstalled:()=>[{mc:'9.9.9',loader:'vanilla'},{mc:'9.9.9',loader:'fabric'},{mc:'1.14 Pre-Release 1',loader:'vanilla'}]}),
 instancesRoot:()=>iroot,backupsRoot:()=>broot,getJob:()=>job,setJob:(j)=>{job=j},isGameRunning:()=>running,logLine:()=>{},describeError:(e)=>e.message});
const call=(c,o)=>handlers[c](ev,o);
(async()=>{
 const fdir=path.join(iroot,'fabric-9.9.9'); mk(fdir,{'saves/World A/level.dat':'A','saves/World B/level.dat':'B','mods/a.jar':'1','mods/b.jar.disabled':'2','mods/readme.txt':'x','resourcepacks/p.zip':'z','shaderpacks/s.zip':'s','options.txt':'fov:70'});
 mk(path.join(iroot,'vanilla-OldOne'),{'saves/W/level.dat':'x'});
 await R.touch(fdir,{mc:'9.9.9',loader:'fabric'});
 let r=await call('instances:list');
 t('list: one entry per installed version+loader, plus folders of removed versions',r.ok&&r.items.map(i=>i.key).sort().join()==='fabric-9.9.9,vanilla-1.14_Pre-Release_1,vanilla-9.9.9,vanilla-OldOne',JSON.stringify(r.items&&r.items.map(i=>i.key)));
 const f=r.items.find(i=>i.key==='fabric-9.9.9');
 t('list: counts worlds, mod files (not txt), packs',f.counts.worlds===2&&f.counts.mods===2&&f.counts.resourcepacks===1&&f.counts.shaders===1&&f.hasFolder&&f.installed&&f.loader==='fabric'&&f.mc==='9.9.9',JSON.stringify(f));
 t('list: version name with spaces maps to its safe folder name, not created yet',r.items.find(i=>i.key==='vanilla-1.14_Pre-Release_1').mc==='1.14 Pre-Release 1'&&!r.items.find(i=>i.key==='vanilla-1.14_Pre-Release_1').hasFolder);
 t('list: removed-version folder shown as not installed',r.items.find(i=>i.key==='vanilla-OldOne').installed===false);
 t('list: last played comes first',r.items[0].key==='fabric-9.9.9'&&Boolean(r.items[0].lastPlayed));
 for(const bad of ['../x','vanilla-../etc','forge-1.0','vanilla-','fabric-a/b','']){ const x=await call('instances:size',bad); t('bad instance key refused: '+JSON.stringify(bad),!x.ok); }
 r=await call('instances:size','fabric-9.9.9'); t('size adds up the files',r.ok&&r.bytes>=10,JSON.stringify(r));
 r=await call('instances:open','vanilla-9.9.9'); t('open: creates the folder and asks the OS to open exactly it',r.ok&&opened[0]===path.join(iroot,'vanilla-9.9.9')&&fs.existsSync(opened[0]));
 openErr='no file manager'; r=await call('instances:open','vanilla-9.9.9'); t('open: failure is reported',!r.ok&&/Could not open/.test(r.error)); openErr='';

 // backup
 r=await call('instances:backup',{key:'fabric-9.9.9',mc:'9.9.9',categories:['worlds','mods','nope']});
 t('backup: creates a zip under backups/<instance>/',r.ok&&/^fabric-9\.9\.9-.*\.zip$/.test(r.name)&&fs.existsSync(path.join(broot,'fabric-9.9.9',r.name)),JSON.stringify(r));
 t('backup: job slot is free again and progress was reported',job===null&&events.some(e=>e[0]==='backup:progress'&&e[1].phase==='Done'));
 const bname=r.name;
 r=await call('instances:backup',{key:'fabric-9.9.9',categories:[]}); t('backup: nothing chosen -> clear error',!r.ok&&/Choose what/.test(r.error));
 job={id:'x'}; r=await call('instances:backup',{key:'fabric-9.9.9',categories:['worlds']}); t('backup: refused while another job runs',!r.ok&&/Another job/.test(r.error)); job=null;
 fs.mkdirSync(path.join(broot,'fabric-9.9.9'),{recursive:true}); fs.writeFileSync(path.join(broot,'fabric-9.9.9','broken.zip'),'not a zip'); fs.writeFileSync(path.join(broot,'fabric-9.9.9','notes.txt'),'x');
 r=await call('instances:backups','fabric-9.9.9'); t('backups list: shows real backups with categories, flags broken zips, ignores other files',r.ok&&r.items.length===2&&r.items.find(i=>i.name===bname).categories.join()==='worlds,mods'&&r.items.find(i=>i.name==='broken.zip').valid===false,JSON.stringify(r.items));

 // restore
 fs.writeFileSync(path.join(fdir,'saves/World A/level.dat'),'CHANGED'); fs.rmSync(path.join(fdir,'mods/a.jar'));
 answer=1; r=await call('instances:restore',{key:'fabric-9.9.9',name:bname,categories:['worlds']}); t('restore: Cancel in the dialog changes nothing',r.ok&&r.cancelled&&fs.readFileSync(path.join(fdir,'saves/World A/level.dat'),'utf8')==='CHANGED');
 t('restore dialog explains that old files are kept, not deleted',/not deleted/.test(lastDialog.detail)&&/worlds/.test(lastDialog.message));
 running=true; answer=0; r=await call('instances:restore',{key:'fabric-9.9.9',name:bname,categories:['worlds']}); t('restore: refused while Minecraft is running',!r.ok&&/Close Minecraft/.test(r.error)); running=false;
 for(const bad of ['../x.zip','/etc/passwd','a/b.zip','ghost.zip']){ r=await call('instances:restore',{key:'fabric-9.9.9',name:bad,categories:['worlds']}); t('restore: bad backup name refused: '+bad,!r.ok); }
 r=await call('instances:restore',{key:'fabric-9.9.9',name:bname,categories:['shaders']}); t('restore: category not in the backup -> clear error',!r.ok&&/Choose something/.test(r.error));
 r=await call('instances:restore',{key:'fabric-9.9.9',name:bname,categories:['worlds','mods']}); t('restore: confirmed -> worlds and mods back, old copy kept',r.ok&&r.restored.length===2&&/^\.frost-before-restore-/.test(r.keptOldIn)&&fs.readFileSync(path.join(fdir,'saves/World A/level.dat'),'utf8')==='A'&&fs.existsSync(path.join(fdir,'mods/a.jar'))&&fs.existsSync(path.join(fdir,r.keptOldIn,'saves/World A/level.dat')),JSON.stringify(r));
 t('restore: options.txt and packs were not touched',fs.readFileSync(path.join(fdir,'options.txt'),'utf8')==='fov:70'&&fs.existsSync(path.join(fdir,'resourcepacks/p.zip')));
 r=await call('instances:restore',{key:'fabric-9.9.9',name:'broken.zip',categories:['worlds']}); t('restore: broken zip -> clear error, nothing changed',!r.ok&&/not a valid backup/.test(r.error),JSON.stringify(r));

 // delete backup
 answer=1; r=await call('instances:deleteBackup',{key:'fabric-9.9.9',name:'broken.zip'}); t('delete backup: Cancel keeps it',r.ok&&r.cancelled&&fs.existsSync(path.join(broot,'fabric-9.9.9/broken.zip')));
 answer=0; r=await call('instances:deleteBackup',{key:'fabric-9.9.9',name:'broken.zip'}); t('delete backup: confirmed removes only that file',r.ok&&!fs.existsSync(path.join(broot,'fabric-9.9.9/broken.zip'))&&fs.existsSync(path.join(broot,'fabric-9.9.9',bname))&&fs.existsSync(fdir));

 // delete instance
 const ddir=path.join(iroot,'vanilla-OldOne');
 answer=2; r=await call('instances:delete',{key:'vanilla-OldOne'}); t('delete instance: Cancel keeps everything',r.ok&&r.cancelled&&fs.existsSync(ddir));
 t('delete dialog says exactly what goes (worlds, mods, size) and that backups stay',/1 world/.test(lastDialog.detail)&&/Backups are kept/.test(lastDialog.detail)&&lastDialog.buttons.length===3);
 running=true; r=await call('instances:delete',{key:'vanilla-OldOne'}); t('delete instance: refused while Minecraft runs',!r.ok&&fs.existsSync(ddir)); running=false;
 answer=0; r=await call('instances:delete',{key:'vanilla-OldOne'}); t('delete instance: "back up first" makes a backup, then removes the folder',r.ok&&/-before-delete\.zip$/.test(r.backedUp)&&fs.existsSync(path.join(broot,'vanilla-OldOne',r.backedUp))&&!fs.existsSync(ddir),JSON.stringify(r));
 t('delete instance: the backup really contains the world',(await backup.inspect(path.join(broot,'vanilla-OldOne',r.backedUp))).categories.includes('worlds'));
 answer=1; r=await call('instances:delete',{key:'fabric-9.9.9'}); t('delete instance without backup removes the folder but not its backups',r.ok&&!r.backedUp&&!fs.existsSync(fdir)&&fs.existsSync(path.join(broot,'fabric-9.9.9',bname)));
 t('delete never touches other instances',fs.existsSync(path.join(iroot,'vanilla-9.9.9')));
 console.log(`\n${ok} passed, ${bad} failed`); fs.rmSync(base,{recursive:true,force:true}); process.exit(bad?1:0);
})();
