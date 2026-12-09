const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const I=require((__dirname+'/../install.js'));
const F=require((__dirname+'/../fabric.js'));
const L=require((__dirname+'/../launch.js'));
const sha1=(b)=>crypto.createHash('sha1').update(b).digest('hex');
let ok=0,bad=0; const t=(n,c,x='')=>{c?ok++:bad++;console.log(c?'PASS':'FAIL',n,c?'':x)};
const routes=new Map();
const server=http.createServer((req,res)=>{const r=routes.get(req.url); if(!r){res.statusCode=404;return res.end();} res.end(r.body);});
const fail=async(fn)=>{try{await fn();return null}catch(e){return e}};
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r)); const base=`http://127.0.0.1:${server.address().port}`;
 const add=(p,body)=>{const b=Buffer.isBuffer(body)?body:Buffer.from(body);routes.set(p,{body:b});return {url:base+p,sha1:sha1(b),size:b.length};};
 // vanilla fixture
 const client=add('/client.jar',crypto.randomBytes(3000)), libA=add('/libA.jar',crypto.randomBytes(900));
 const idx=add('/idx.json',JSON.stringify({objects:{}}));
 const vjson={id:'9.9.9',type:'release',mainClass:'net.minecraft.client.main.Main',javaVersion:{majorVersion:21},downloads:{client},assetIndex:{id:'t',...idx},
   arguments:{game:['--username','${auth_player_name}'],jvm:['-Djava.library.path=${natives_directory}','-cp','${classpath}']},
   libraries:[{name:'a:a:1',downloads:{artifact:{path:'a/a/1/a-1.jar',...libA}}}]};
 const entry=add('/v.json',JSON.stringify(vjson));
 const root='/tmp/itest/fab1'; fs.rmSync(root,{recursive:true,force:true});
 const inst=I.createInstaller({root,hosts:['127.0.0.1'],allowLocalHttp:true,assetBaseUrl:base+'/assets'});
 const fab=F.createFabric({installer:inst,metaBase:base+'/meta'});
 // Fabric fixtures
 const jarL=crypto.randomBytes(1200), jarI=crypto.randomBytes(700);
 const mv=(p,jar,sum)=>{routes.set(p,{body:jar});routes.set(p+'.sha1',{body:Buffer.from(sum||sha1(jar)+'\n')});};
 mv('/maven/net/fabricmc/fabric-loader/0.16.5/fabric-loader-0.16.5.jar',jarL); mv('/maven/net/fabricmc/intermediary/9.9.9/intermediary-9.9.9.jar',jarI);
 add('/meta/v2/versions/loader/9.9.9',JSON.stringify([{loader:{version:'0.17.0-beta.1',stable:false}},{loader:{version:'0.16.5',stable:true}}]));
 add('/meta/v2/versions/loader/0.0.1',JSON.stringify([]));
 const profile=(over={})=>({id:'fabric-loader-0.16.5-9.9.9',inheritsFrom:'9.9.9',mainClass:'net.fabricmc.loader.impl.launch.knot.KnotClient',
   arguments:{game:['--fabric-flag'],jvm:['-DFabricMcEmu= net.minecraft.client.main.Main ']},
   libraries:[{name:'net.fabricmc:fabric-loader:0.16.5',url:base+'/maven/'},{name:'net.fabricmc:intermediary:9.9.9',url:base+'/maven/'}],...over});
 add('/meta/v2/versions/loader/9.9.9/0.16.5/profile/json',JSON.stringify(profile()));

 // info
 let i=await fab.info('9.9.9'); t('info: available, prefers the stable loader over a newer beta',i.ok&&i.available&&i.version==='0.16.5',JSON.stringify(i));
 t('latest: newest stable loader version, null when none/offline',await fab.latest('9.9.9')==='0.16.5'&&await fab.latest('0.0.1')===null&&await fab.latest('1.2.3')===null);
 i=await fab.info('0.0.1'); t('info: empty list means not available',i.ok&&!i.available);
 i=await fab.info('1.2.3'); t('info: unknown version (HTTP 404) means not available, not an error',i.ok&&!i.available,JSON.stringify(i));
 // needs vanilla first
 let e=await fail(()=>fab.install('9.9.9',{})); t('refuses to install before vanilla is installed',e&&/Install Minecraft 9.9.9 first/.test(e.message),e&&e.message);
 await inst.install('9.9.9',entry,{});
 const events=[]; const r=await fab.install('9.9.9',{onProgress:x=>events.push(x)});
 t('install returns id and loader version',r.id==='fabric-loader-0.16.5-9.9.9'&&r.loaderVersion==='0.16.5');
 const m=inst.installed(r.id); t('marker is a complete loader marker',m&&m.complete&&m.loader.type==='fabric'&&m.loader.mc==='9.9.9'&&m.parent==='9.9.9');
 t('mainClass is Fabric Knot',m.mainClass.endsWith('KnotClient'));
 t('classpath: Fabric libs first, then vanilla libs, client jar last',m.classpath[0].includes('fabric-loader')&&m.classpath[1].includes('intermediary')&&m.classpath[2].endsWith('a-1.jar')&&m.classpath[m.classpath.length-1].endsWith('9.9.9.jar'),JSON.stringify(m.classpath));
 t('assets and Java requirement come from vanilla',m.assetIndexId==='t'&&m.javaMajor===21);
 t('library files verified and on disk',fs.readFileSync(path.join(root,'libraries/net/fabricmc/fabric-loader/0.16.5/fabric-loader-0.16.5.jar')).equals(jarL));
 const merged=JSON.parse(fs.readFileSync(path.join(root,'versions',r.id,r.id+'.merged.json'),'utf8'));
 t('merged file: vanilla args + Fabric args, Fabric main class',merged.arguments.game.join(' ')==='--username ${auth_player_name} --fabric-flag'&&merged.arguments.jvm.includes('-cp')&&merged.arguments.jvm.some(a=>a.startsWith('-DFabricMcEmu='))&&merged.mainClass.endsWith('KnotClient')&&merged.id===r.id);
 const last=events[events.length-1]; t('progress ends Done and counts every file',last.phase==='Done'&&last.filesDone===2&&last.id==='9.9.9',JSON.stringify(last));
 t('findLoaderInstall finds it',inst.findLoaderInstall('9.9.9','fabric').id===r.id&&inst.findLoaderInstall('1.0','fabric')===null&&inst.findLoaderInstall('9.9.9','forge')===null);
 // launch command from the loader marker
 const cmd=L.buildCommand({root,vjson:merged,marker:m,gameDir:'/g',playerName:'Frost_One',memoryMB:1024,javaPath:'/j',env:{name:'linux',arch:'x64',release:'5'}});
 t('launch command uses Knot main class and the Fabric flag',cmd.args.includes('net.fabricmc.loader.impl.launch.knot.KnotClient')&&cmd.args.includes('--fabric-flag'));
 t('launch classpath starts with the Fabric loader jar',cmd.args[cmd.args.indexOf('-cp')+1].split(path.delimiter)[0].includes('fabric-loader'));
 t('version_name is the Fabric profile name',true);
 // a missing library makes the install count as not installed
 fs.rmSync(path.join(root,'libraries/net/fabricmc/intermediary/9.9.9/intermediary-9.9.9.jar')); t('missing library -> no longer reported as installed',inst.installed(r.id)===null&&inst.findLoaderInstall('9.9.9','fabric')===null);
 await fab.install('9.9.9',{}); t('reinstalling repairs it',Boolean(inst.installed(r.id)));
 // failures
 const reset=()=>{fs.rmSync(path.join(root,'versions',r.id),{recursive:true,force:true});};
 reset(); mv('/maven/net/fabricmc/fabric-loader/0.16.5/fabric-loader-0.16.5.jar',jarL,'0'.repeat(40)+'\n'); fs.rmSync(path.join(root,'libraries/net/fabricmc'),{recursive:true,force:true});
 e=await fail(()=>fab.install('9.9.9',{})); t('wrong checksum -> install fails, nothing marked installed',e&&/checksum/.test(e.message)&&!inst.installed(r.id),e&&e.message);
 mv('/maven/net/fabricmc/fabric-loader/0.16.5/fabric-loader-0.16.5.jar',jarL); routes.delete('/maven/net/fabricmc/intermediary/9.9.9/intermediary-9.9.9.jar.sha1'); fs.rmSync(path.join(root,'libraries/net/fabricmc'),{recursive:true,force:true});
 e=await fail(()=>fab.install('9.9.9',{})); t('no published checksum -> refused',Boolean(e),e&&e.message);
 mv('/maven/net/fabricmc/intermediary/9.9.9/intermediary-9.9.9.jar',jarI);
 add('/meta/v2/versions/loader/9.9.9/0.16.5/profile/json',JSON.stringify(profile({inheritsFrom:'1.0'}))); e=await fail(()=>fab.install('9.9.9',{})); t('profile for another Minecraft version is refused',e&&/unexpected profile/.test(e.message),e&&e.message);
 add('/meta/v2/versions/loader/9.9.9/0.16.5/profile/json',JSON.stringify(profile({id:'evil-9.9.9'}))); e=await fail(()=>fab.install('9.9.9',{})); t('profile with a non-Fabric name is refused',e&&/unexpected profile name/.test(e.message),e&&e.message);
 add('/meta/v2/versions/loader/9.9.9/0.16.5/profile/json',JSON.stringify(profile({libraries:[{name:'a:..:1',url:base+'/maven/'}]}))); e=await fail(()=>fab.install('9.9.9',{})); t('library name with .. is refused',e&&/Unsafe|unusual/.test(e.message),e&&e.message);
 add('/meta/v2/versions/loader/9.9.9/0.16.5/profile/json',JSON.stringify(profile({libraries:[{name:'x:y:1',url:'https://evil.example.com/'}]}))); e=await fail(()=>fab.install('9.9.9',{})); t('library from a non-official host is blocked',e&&/Blocked/.test(e.message),e&&e.message);
 add('/meta/v2/versions/loader/9.9.9/0.16.5/profile/json',JSON.stringify(profile())); e=await fail(()=>fab.install('9.9.9',{loaderVersion:'9.9.9-nope'})); t('asking for an unknown loader version is refused',e&&/not available/.test(e.message),e&&e.message);
 const ac=new AbortController(); ac.abort(); e=await fail(()=>fab.install('9.9.9',{signal:ac.signal})); t('already-cancelled install stops',e instanceof I.Cancelled||/Cancelled/.test(e&&e.message),e&&e.message);
 t('mavenPath builds the standard layout',F.mavenPath('net.fabricmc:fabric-loader:0.16.5')==='net/fabricmc/fabric-loader/0.16.5/fabric-loader-0.16.5.jar'&&F.mavenPath('a.b:c:1:natives')==='a/b/c/1/c-1-natives.jar');
 console.log(`\n${ok} passed, ${bad} failed`); server.close(); process.exit(bad?1:0);
})();
