const fs=require('fs'),path=require('path');
const L=require((__dirname+'/../launch.js'));
let ok=0,bad=0; const t=(n,c,x='')=>{c?ok++:bad++;console.log(c?'PASS':'FAIL',n,c?'':x)};
const root='/tmp/ltest/mc'; const env={name:'linux',arch:'x64',release:'5.4'};
const marker={id:'1.20.1',mainClass:'net.minecraft.client.main.Main',assetIndexId:'5',javaMajor:17,classpath:['libraries/a/a.jar','versions/1.20.1/1.20.1.jar']};
// modern-style version file (shape follows Mojang's: arguments with rules and placeholders)
const modern={id:'1.20.1',type:'release',mainClass:marker.mainClass,
 arguments:{game:['--username','${auth_player_name}','--version','${version_name}','--gameDir','${game_directory}','--assetsDir','${assets_root}','--assetIndex','${assets_index_name}','--uuid','${auth_uuid}','--accessToken','${auth_access_token}','--userType','${user_type}','--versionType','${version_type}',
   {rules:[{action:'allow',features:{is_demo_user:true}}],value:'--demo'},
   {rules:[{action:'allow',features:{has_custom_resolution:true}}],value:['--width','${resolution_width}','--height','${resolution_height}']}],
  jvm:[{rules:[{action:'allow',os:{name:'osx'}}],value:['-XstartOnFirstThread']},
       {rules:[{action:'allow',os:{name:'windows'}}],value:'-XX:HeapDumpPath=MojangTricksIntelDriversForPerformance_javaw.exe_minecraft.exe.heapdump'},
       {rules:[{action:'allow',os:{name:'linux'}}],value:'-Dlinux.only=yes'},
       '-Djava.library.path=${natives_directory}','-Dminecraft.launcher.brand=${launcher_name}','-Dminecraft.launcher.version=${launcher_version}','-cp','${classpath}']},
 logging:{client:{argument:'-Dlog4j.configurationFile=${path}',file:{id:'client-1.12.xml'},type:'log4j2-xml'}}};
