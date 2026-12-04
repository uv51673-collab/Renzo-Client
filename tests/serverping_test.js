const net=require('net');
const P=require(__dirname+'/../serverping.js');
let ok=0,bad=0; const t=(n,c,x='')=>{c?ok++:bad++;console.log(c?'PASS':'FAIL',n,c?'':x)};
const fail=async(fn)=>{try{await fn();return null}catch(e){return e}};
// A tiny fake Minecraft server. mode decides how it behaves.
function fake(mode,json){ const seen={}; const srv=net.createServer((s)=>{ let buf=Buffer.alloc(0); let statusSent=false;
  s.on('error',()=>{});
  s.on('data',(c)=>{ buf=Buffer.concat([buf,c]);
   for(;;){ const l=P.readVarInt(buf,0); if(!l||buf.length<l.size+l.value) return; const body=buf.subarray(l.size,l.size+l.value); buf=buf.subarray(l.size+l.value); const id=P.readVarInt(body,0);
    if(id.value===0&&!seen.handshake){ seen.handshake=true; const rest=body.subarray(id.size); const pv=P.readVarInt(rest,0); const hl=P.readVarInt(rest,pv.size); seen.host=rest.subarray(pv.size+hl.size,pv.size+hl.size+hl.value).toString(); seen.port=rest.readUInt16BE(pv.size+hl.size+hl.value); seen.next=rest[pv.size+hl.size+hl.value+2]; continue; }
    if(id.value===0&&seen.handshake&&!statusSent){ statusSent=true;
      if(mode==='silent') return; if(mode==='close') return s.destroy();
      let payload=Buffer.from(JSON.stringify(json)); if(mode==='badjson') payload=Buffer.from('not json{');
      if(mode==='huge'){ payload=Buffer.alloc(200*1024,65); }
      const str=Buffer.concat([P.writeVarInt(payload.length),payload]); const b=Buffer.concat([P.writeVarInt(0),str]); s.write(Buffer.concat([P.writeVarInt(b.length),b])); continue; }
    if(id.value===1){ if(mode==='nopong') return; const b=Buffer.concat([P.writeVarInt(1),body.subarray(id.size)]); s.write(Buffer.concat([P.writeVarInt(b.length),b])); s.end(); }
   } }); });
  return new Promise(r=>srv.listen(0,'127.0.0.1',()=>r({srv,port:srv.address().port,seen}))); }
