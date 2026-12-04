require(__dirname+'/mocks/use-mock.js');
const fs=require('fs'),path=require('path');
const electron=require('electron');
const prof=require((__dirname+'/../profiles.js'));
const handlers={}; prof.register({handle:(ch,fn)=>{handlers[ch]=fn;}});
const call=(ch,...a)=>handlers[ch]({sender:null},...a);
let pass=0,fail=0; const t=(name,cond,extra='')=>{ if(cond){pass++;console.log('PASS',name);}else{fail++;console.log('FAIL',name,extra);} };
(async()=>{
 let r=await call('profiles:list'); t('starts empty',r.profiles.length===0&&r.selectedId===null);
 r=await call('profiles:create','ab'); t('rejects too-short name',!r.ok,JSON.stringify(r));
 r=await call('profiles:create','bad name'); t('rejects space in name',!r.ok);
 r=await call('profiles:create','Frost_One'); t('creates profile',r.ok&&r.db.profiles.length===1&&r.db.selectedId===r.db.profiles[0].id);
 const id1=r.db.profiles[0].id;
 r=await call('profiles:create','frost_one'); t('rejects duplicate (case-insensitive)',!r.ok);
 r=await call('profiles:create','Player2'); t('creates second profile and selects it',r.ok&&r.db.profiles.length===2);
 const id2=r.db.profiles[1].id;
 r=await call('profiles:select',id1); t('select switches',r.ok&&r.db.selectedId===id1);
 r=await call('profiles:rename',id1,'Frost_Uno'); t('rename works',r.ok&&r.db.profiles[0].name==='Frost_Uno');
 r=await call('profiles:setModel',id1,'slim'); t('model slim',r.ok&&r.db.profiles[0].model==='slim');
 r=await call('profiles:setModel',id1,'weird'); t('rejects bad model',!r.ok);
 // skins
 const d=electron.dialog;
 d.next=(__dirname+'/fixtures/ok64.png'); r=await call('skins:import',id1); t('imports valid 64x64 skin',r.ok&&r.db.profiles[0].skin&&r.db.profiles[0].skin.h===64,JSON.stringify(r));
 const f1=r.db.profiles[0].skin.file;
 const sd=await call('skins:data',id1); t('skin data url returned',sd.ok&&sd.url.startsWith('data:image/png;base64,')&&sd.w===64);
 d.next=(__dirname+'/fixtures/ok32.png'); r=await call('skins:import',id1); t('replaces with 64x32 skin',r.ok&&r.db.profiles[0].skin.h===32);
 t('old skin file deleted',!fs.existsSync(path.join(electron.app.getPath(),'skins',f1)));
 for(const [n,msg] of [['bad32.png','64x64 or 64x32'],['bad128.png','64x64 or 64x32'],['fake.png','not a PNG']]){
   d.next=__dirname+'/fixtures/'+n; r=await call('skins:import',id1); t('rejects '+n,!r.ok&&r.error.includes(msg),JSON.stringify(r));
 }
 d.next=null; r=await call('skins:import',id1); t('cancelled dialog changes nothing',r.ok&&r.cancelled&&r.db.profiles[0].skin.h===32);
 r=await call('skins:remove',id1); t('remove skin',r.ok&&r.db.profiles[0].skin===null);
 r=await call('skins:data',id1); t('no data after remove',!r.ok);
 // persistence + tamper
 const file=path.join(electron.app.getPath(),'profiles.json');
 const raw=JSON.parse(fs.readFileSync(file,'utf8')); raw.profiles.push({id:'../../etc/passwd',name:'evil',model:'classic',skin:null});
 raw.profiles[0].skin={file:'../../secret.png',w:64,h:64}; fs.writeFileSync(file,JSON.stringify(raw));
 r=await call('profiles:list'); t('tampered profile id dropped',r.profiles.length===2);
 t('tampered skin path dropped',r.profiles[0].skin===null);
 // delete
 electron.dialog.nextDelete=1; r=await call('profiles:remove',id2); t('cancel delete keeps profile',r.ok&&r.cancelled&&r.db.profiles.length===2);
 electron.dialog.nextDelete=0; r=await call('profiles:remove',id2); t('confirmed delete removes',r.ok&&r.db.profiles.length===1);
 r=await call('profiles:remove',id1); t('delete last -> empty',r.ok&&r.db.profiles.length===0&&r.db.selectedId===null);
 console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
})();
