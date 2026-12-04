const U=require(__dirname+'/../updater.js');
let ok=0,bad=0; const t=(n,c,x='')=>{c?ok++:bad++;console.log(c?'PASS':'FAIL',n,c?'':x)};
const EventEmitter=require('events');
const mkApp=(packaged=true)=>({getVersion:()=>'0.1.0',isPackaged:packaged});
const mkWin=()=>{const sent=[];return {sent,w:{isDestroyed:()=>false,webContents:{isDestroyed:()=>false,send:(c,s)=>sent.push(s.status)}}}};
const fakeAU=(behave)=>{const e=new EventEmitter();e.checkForUpdates=async()=>behave(e);e.downloadUpdate=async()=>{e.emit('download-progress',{percent:40.4});e.emit('update-downloaded',{version:'0.2.0'})};e.quitAndInstall=(...a)=>{e.quit=a};return e};
const cfg={owner:'someone',repo:'frost-releases'};
(async()=>{
 t('version compare: newer / same / older / garbage',U.isNewer('0.2.0','0.1.9')&&U.isNewer('v1.0.0','0.9.9')&&!U.isNewer('0.1.0','0.1.0')&&!U.isNewer('0.0.9','0.1.0')&&!U.isNewer('abc','0.1.0')&&!U.isNewer('0.2.0',null));
 let {w,sent}=mkWin();
 let u=U.createUpdater({app:mkApp(false),config:cfg,getWindow:()=>w,platform:'win32'});
 let s=await u.check(true); t('development run: says updates only work in the installed app (manual)',s.status==='unavailable'&&/installed app/.test(s.message));
 u=U.createUpdater({app:mkApp(),config:cfg,getWindow:()=>w,platform:'win32'}); s=await U.createUpdater({app:mkApp(),config:{owner:'YOUR_GITHUB_USER',repo:'x'},getWindow:()=>w,platform:'win32'}).check(true);
 t('placeholder repo is reported as not set up, never as "up to date"',s.status==='unavailable'&&/not set up/.test(s.message));
 s=await U.createUpdater({app:mkApp(),config:{owner:'../x',repo:'r'},getWindow:()=>w,platform:'win32'}).check(true); t('unsafe owner name is refused',s.status==='unavailable');
 // Windows: update available -> download -> ready -> install
 u=U.createUpdater({app:mkApp(),config:cfg,getWindow:()=>w,platform:'win32',loadAutoUpdater:()=>fakeAU((e)=>{e.emit('update-available',{version:'0.2.0'})})});
 s=await u.check(true); t('windows: update-available becomes "available" with the new version',s.status==='available'&&s.version==='0.2.0'&&s.mode==='auto');
 let r=await u.download(); s=u.getState(); t('windows: download goes to "ready" (progress 100)',r.ok&&s.status==='ready'&&s.progress===100);
 r=u.install(); t('windows: install runs silently and relaunches the app',r.ok);
 // busy
 u=U.createUpdater({app:mkApp(),config:cfg,getWindow:()=>w,platform:'win32',isBusy:()=>true,loadAutoUpdater:()=>fakeAU((e)=>{e.emit('update-available',{version:'0.2.0'})})});
 await u.check(true); await u.download(); r=u.install(); t('install is refused while Minecraft runs or an install is busy',r.ok===false&&/Close Minecraft/.test(r.message)&&u.getState().status==='ready');
 // not available, silent
 u=U.createUpdater({app:mkApp(),config:cfg,getWindow:()=>w,platform:'win32',loadAutoUpdater:()=>fakeAU((e)=>{e.emit('update-not-available',{})})});
 s=await u.check(false); t('silent check with no update stays quiet (idle)',s.status==='idle');
 s=await u.check(true); t('manual check with no update says "uptodate"',s.status==='uptodate');
 // error handling
 u=U.createUpdater({app:mkApp(),config:cfg,getWindow:()=>w,platform:'win32',loadAutoUpdater:()=>fakeAU(async(e)=>{const x=new Error('Cannot find latest.yml in the latest release artifacts (404)');e.emit('error',x);throw x})});
 s=await u.check(false); t('silent check error shows nothing to the user',s.status==='idle');
 s=await u.check(true); t('manual check error is shown honestly',s.status==='error'&&/No published release/.test(s.message),JSON.stringify(s));
 u=U.createUpdater({app:mkApp(),config:cfg,getWindow:()=>w,platform:'win32',loadAutoUpdater:()=>fakeAU(async()=>{throw new Error('getaddrinfo ENOTFOUND github.com')})});
 s=await u.check(true); t('offline gives a plain message',/internet/.test(s.message));
 // link mode (deb)
 let opened=null; const shell={openExternal:async(x)=>{opened=x}};
 u=U.createUpdater({app:mkApp(),config:cfg,getWindow:()=>w,platform:'linux',env:{},shell,httpGetJson:async(url)=>({tag_name:'v0.3.0'})});
 s=await u.check(true); t('linux deb: newer GitHub release -> "available" in link mode',s.status==='available'&&s.version==='0.3.0'&&s.mode==='link');
 r=await u.download(); t('linux deb: button opens the release page only',r.ok&&opened==='https://github.com/someone/frost-releases/releases/latest');
 u=U.createUpdater({app:mkApp(),config:cfg,getWindow:()=>w,platform:'linux',env:{},shell,httpGetJson:async()=>({tag_name:'v0.1.0'})}); s=await u.check(true); t('linux deb: same version -> uptodate',s.status==='uptodate');
 u=U.createUpdater({app:mkApp(),config:cfg,getWindow:()=>w,platform:'linux',env:{},shell,httpGetJson:async()=>{throw new Error('GitHub answered 404')}}); s=await u.check(true); t('linux deb: no release yet -> honest message',s.status==='error'&&/No published release/.test(s.message));
 // events pushed to window
 t('state changes are pushed to the window',sent.length>3&&sent.includes('available'));
 // register wires IPC
 const ch=[]; const ipc={handle:(c)=>ch.push(c)}; const ru=U.register(ipc,{app:mkApp(),config:cfg,getWindow:()=>w,shell});
 t('register adds the 5 IPC channels and startupCheck',['update:state','update:check','update:download','update:install','update:open'].every(c=>ch.includes(c))&&typeof ru.startupCheck==='function');
 console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad?1:0);
})();