const b=L.buildCommand({root,vjson:modern,marker,gameDir:'/g/dir',playerName:'Frost_One',memoryMB:1536,javaPath:'/usr/bin/java',launcherVersion:'0.1.0',env});
const a=b.args;
t('command is the Java path only (no shell string)',b.command==='/usr/bin/java'&&Array.isArray(a));
t('memory flag first',a[0]==='-Xmx1536M');
t('main class sits between JVM and game args',a.indexOf(marker.mainClass)>a.indexOf('-cp')&&a.indexOf(marker.mainClass)<a.indexOf('--username'));
t('player name and offline uuid substituted',a[a.indexOf('--username')+1]==='Frost_One'&&/^[0-9a-f]{32}$/.test(a[a.indexOf('--uuid')+1]));
t('no real access token is used',a[a.indexOf('--accessToken')+1]==='0');
t('game dir / assets / index substituted',a[a.indexOf('--gameDir')+1]==='/g/dir'&&a[a.indexOf('--assetsDir')+1]===path.join(root,'assets')&&a[a.indexOf('--assetIndex')+1]==='5');
t('demo and custom-resolution args are NOT added',!a.includes('--demo')&&!a.includes('--width'));
t('linux-only JVM arg kept, macOS/Windows ones dropped',a.includes('-Dlinux.only=yes')&&!a.includes('-XstartOnFirstThread')&&!a.some(x=>x.includes('MojangTricks')));
t('classpath joined with the OS separator',a[a.indexOf('-cp')+1]===[path.join(root,'libraries/a/a.jar'),path.join(root,'versions/1.20.1/1.20.1.jar')].join(path.delimiter));
t('natives directory passed',a.includes('-Djava.library.path='+path.join(root,'versions/1.20.1/natives')));
t('launcher brand/version passed',a.includes('-Dminecraft.launcher.brand=FrostClient')&&a.includes('-Dminecraft.launcher.version=0.1.0'));
t('log4j safety config passed',a.includes('-Dlog4j.configurationFile='+path.join(root,'assets/log_configs/client-1.12.xml')));
t('no unreplaced ${...} left',!a.some(x=>/\$\{/.test(x)));
// player names with odd characters stay a single argument (no shell, no splitting)
const odd=L.buildCommand({root,vjson:modern,marker,gameDir:'/g d/with space',playerName:'A_b_3',memoryMB:1024,javaPath:'/j',env});
t('paths with spaces stay one argument',odd.args[odd.args.indexOf('--gameDir')+1]==='/g d/with space');
// tuned JVM flags (opt-in)
const tuned=L.buildCommand({root,vjson:modern,marker,gameDir:'/g/dir',playerName:'Frost_One',memoryMB:2048,javaPath:'/j21',javaMajor:21,tune:true,launcherVersion:'0.1.0',env});
t('tune: -Xmx still first',tuned.args[0]==='-Xmx2048M');
t('tune: G1 flags added for Java 21',tuned.args.includes('-XX:+UseG1GC')&&tuned.args.includes('-XX:MaxGCPauseMillis=37')&&tuned.args.includes('-XX:G1HeapRegionSize=8M'));
t('tune: unlock comes before experimental G1 options',tuned.args.indexOf('-XX:+UnlockExperimentalVMOptions')<tuned.args.indexOf('-XX:G1NewSizePercent=30'));
t('tune: start heap never above max heap',tuned.args.includes('-Xms1024M')&&L.tuneFlags(17,512).includes('-Xms512M'));
t('tune: normal game arguments are untouched',tuned.args.includes('--username')&&tuned.args.indexOf(marker.mainClass)>tuned.args.indexOf('-cp'));
t('tune: off by default (no flags added)',!a.includes('-XX:+UseG1GC')&&!a.some(x=>x.startsWith('-Xms')));
t('tune: Java 8 gets only the light set',L.tuneFlags(8,2048).includes('-XX:+UseG1GC')&&!L.tuneFlags(8,2048).includes('-XX:+UnlockExperimentalVMOptions')&&!L.tuneFlags(8,2048).some(x=>x.startsWith('-XX:G1NewSize')));
t('tune: Java 25 adds compact object headers, 21 does not',L.tuneFlags(25,4096).includes('-XX:+UseCompactObjectHeaders')&&!L.tuneFlags(21,4096).includes('-XX:+UseCompactObjectHeaders')&&!L.tuneFlags(17,4096).includes('-XX:+UseCompactObjectHeaders'));
t('env: Mesa threaded GL on Linux only',L.gameEnv('linux').mesa_glthread==='true'&&Object.keys(L.gameEnv('win32')).length===0);
t('priority: raised when allowed, quietly false when refused',L.raisePriority(1,{setPriority(){},constants:{priority:{PRIORITY_ABOVE_NORMAL:-7}}})===true&&L.raisePriority(1,{setPriority(){throw new Error('EACCES')},constants:{priority:{PRIORITY_ABOVE_NORMAL:-7}}})===false);
t('tune: unknown Java gets nothing',L.tuneFlags(undefined,2048).length===0&&L.tuneFlags(7,2048).length===0);
t('tune: small heap skips the 8M region size',!L.tuneFlags(21,512).includes('-XX:G1HeapRegionSize=8M'));
t('tune: no unreplaced ${...} and no empty flag',!tuned.args.some(x=>/\$\{/.test(x)||x===''));
// legacy-style
const legacy={id:'1.8.9',type:'release',mainClass:'net.minecraft.client.main.Main',minecraftArguments:'--username ${auth_player_name} --version ${version_name} --gameDir ${game_directory} --assetsDir ${assets_root} --assetIndex ${assets_index_name} --uuid ${auth_uuid} --accessToken ${auth_access_token} --userProperties ${user_properties} --userType ${user_type}'};
const lm={...marker,id:'1.8.9',assetIndexId:'1.8',javaMajor:8,classpath:['libraries/x.jar','versions/1.8.9/1.8.9.jar']};
const lb=L.buildCommand({root,vjson:legacy,marker:lm,gameDir:'/g',playerName:'Old_One',memoryMB:1024,javaPath:'/j8',env});
t('legacy: builds -cp and library path itself',lb.args.includes('-cp')&&lb.args.some(x=>x.startsWith('-Djava.library.path=')));
t('legacy: arguments come from the single string',lb.args[lb.args.indexOf('--username')+1]==='Old_One'&&lb.args[lb.args.indexOf('--userProperties')+1]==='{}');
// safety
let thrown=false; try{L.buildCommand({root,vjson:modern,marker:{...marker,classpath:['../../etc/passwd']},gameDir:'/g',playerName:'x_y_z',memoryMB:1024,javaPath:'/j',env})}catch{thrown=true} t('classpath entry escaping the install folder is refused',thrown);
thrown=false; try{L.buildCommand({root,vjson:modern,marker:{...marker,id:'../x'},gameDir:'/g',playerName:'x_y_z',memoryMB:1024,javaPath:'/j',env})}catch{thrown=true} t('bad version id is refused',thrown);
// offline uuid
t('offline uuid is stable and name-specific',L.offlineUuid('Frost_One')===L.offlineUuid('Frost_One')&&L.offlineUuid('Frost_One')!==L.offlineUuid('Other_One'));
t('offline uuid has v3 bits (matches vanilla offline ids)',L.offlineUuid('Frost_One')[12]==='3'&&'89ab'.includes(L.offlineUuid('Frost_One')[16]));
t('known vanilla offline id for "Notch" is correct',L.offlineUuid('Notch')==='b50ad385829d3141a2167e7d7539ba7f',L.offlineUuid('Notch'));
// Java choice
const R=[{path:'/j21',major:21,is64:true},{path:'/j17',major:17,is64:true},{path:'/j8',major:8,is64:false}];
t('picks the closest new-enough Java',L.chooseJava(R,null,17).runtime.path==='/j17'&&L.chooseJava(R,null,21).runtime.path==='/j21'&&L.chooseJava(R,null,8).runtime.path==='/j17');
{ const R2=[{path:'/j17',major:17,is64:true},{path:'/j21',major:21,is64:true},{path:'/j25',major:25,is64:true}];
t('wanted Java is used when present (21 needs -> 25)',L.chooseJava(R2,null,21,25).runtime.path==='/j25');
t('wanted Java 21 for a 17 game',L.chooseJava(R2,null,17,21).runtime.path==='/j21');
t('wanted Java missing -> falls back to the closest that fits',L.chooseJava(R,null,21,25).runtime.path==='/j21');
t('a Java picked by hand still wins over the wanted one',L.chooseJava(R2,'/j17',17,21).runtime.path==='/j17'); }
t('no Java new enough -> clear error',!L.chooseJava(R,null,25).ok&&/Java 25/.test(L.chooseJava(R,null,25).error));
t('chosen Java that is too old -> error, not a silent switch',!L.chooseJava(R,'/j8',17).ok);
t('prefers 64-bit over 32-bit',L.chooseJava([{path:'/a32',major:17,is64:false},{path:'/a64',major:17,is64:true}],null,17).runtime.path==='/a64');

// ---- process runner with fake "java" scripts
const dir='/tmp/ltest/bin'; fs.mkdirSync(dir,{recursive:true});
const mk=(n,body)=>{const f=path.join(dir,n);fs.writeFileSync(f,'#!/bin/sh\n'+body,{mode:0o755});return f;};
const okJava=mk('ok','echo "hello from game"\nexit 0\n');
const crashJava=mk('crash','echo "line one"\necho "Exception in thread main: boom" 1>&2\nexit 7\n');
const longJava=mk('long','echo started\nsleep 30\n');
const termIgnore=mk('stubborn','trap "" TERM\nwhile true; do sleep 1; done\n');
const run=(java,aliveMs,args=[])=>new Promise(res=>{const r=new L.GameRunner({aliveMs});const ev=[];const s=r.start({command:java,args,cwd:'/tmp/ltest/game',logFile:'/tmp/ltest/logs/g.log',id:'1.20.1',onStatus:e=>{ev.push(e);if(['exited','crashed','failed'].includes(e.state))res({r,ev});}});if(!s.ok)res({r,ev,err:s.error});});
(async()=>{
 let x=await run(okJava,800); t('normal exit: starting -> exited(0)',x.ev[0].state==='starting'&&x.ev[x.ev.length-1].state==='exited'&&x.ev[x.ev.length-1].code===0);
 t('log file captured game output',fs.readFileSync('/tmp/ltest/logs/g.log','utf8').includes('hello from game'));
 x=await run(crashJava,800); const last=x.ev[x.ev.length-1]; t('crash: state crashed with exit code 7 and message',last.state==='crashed'&&last.code===7&&/exit code 7/.test(last.message));
 t('crash: last log lines include the error',last.tail.some(l=>/boom/.test(l)));
 t('quick crash never claims "running"',!x.ev.some(e=>e.state==='running'));
 x=await run('/nonexistent/java',800); t('missing Java -> failed, not a crash claim',x.ev[x.ev.length-1].state==='failed',JSON.stringify(x.ev[x.ev.length-1]));
 // long-running: becomes "running" only after staying alive, then stop works
 const r=new L.GameRunner({aliveMs:600}); const ev=[]; const fin=new Promise(res=>{r.start({command:longJava,args:[],cwd:'/tmp/ltest/game',logFile:'/tmp/ltest/logs/g2.log',id:'1.20.1',onStatus:e=>{ev.push(e);if(e.state==='exited'||e.state==='crashed')res();}});});
 await new Promise(rs=>setTimeout(rs,200)); t('right after start: only "starting", not yet "running"',ev.length===1&&ev[0].state==='starting');
 const dup=r.start({command:longJava,args:[],cwd:'/tmp/ltest/game',logFile:'/tmp/ltest/logs/g3.log',id:'1.20.1',onStatus(){}}); t('second launch while running is refused',!dup.ok&&/already running/.test(dup.error));
 await new Promise(rs=>setTimeout(rs,700)); t('after staying alive: "running" is reported',ev.some(e=>e.state==='running'));
 t('stop() returns true and ends the process as "exited" (not a crash)',r.stop()===true); await fin; const lastE=ev[ev.length-1]; t('stopped by user -> exited with "was stopped"',lastE.state==='exited'&&/stopped/.test(lastE.message),JSON.stringify(lastE));
 t('runner is free again after exit',r.running===false&&r.stop()===false);
 // arguments are passed as a list: shell characters stay harmless text
 const echo=mk('echoargs','for a in "$@"; do echo "ARG[$a]"; done\n'); x=await run(echo,800,['a b','$(touch /tmp/ltest/PWNED)',';rm -rf /','`id`']);
 const lg=fs.readFileSync('/tmp/ltest/logs/g.log','utf8'); t('shell characters in arguments are not executed',lg.includes('ARG[$(touch /tmp/ltest/PWNED)]')&&lg.includes('ARG[;rm -rf /]')&&!fs.existsSync('/tmp/ltest/PWNED'));
 console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad?1:0);
})();
