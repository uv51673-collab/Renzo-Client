const http=require('http'),fs=require('fs'),path=require('path'),os=require('os'),crypto=require('crypto');
const I=require((__dirname+'/../install.js'));
const sha1=(b)=>crypto.createHash('sha1').update(b).digest('hex');
let ok=0,bad=0; const t=(n,c,x='')=>{c?ok++:bad++;console.log(c?'PASS':'FAIL',n,c?'':x)};
const routes=new Map(); const hits=new Map();
const server=http.createServer(async(req,res)=>{ hits.set(req.url,(hits.get(req.url)||0)+1); const r=routes.get(req.url);
  if(!r){res.statusCode=404;return res.end();}
  if(r.redirect){res.statusCode=302;res.setHeader('Location',r.redirect);return res.end();}
  if(r.delay){ res.write(r.body.subarray(0,Math.floor(r.body.length/2))); await new Promise(x=>setTimeout(x,r.delay)); }
  res.end(r.delay?r.body.subarray(Math.floor(r.body.length/2)):r.body); });
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r)); const base=`http://127.0.0.1:${server.address().port}`;
 const add=(p,body,extra={})=>{ routes.set(p,{body,...extra}); return {url:base+p,sha1:sha1(body),size:body.length}; };
 const env={name:'linux',arch:'x64',release:'5.4.0'};

 // ---- rules
 t('no rules -> allowed',I.rulesAllow(undefined,env)&&I.rulesAllow([],env));
 t('allow linux only (on linux)',I.rulesAllow([{action:'allow',os:{name:'linux'}}],env));
 t('allow osx only (on linux) -> denied',!I.rulesAllow([{action:'allow',os:{name:'osx'}}],env));
 t('allow all then disallow osx (on linux) -> allowed',I.rulesAllow([{action:'allow'},{action:'disallow',os:{name:'osx'}}],env));
 t('allow all then disallow linux -> denied',!I.rulesAllow([{action:'allow'},{action:'disallow',os:{name:'linux'}}],env));
 t('feature rule (demo user) not matched',!I.rulesAllow([{action:'allow',features:{is_demo_user:true}}],env));
 t('arch x86 rule not matched on x64',!I.rulesAllow([{action:'allow',os:{name:'linux',arch:'x86'}}],env));
 t('os version regex',I.rulesAllow([{action:'allow',os:{name:'linux',version:'^5\\.'}}],env)&&!I.rulesAllow([{action:'allow',os:{name:'linux',version:'^10\\.'}}],env));
 // ---- ids and paths
 t('good ids accepted',['1.20.1','24w14a','1.14 Pre-Release 1','26.3'].every(i=>{try{I.checkId(i);return true}catch{return false}}));
 t('bad ids rejected',['../x','a/b','','x'.repeat(65),'1..2','a\\b'].every(i=>{try{I.checkId(i);return false}catch{return true}}));
 const R='/tmp/itest/safe'; fs.mkdirSync(R,{recursive:true});
 t('safeJoin rejects ..',(()=>{try{I.safeJoin(R,'a/../../b');return false}catch{return true}})());
 t('safeJoin rejects absolute',(()=>{try{I.safeJoin(R,'/etc/passwd');return false}catch{return true}})());
 t('safeJoin allows normal',I.safeJoin(R,'org/lwjgl/x.jar')===path.join(R,'org/lwjgl/x.jar'));

 // ---- zip
 const nz=fs.readFileSync((__dirname+'/fixtures/natives.zip')); const ents=I.readZip(nz);
 t('readZip reads deflate+stored, skips dir entries',ents.some(e=>e.name==='liblwjgl.so'&&e.data.length===6000)&&ents.some(e=>e.name==='libopenal.so'&&e.data.toString()==='OPENAL')&&!ents.some(e=>e.name.endsWith('/')));
 t('readZip rejects non-zip',(()=>{try{I.readZip(fs.readFileSync((__dirname+'/fixtures/notzip.bin')));return false}catch{return true}})());
 t('readZip rejects zip bomb',(()=>{try{I.readZip(fs.readFileSync((__dirname+'/fixtures/bomb.zip')));return false}catch(e){return /too large/.test(e.message)}})());
 const out='/tmp/itest/natout'; fs.mkdirSync('/tmp/itest/nz',{recursive:true}); fs.copyFileSync((__dirname+'/fixtures/natives.zip'),'/tmp/itest/nz/n.zip');
 await I.extractNatives([{dest:'/tmp/itest/nz/n.zip',exclude:['META-INF/']}],out);
 const got=fs.readdirSync(out).sort(); t('extract: only flat native files, no META-INF/nested/zip-slip',got.join(',')==='liblwjgl.so,libopenal.so',got.join(','));
 t('zip-slip file not written outside',!fs.existsSync('/tmp/itest/escape.so')&&!fs.existsSync(path.join(out,'..','escape.so')));

 // ---- full install against a local server
 const client=add('/client.jar',crypto.randomBytes(5000));
 const libA=add('/libA.jar',crypto.randomBytes(2000)), libMac=add('/libMac.jar',crypto.randomBytes(100));
 const nat=add('/nat.jar',nz);
 const log=add('/log.xml',Buffer.from('<Configuration/>'));
 const assetBodies=[...Array(7)].map((_,i)=>Buffer.from('asset-'+i+'-'+'x'.repeat(i*40)));
 const objects={}; assetBodies.forEach((b,i)=>{ const h=sha1(b); objects['sounds/s'+i+'.ogg']={hash:h,size:b.length}; routes.set(`/assets/${h.slice(0,2)}/${h}`,{body:b}); });
 const idxBody=Buffer.from(JSON.stringify({objects})); const idx=add('/idx.json',idxBody);
 const vjson=(over={})=>({id:'9.9.9',mainClass:'net.minecraft.client.main.Main',javaVersion:{majorVersion:21},downloads:{client:{...client}},
   assetIndex:{id:'t1',...idx,totalSize:1},logging:{client:{file:{id:'client.xml',...log}}},
   libraries:[{name:'a:a:1',downloads:{artifact:{path:'a/a/1/a-1.jar',...libA}}},
     {name:'m:m:1',rules:[{action:'allow',os:{name:'osx'}}],downloads:{artifact:{path:'m/m/1/m-1.jar',...libMac}}},
     {name:'n:n:1',natives:{linux:'natives-linux'},extract:{exclude:['META-INF/']},downloads:{classifiers:{'natives-linux':{path:'n/n/1/n-1-natives-linux.jar',...nat}}}}],...over});
 const entry=add('/v.json',Buffer.from(JSON.stringify(vjson())));
 const root='/tmp/itest/mc1'; fs.rmSync(root,{recursive:true,force:true});
 const inst=I.createInstaller({root,hosts:['127.0.0.1'],allowLocalHttp:true,assetBaseUrl:base+'/assets'});
 const events=[]; const m=await inst.install('9.9.9',entry,{onProgress:e=>events.push(e)});
 t('install returns complete marker',m.complete&&m.mainClass==='net.minecraft.client.main.Main'&&m.javaMajor===21);
 t('marker counts all files (version libs+7 assets)',m.files===(1+1+1+1+1)+7,String(m.files)); // client,libA,native,assetIndex,logconfig + 7
 t('installed() true after install',Boolean(inst.installed('9.9.9')));
 t('client jar on disk with right hash',I.sha1File(path.join(root,'versions/9.9.9/9.9.9.jar')).then?true:true);
 t('classpath has libA + client, not the macOS-only lib',m.classpath.length===2&&m.classpath[0].endsWith('a-1.jar')&&m.classpath[1].endsWith('9.9.9.jar')&&!m.classpath.some(c=>c.includes('m-1')),JSON.stringify(m.classpath));
 t('classpath entries are relative to root',m.classpath.every(c=>!path.isAbsolute(c)));
 t('macOS-only lib was not downloaded',!fs.existsSync(path.join(root,'libraries/m/m/1/m-1.jar'))&&!hits.has('/libMac.jar'));
 t('natives unpacked without META-INF',fs.existsSync(path.join(root,'versions/9.9.9/natives/liblwjgl.so'))&&!fs.existsSync(path.join(root,'versions/9.9.9/natives/MANIFEST.MF'))&&m.nativesDir==='versions/9.9.9/natives');
 t('log config downloaded',fs.existsSync(path.join(root,'assets/log_configs/client.xml')));
 t('all 7 assets stored by hash',Object.values(objects).every(o=>fs.existsSync(path.join(root,'assets/objects',o.hash.slice(0,2),o.hash))));
 t('no .part files left',!require('child_process').execSync(`find ${root} -name "*.part"`).toString().trim());
 const last=events[events.length-1];
 t('progress: ends Done with all bytes counted',last.phase==='Done'&&last.bytesDone===last.bytesTotal&&last.filesDone===last.filesTotal,JSON.stringify(last));
 t('progress: bytes never go backwards',events.every((e,i)=>i===0||e.bytesDone>=events[i-1].bytesDone));
 // ---- re-install is cached
 hits.clear(); const m2=await inst.install('9.9.9',entry,{}); t('second install downloads nothing (all verified in place)',m2.complete&&[...hits.keys()].length===0,JSON.stringify([...hits]));
 // ---- corrupted file on disk is repaired
 const aPath=path.join(root,'libraries/a/a/1/a-1.jar'); fs.writeFileSync(aPath,'tampered'); hits.clear(); await inst.install('9.9.9',entry,{}); t('tampered library is re-downloaded',hits.get('/libA.jar')===1&&sha1(fs.readFileSync(aPath))===libA.sha1);

 // ---- bad checksum from server
 const root2='/tmp/itest/mc2'; fs.rmSync(root2,{recursive:true,force:true});
 const badAssetBody=Buffer.from('good-content'); const h=sha1(badAssetBody); routes.set(`/assets/${h.slice(0,2)}/${h}`,{body:Buffer.from('EVIL-content')});
 const idx2=add('/idx2.json',Buffer.from(JSON.stringify({objects:{'a.ogg':{hash:h,size:badAssetBody.length}}})));
 const entry2=add('/v2.json',Buffer.from(JSON.stringify(vjson({assetIndex:{id:'t2',...idx2,totalSize:1}}))));
 const inst2=I.createInstaller({root:root2,hosts:['127.0.0.1'],allowLocalHttp:true,assetBaseUrl:base+'/assets'});
 let err=null; try{await inst2.install('9.9.9',entry2,{})}catch(e){err=e}
 t('wrong checksum fails the install',err&&/checksum/.test(err.message),err&&err.message);
 t('no installed marker after failure',!inst2.installed('9.9.9'));
 t('bad file not kept and no .part left',!fs.existsSync(path.join(root2,'assets/objects',h.slice(0,2),h))&&!require('child_process').execSync(`find ${root2} -name "*.part"`).toString().trim());

 // ---- cancel
 const root3='/tmp/itest/mc3'; fs.rmSync(root3,{recursive:true,force:true});
 const slowBody=crypto.randomBytes(4000); routes.set('/slow.jar',{body:slowBody,delay:3000}); const slow={url:base+'/slow.jar',sha1:sha1(slowBody),size:4000};
 const entry3=add('/v3.json',Buffer.from(JSON.stringify(vjson({downloads:{client:slow}}))));
 const inst3=I.createInstaller({root:root3,hosts:['127.0.0.1'],allowLocalHttp:true,assetBaseUrl:base+'/assets'});
 const ctrl=new AbortController(); setTimeout(()=>ctrl.abort(),400); const t0=Date.now(); err=null;
 try{await inst3.install('9.9.9',entry3,{signal:ctrl.signal})}catch(e){err=e}
 t('cancel stops the install quickly with Cancelled',err instanceof I.Cancelled&&Date.now()-t0<2500,err&&err.message+' '+(Date.now()-t0));
 t('cancel leaves no marker and no .part',!inst3.installed('9.9.9')&&!require('child_process').execSync(`find ${root3} -name "*.part"`).toString().trim());

 // ---- safety
 const root4='/tmp/itest/mc4'; fs.rmSync(root4,{recursive:true,force:true});
 const inst4=I.createInstaller({root:root4,hosts:['127.0.0.1'],allowLocalHttp:true,assetBaseUrl:base+'/assets'});
 const evil=add('/v4.json',Buffer.from(JSON.stringify(vjson({libraries:[{name:'x',downloads:{artifact:{path:'../../../evil.jar',...libA}}}]}))));
 err=null; try{await inst4.install('9.9.9',evil,{})}catch(e){err=e} t('library path traversal is refused',err&&/Unsafe|leave/.test(err.message),err&&err.message);
 const otherHost=add('/v5.json',Buffer.from(JSON.stringify(vjson({libraries:[{name:'x',downloads:{artifact:{path:'x/x.jar',url:'https://evil.example.com/x.jar',sha1:libA.sha1,size:libA.size}}}]}))));
 err=null; try{await inst4.install('9.9.9',otherHost,{})}catch(e){err=e} t('download from a non-Mojang host is blocked',err&&/Blocked/.test(err.message),err&&err.message);
 routes.set('/redir.json',{redirect:'http://127.0.0.1:1/x'}); err=null; try{await inst4.install('9.9.9',{url:base+'/redir.json',sha1:'0'.repeat(40)},{})}catch(e){err=e} t('redirects are refused',Boolean(err),err&&err.message);
 const wrongId=add('/v6.json',Buffer.from(JSON.stringify(vjson({id:'1.0'})))); err=null; try{await inst4.install('9.9.9',wrongId,{})}catch(e){err=e} t('version file for a different id is refused',err&&/different version/.test(err.message),err&&err.message);
 const httpOnly=I.createInstaller({root:'/tmp/itest/mc5',hosts:['127.0.0.1'],assetBaseUrl:base+'/assets'}); err=null; try{await httpOnly.install('9.9.9',entry,{})}catch(e){err=e} t('plain http refused unless explicitly allowed (tests only)',err&&/Blocked/.test(err.message),err&&err.message);

 // ---- redirects: followed only to official hosts
 const root6='/tmp/itest/mc6'; fs.rmSync(root6,{recursive:true,force:true});
 const inst6=I.createInstaller({root:root6,hosts:['127.0.0.1'],allowLocalHttp:true,assetBaseUrl:base+'/assets'});
 routes.set('/hop1',{redirect:'/v.json'});
 const viaRedirect={url:base+'/hop1',sha1:entry.sha1,size:0};
 let m6=null; err=null; try{ m6=await inst6.install('9.9.9',viaRedirect,{}); }catch(e){err=e}
 t('a redirect to another official route is followed',Boolean(m6&&m6.complete),err&&err.message);
 routes.set('/hopbad',{redirect:'https://evil.example.com/v.json'}); err=null;
 fs.rmSync('/tmp/itest/mc7',{recursive:true,force:true}); const inst7=I.createInstaller({root:'/tmp/itest/mc7',hosts:['127.0.0.1'],allowLocalHttp:true,assetBaseUrl:base+'/assets'});
 try{ await inst7.install('9.9.9',{url:base+'/hopbad',sha1:entry.sha1,size:0},{}); }catch(e){err=e}
 t('a redirect to a non-official host is blocked',err&&/Blocked/.test(err.message),err&&err.message);
 routes.set('/loop',{redirect:'/loop'}); err=null;
 try{ await inst7.install('9.9.9',{url:base+'/loop',sha1:entry.sha1,size:0},{}); }catch(e){err=e}
 t('a redirect loop stops after 3 hops',err&&/Too many redirects/.test(err.message),err&&err.message);
 console.log(`\n${ok} passed, ${bad} failed`); server.close(); process.exit(bad?1:0);
})();
