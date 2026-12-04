const fs=require('fs'),path=require('path'),os=require('os');
const C=require(__dirname+'/../crash.js');
let ok=0,bad=0; const t=(n,c,x='')=>{c?ok++:bad++;console.log(c?'PASS':'FAIL',n,c?'':x)};
const has=(f,re)=>f.some(x=>re.test(x.problem));
const A=(s)=>C.analyze(s);
(async()=>{
 t('class file version maps to Java (65 -> 21, 61 -> 17, 52 -> 8)',C.javaFor('65.0')===21&&C.javaFor('61.0')===17&&C.javaFor('52')===8);
 let f=A('Exception in thread "main" java.lang.UnsupportedClassVersionError: net/minecraft/client/main/Main has been compiled by a more recent version of the Java Runtime (class file version 65.0), this version of the Java Runtime only recognizes class file versions up to 61.0');
 t('Java too old: names the Java to install, confirmed, high confidence, with evidence',f[0].problem.includes('Java 21')&&f[0].status==='confirmed'&&f[0].confidence==='high'&&/UnsupportedClassVersionError/.test(f[0].evidence)&&/Settings/.test(f[0].next),JSON.stringify(f));
 f=A('[12:00:00] [Render thread/ERROR]: Unhandled exception\njava.lang.OutOfMemoryError: Java heap space'); t('out of memory is recognised',has(f,/ran out of memory/)&&f[0].status==='confirmed');
 f=A('Error occurred during initialization of VM\nCould not reserve enough space for 3145728KB object heap'); t('heap too big for the PC is recognised',has(f,/memory setting is too big/));
 f=A('Error: Could not find or load main class net.fabricmc.loader.impl.launch.knot.KnotClient'); t('missing main class -> reinstall the version',has(f,/missing or damaged/)&&/Install this version again/.test(f[0].next));
 const fabric=`net.fabricmc.loader.impl.FormattedException: Some of your mods are incompatible with the game or each other!
A potential solution has been determined, this may resolve your problem:
\t - Install fabric-api, any version.
Unmet dependency listing:
\t - Mod 'Sodium' (sodium) 0.5.8 requires version 0.90.0 or later of fabric-api, which is missing!`;
 f=A(fabric); t('Fabric missing dependency: says which mod is missing, with the exact line as evidence',has(f,/needs another mod/)&&f.find(x=>/needs another mod/.test(x.problem)).evidence.includes("Mod 'Sodium'")&&has(f,/do not fit together/),JSON.stringify(f.map(x=>x.problem)));
 f=A("\t - Mod 'Lithium' (lithium) 0.12 requires version 1.20.2 of minecraft, which is missing!"); t('mod for another Minecraft version is recognised (not just "missing mod")',has(f,/different Minecraft version/)&&!has(f,/needs another mod/),JSON.stringify(f.map(x=>x.problem)));
 f=A("\t - Mod 'Iris' (iris) 1.7 requires version 21 or later of java, which is missing!"); t('a mod that needs a newer Java says which Java (and is not mistaken for a missing mod)',has(f,/needs Java 21/)&&!has(f,/needs another mod/)&&/Java 21/.test(f[0].next),JSON.stringify(f.map(x=>x.problem)));
 f=A('org.spongepowered.asm.mixin.transformer.throwables.MixinTransformerError: An unexpected critical error was encountered'); t('Mixin error is only a "possible" cause, medium confidence',f[0].status==='possible'&&f[0].confidence==='medium'&&/Mixin/.test(f[0].problem));
 f=A('Caused by: java.lang.NoClassDefFoundError: com/example/Lib'); t('NoClassDefFoundError -> possible, medium',f[0].status==='possible'&&has(f,/missing a library/));
 f=A('GLFW error 65543: GLX: Failed to create context: GLXBadFBConfig'); t('graphics start failure is recognised and suggests an older version',has(f,/graphics system could not start/)&&/older Minecraft version/.test(f[0].next));
 f=A('[main/INFO]: Everything is fine\n[main/INFO]: Stopping!'); t('nothing recognised -> says so honestly (low confidence, unknown), no invented diagnosis',f.length===1&&f[0].status==='unknown'&&f[0].confidence==='low'&&f[0].evidence===null);
 f=A('java.lang.IllegalArgumentException: weird new problem'); t('unknown error: shows the error line as evidence, still no invented cause',f[0].status==='unknown'&&/IllegalArgumentException/.test(f[0].evidence));
 f=A(fabric+'\njava.lang.OutOfMemoryError: Java heap space'); t('several problems can be reported together',f.length>=3);
 // redaction
 const secret='--username Frost_One --accessToken eyJhbGciOi1234567890abcdef --uuid abc\n(Session ID is token:ABCDEF1234567890XYZ)\nuser mail test.person@example.com\nHome '+os.homedir()+'/x';
 const r=C.redact(secret);
 t('access tokens are hidden',!r.includes('eyJhbGciOi1234567890abcdef')&&!r.includes('ABCDEF1234567890XYZ')&&r.includes('<hidden>'));
 t('email addresses and the home folder are hidden',!r.includes('test.person@example.com')&&!r.includes(os.homedir())&&r.includes('~/x'));
 t('the player name is kept (useful for support, not a secret)',r.includes('Frost_One'));
 t('extra secrets can be hidden too',C.redact('hello MySecretValue',['MySecretValue']).includes('<hidden>'));
 // file reading + ids
 const base=path.join(os.tmpdir(),'frost-crash-test'); fs.rmSync(base,{recursive:true,force:true});
 const inst=path.join(base,'instances'), logs=path.join(base,'logs'); fs.mkdirSync(path.join(inst,'fabric-9.9.9/crash-reports'),{recursive:true}); fs.mkdirSync(path.join(inst,'fabric-9.9.9/logs'),{recursive:true}); fs.mkdirSync(logs,{recursive:true});
 fs.writeFileSync(path.join(inst,'fabric-9.9.9/crash-reports/crash-2026-01-01.txt'),'---- Minecraft Crash Report ----\njava.lang.OutOfMemoryError: Java heap space\n');
 fs.writeFileSync(path.join(inst,'fabric-9.9.9/logs/latest.log'),'[main/INFO]: hi\n');
 fs.writeFileSync(path.join(logs,'game-fabric-9.9.9.log'),'x\n'); fs.writeFileSync(path.join(logs,'frost.log'),'internal\n'); fs.writeFileSync(path.join(inst,'fabric-9.9.9/crash-reports/notes.exe'),'x');
 const dirs={instancesRoot:inst,logsRoot:logs};
 const items=await C.list(dirs); t('list finds crash report, game log and Frost run log; skips other files',items.length===3&&items.some(i=>i.kind==='report')&&items.some(i=>i.kind==='latest')&&items.some(i=>i.kind==='frost')&&!items.some(i=>/exe|frost\.log$/.test(i.name)),JSON.stringify(items.map(i=>i.id)));
 const rep=await C.analyzeFile(items.find(i=>i.kind==='report').id,dirs); t('analyzeFile returns findings and the (cleaned) text',rep.findings[0].problem.includes('out of memory')&&rep.text.includes('Crash Report'));
 for(const bad of ['report|../x|a.txt','report|fabric-9.9.9|../../etc/passwd','report|fabric-9.9.9|a.exe','latest|fabric-9.9.9|other.log','frost|-|frost.log','frost|-|../game-x.log','weird|fabric-9.9.9|a.txt','report|forge-1|a.txt']) t('bad log id refused: '+bad,await C.analyzeFile(bad,dirs).then(()=>false,()=>true));
 fs.writeFileSync(path.join(logs,'game-big.log'),('line of log text\n').repeat(200000)+'java.lang.OutOfMemoryError: Java heap space\n');
 const big=await C.analyzeFile('frost|-|game-big.log',dirs); t('huge log: only the end is read, and the error at the end is still found',big.truncated===true&&big.findings[0].problem.includes('out of memory')&&big.text.split('\n').length<=401);
 const s=C.summary({report:rep,app:{version:'0.1.0'},system:'linux x64'}); t('summary has problems, evidence, next steps and log lines',/Renzo Client diagnostic summary/.test(s)&&/Next:/.test(s)&&/last log lines/.test(s)&&/confirmed, high/.test(s));
 console.log(`\n${ok} passed, ${bad} failed`); fs.rmSync(base,{recursive:true,force:true}); process.exit(bad?1:0);
})();
