const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const I=require((__dirname+'/../install.js'));
const M=require((__dirname+'/../modrinth.js'));
const sha=(b,a='sha512')=>crypto.createHash(a).update(b).digest('hex');
let ok=0,bad=0; const t=(n,c,x='')=>{c?ok++:bad++;console.log(c?'PASS':'FAIL',n,c?'':x)};
const fail=async(fn)=>{try{await fn();return null}catch(e){return e}};
const hits=[]; let rate429=0; const routes=new Map(); const files=new Map();
const server=http.createServer((req,res)=>{ hits.push(req.url);
  const u=new URL(req.url,'http://x'); const p=u.pathname;
  if(p.startsWith('/cdn/')){const f=files.get(p); if(!f){res.statusCode=404;return res.end();} return res.end(f);}
  if(p==='/v2/search'&&rate429>0){rate429--;res.statusCode=429;return res.end('slow down');}
  const r=routes.get(p+(u.search&&routes.has(p+u.search)?u.search:''))||routes.get(p); if(!r){res.statusCode=404;return res.end('{}');}
  res.setHeader('content-type','application/json'); res.end(JSON.stringify(typeof r==='function'?r(u):r)); });
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r)); const base=`http://127.0.0.1:${server.address().port}`;
 const root='/tmp/mtest/mc'; fs.rmSync(root,{recursive:true,force:true}); fs.mkdirSync(root,{recursive:true});
 const inst=I.createInstaller({root,hosts:['127.0.0.1'],allowLocalHttp:true});
 const mr=M.createModrinth({installer:inst,root,apiBase:base+'/v2',retryMs:20});
 const instDir='/tmp/mtest/instance'; fs.rmSync(instDir,{recursive:true,force:true});

 // ---------- fixtures ----------
 const file=(name,body,over={})=>{ const b=Buffer.from(body); files.set('/cdn/'+name,b); return {hashes:{sha512:sha(b),sha1:sha(b,'sha1')},url:base+'/cdn/'+name,filename:name,primary:true,size:b.length,...over}; };
 const ver=(id,pid,files_,deps=[],extra={})=>({id,project_id:pid,name:id,version_number:'1.0.'+id,version_type:'release',date_published:'2026-01-01T00:00:00Z',downloads:5,game_versions:['9.9.9'],loaders:['fabric'],files:files_,dependencies:deps,...extra});
 const hit=(i)=>({project_id:'P'+i,slug:'p'+i,title:'Mod '+i,description:'desc '+i,author:'auth'+i,icon_url:i%2?'https://cdn.modrinth.com/data/P'+i+'/icon.png':'https://evil.example.com/x.png',downloads:1000-i,follows:50-i,categories:['fabric','optimization','forge'],display_categories:['optimization','utility'],versions:['1.20.1','9.9.9'],project_type:'mod',date_modified:'2026-02-02T00:00:00Z'});
 routes.set('/v2/search',(u)=>({hits:[1,2,3].map(hit),offset:Number(u.searchParams.get('offset')),limit:20,total_hits:57}));
 routes.set('/v2/tag/category',[{name:'optimization',project_type:'mod',header:'Categories'},{name:'utility',project_type:'mod',header:'Categories'},{name:'cursed',project_type:'resourcepack',header:'Categories'}]);

 // ---------- search + cache ----------
 let r=await mr.search({type:'mod',sort:'downloads',mc:'9.9.9',loader:'fabric',query:'sodium',offset:0});
 const u1=new URL(hits[hits.length-1],'http://x');
 t('search maps hits (title, author, downloads, categories)',r.hits.length===3&&r.hits[0].title==='Mod 1'&&r.hits[0].author==='auth1'&&r.hits[0].downloads===999,JSON.stringify(r.hits[0]));
 t('search: icon only from cdn.modrinth.com, other hosts dropped',r.hits[0].icon&&r.hits[0].icon.startsWith('https://cdn.modrinth.com/')&&r.hits[1].icon===null);
 t('search: loader names split from categories',JSON.stringify(r.hits[0].loaders)==='["fabric","forge"]'&&!r.hits[0].categories.includes('fabric'));
 t('search: uses the real API sort index and facets',u1.searchParams.get('index')==='downloads'&&u1.searchParams.get('facets')==='[["project_type:mod"],["versions:9.9.9"],["categories:fabric"]]'&&u1.searchParams.get('query')==='sodium',u1.search);
 t('search: total and timestamp reported',r.total===57&&r.fromCache===false&&r.fetchedAt>0);
 const n0=hits.length; r=await mr.search({type:'mod',sort:'downloads',mc:'9.9.9',loader:'fabric',query:'sodium',offset:0});
 t('same search again: served from cache, no new request, marked cached',hits.length===n0&&r.fromCache===true);
 r=await mr.search({type:'mod',sort:'downloads',mc:'9.9.9',loader:'fabric',query:'sodium',offset:0,force:true});
 t('refresh (force) asks Modrinth again and is marked live',hits.length===n0+1&&r.fromCache===false);
 for(const s of ['follows','updated','newest']){ await mr.search({type:'mod',sort:s}); t(`sort "${s}" uses index=${s}`,new URL(hits[hits.length-1],'http://x').searchParams.get('index')===s); }
 await mr.search({type:'mod',sort:'; drop table'}); t('unknown sort falls back to downloads',new URL(hits[hits.length-1],'http://x').searchParams.get('index')==='downloads');
 await mr.search({type:'resourcepack',mc:'9.9.9'}); const ur=new URL(hits[hits.length-1],'http://x'); t('resource packs: no loader facet',ur.searchParams.get('facets')==='[["project_type:resourcepack"],["versions:9.9.9"]]',ur.search);
 await mr.search({type:'mod',category:'optimization'}); t('category goes into the facets',new URL(hits[hits.length-1],'http://x').searchParams.get('facets').includes('categories:optimization'));
 let e=await fail(()=>mr.search({type:'mod',category:'a&index=evil'})); t('category injection is refused',Boolean(e));
 e=await fail(()=>mr.search({type:'nope'})); t('unknown type is refused',Boolean(e));
 e=await fail(()=>mr.search({type:'mod',mc:'1.0&x=1'})); t('bad Minecraft version is refused',Boolean(e));
 e=await fail(()=>mr.search({type:'mod',loader:'forge'})); t('unsupported loader is refused (not pretended)',Boolean(e));
 await mr.search({type:'mod',offset:-5}); t('bad offset becomes 0',new URL(hits[hits.length-1],'http://x').searchParams.get('offset')==='0');
 t('categories are filtered to the content type',JSON.stringify((await mr.categories('mod')).map(c=>c.name))==='["optimization","utility"]');
 // rate limit
 rate429=2; r=await mr.search({type:'mod',query:'retry-me'}); t('two 429 answers are retried and then succeed',r.hits.length===3);
 rate429=9; e=await fail(()=>mr.search({type:'mod',query:'always-busy'})); t('endless 429 gives a clear message',e&&/too many requests/.test(e.message),e&&e.message); rate429=0;

 // ---------- project + versions ----------
 routes.set('/v2/project/SODIUM01',{id:'SODIUM01',slug:'sodium',title:'Sodium',description:'fast',icon_url:'https://cdn.modrinth.com/s.png',downloads:123,followers:9,categories:['optimization','fabric'],loaders:['fabric'],game_versions:['1.20.1','9.9.9'],client_side:'required',server_side:'unsupported',updated:'2026-03-03',published:'2025-01-01',project_type:'mod'});
 routes.set('/v2/project/SODIUM01/members',[{role:'Owner',user:{username:'jelly'}}]);
 const fSodium=file('sodium-1.0.jar','SODIUM-BYTES'), fApi=file('fabric-api.jar','API-BYTES'), fCycle=file('cycle.jar','CYCLE-BYTES');
 routes.set('/v2/project/SODIUM01/version',[ver('vS1','SODIUM01',[fSodium],[{project_id:'FABRICAP',dependency_type:'required'},{project_id:'IRIS0001',dependency_type:'optional'},{project_id:'OPTIFINE',dependency_type:'incompatible'}]),ver('vS0','SODIUM01',[fSodium],[],{game_versions:['1.19']})]);
 routes.set('/v2/project/FABRICAP/version',[ver('vF1','FABRICAP',[fApi],[{project_id:'CYCLE001',dependency_type:'required'}])]);
 routes.set('/v2/project/CYCLE001/version',[ver('vC1','CYCLE001',[fCycle],[{project_id:'SODIUM01',dependency_type:'required'}])]);
 routes.set('/v2/projects',[{id:'SODIUM01',title:'Sodium'},{id:'FABRICAP',title:'Fabric API'},{id:'CYCLE001',title:'Cycle Lib'},{id:'IRIS0001',title:'Iris'},{id:'OPTIFINE',title:'OptiFine-ish'}]);
 const pj=await mr.project({id:'SODIUM01',type:'mod',mc:'9.9.9',loader:'fabric'});
 t('project details: title, author, downloads, versions',pj.project.title==='Sodium'&&pj.project.author==='jelly'&&pj.project.downloads===123&&pj.versions.length===2);
 t('project: loaders are plain loader names, categories exclude them',!pj.project.categories.includes('fabric')&&pj.project.loaders[0]==='fabric');
 t('versions: channel, size, filename mapped from the API',pj.versions[0].channel==='release'&&pj.versions[0].size===fSodium.size&&pj.versions[0].filename==='sodium-1.0.jar');
 t('project query asks only for this Minecraft version and loader',hits.some(h=>h.startsWith('/v2/project/SODIUM01/version?')&&decodeURIComponent(h).includes('game_versions=["9.9.9"]')&&decodeURIComponent(h).includes('loaders=["fabric"]')));
 e=await fail(()=>mr.project({id:'../etc',type:'mod',mc:'9.9.9',loader:'fabric'})); t('project id with ../ is refused',Boolean(e));

 // ---------- plan: dependencies, cycles, optional, conflicts ----------
 let plan=await mr.plan({type:'mod',projectId:'SODIUM01',mc:'9.9.9',loader:'fabric',instDir},new AbortController().signal);
 t('plan: main mod + required dependencies (Fabric API, Cycle Lib)',plan.canInstall&&plan.items.map(i=>i.title).join()==='Sodium,Fabric API,Cycle Lib',JSON.stringify(plan.items.map(i=>i.title)));
 t('plan: dependency cycle does not loop (Sodium listed once)',plan.items.filter(i=>i.projectId==='SODIUM01').length===1);
 t('plan: optional dependency listed but not installed',plan.optional.some(o=>o.title==='Iris'&&o.kind==='optional')&&!plan.items.some(i=>i.title==='Iris'));
 t('plan: roles marked main / dependency',plan.items[0].role==='main'&&plan.items[1].role==='dependency');
 t('plan: shows destination folder and no absolute paths',plan.destination==='mods/'&&!JSON.stringify(plan).includes(instDir));
 // install
 const events=[]; const out=await mr.install(plan.id,{onProgress:x=>events.push(x)});
 t('install: files written into mods/',['sodium-1.0.jar','fabric-api.jar','cycle.jar'].every(f=>fs.existsSync(path.join(instDir,'mods',f))));
 t('install: contents match the verified downloads',fs.readFileSync(path.join(instDir,'mods','sodium-1.0.jar')).toString()==='SODIUM-BYTES');
 const man=JSON.parse(fs.readFileSync(path.join(instDir,'frost-installed.json'),'utf8'));
 t('install: manifest records project, version, hash',man.files['mod/sodium-1.0.jar'].projectId==='SODIUM01'&&man.files['mod/fabric-api.jar'].role==='dependency'&&man.files['mod/sodium-1.0.jar'].sha512.length===128);
 t('install: progress ends Done with all bytes',events[events.length-1].phase==='Done'&&events[events.length-1].bytesDone===events[events.length-1].bytesTotal,JSON.stringify(events[events.length-1]));
 e=await fail(()=>mr.install(plan.id)); t('a plan can only be used once',Boolean(e)&&/expired/.test(e.message));
 e=await fail(()=>mr.install('deadbeefdeadbeef')); t('unknown plan id is refused',Boolean(e));
 // second plan: everything installed -> dependencies skipped, same file present
 plan=await mr.plan({type:'mod',projectId:'SODIUM01',mc:'9.9.9',loader:'fabric',instDir},new AbortController().signal);
 t('plan again: already-installed file is recognised (not downloaded twice)',plan.items.length===1&&plan.items[0].present===true&&plan.unresolved.length===0,JSON.stringify(plan.items));
 // installed list
 let list=await mr.installed({type:'mod',instDir}); t('installed list: names, managed flag, version',list.length===3&&list.find(x=>x.filename==='sodium-1.0.jar').managed===true&&list.every(x=>x.enabled));
 fs.writeFileSync(path.join(instDir,'mods','handmade.jar'),'x'); fs.writeFileSync(path.join(instDir,'mods','notes.txt'),'x');
 list=await mr.installed({type:'mod',instDir}); t('installed list: unmanaged jar shown, non-jar files ignored',list.some(x=>x.filename==='handmade.jar'&&!x.managed)&&!list.some(x=>x.filename==='notes.txt'));
 // toggle (reversible)
 await mr.toggle({instDir,filename:'sodium-1.0.jar'}); t('disable renames to .jar.disabled',fs.existsSync(path.join(instDir,'mods','sodium-1.0.jar.disabled'))&&!fs.existsSync(path.join(instDir,'mods','sodium-1.0.jar')));
 list=await mr.installed({type:'mod',instDir}); t('disabled mod is listed as disabled with its original name',list.find(x=>x.filename==='sodium-1.0.jar').enabled===false);
 await mr.toggle({instDir,filename:'sodium-1.0.jar'}); t('enable restores the exact file',fs.readFileSync(path.join(instDir,'mods','sodium-1.0.jar')).toString()==='SODIUM-BYTES');
 e=await fail(()=>mr.toggle({instDir,filename:'../../etc/passwd'})); t('toggle refuses path tricks',Boolean(e));
 e=await fail(()=>mr.toggle({instDir,filename:'ghost.jar'})); t('toggle refuses files that are not there',Boolean(e));
 // remove
 await mr.removeFile({type:'mod',instDir,filename:'cycle.jar'}); const man2=JSON.parse(fs.readFileSync(path.join(instDir,'frost-installed.json'),'utf8'));
 t('remove deletes only that file and its manifest entry',!fs.existsSync(path.join(instDir,'mods','cycle.jar'))&&fs.existsSync(path.join(instDir,'mods','fabric-api.jar'))&&!man2.files['mod/cycle.jar']&&man2.files['mod/fabric-api.jar']);
 t('remove leaves unrelated files alone',fs.existsSync(path.join(instDir,'mods','handmade.jar'))&&fs.existsSync(path.join(instDir,'mods','notes.txt')));
 e=await fail(()=>mr.removeFile({type:'mod',instDir,filename:'../frost-installed.json'})); t('remove refuses to leave the mods folder',Boolean(e));

 // several mods planned together: a shared dependency appears once
 const instMany='/tmp/mtest/instanceMany'; fs.rmSync(instMany,{recursive:true,force:true});
 routes.set('/v2/project/SECOND01/version',[ver('vSec','SECOND01',[file('second.jar','SECOND')],[{project_id:'FABRICAP',dependency_type:'required'}])]);
 plan=await mr.plan({type:'mod',projectIds:['SODIUM01','SECOND01'],mc:'9.9.9',loader:'fabric',instDir:instMany},new AbortController().signal);
 t('plan with several mods: both installed, shared Fabric API only once',plan.canInstall&&plan.items.filter(i=>i.projectId==='FABRICAP').length===1&&plan.items.filter(i=>i.role==='main').length===2,JSON.stringify(plan.items.map(i=>i.title+':'+i.role)));
 e=await fail(()=>mr.plan({type:'mod',projectIds:[],mc:'9.9.9',loader:'fabric',instDir:instMany},new AbortController().signal)); t('plan with no projects is refused',Boolean(e));
 e=await fail(()=>mr.plan({type:'mod',projectIds:['ok1','../x'],mc:'9.9.9',loader:'fabric',instDir:instMany},new AbortController().signal)); t('plan with one bad project id is refused',Boolean(e));
 t('installedIds reads the manifest project ids',(await mr.installedIds(instDir)).has('SODIUM01'));
 const lightHits=hits.length; await mr.project({id:'SODIUM01',type:'mod',mc:'9.9.9',loader:'fabric',light:true,force:true}); t('light project lookup skips the members request',!hits.slice(lightHits).some(h=>h.endsWith('/members')));

 // ---------- conflicts / unresolved / bad data ----------
 const inst2='/tmp/mtest/instance2'; fs.rmSync(inst2,{recursive:true,force:true}); fs.mkdirSync(inst2,{recursive:true});
 fs.writeFileSync(path.join(inst2,'frost-installed.json'),JSON.stringify({files:{'mod/optifine.jar':{projectId:'OPTIFINE'}}}));
 plan=await mr.plan({type:'mod',projectId:'SODIUM01',mc:'9.9.9',loader:'fabric',instDir:inst2},new AbortController().signal);
 t('declared incompatibility with an installed mod blocks the install',!plan.canInstall&&plan.conflicts.some(c=>/cannot be used together/.test(c.reason)),JSON.stringify(plan.conflicts));
 routes.set('/v2/project/NEEDY001/version',[ver('vN1','NEEDY001',[file('needy.jar','N')],[{project_id:'NOVERSIO',dependency_type:'required'}])]);
 routes.set('/v2/project/NOVERSIO/version',[ver('vX','NOVERSIO',[file('x.jar','X')],[],{game_versions:['1.1']})]);
 plan=await mr.plan({type:'mod',projectId:'NEEDY001',mc:'9.9.9',loader:'fabric',instDir:inst2},new AbortController().signal);
 t('required dependency with no compatible version blocks the install and says why',!plan.canInstall&&plan.unresolved[0].reason.includes('No version for Minecraft 9.9.9 with Fabric'),JSON.stringify(plan.unresolved));
 let bn=0; const badFile=(name,over)=>{ const pid='BADFILE'+(++bn); routes.set('/v2/project/'+pid+'/version',[ver('vB'+bn,pid,[file(name,'B',over)])]); return mr.plan({type:'mod',projectId:pid,mc:'9.9.9',loader:'fabric',instDir:inst2},new AbortController().signal); };
 plan=await badFile('..evil.jar'); t('file name with .. is refused',!plan.canInstall&&plan.unresolved.length===1);
 plan=await badFile('run.exe'); t('wrong file type for a mod is refused',!plan.canInstall&&/unusual file name/.test(plan.unresolved[0].reason),JSON.stringify(plan.unresolved));
 plan=await badFile('a.jar',{hashes:{}}); t('file with no checksum is refused',!plan.canInstall&&/no checksum/.test(plan.unresolved[0].reason));
 plan=await badFile('a.jar',{url:'https://evil.example.com/a.jar'}); t('download from a non-Modrinth host is refused',!plan.canInstall&&/Blocked/.test(plan.unresolved[0].reason));
 plan=await badFile('a.jar',{size:0}); t('zero/odd size is refused',!plan.canInstall);
 fs.mkdirSync(path.join(inst2,'mods'),{recursive:true}); fs.writeFileSync(path.join(inst2,'mods','sodium-1.0.jar'),'SOMETHING ELSE');
 plan=await mr.plan({type:'mod',projectId:'SODIUM01',mc:'9.9.9',loader:'fabric',instDir:inst2},new AbortController().signal);
 t('a different file with the same name is never overwritten',plan.conflicts.some(c=>/already in the folder/.test(c.reason))&&fs.readFileSync(path.join(inst2,'mods','sodium-1.0.jar'),'utf8')==='SOMETHING ELSE');

 // ---------- bad download is rolled back ----------
 const inst3='/tmp/mtest/instance3'; fs.rmSync(inst3,{recursive:true,force:true});
 const good=file('good.jar','GOOD'), evil=file('evilbytes.jar','EXPECTED'); files.set('/cdn/evilbytes.jar',Buffer.from('TAMPERED')); 
 routes.set('/v2/project/TWOFILE1/version',[ver('vT','TWOFILE1',[good],[{project_id:'EVILONE1',dependency_type:'required'}])]);
 routes.set('/v2/project/EVILONE1/version',[ver('vE','EVILONE1',[evil])]);
 plan=await mr.plan({type:'mod',projectId:'TWOFILE1',mc:'9.9.9',loader:'fabric',instDir:inst3},new AbortController().signal);
 e=await fail(()=>mr.install(plan.id)); t('tampered download fails the whole install with a checksum message',e&&/checksum/.test(e.message),e&&e.message);
 t('rollback: no half-installed files and no manifest',!fs.existsSync(path.join(inst3,'mods','good.jar'))&&!fs.existsSync(path.join(inst3,'mods','evilbytes.jar'))&&!fs.existsSync(path.join(inst3,'frost-installed.json')));
 // cancel
 const inst4='/tmp/mtest/instance4'; fs.rmSync(inst4,{recursive:true,force:true});
 plan=await mr.plan({type:'mod',projectId:'TWOFILE1',mc:'9.9.9',loader:'fabric',instDir:inst4},new AbortController().signal); const ac=new AbortController(); ac.abort();
 e=await fail(()=>mr.install(plan.id,{signal:ac.signal})); t('cancelled install stops and leaves nothing behind',Boolean(e)&&!fs.existsSync(path.join(inst4,'mods','good.jar')));

 // ---------- resource packs ----------
 const rp=file('pack-1.zip','ZIPBYTES'); routes.set('/v2/project/PACK0001/version',[ver('vP','PACK0001',[rp],[],{loaders:['minecraft']})]);
 const inst5='/tmp/mtest/instance5'; fs.rmSync(inst5,{recursive:true,force:true});
 plan=await mr.plan({type:'resourcepack',projectId:'PACK0001',mc:'9.9.9',loader:null,instDir:inst5},new AbortController().signal);
 t('resource pack plan: goes to resourcepacks/, .zip accepted, no loader needed',plan.canInstall&&plan.destination==='resourcepacks/');
 await mr.install(plan.id); t('resource pack installed into resourcepacks/',fs.existsSync(path.join(inst5,'resourcepacks','pack-1.zip')));
 list=await mr.installed({type:'resourcepack',instDir:inst5}); t('resource pack listed, managed',list.length===1&&list[0].managed);
 e=await fail(()=>mr.toggle({instDir:inst5,filename:'pack-1.zip'})); t('toggle only applies to mods',Boolean(e));
 console.log(`\n${ok} passed, ${bad} failed`); server.close(); process.exit(bad?1:0);
})();
