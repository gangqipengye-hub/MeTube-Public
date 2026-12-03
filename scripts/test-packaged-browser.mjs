// Real Edge + actual packaged Tomcat/MySQL, disposable fresh library only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn,execFileSync} from 'node:child_process';
import {launchEdge,Cdp,killEdgeProfile,sleep} from './lib/cdp.mjs';

const image=fs.realpathSync(process.argv[2]);
const exe=path.join(image,'MeTube.exe');
assert(fs.statSync(exe).isFile(),'packaged executable');
// Inspect the actual packaged JAR, independent of caller-provided environment flags.
const jarEntries=execFileSync(process.platform==='win32'?'tar.exe':'tar',['-tf',path.join(image,'app/yingku.jar')],{encoding:'utf8',timeout:30000,maxBuffer:8*1024*1024}).split(/\r?\n/);
const expectedClean=jarEntries.includes('metube-clean-template.flag');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'metube-browser-smoke-'));
const data=path.join(root,'isolated media library');
const profile=path.join(root,'edge');
const ready=path.join(data,'.browser-smoke-ready'),done=path.join(data,'.browser-smoke-done');
let child,cdp,edge,exit,spawnError,passed=false;
const wait=async(fn,ms,label)=>{
 const end=Date.now()+ms;
 while(Date.now()<end){if(spawnError)throw Error('Packaged process could not start');const result=fn();if(result)return result;await sleep(200);}
 throw Error('Timeout: '+label);
};
try{
 child=spawn(exe,['--verify-browser-smoke'],{env:{...process.env,METUBE_DATA_DIR:data,METUBE_NO_WINDOW:'1',METUBE_CLEAN_MODE:''},stdio:'ignore',windowsHide:true});
 child.once('error',e=>{spawnError=e;});child.once('exit',(code,signal)=>{exit={code,signal};});
 const port=await wait(()=>{if(exit)throw Error('Launcher exited before ready: '+exit.code);if(!fs.existsSync(ready))return 0;const v=Number(fs.readFileSync(ready,'utf8'));return Number.isInteger(v)&&v>0&&v<=65535?v:0;},150000,'packaged API ready');
 const url='http://127.0.0.1:'+port+'/yingku/';
 const fresh=await fetch(url+'api/auth/me').then(r=>r.json());
 assert.equal(fresh.user,null);assert.equal(fresh.needsSetup,true);assert.equal(fresh.cleanMode,expectedClean);
 edge=await launchEdge(profile,9236);cdp=await Cdp.attach(9236);
 await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
 await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 await cdp.setViewport(1440,900);await cdp.navigate(url+'#home');
 await cdp.register('fixture_'+crypto.randomBytes(5).toString('hex'),crypto.randomBytes(18).toString('hex')+'A1!');
 const api=async(route)=>{const response=await cdp.api('/yingku/api/'+route);assert.equal(response.status,200,route);return JSON.parse(response.body);};
 const me=await api('auth/me');assert.equal(me.user.role,'ADMIN');assert.equal(me.cleanMode,expectedClean);
 const categories=await api('categories');assert(categories.length>0);
 await cdp.awaitValue("!!document.querySelector('[data-demo-media]')",25000,'real empty home');
 async function escape(){await cdp.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});await cdp.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});}
 async function verifyDialog(trigger,dialog){
  await cdp.evaluate("window.fixtureTrigger=document.querySelector("+JSON.stringify(trigger)+");fixtureTrigger.focus();fixtureTrigger.click()");
  await cdp.awaitValue("document.querySelector("+JSON.stringify(dialog)+").open",5000,'native dialog opened');
  assert(await cdp.evaluate("document.querySelector("+JSON.stringify(dialog)+").contains(document.activeElement)").catch(()=>false)||await cdp.evaluate("document.querySelector("+JSON.stringify(dialog)+")===document.activeElement"),'focus inside modal');
  await cdp.send('Input.dispatchMouseEvent',{type:'mousePressed',x:5,y:5,button:'left',clickCount:1});
  await cdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:5,y:5,button:'left',clickCount:1});
  assert(await cdp.evaluate("document.querySelector("+JSON.stringify(dialog)+").open"),'backdrop does not discard form');
  await escape();await cdp.awaitValue("!document.querySelector("+JSON.stringify(dialog)+").open&&document.activeElement===fixtureTrigger",5000,'Escape restores focus');
 }
 await verifyDialog('.library-start [data-action=upload]','#upload-dialog');
 await verifyDialog('.library-start [data-action=batch-import]','#batch-import-dialog');
 // Native high-contrast focus is observable with a keyboard, not a screenshot assumption.
 await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'},{name:'forced-colors',value:'active'}]});
 await cdp.evaluate("window.fixtureTrigger=document.querySelector('.library-start [data-action=upload]');fixtureTrigger.focus();fixtureTrigger.click()");
 await cdp.awaitValue("document.querySelector('#upload-dialog').open",5000,'forced-colors upload modal');
 await cdp.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9,nativeVirtualKeyCode:9});
 await cdp.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9,nativeVirtualKeyCode:9});
 assert(await cdp.evaluate("matchMedia('(forced-colors: active)').matches&&document.querySelector('#upload-dialog').contains(document.activeElement)&&getComputedStyle(document.activeElement).outlineStyle!=='none'"),'forced-colors keyboard focus');
 await escape();await cdp.awaitValue("!document.querySelector('#upload-dialog').open",5000,'forced-colors close');
 await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'},{name:'forced-colors',value:'none'}]});
 await cdp.evaluate("document.querySelector('[data-demo-media]').open=true");
 await cdp.click('[data-demo-generate]');
 await cdp.awaitValue("document.querySelectorAll('[data-demo-links] a[download]').length===5",30000,'generated demo files');
 // Download the real Blob links through Edge instead of fetch(blob:), which
 // production Content-Security-Policy intentionally need not permit.
 const downloadDir=path.join(root,'downloads');fs.mkdirSync(downloadDir);
 await cdp.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloadDir});
 const names=await cdp.evaluate("[...document.querySelectorAll('[data-demo-links] a[download]')].map(a=>a.download)");
 assert.deepEqual([...names].sort(),['metube-local-demo.lrc','metube-local-demo.srt','metube-local-demo.vtt','metube-local-demo.wav','metube-local-demo.webm']);
 for(const name of names){
  const file=path.join(downloadDir,name);
  await cdp.click('[data-demo-links] a[download="'+name+'"]');
  await wait(()=>fs.existsSync(file)&&fs.statSync(file).size>0&&!fs.existsSync(file+'.crdownload'),20000,'Edge download '+name);
 }
 console.log('Native Edge downloads verified on disk: '+names.length+' files');
 const video=fs.readFileSync(path.join(downloadDir,'metube-local-demo.webm'));
 const generated={count:names.length,size:video.length,hash:crypto.createHash('sha256').update(video).digest('hex')};
 assert(generated.size>0);
 const inject=async(selector,name)=>{
  assert(names.includes(name),'fixture file name');
  const doc=await cdp.send('DOM.getDocument',{depth:-1});
  const node=await cdp.send('DOM.querySelector',{nodeId:doc.root.nodeId,selector});
  assert(node.nodeId,'native file input: '+selector);
  await cdp.send('DOM.setFileInputFiles',{nodeId:node.nodeId,files:[path.join(downloadDir,name)]});
 };
 async function importOnce(expected){
  await cdp.click('[data-action=batch-import]');
  await cdp.awaitValue("document.querySelector('#batch-import-dialog').open",5000,'batch modal');
  await cdp.evaluate("document.querySelector('#batch-import-category').value="+JSON.stringify(String(categories[0].id))+";document.querySelector('#batch-import-category').dispatchEvent(new Event('change'))");
  await inject('#batch-import-files','metube-local-demo.webm');
  await cdp.click('#batch-import-submit');
  await cdp.awaitValue("document.querySelector('#batch-import-status').textContent.includes("+JSON.stringify(expected)+")&&!document.querySelector('#batch-import-close').disabled",30000,'actual import result');
  await cdp.click('#batch-import-close');
  await cdp.awaitValue("!document.querySelector('#batch-import-dialog').open",5000,'batch closed');
 }
 await importOnce('成功 1 个');
 console.log('Real multipart video import accepted');
 const list=await api('videos?scope=uploads&size=12');assert.equal(list.total,1);const id=list.items[0].id;
 assert.equal(Number(list.items[0].fileSize),generated.size);
 const digest=await cdp.evaluateAwait(`(async()=>{const res=await fetch('/yingku/api/videos/${id}/stream');if(!res.ok)throw Error('stream '+res.status);if(!res.headers.get('cache-control')?.includes('no-store'))throw Error('private stream cache policy');const bytes=await res.arrayBuffer();return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('')})()`);
 assert.equal(digest,generated.hash);console.log('Actual MySQL library stream matches downloaded bytes');
 async function awaitPlayerValue(expr,timeoutMs,label){
  try{
   await cdp.awaitValue(expr,timeoutMs,label);
  }catch(error){
   const diag=await cdp.evaluate("(()=>{const p=document.querySelector('#player');return p?{locationHash:location.hash,hasPlayer:true,currentTime:Number.isFinite(p.currentTime)?Math.round(p.currentTime*100)/100:null,paused:p.paused,ended:p.ended,readyState:p.readyState,networkState:p.networkState,duration:Number.isFinite(p.duration)?Math.round(p.duration*100)/100:null,errorCode:p.error?.code??null,buffered:[...Array(p.buffered.length).keys()].map(i=>[p.buffered.start(i),p.buffered.end(i)])}:{locationHash:location.hash,hasPlayer:false};})()").catch(diagError=>({evaluationFailed:diagError?.message||String(diagError)}));
   console.error('Stage 6 player timeout ('+label+'):',JSON.stringify(diag));
   throw error;
  }
 }
 await cdp.evaluate("location.hash='#watch/"+id+"'");
 await awaitPlayerValue("document.querySelector('#player')?.readyState>=2",30000,'actual native video decode');
 await inject('[data-subtitle-file]','metube-local-demo.srt');
 await cdp.awaitValue("document.querySelector('#player').textTracks[0]?.cues?.length===3",10000,'SRT cues');
 await cdp.evaluateAwait("(()=>{const p=document.querySelector('#player');p.muted=true;return p.play().then(()=>true)})()");
 await awaitPlayerValue("document.querySelector('#player').currentTime>0.3",12000,'native playback');
 await cdp.fill('#danmaku-input','Original packaged fixture');await cdp.click('#danmaku-send');
 await cdp.awaitValue("document.querySelector('#danmaku-total')?.textContent==='1'",10000,'danmaku saved');
 await cdp.evaluate("location.hash='#uploads'");
 await cdp.awaitValue("!!document.querySelector('[data-action=batch-import]')",20000,'uploads route');
 await importOnce('重复跳过 1 个');
 assert.equal((await api('videos?scope=uploads&size=12')).total,1);
 const danmaku=await api('videos/'+id+'/danmaku');assert.equal(danmaku.length,1);assert.equal(danmaku[0].content,'Original packaged fixture');
 await cdp.evaluate("location.hash='#watch/"+id+"'");
 await awaitPlayerValue("document.querySelector('#player')?.readyState>=2",30000,'watch before reload');
 await cdp.reloadFresh(30000);
 assert(await cdp.evaluate("!Object.hasOwn(window,'__metubeCdpReloadSentinel')"),'old document sentinel cleared');
 await awaitPlayerValue("document.querySelector('#player')?.readyState>=2&&!!document.querySelector('#player')?.currentSrc&&document.querySelector('#danmaku-total')?.textContent==='1'",30000,'persisted video/danmaku in fresh document');
 assert.equal((await api('videos?scope=uploads&size=12')).total,1);
 // Test the real missing-file failure and recovery in the disposable library.
 const previousSource=await cdp.evaluate("document.querySelector('#player').currentSrc");
 assert(new URL(previousSource).searchParams.has('playback'),'per-mount video identity');
 await cdp.evaluate("window.fixtureOldPlayer=document.querySelector('#player');location.hash='#uploads'");
 await cdp.awaitValue("!!document.querySelector('[data-action=batch-import]')&&fixtureOldPlayer.paused&&!fixtureOldPlayer.hasAttribute('src')",20000,'old player released');
 const mediaDir=path.join(data,'media','videos'),managed=fs.readdirSync(mediaDir).filter(n=>n.endsWith('.webm'));
 assert.equal(managed.length,1,'one physical video after duplicate import');
 const original=path.join(mediaDir,managed[0]),moved=path.join(root,'temporarily-moved.webm');
 await wait(()=>{try{fs.renameSync(original,moved);return true;}catch(e){if(!['EBUSY','EPERM','EACCES'].includes(e.code))throw e;return false;}},10000,'release media handle');
 try{
  const code=await cdp.evaluateAwait("fetch('/yingku/api/videos/"+id+"/stream').then(r=>r.status)");
  assert.equal(code,404,'default-cache fetch reports missing file without deleting metadata');
  await cdp.evaluate("location.hash='#watch/"+id+"'");
  await cdp.awaitValue("!!document.querySelector('#player')?.getAttribute('src')&&document.querySelector('#player')!==fixtureOldPlayer",20000,'new player and assigned resource on missing file');
  const missingSource=await cdp.evaluate("document.querySelector('#player').src");assert.notEqual(missingSource,previousSource,'new native resource on remount');
  try{await cdp.awaitValue("document.querySelector('#player')?.error&&document.querySelector('#resume-note')?.textContent.includes('媒体文件是否被移动')",20000,'missing media guidance');}
  catch(e){console.log('Missing-media diagnostic: '+JSON.stringify(await cdp.evaluate("({note:document.querySelector('#resume-note')?.textContent,error:document.querySelector('#player')?.error?.code,readyState:document.querySelector('#player')?.readyState,networkState:document.querySelector('#player')?.networkState})")));throw e;}
  assert.equal((await api('videos?scope=uploads&size=12')).total,1);
  await cdp.evaluate("location.hash='#uploads'");
  await cdp.awaitValue("!!document.querySelector('[data-action=batch-import]')&&!document.querySelector('#player')",15000,'leave missing media and unmount player');
 }finally{fs.renameSync(moved,original);}
 await cdp.evaluate("location.hash='#watch/"+id+"'");
 await cdp.awaitValue("document.querySelector('#player')?.readyState>=2",30000,'restored file plays');
 assert.notEqual(await cdp.evaluate("document.querySelector('#player').currentSrc"),previousSource,'restored native resource is fresh');
 console.log('Actual packaged browser/MySQL media round trip: '+JSON.stringify({generatedFiles:5,videoBytes:generated.size,streamSha256Matched:true,duplicateRejected:true,libraryRows:1,persistedDanmaku:1,nativeSubtitles:3,dialogChecks:2,forcedColorsFocus:true,missingFileRecovery:true,physicalFiles:1}));
 passed=true;
}finally{
 cdp?.close();if(edge)killEdgeProfile(profile);
 if(child&&!exit&&fs.existsSync(data)){
  try{fs.writeFileSync(done,'done',{flag:'wx'});}catch{}
 }
 if(child&&!exit&&!spawnError)await wait(()=>exit,90000,'ordered packaged shutdown');
 if(passed){assert.equal(exit?.code,0);assert(fs.existsSync(path.join(data,'.desktop-clean')),'clean shutdown marker');fs.rmSync(root,{recursive:true,force:true});}
 else console.log('Disposable browser fixture failed; runner cleanup will remove its isolated directory.');
}
