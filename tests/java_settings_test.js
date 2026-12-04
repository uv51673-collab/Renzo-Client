require(__dirname+'/mocks/use-mock.js');
const fs=require('fs'),path=require('path'),electron=require('electron');
const dir=electron.app.getPath(); const jdir=path.join(dir,'java','fake17','bin'); fs.mkdirSync(jdir,{recursive:true});
fs.writeFileSync(path.join(jdir,'java'),'#!/bin/sh\necho \'openjdk version "17.0.9" 2023-10-17\' 1>&2\necho "OpenJDK 64-Bit Server VM (build 17.0.9+9)" 1>&2\n',{mode:0o755});
const j8=path.join(dir,'java','fake8','bin'); fs.mkdirSync(j8,{recursive:true});
fs.writeFileSync(path.join(j8,'java'),'#!/bin/sh\necho \'java version "1.8.0_392"\' 1>&2\necho "Java HotSpot(TM) 32-Bit Client VM" 1>&2\n',{mode:0o755});
const broken=path.join(dir,'java','broken','bin'); fs.mkdirSync(broken,{recursive:true}); fs.writeFileSync(path.join(broken,'java'),'#!/bin/sh\nexit 3\n',{mode:0o755});
const notexec=path.join(dir,'java','noexec','bin'); fs.mkdirSync(notexec,{recursive:true}); fs.writeFileSync(path.join(notexec,'java'),'x',{mode:0o644});
const java=require((__dirname+'/../java.js')); const settings=require((__dirname+'/../settings.js'));
let ok=0,bad=0; const t=(n,c,x='')=>{c?ok++:bad++;console.log(c?'PASS':'FAIL',n,c?'':x)};
(async()=>{
 const P=java.parseJavaVersion;
 t('parse 1.8.0_392 -> 8',P('java version "1.8.0_392"').major===8);
 t('parse 17.0.9 -> 17',P('openjdk version "17.0.9" 2023-10-17').major===17);
 t('parse 21 -> 21',P('openjdk version "21" 2023-09-19').major===21);
 t('parse 25-ea -> 25',P('openjdk version "25-ea" 2025-09-16').major===25);
 t('parse 64-bit flag',P('openjdk version "17.0.1"\nOpenJDK 64-Bit Server VM').is64===true);
 t('garbage -> null',P('hello world')===null&&P('')===null);
 t('absurd major rejected',P('java version "999.0.0"')===null);
 const r=await java.detect(true);
 console.log(' detected:',r.map(x=>`${x.major} ${x.version} 64bit=${x.is64} ${x.path.replace(dir,'<data>')}`));
 t('finds fake Java 17 in Frost java folder',r.some(x=>x.major===17&&x.path.includes('fake17')));
 t('finds fake Java 8 and flags it 32-bit',r.some(x=>x.major===8&&x.is64===false));
 t('skips broken runtime',!r.some(x=>x.path.includes('broken')));
 t('skips non-executable file',!r.some(x=>x.path.includes('noexec')));
 t('sorted newest first',r.every((x,i)=>i===0||r[i-1].major>=x.major));
 t('no duplicate paths',new Set(r.map(x=>x.path)).size===r.length);
 // ---- slow Java must not poison the cache, and the reason must be reported
 const slowDir=path.join(dir,'java','slow21','bin'); fs.mkdirSync(slowDir,{recursive:true});
 const slowFile=path.join(slowDir,'java'); fs.writeFileSync(slowFile,'#!/bin/sh\nsleep 3\necho \'openjdk version "21.0.7"\' 1>&2\necho "64-Bit Server VM" 1>&2\n',{mode:0o755});
 java._setProbeTimeout(500);
 let r2=await java.detect(true); const rep=java.scanReport();
 t('slow Java is skipped when it does not answer in time',!r2.some(x=>x.path.includes('slow21')));
 t('the reason is reported (no answer in time)',rep.errors.some(e=>e.path.includes('slow21')&&/no answer within/.test(e.error)),JSON.stringify(rep.errors));
 fs.writeFileSync(slowFile,'#!/bin/sh\necho \'openjdk version "21.0.7"\' 1>&2\necho "64-Bit Server VM" 1>&2\n',{mode:0o755});
 let r3=await java.detect(false);
 t('an incomplete scan is not cached: the next call finds the Java',r3.some(x=>x.path.includes('slow21')&&x.major===21));
 java._setProbeTimeout(20000);

 // required java
 t('required: mojang field',JSON.stringify(java.parseRequired({javaVersion:{majorVersion:21}}))==='{"major":21,"source":"mojang"}');
 t('required: old version defaults to 8',JSON.stringify(java.parseRequired({}))==='{"major":8,"source":"default"}');
 t('required: junk field ignored',java.parseRequired({javaVersion:{majorVersion:'x'}}).major===8);
 t('url allowlist accepts piston-meta https',java.isAllowedMojangUrl('https://piston-meta.mojang.com/v1/packages/abc/1.21.json'));
 t('url allowlist rejects http',!java.isAllowedMojangUrl('http://piston-meta.mojang.com/x.json'));
 t('url allowlist rejects other host',!java.isAllowedMojangUrl('https://evil.example.com/x.json'));
 t('url allowlist rejects lookalike',!java.isAllowedMojangUrl('https://piston-meta.mojang.com.evil.com/x.json'));
 let blocked=false; try{ await java.fetchRequired('x','https://evil.example.com/a.json','t'); }catch(e){ blocked=/Blocked/.test(e.message); } t('fetchRequired refuses non-Mojang url',blocked);
 // limits for a 4 GB PC
 const L=settings.limits(3838); t('limits for 3838 MB: default 1536, max 2816, min 512',L.defaultMB===1536&&L.maxMB===2816&&L.minMB===512,JSON.stringify(L));
 const L8=settings.limits(16384); t('limits for 16 GB: default 2048',L8.defaultMB===2048&&L8.maxMB===12288,JSON.stringify(L8));
 const L2=settings.limits(1500); t('tiny PC still has sane bounds',L2.maxMB>=512&&L2.defaultMB<=L2.maxMB,JSON.stringify(L2));
 // settings set/get
 const lim=settings.read().limits;
 let s=await settings.set({memoryMB:100}); t('rejects memory below min',!s.ok);
 s=await settings.set({memoryMB:lim.maxMB+256}); t('rejects memory above max',!s.ok);
 s=await settings.set({memoryMB:1.5}); t('rejects non-integer',!s.ok);
 s=await settings.set({memoryMB:'2048'}); t('rejects string number',!s.ok);
 s=await settings.set({memoryMB:1024}); t('saves valid memory',s.ok&&settings.read().memoryMB===1024);
 const f17=r.find(x=>x.major===17).path;
 s=await settings.set({javaPath:f17}); t('saves a detected Java path',s.ok&&settings.read().javaPath===f17);
 s=await settings.set({javaPath:'/bin/sh'}); t('rejects a path that is not a detected Java',!s.ok);
 s=await settings.set({javaPath:null}); t('null resets to automatic',s.ok&&settings.read().javaPath===null);
 fs.writeFileSync(path.join(dir,'settings.json'),JSON.stringify({memoryMB:999999,javaPath:'relative/java'}));
 const rd=settings.read(); t('tampered settings fall back to safe values',rd.memoryMB===rd.limits.defaultMB&&rd.javaPath===null);
 console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad?1:0);
})();
