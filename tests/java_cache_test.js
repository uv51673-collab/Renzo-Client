require(__dirname+'/mocks/use-mock.js');
const fs=require('fs'),path=require('path'),electron=require('electron');
const dir=electron.app.getPath();
for(const f of ['java-cache.json']) try{fs.rmSync(path.join(dir,f))}catch{}
const mk=(name,body)=>{const d=path.join(dir,'java',name,'bin');fs.mkdirSync(d,{recursive:true});const f=path.join(d,'java');fs.writeFileSync(f,body,{mode:0o755});return f;};
fs.mkdirSync(dir,{recursive:true}); const counter=path.join(dir,'probe-count.txt'); fs.writeFileSync(counter,'');
const a=mk('cache17',`#!/bin/sh\necho x >> "${counter}"\necho 'openjdk version "17.0.9" 2023-10-17' 1>&2\necho "64-Bit Server VM" 1>&2\n`);
const java=require(__dirname+'/../java.js');
let ok=0,bad=0; const t=(n,c,x='')=>{c?ok++:bad++;console.log(c?'PASS':'FAIL',n,c?'':x)};
const probes=()=>fs.readFileSync(counter,'utf8').split('\n').filter(Boolean).length;
(async()=>{
 let r=await java.detect(true);
 t('first scan finds the Java',r.some(x=>x.path.includes('cache17')&&x.major===17));
 const n1=probes(); t('first scan really started Java',n1>=1,n1);
 const cacheFile=path.join(dir,'java-cache.json');
 t('cache file written',fs.existsSync(cacheFile));
 const c=JSON.parse(fs.readFileSync(cacheFile,'utf8')); const key=Object.keys(c).find(k=>k.includes('cache17'));
 t('cache keeps major/version/is64 and a stamp',key&&c[key].info.major===17&&c[key].info.is64===true&&typeof c[key].stamp==='string');
 // a normal (non-forced) scan after a restart must not start Java again
 delete require.cache[require.resolve(__dirname+'/../java.js')];
 const java2=require(__dirname+'/../java.js');
 r=await java2.detect(false);
 t('second scan still finds it',r.some(x=>x.path.includes('cache17')&&x.major===17));
 t('second scan did NOT start Java again',probes()===n1,probes());
 // forced rescan always asks the real file
 await java2.detect(true);
 t('Rescan (force) starts Java again',probes()>n1);
 // a changed file is probed again even without force
 const n2=probes();
 fs.writeFileSync(a,`#!/bin/sh\necho x >> "${counter}"\necho 'openjdk version "21.0.1" 2023-10-17' 1>&2\necho "64-Bit Server VM" 1>&2\n# changed\n`,{mode:0o755});
 delete require.cache[require.resolve(__dirname+'/../java.js')];
 const java3=require(__dirname+'/../java.js');
 r=await java3.detect(false);
 t('changed file is probed again and the new version is seen',probes()>n2&&r.some(x=>x.path.includes('cache17')&&x.major===21),JSON.stringify(r.map(x=>x.major)));
 // damaged cache file is ignored
 fs.writeFileSync(cacheFile,'{not json');
 delete require.cache[require.resolve(__dirname+'/../java.js')];
 const java4=require(__dirname+'/../java.js');
 r=await java4.detect(false);
 t('damaged cache file is ignored, scan still works',r.some(x=>x.path.includes('cache17')));
 // two scans at the same time share one run
 delete require.cache[require.resolve(__dirname+'/../java.js')];
 fs.writeFileSync(cacheFile,'{}'); const n3=probes();
 const java5=require(__dirname+'/../java.js');
 const [p1,p2]=await Promise.all([java5.detect(false),java5.detect(false)]);
 t('concurrent scans share one run',p1===p2&&probes()-n3<=1,probes()-n3);
 console.log(`${ok} passed, ${bad} failed`); process.exit(bad?1:0);
})();