(async()=>{
 // helpers
 t('varint: 300 is AC 02, 0 is 00, 25565 round-trips',P.writeVarInt(300).equals(Buffer.from([0xAC,0x02]))&&P.writeVarInt(0).equals(Buffer.from([0]))&&P.readVarInt(P.writeVarInt(25565)).value===25565);
 t('varint: incomplete data returns null, over-long data throws',P.readVarInt(Buffer.from([0x80]))===null&&(()=>{try{P.readVarInt(Buffer.from([0x80,0x80,0x80,0x80,0x80,0x01]));return false}catch{return true}})());
 const a=P.parseAddress('Play.Example.com:25566'); t('address: host lowercased and port parsed',a.host==='play.example.com'&&a.port===25566&&a.explicitPort);
 t('address: default port 25565',P.parseAddress('mc.example.com').port===25565&&!P.parseAddress('mc.example.com').explicitPort);
 for(const bad of ['','a b.com','host..com','-bad.com','x'.repeat(300)+'.com','a.com:0','a.com:70000','a.com/path','a.com;rm -rf /','http://a.com','[::1]']) t('bad address refused: '+JSON.stringify(bad).slice(0,40),(()=>{try{P.parseAddress(bad);return false}catch{return true}})());
 t('MOTD: colour codes and control characters removed, nested text flattened',P.cleanMotd('§aHello §lWorld\n\u0007line')==='Hello World line'&&P.plainText({text:'A',extra:[{text:'B',extra:[{text:'C'}]},'D']})==='ABCD');
 t('status parsing: players, version, motd',(()=>{const s=P.parseStatus(JSON.stringify({description:{text:'Hi',extra:[{text:' there'}]},players:{online:3,max:20},version:{name:'Paper 1.21',protocol:767}}));return s.motd==='Hi there'&&s.players.online===3&&s.players.max===20&&s.version==='Paper 1.21';})());
 t('status parsing: weird numbers become null, not fake values',P.parseStatus(JSON.stringify({players:{online:-5,max:'many'}})).players.online===null&&P.parseStatus(JSON.stringify({players:{online:-5,max:'many'}})).players.max===null);
 t('status parsing: junk refused',(()=>{try{P.parseStatus('nope');return false}catch{return true}})()&&(()=>{try{P.parseStatus('"just a string"');return false}catch{return true}})());
 // real conversations
 let f=await fake('ok',{description:'§6My §bServer',players:{online:7,max:50},version:{name:'1.21.1',protocol:767},favicon:'data:image/png;base64,AAAA'});
 let r=await P.ping({host:'127.0.0.1',port:f.port,explicitPort:true});
 t('normal server: status, players, version, MOTD without colour codes',r.motd==='My Server'&&r.players.online===7&&r.players.max===50&&r.version==='1.21.1',JSON.stringify(r));
 t('latency is measured with the pong',Number.isInteger(r.latencyMs)&&r.latencyMs>=1&&r.latencyMs<2000,String(r.latencyMs));
 t('server saw a proper handshake (host, port, "status" intent)',f.seen.host==='127.0.0.1'&&f.seen.port===f.port&&f.seen.next===1); f.srv.close();
 f=await fake('nopong',{description:'x',players:{online:1,max:2},version:{name:'v'}}); const t0=Date.now(); r=await P.ping({host:'127.0.0.1',port:f.port,explicitPort:true});
 t('no pong: still returns the status, latency stays unknown (not invented)',r.players.online===1&&r.latencyMs===null&&Date.now()-t0<4500); f.srv.close();
 f=await fake('badjson',{}); let e=await fail(()=>P.ping({host:'127.0.0.1',port:f.port,explicitPort:true})); t('unreadable status -> clear error',e&&/unreadable/.test(e.message),e&&e.message); f.srv.close();
 f=await fake('huge',{}); e=await fail(()=>P.ping({host:'127.0.0.1',port:f.port,explicitPort:true})); t('oversized answer is cut off with a clear error',e&&/too much data/.test(e.message),e&&e.message); f.srv.close();
 f=await fake('close',{}); e=await fail(()=>P.ping({host:'127.0.0.1',port:f.port,explicitPort:true})); t('server hanging up -> clear error',e&&/closed the connection/.test(e.message),e&&e.message); f.srv.close();
 f=await fake('silent',{}); const t1=Date.now(); e=await fail(()=>P.ping({host:'127.0.0.1',port:f.port,explicitPort:true,timeoutMs:600})); t('silent server -> timeout error, quickly',e&&/No answer/.test(e.message)&&Date.now()-t1<2000,e&&e.message); f.srv.close();
 e=await fail(()=>P.ping({host:'127.0.0.1',port:1,explicitPort:true,timeoutMs:1500})); t('closed port -> "refused" message',e&&/refused|Could not connect/.test(e.message),e&&e.message);
 e=await fail(()=>P.ping({host:'bad host',port:25565})); t('invalid host refused before any network use',e&&/not valid/.test(e.message));
 e=await fail(()=>P.ping({host:'a.com',port:99999})); t('invalid port refused',e&&/port/.test(e.message));
 // SRV: no port typed -> follow the SRV record
 f=await fake('ok',{description:'via srv',players:{online:2,max:4},version:{name:'s'}}); let asked=null;
 r=await P.ping({host:'play.example.com',port:25565,explicitPort:false,resolveSrv:async(n)=>{asked=n;return [{name:'127.0.0.1',port:f.port,priority:0,weight:5}];}});
 t('SRV record is followed when no port was typed',asked==='_minecraft._tcp.play.example.com'&&r.motd==='via srv',asked); f.srv.close();
 f=await fake('ok',{description:'direct',players:{online:0,max:1},version:{name:'s'}}); asked=null;
 r=await P.ping({host:'127.0.0.1',port:f.port,explicitPort:true,resolveSrv:async(n)=>{asked=n;throw new Error('x');}}); t('typed port: SRV is not used',asked===null&&r.motd==='direct'); f.srv.close();
 f=await fake('ok',{description:'fallback',players:{online:0,max:1},version:{name:'s'}});
 e=await fail(()=>P.ping({host:'127.0.0.1',port:25565,explicitPort:false,timeoutMs:800,resolveSrv:async()=>{throw new Error('NXDOMAIN');}})); t('no SRV record: falls back to the address as typed',e&&/refused|Could not connect|No answer/.test(e.message),e&&e.message); f.srv.close();
 r=await P.ping({host:'play.example.com',port:25565,explicitPort:false,timeoutMs:800,resolveSrv:async()=>[{name:'bad host!',port:1}]}).catch(x=>x); t('a hostile SRV answer with a bad name is ignored',r instanceof Error&&!/bad host/.test(r.message));
 console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad?1:0);
})();
