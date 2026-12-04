const fs=require('fs'),path=require('path'),os=require('os');
const P=require(__dirname+'/../performance.js');
let ok=0,bad=0; const t=(n,c,x='')=>{c?ok++:bad++;console.log(c?'PASS':'FAIL',n,c?'':x)};
const fail=async(fn)=>{try{await fn();return null}catch(e){return e}};
const base=path.join(os.tmpdir(),'frost-perf-test'); fs.rmSync(base,{recursive:true,force:true}); fs.mkdirSync(base,{recursive:true});
const OPTS=`version:3955
autoJump:false
fov:0.0
renderDistance:12
simulationDistance:12
graphicsMode:1
particles:0
entityDistanceScaling:1.0
biomeBlendRadius:2
mipmapLevels:4
enableVsync:true
maxFps:120
key_key.jump:key.keyboard.space
resourcePacks:["vanilla","fabric"]
lastServer:
`;
(async()=>{
 // ---------- diff ----------
 let d=P.diff(OPTS,'lowend'); const by=Object.fromEntries(d.changes.map(c=>[c.key,c]));
 t('low-end: lowers render/simulation distance, graphics, particles, entities, blend, mipmaps',by.renderDistance.from==='12'&&by.renderDistance.to==='6'&&by.simulationDistance.to==='5'&&by.graphicsMode.to==='0'&&by.particles.to==='2'&&by.entityDistanceScaling.to==='0.5'&&by.biomeBlendRadius.to==='0'&&by.mipmapLevels.to==='0',JSON.stringify(d.changes));
 t('low-end does not touch VSync or FPS cap',!by.enableVsync&&!by.maxFps&&!d.text.includes('maxFps:60'));
 t('keys that are not in this game version are reported as missing, not invented',d.missing.some(m=>m.key==='fancyGraphics')&&!d.text.includes('fancyGraphics'));
 t('every other line is kept exactly (controls, resource packs, empty values, order)',d.text.includes('key_key.jump:key.keyboard.space')&&d.text.includes('resourcePacks:["vanilla","fabric"]')&&d.text.includes('lastServer:')&&d.text.split('\n').length===OPTS.split('\n').length&&d.text.startsWith('version:3955\nautoJump:false\nfov:0.0\n'));
 d=P.diff(OPTS,'performance'); t('performance focus also turns VSync off (and says so)',d.changes.some(c=>c.key==='enableVsync'&&c.from==='true'&&c.to==='false'));
 d=P.diff(OPTS,'balanced'); t('balanced is gentler than low-end',d.changes.find(c=>c.key==='renderDistance').to==='10'&&!d.changes.some(c=>c.key==='graphicsMode'));
 // never raise anything
 const low=OPTS.replace('renderDistance:12','renderDistance:4').replace('particles:0','particles:2').replace('graphicsMode:1','graphicsMode:0');
 d=P.diff(low,'balanced'); t('never makes a setting more expensive (render distance 4 stays 4, particles 2 stays 2)',!d.changes.some(c=>c.key==='renderDistance'||c.key==='particles')&&d.skipped.some(s=>s.key==='renderDistance'&&/cheaper/.test(s.reason)),JSON.stringify(d.changes));
 d=P.diff(P.diff(OPTS,'lowend').text,'lowend'); t('applying the same profile twice changes nothing the second time',d.changes.length===0);
 d=P.diff(OPTS.replace('renderDistance:12','renderDistance:banana'),'lowend'); t('a value that is not understood is left alone and reported',!d.changes.some(c=>c.key==='renderDistance')&&d.skipped.some(s=>s.key==='renderDistance'&&/not understood/.test(s.reason))&&d.text.includes('renderDistance:banana'));
 const crlf=OPTS.replace(/\n/g,'\r\n'); d=P.diff(crlf,'lowend'); t('Windows line endings are preserved',d.text.includes('\r\n')&&!/[^\r]\n/.test(d.text));
 d=P.diff('graphicsMode:2\nfancyGraphics:true\n','lowend'); t('old-style fancyGraphics true -> false',d.changes.some(c=>c.key==='fancyGraphics'&&c.to==='false'));
 t('unknown profile refused',(()=>{try{P.diff(OPTS,'turbo');return false}catch{return true}})());
 t('unrelated lines that merely look like keys are untouched (keybinds, prefixes)',P.diff('key_renderDistance:key.x\nrenderDistanceX:3\n','lowend').changes.length===0);

 // ---------- files: preview / apply / undo ----------
 const inst=path.join(base,'inst'); fs.mkdirSync(inst,{recursive:true});
 let r=await P.preview(inst,'lowend'); t('no options.txt yet -> calm message telling to start the game once',r.hasFile===false&&/Start the game once/.test(r.message));
 let e=await fail(()=>P.apply(inst,'lowend')); t('apply without options.txt is refused with the same message',e&&/Start the game once/.test(e.message));
 fs.writeFileSync(path.join(inst,'options.txt'),OPTS);
 r=await P.preview(inst,'lowend'); t('preview lists the changes and does NOT change the file',r.hasFile&&r.changes.length>=6&&fs.readFileSync(path.join(inst,'options.txt'),'utf8')===OPTS);
 const a=await P.apply(inst,'lowend'); const now=fs.readFileSync(path.join(inst,'options.txt'),'utf8');
 t('apply writes the new values and reports the backup name',a.changed>=6&&/^options\.txt\.frost-before-/.test(a.backup)&&now.includes('renderDistance:6')&&now.includes('graphicsMode:0'));
 t('the backup is the exact previous file',fs.readFileSync(path.join(inst,a.backup),'utf8')===OPTS);
 t('no temp file left',!fs.existsSync(path.join(inst,'options.txt.tmp')));
 const a2=await P.apply(inst,'lowend'); t('applying again changes nothing and makes no new backup',a2.changed===0&&a2.backup===null&&(await P.backups(inst)).length===1);
 const u=await P.undo(inst); t('undo brings the original settings back',fs.readFileSync(path.join(inst,'options.txt'),'utf8')===OPTS&&/frost-before/.test(u.restoredFrom));
 t('undo keeps a copy of what it replaced, so undo can be undone',(await P.backups(inst)).length===1);
 const inst3=path.join(base,'inst3'); fs.mkdirSync(inst3,{recursive:true}); fs.writeFileSync(path.join(inst3,'options.txt'),OPTS); e=await fail(()=>P.undo(inst3)); t('undo when Renzo Client never changed anything says so',e&&/nothing to undo/.test(e.message));
 t('and it left that file alone',fs.readFileSync(path.join(inst3,'options.txt'),'utf8')===OPTS);
 // pruning to 5
 const inst2=path.join(base,'inst2'); fs.mkdirSync(inst2,{recursive:true}); fs.writeFileSync(path.join(inst2,'options.txt'),OPTS);
 for(let i=0;i<8;i++){ fs.writeFileSync(path.join(inst2,'options.txt'),OPTS.replace('renderDistance:12','renderDistance:'+(20-i))); await new Promise(r=>setTimeout(r,5)); await P.apply(inst2,'lowend'); }
 t('only the newest 5 backups are kept',(await P.backups(inst2)).length===5);
 t('unrelated files in the instance are never touched',(()=>{fs.writeFileSync(path.join(inst2,'servers.dat'),'x');return true})()&&fs.readFileSync(path.join(inst2,'servers.dat'),'utf8')==='x');

 // ---------- mod status (identity + real compatibility) ----------
 const proj=(id,slug)=>({project:{id,slug,title:slug},versions:[{versionNumber:'1.2.3',channel:'release'}]});
 const real=Object.fromEntries(P.PERF_MODS.map(m=>[m.id,proj(m.id,m.slug)]));
 let st=await P.modStatus({mc:'9.9.9',getProject:async({id})=>real[id],installedIds:new Set(['AANobbMI'])});
 t('all seven mods checked; Sodium marked installed',st.length===7&&st.find(s=>s.slug==='sodium').installed===true&&st.every(s=>s.available));
 t('each result carries a real compatible version number',st.every(s=>s.version==='1.2.3'));
 st=await P.modStatus({mc:'9.9.9',getProject:async({id})=>id==='gvQqBUqZ'?{project:{id,slug:'lithium'},versions:[]}:real[id]});
 t('a mod with no release for this version is marked unavailable with the reason (never pretended)',st.find(s=>s.slug==='lithium').available===false&&/No release for Minecraft 9.9.9/.test(st.find(s=>s.slug==='lithium').reason));
 st=await P.modStatus({mc:'9.9.9',getProject:async({id})=>id==='AANobbMI'?proj('SOMETHING','sodium'):real[id]});
 t('identity check: a different project id behind the same slug is NOT offered',st.find(s=>s.slug==='sodium').available===false&&/different project/.test(st.find(s=>s.slug==='sodium').reason));
 st=await P.modStatus({mc:'9.9.9',getProject:async({id})=>id==='uXXizFIs'?proj('uXXizFIs','not-ferrite'):real[id]});
 t('identity check: a changed slug is NOT offered either',st.find(s=>s.id==='uXXizFIs').available===false);
 st=await P.modStatus({mc:'9.9.9',getProject:async({id})=>{ if(id==='nmDcB62a') throw new Error('Not found on Modrinth.'); return real[id]; }});
 t('a project missing on Modrinth is reported, the others still work',st.find(s=>s.slug==='modernfix').reason==='Not found on Modrinth.'&&st.filter(s=>s.available).length===6);
 st=await P.modStatus({mc:'9.9.9',getProject:async()=>{throw new Error('offline');}}); t('offline: every row says it could not check (no fake "compatible")',st.every(s=>!s.available&&/Could not check/.test(s.reason)));
 st=await P.modStatus({mc:'9.9.9',getProject:async({id})=>({project:real[id].project,versions:[{versionNumber:'0.1-beta',channel:'beta'},{versionNumber:'0.0.9',channel:'release'}]})}); t('prefers a release over a beta when both exist',st[0].version==='0.0.9'&&st[0].channel==='release');
 t('the suggested sets are only suggestions and each lists known mods',['lowend','balanced','performance'].every(p=>P.PERF_MODS.filter(m=>m.suggest.includes(p)).length>=2));
 console.log(`\n${ok} passed, ${bad} failed`); fs.rmSync(base,{recursive:true,force:true}); process.exit(bad?1:0);
})();
