const fs=require('fs'),path=require('path'),os=require('os');
const S=require(__dirname+'/../streams.js');
let ok=0,bad=0; const t=(n,c,x='')=>{c?ok++:bad++;console.log(c?'PASS':'FAIL',n,c?'':x)};
const warnings=[]; process.on('warning',w=>warnings.push(w.name)); const unhandled=[]; process.on('unhandledRejection',e=>unhandled.push(String(e)));
const withTimeout=(p,ms)=>Promise.race([p,new Promise((_,r)=>setTimeout(()=>r(new Error('HUNG')),ms))]);
(async()=>{
 const base=path.join(os.tmpdir(),'frost-streams-test'); fs.rmSync(base,{recursive:true,force:true}); fs.mkdirSync(base,{recursive:true});
 // normal use, many back-pressure waits
 const f=path.join(base,'a.bin'); const out=S.guard(fs.createWriteStream(f,{highWaterMark:1024}));
 const chunk=Buffer.alloc(64*1024,7); for(let i=0;i<200;i++) await withTimeout(S.write(out,chunk),5000); await withTimeout(S.end(out),5000);
 t('200 large writes (many waits for the buffer to drain) complete and the file is complete',fs.statSync(f).size===200*chunk.length);
 t('no "too many listeners" warning and no unhandled rejection from the waiting',!warnings.includes('MaxListenersExceededWarning')&&unhandled.length===0,JSON.stringify([warnings,unhandled]));
 // a path that cannot be written: a folder that does not exist
 const bad1=S.guard(fs.createWriteStream(path.join(base,'missing-folder','x.bin')));
 let e=null; try{ for(let i=0;i<50;i++) await withTimeout(S.write(bad1,chunk),3000); await withTimeout(S.end(bad1),3000);}catch(x){e=x}
 t('writing into a missing folder fails with a clear message instead of crashing or hanging',e&&/Writing to disk failed|permission|disk/i.test(e.message)&&e.message!=='HUNG',e&&e.message);
 // a read-only target
 const ro=path.join(base,'ro'); fs.mkdirSync(ro); fs.chmodSync(ro,0o500);
 if(process.getuid&&process.getuid()!==0){ const bad2=S.guard(fs.createWriteStream(path.join(ro,'x.bin'))); e=null; try{ for(let i=0;i<20;i++) await withTimeout(S.write(bad2,chunk),3000); await withTimeout(S.end(bad2),3000);}catch(x){e=x}
   t('no permission -> "No permission" message, no crash',e&&/permission/i.test(e.message),e&&e.message); }
 fs.chmodSync(ro,0o700);
 // a full disk (Linux has /dev/full, which always answers "no space left")
 if(fs.existsSync('/dev/full')){ const full=S.guard(fs.createWriteStream('/dev/full')); e=null; const t0=Date.now();
   try{ for(let i=0;i<50;i++) await withTimeout(S.write(full,chunk),4000); await withTimeout(S.end(full),4000);}catch(x){e=x}
   t('a FULL disk is reported as "The disk is full." quickly (it used to crash or hang)',e&&/disk is full/i.test(e.message)&&Date.now()-t0<4000,e&&e.message);
   const full2=S.guard(fs.createWriteStream('/dev/full')); e=null; try{ await withTimeout(S.end(full2),3000);}catch(x){e=x}
   t('ending a stream on a full disk also reports instead of hanging',e===null||/disk/i.test(e.message)); }
 await new Promise(r=>setTimeout(r,100));
 t('nothing leaked as an unhandled rejection or crash after all the failures',unhandled.length===0,JSON.stringify(unhandled));
 t('writing after the stream was destroyed throws at once',await (async()=>{ const s=S.guard(fs.createWriteStream(path.join(base,'b.bin'))); s.destroy(); try{ await S.write(s,chunk); return false;}catch{return true;} })());
 console.log(`\n${ok} passed, ${bad} failed`); fs.rmSync(base,{recursive:true,force:true}); process.exit(bad?1:0);
})();
