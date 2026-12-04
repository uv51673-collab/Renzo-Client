const fs=require('fs'),path=require('path'),os=require('os');
const R=require(__dirname+'/../servers-ipc.js'); const sp=require(__dirname+'/../serverping.js');
let ok=0,bad=0; const t=(n,c,x='')=>{c?ok++:bad++;console.log(c?'PASS':'FAIL',n,c?'':x)};
const base=path.join(os.tmpdir(),'frost-servers-test'); fs.rmSync(base,{recursive:true,force:true}); const file=path.join(base,'servers.json');
const handlers={}; let answer=0; const pings=[]; let pingImpl=async()=>({motd:'hi',version:'1.21',players:{online:1,max:2},latencyMs:33});
R.register({ipcMain:{handle:(c,f)=>handlers[c]=f},dialog:{showMessageBox:async()=>({response:answer})},BrowserWindow:{fromWebContents:()=>null},file:()=>file,logLine:()=>{},describeError:(e)=>e.message,ping:async(a)=>{pings.push(a);return pingImpl(a);}});
const call=(c,o)=>handlers[c]({sender:null},o);
(async()=>{
 let r=await call('servers:list'); t('starts empty',r.ok&&r.servers.length===0);
 r=await call('servers:add',{name:'  My   Server ',address:'Play.Example.com'}); t('add: name tidied, host lowercased, default port',r.ok&&r.servers[0].name==='My Server'&&r.servers[0].host==='play.example.com'&&r.servers[0].port===25565&&r.servers[0].explicitPort===false,JSON.stringify(r));
 const id1=r.servers[0].id;
 r=await call('servers:add',{name:'Home',address:'192.168.1.20:25566'}); t('add: typed port is kept and marked explicit',r.ok&&r.servers.find(s=>s.name==='Home').port===25566&&r.servers.find(s=>s.name==='Home').explicitPort);
 for(const bad of [{name:'',address:'a.com'},{name:'x'.repeat(41),address:'a.com'},{name:'ok',address:'bad host'},{name:'ok',address:'a.com:0'},{name:'ok',address:'http://a.com'},{name:'ok',address:''},undefined]){ r=await call('servers:add',bad); t('add refused: '+JSON.stringify(bad),!r.ok&&typeof r.error==='string'); }
 t('refused adds did not change the list',(await call('servers:list')).servers.length===2);
 r=await call('servers:update',{id:id1,favorite:true}); t('favorite goes first in the list',r.ok&&r.servers[0].id===id1&&r.servers[0].favorite);
 r=await call('servers:update',{id:id1,name:'Renamed',address:'other.example.com:30000'}); t('update: name and address change together',r.ok&&r.servers.find(s=>s.id===id1).name==='Renamed'&&r.servers.find(s=>s.id===id1).port===30000);
 r=await call('servers:update',{id:id1,address:'bad host'}); t('update with a bad address is refused and changes nothing',!r.ok&&(await call('servers:list')).servers.find(s=>s.id===id1).host==='other.example.com');
 r=await call('servers:update',{id:'11111111-1111-1111-1111-111111111111',name:'x'}); t('update of an unknown server is refused',!r.ok);
 // persistence + tampering
 const raw=JSON.parse(fs.readFileSync(file,'utf8')); raw.servers.push({id:'../../x',name:'evil',host:'a.com',port:25565},{id:'22222222-2222-2222-2222-222222222222',name:'bad host',host:'not a host!',port:25565},{id:'33333333-3333-3333-3333-333333333333',name:'badport',host:'a.com',port:99999}); fs.writeFileSync(file,JSON.stringify(raw));
 t('damaged entries are dropped, good ones kept',(await call('servers:list')).servers.length===2);
 // ping
 r=await call('servers:ping',{id:id1}); t('ping: online answer carries motd, players, latency, time',r.ok&&r.status.online&&r.status.players.online===1&&r.status.latencyMs===33&&r.status.checkedAt>0);
 t('ping used the saved host, port and explicit-port flag',pings[0].host==='other.example.com'&&pings[0].port===30000&&pings[0].explicitPort===true);
 pingImpl=async()=>{throw new sp.PingError('The server refused the connection (is it running, and is the port right?).');};
 r=await call('servers:ping',{id:id1}); t('ping: an unreachable server is a normal "offline" answer with the reason (not an app error)',r.ok&&r.status.online===false&&/refused/.test(r.status.error));
 pingImpl=async()=>{throw new Error('boom');}; r=await call('servers:ping',{id:id1}); t('ping: an unexpected bug becomes a calm error, no crash',!r.ok);
 r=await call('servers:ping',{id:'../x'}); t('ping of an unknown id is refused',!r.ok);
 // remove
 answer=1; r=await call('servers:remove',{id:id1}); t('remove: Cancel keeps it',r.ok&&r.cancelled&&r.servers.some(s=>s.id===id1));
 answer=0; r=await call('servers:remove',{id:id1}); t('remove: confirmed removes only that server',r.ok&&!r.servers.some(s=>s.id===id1)&&r.servers.length===1&&r.servers[0].name==='Home');
 // limit
 for(let i=0;i<60;i++) await call('servers:add',{name:'S'+i,address:`h${i}.example.com`}); const l=(await call('servers:list')).servers; t('at most 50 servers can be saved',l.length===50);
 r=await call('servers:add',{name:'one more',address:'z.example.com'}); t('the 51st is refused with a clear message',!r.ok&&/up to 50/.test(r.error));
 console.log(`\n${ok} passed, ${bad} failed`); fs.rmSync(base,{recursive:true,force:true}); process.exit(bad?1:0);
})();
