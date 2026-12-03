// Actual Edge layout + mocked local API; no private data, network sources or physical GPU claims.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {launchEdge,Cdp,killEdgeProfile,sleep} from './lib/cdp.mjs';
const webroot=fileURLToPath(new URL('../src/main/webapp/',import.meta.url));
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'metube-layout-'));
const type={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.woff2':'font/woff2'};
const art='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900"><rect width="1600" height="900" fill="#284b4d"/><circle cx="1100" cy="260" r="160" fill="#77aca0"/></svg>';
let failMusic=false,failHome=false,browserDemoPhase=false,generatedVideo=null,generatedDigest=null,importAttempts=0;
const playbackDir=process.argv[2]?path.resolve(process.argv[2]):null;
let fixtureVideo,fixtureAudio;
if(playbackDir){
 const manifest=JSON.parse(fs.readFileSync(path.join(playbackDir,'manifest.json'),'utf8'));
 assert.equal(manifest.synthetic,true);assert.equal(manifest.autoImported,false);
 for(const name of ['metube-demo.mp4','metube-demo.wav','metube-demo.srt','metube-demo.vtt','metube-demo.lrc']){
  const row=manifest.files.find(f=>f.name===name),bytes=fs.readFileSync(path.join(playbackDir,name));
  assert(row&&row.bytes===bytes.length&&row.sha256===crypto.createHash('sha256').update(bytes).digest('hex'),'fixture digest '+name);
 }
 fixtureVideo=fs.readFileSync(path.join(playbackDir,'metube-demo.mp4'));fixtureAudio=fs.readFileSync(path.join(playbackDir,'metube-demo.wav'));
}
const media={id:1,userId:1,username:'Fixture',title:'Original test pattern',fileSize:fixtureVideo?.length||0,categoryId:1,categoryName:'Fixture',description:'Generated clip',playCount:0,progress:0,uploadTime:'2026-01-01',commentCount:0,danmakuCount:0,coinCount:0};
const danmaku=[];let historyWrites=0;
let generatedMedia=null;
let dialogPhase=false,fixtureSignedIn=true,held=null,heldCount=0;
let recoveryPhase=false,uploadFailure='',uploadRequests=0,uploadResponse=null;
let entrySlowSlug='',entryFailSlug='',allowEntry404=false,depthPhase=false;
const depthVideos=Array.from({length:6},(_,i)=>({id:i+1,userId:1,username:'Fixture',title:`Depth fixture ${i+1}`,description:'Synthetic depth carousel item',categoryId:1,categoryName:'Fixture',coverPath:`static/images/metube/depth-cover-${i+1}.svg`,durationSeconds:180+i*15,progressSeconds:i===0?45:i*10,playCount:100+i,commentCount:1,danmakuCount:0,coinCount:0,uploadTime:'2026-01-01 12:00:00'}));
const dialogPlaylist={id:4,name:'Dialog fixture',description:'',videoCount:0,items:[],updateTime:'2026-01-01'};
const fixtureUser={id:1,username:'Fixture',role:'ADMIN',enabled:true};
function stream(req,res,bytes,mime){
 const range=req.headers.range,match=range&&/^bytes=(\d+)-(\d*)$/.exec(range);
 let start=0,end=bytes.length-1;
 if(range){
  if(!match||Number(match[1])>=bytes.length){res.writeHead(416,{'Content-Range':'bytes */'+bytes.length});return res.end();}
  start=Number(match[1]);end=match[2]?Math.min(Number(match[2]),end):end;
  if(end<start){res.writeHead(416,{'Content-Range':'bytes */'+bytes.length});return res.end();}
 }
 const headers={'Content-Type':mime,'Accept-Ranges':'bytes','Content-Length':end-start+1};
 if(range)headers['Content-Range']='bytes '+start+'-'+end+'/'+bytes.length;
 res.writeHead(range?206:200,headers);res.end(req.method==='HEAD'?undefined:bytes.subarray(start,end+1));
}
async function readJson(req){let body='';for await(const chunk of req){body+=chunk;if(body.length>65536)throw Error('fixture request too large');}return JSON.parse(body||'{}');}
// Bounded fixture-only multipart reader. This is not production upload code.
async function readSyntheticUpload(req){
 const m=/boundary=(?:"([^"]+)"|([^;]+))/.exec(req.headers['content-type']||'');
 assert(m,'multipart boundary');assert.equal(req.headers['x-csrf-token'],'fixture');
 const boundary=Buffer.from('--'+(m[1]||m[2])),parts=[];let size=0;
 for await(const chunk of req){size+=chunk.length;assert(size<=16*1024*1024,'fixture upload size');parts.push(chunk);}
 const data=Buffer.concat(parts),separator=Buffer.from('\r\n\r\n'),nextBoundary=Buffer.concat([Buffer.from('\r\n'),boundary]);
 let pos=0,file=null;
 while(pos<data.length){
  assert(data.subarray(pos,pos+boundary.length).equals(boundary),'multipart delimiter');
  pos+=boundary.length;
  if(data.subarray(pos,pos+2).toString()==='--')break;
  assert.equal(data.subarray(pos,pos+2).toString(),'\r\n');pos+=2;
  const endHeader=data.indexOf(separator,pos);assert(endHeader>=0,'multipart headers');
  const header=data.subarray(pos,endHeader).toString('utf8'),start=endHeader+4,end=data.indexOf(nextBoundary,start);
  assert(end>=0,'multipart end');
  if(/name="file"; filename="metube-local-demo\.webm"/.test(header)){
   assert(file===null,'one fixture file');file=data.subarray(start,end);
  }
  pos=end+2;
 }
 assert(file&&file.length>4&&file.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3])),'generated WebM signature');
 return file;
}
const server=http.createServer(async(req,res)=>{
 try{
 const u=new URL(req.url,'http://127.0.0.1'),p=u.pathname;
 if(p.startsWith('/yingku/api/')){
  const api=p.slice('/yingku/api/'.length);let body=[],status=200;
  if(recoveryPhase&&api==='videos'&&req.method==='POST'){
   uploadRequests++;let bytes=0;
   for await(const chunk of req){bytes+=chunk.length;assert(bytes<1024*1024,'bounded recovery fixture upload');}
   assert(bytes>0,'real multipart body');
   if(uploadFailure==='disconnect'){
    // Start a response and truncate its declared body. A silent socket close
    // before headers can be retried by Chromium's network layer even for POST.
    res.writeHead(200,{'Content-Type':'application/json','Content-Length':128,'Connection':'close'});
    res.flushHeaders();res.write('{"id":');setTimeout(()=>res.destroy(),60);return;
   }
   if(uploadFailure==='timeout'){uploadResponse=res;return;}
   throw Error('Unexpected recovery upload');
  }
  if(recoveryPhase&&api==='search'&&u.searchParams.get('keyword')==='fixture-no-match'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});return res.end(JSON.stringify({groups:[]}));}
  if(dialogPhase&&held&&req.method===held.method&&api===held.route){
   heldCount++;if(heldCount>1){res.writeHead(409);return res.end('{}');}
   if(req.method!=='DELETE')await readJson(req);held.response=res;return;
  }
  if(dialogPhase&&api==='auth/logout'){fixtureSignedIn=false;body={};}
  else if(dialogPhase&&api==='auth/login'){await readJson(req);fixtureSignedIn=true;body={user:fixtureUser,csrf:'fixture'};}
  else if(dialogPhase&&api==='playlists')body=[dialogPlaylist];
  else if(dialogPhase&&api==='playlists/4')body=dialogPlaylist;
  else if(dialogPhase&&api==='admin/users')body=[fixtureUser,{id:2,username:'Other fixture',role:'USER',enabled:true,followerCount:2,followerBoost:0}];
  else if(dialogPhase&&api==='admin/diagnostics')body={databaseReachable:true,schemaChecksComplete:true,registrationGuardPresent:true,videoFingerprintPresent:true,sharedStoragePresent:true,enabledAnimeRules:3,pendingRetiredVideoFiles:0,cleanMode:true,mediaDirectoriesAppearWritable:true,debugPath:'C:\\Users\\private\\MeTube',password:'DO_NOT_RENDER_FIXTURE_SECRET'};
  else if(dialogPhase&&api==='videos/1')body=media;
  else if(dialogPhase&&api==='users/1')body={id:1,username:'Fixture',following:false,followerCount:0};
  else if(dialogPhase&&api==='videos/1/comments')body={items:[],total:0,page:1};
  else if(dialogPhase&&api==='videos/1/danmaku')body=[];
  else if(dialogPhase&&api==='videos'&&u.searchParams.get('size')==='48')body={items:[media],total:1,page:1,size:48};
  else if(browserDemoPhase&&api==='videos/import'&&req.method==='POST'){
   const bytes=await readSyntheticUpload(req),digest=crypto.createHash('sha256').update(bytes).digest('hex');importAttempts++;
   if(generatedDigest===digest){status=409;body={code:'DUPLICATE_VIDEO',message:'Fixture duplicate'};}
   else{assert(!generatedVideo,'unexpected different generated file');generatedVideo=bytes;generatedDigest=digest;generatedMedia={...media,id:3,title:'metube-local-demo',fileSize:bytes.length,progress:0};body={id:3};}
  }
  else if(browserDemoPhase&&api==='videos/3/stream'&&generatedVideo)return stream(req,res,generatedVideo,'video/webm');
  else if(browserDemoPhase&&api==='videos/3'&&generatedMedia)body={...generatedMedia,danmakuCount:danmaku.length};
  else if(browserDemoPhase&&api==='videos/3/comments')body={items:[],total:0,page:1};
  else if(browserDemoPhase&&api==='videos/3/history'){await readJson(req);historyWrites++;body={};}
  else if(browserDemoPhase&&api==='videos/3/danmaku'){
   if(req.method==='POST'){const b=await readJson(req);body={id:danmaku.length+1,offsetMs:b.offset,mode:b.mode,color:b.color,content:b.content};danmaku.push(body);}else body=danmaku;
  }
  else if(browserDemoPhase&&api==='videos'){const items=generatedMedia?[generatedMedia]:[];body={items,total:items.length,page:1,size:12};}
  else if(playbackDir&&api==='videos/1/stream')return stream(req,res,fixtureVideo,'video/mp4');
  else if(playbackDir&&api==='music/2/stream')return stream(req,res,fixtureAudio,'audio/wav');
  else if(playbackDir&&api==='videos/1')body={...media,danmakuCount:danmaku.length};
  else if(playbackDir&&api==='videos')body={items:[media],total:1,page:1,size:12};
  else if(playbackDir&&api==='users/1')body={id:1,username:'Fixture',following:false,followerCount:0};
  else if(playbackDir&&api==='videos/1/comments')body={items:[],total:0,page:1};
  else if(playbackDir&&api==='videos/1/history'){await readJson(req);historyWrites++;body={};}
  else if(playbackDir&&api==='videos/1/danmaku'){
   if(req.method==='POST'){const b=await readJson(req);body={id:danmaku.length+1,offsetMs:b.offset,mode:b.mode,color:b.color,content:b.content};danmaku.push(body);}
   else body=danmaku;
  }
  else if(playbackDir&&api==='music')body=[{id:2,title:'Original generated tone',artist:'Synthetic fixture',username:'Fixture',fileSize:fixtureAudio.length,mine:false}];
  else if(api==='auth/me')body={user:fixtureSignedIn?fixtureUser:null,csrf:'fixture',needsSetup:false,cleanMode:true};
  else if(api==='stats')body={videos:0,categories:1,bytes:0,favorites:0,plays:0};
  else if(api==='categories')body=[{id:1,name:'本地视频',description:'fixture',videoCount:0}];
  else if(depthPhase&&api==='videos')body={items:depthVideos,total:depthVideos.length,page:1,size:12};
  else if(api==='videos'){body={items:[],total:0,page:1,size:12};if(failHome&&u.searchParams.get('size')==='12'){status=503;body={message:'Fixture local service unavailable'};}}
  else if(api==='music'&&failMusic){status=503;body={message:'Fixture music unavailable'};}
  else if(api==='search')body={groups:[{kind:'video',items:[{id:1,title:'本地测试结果：长标题用于检查换行和布局',subtitle:'Fixture'}]}]};
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});return res.end(JSON.stringify(body));
 }
 if(p.startsWith('/yingku/static/images/')){
  if(entryFailSlug&&p.includes(entryFailSlug)){res.writeHead(404,{'Cache-Control':'no-store'});return res.end();}
  if(entrySlowSlug&&p.includes(entrySlowSlug)){setTimeout(()=>{if(!res.writableEnded){res.writeHead(200,{'Content-Type':'image/svg+xml','Cache-Control':'no-store'});res.end(art);}},650);return;}
  res.writeHead(200,{'Content-Type':'image/svg+xml'});return res.end(art);
 }
 if(p.startsWith('/yingku/static/audio/')){res.writeHead(404);return res.end();}
 const rel=p==='/yingku/'?'static/index.html':decodeURIComponent(p.slice('/yingku/'.length));
 const file=path.resolve(webroot,rel);
 if(!file.startsWith(path.resolve(webroot)+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end();}
 res.writeHead(200,{'Content-Type':type[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});
 fs.createReadStream(file).pipe(res);
 }catch(error){if(!res.headersSent)res.writeHead(500);res.end(String(error.message));}
});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
const url='http://127.0.0.1:'+server.address().port+'/yingku/';
let cdp,edge;
const results=[];
const recentBrowserErrors=[];
let totalBrowserErrors=0;
function rememberBrowserError(kind,detail){
 const message=String(detail||'').replace(/\\s+/g,' ').slice(0,500);
 if(allowEntry404&&kind==='page.log.error'&&/404/.test(message))return;
 totalBrowserErrors++;
 recentBrowserErrors.push({kind,message,at:new Date().toISOString()});
 if(recentBrowserErrors.length>8)recentBrowserErrors.shift();
}
const selectors={home:'.library-start',anime:'.anime-page .anime-search-form',music:'.cloud-music-page .cloud-empty'};
async function route(name){
 await cdp.evaluate("location.hash="+JSON.stringify('#'+name));
 await cdp.awaitValue("document.body.dataset.page==="+JSON.stringify(name)+"&&!!document.querySelector("+JSON.stringify(selectors[name])+")",45000,name+' rendered');
 await sleep(350);
}
async function layout(width,name,search=false){
 const report=await cdp.evaluate("("+function(){
  const visible=el=>el&&el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden'&&getComputedStyle(el).display!=='none';
  const box=el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width};};
  const header=document.querySelector('.topbar'),form=document.querySelector('#search-form'),input=document.querySelector('#search-input'),main=document.querySelector('#main'),panel=document.querySelector('#global-search-results');
  const controls=[...header.children].filter(e=>visible(e)&&e!==panel&&getComputedStyle(e).position!=='absolute'&&getComputedStyle(e).position!=='fixed').map(e=>({id:e.id||e.className,...box(e)}));
  const rect=box(form),bounds=box(header),side=document.querySelector('.sidebar');
  const overlaps=controls.filter(x=>x.id!=='search-form'&&x.right>rect.left+2&&x.left<rect.right-2&&x.bottom>rect.top+2&&x.top<rect.bottom-2).map(x=>x.id);
  return {viewport:innerWidth,documentWidth:document.documentElement.scrollWidth,header:bounds,form:rect,input:box(input),main:box(main),sidebar:box(side),overlaps,panel:visible(panel)?box(panel):null,controls};
 }.toString()+")()");
 const bounded=b=>b.left>=-2&&b.right<=width+2&&b.width>0;
 assert.equal(report.viewport,width,name+' viewport');
 assert(bounded(report.header)&&bounded(report.form)&&bounded(report.main),JSON.stringify({width,name,report}));
 assert(report.input.width>=48,JSON.stringify({width,name,report}));
 assert.deepEqual(report.overlaps,[],JSON.stringify({width,name,report}));
 assert(report.documentWidth<=width+2,JSON.stringify({width,name,report}));
 if(width>900)assert(report.sidebar.right<=report.main.left+2,JSON.stringify({width,name,report}));
 if(search){assert(report.panel&&bounded(report.panel)&&report.panel.top>=report.header.bottom-2,JSON.stringify({width,name,report}));}
 results.push({width,route:name,search,inputWidth:Math.round(report.input.width),documentWidth:report.documentWidth,overlapCount:report.overlaps.length});
}
async function selectFile(selector,name){
 const doc=await cdp.send('DOM.getDocument',{depth:-1});
 const node=await cdp.send('DOM.querySelector',{nodeId:doc.root.nodeId,selector});assert(node.nodeId,selector);
 await cdp.send('DOM.setFileInputFiles',{nodeId:node.nodeId,files:[path.join(playbackDir,name)]});
}
async function playbackTest(){
 await cdp.navigate(url+'#watch/1');
 await cdp.awaitValue("document.querySelector('#player')?.readyState>=2",60000,'native MP4 metadata');
 assert(Math.abs(await cdp.evaluate("document.querySelector('#player').duration")-12)<0.5);
 await selectFile('[data-subtitle-file]','metube-demo.srt');
 await cdp.awaitValue("document.querySelector('#player').textTracks[0]?.cues?.length===3",10000,'native SRT cues');
 await selectFile('[data-subtitle-file]','metube-demo.vtt');
 await cdp.awaitValue("document.querySelector('[data-subtitle-status]').textContent.includes('metube-demo.vtt')",10000,'native VTT');
 await cdp.fill('[data-subtitle-offset]','0.25');
 await cdp.awaitValue("Math.abs(document.querySelector('#player').textTracks[0].cues[0].startTime-0.75)<0.01",5000,'native cue shift');
 await cdp.evaluate("(()=>{const p=document.querySelector('#player');p.muted=true;const rate=document.querySelector('#playback-rate');rate.value='2';rate.dispatchEvent(new Event('change',{bubbles:true}));if(!p.loop)document.querySelector('[data-player-action=loop]').click();window.fixtureProbe={updates:0,wraps:0,errors:0,last:0};p.addEventListener('timeupdate',()=>{const t=p.currentTime;if(t<fixtureProbe.last-4)fixtureProbe.wraps++;fixtureProbe.last=t;fixtureProbe.updates++;});p.addEventListener('error',()=>fixtureProbe.errors++);})()");
 await cdp.evaluateAwait("document.querySelector('#player').play().then(()=>true)");
 await cdp.awaitValue("document.querySelector('#player').currentTime>1",15000,'native MP4 playing');
 await cdp.fill('#danmaku-input','Original fixture danmaku');await cdp.click('#danmaku-send');
 await cdp.awaitValue("document.querySelector('#danmaku-total')?.textContent==='1'",10000,'fixture danmaku submitted');
 const started=Date.now();await sleep(60000);
 const result=await cdp.evaluate("(()=>{const p=document.querySelector('#player');return {...fixtureProbe,paused:p.paused,rate:p.playbackRate,loop:p.loop,error:p.error?.code||0};})()");
 assert(result.wraps>=4&&result.updates>=20&&!result.paused&&result.rate===2&&result.loop&&!result.error&&!result.errors,JSON.stringify(result));
 const audio="document.querySelector('audio[data-cloud-music]')";
 const videoSources=new Set([await cdp.evaluate("document.querySelector('#player').currentSrc")]),audioSources=new Set();
 for(let i=0;i<3;i++){
  await cdp.evaluate("window.fixtureOldVideo=document.querySelector('#player');location.hash='#music'");
  await cdp.awaitValue("!!document.querySelector('[data-cloud-play]')",20000,'music route');
  assert(await cdp.evaluate("fixtureOldVideo.paused&&!fixtureOldVideo.hasAttribute('src')&&!document.querySelector('canvas.danmaku-canvas')"),'video teardown');
  await cdp.click('[data-cloud-play]');
  await cdp.awaitValue(audio+"?.readyState>=2",15000,'native WAV ready');
  assert(Math.abs(await cdp.evaluate(audio+".duration")-8)<0.5);
  const audioSource=await cdp.evaluate(audio+'.currentSrc');assert(new URL(audioSource).searchParams.has('playback'));assert(!audioSources.has(audioSource),'fresh audio selection URL');audioSources.add(audioSource);
  if(i===0){
   await selectFile('[data-lyrics-file]','metube-demo.lrc');
   await cdp.awaitValue("document.querySelector('[data-lyrics-status]').textContent.includes('3 行已载入')",10000,'LRC loaded');
   await cdp.evaluate("(()=>{const a="+audio+";a.pause();a.currentTime=3;})()");
   await cdp.awaitValue("document.querySelector('[data-lyrics-current]').textContent==='Timed text checkpoint'",10000,'LRC seek');
   await cdp.fill('[data-lyrics-delay]','0.25');
  }
  await cdp.evaluate("location.hash='#watch/1'");
  await cdp.awaitValue("document.querySelector('#player')?.readyState>=2",20000,'watch remount');
  const videoSource=await cdp.evaluate("document.querySelector('#player').currentSrc");assert(new URL(videoSource).searchParams.has('playback'));assert(!videoSources.has(videoSource),'fresh video mount URL');videoSources.add(videoSource);
  assert(await cdp.evaluate(audio+".paused&&!"+audio+".hasAttribute('src')"),'audio teardown');
  assert.equal(await cdp.evaluate("document.querySelectorAll('canvas.danmaku-canvas').length"),1);
 }
 assert.equal(danmaku[0].content,'Original fixture danmaku');assert(historyWrites>0);
 console.log('Real Edge original media fixture: '+JSON.stringify({elapsedMs:Date.now()-started,loop:result,routeCycles:3,danmaku:danmaku.length,historyWrites,fixture:'native decode; synthetic API; not physical GPU'}));
}
async function browserDemoTest(){
 browserDemoPhase=true;danmaku.length=0;
 await cdp.evaluate("location.hash='#home'");
 await cdp.awaitValue("!!document.querySelector('[data-demo-media]')",25000,'empty browser demo home');
 await cdp.evaluate("document.querySelector('[data-demo-media]').open=true");
 await cdp.click('[data-demo-generate]');
 await cdp.awaitValue("document.querySelectorAll('[data-demo-links] a[download]').length===5",25000,'five native browser-generated files');
 const generated=await cdp.evaluateAwait(`(async()=>{
  const entries=await Promise.all([...document.querySelectorAll('[data-demo-links] a[download]')].map(async a=>[a.download,new File([await (await fetch(a.href)).blob()],a.download)]));
  window.browserDemoFiles=Object.fromEntries(entries);
  const video=window.browserDemoFiles['metube-local-demo.webm'];
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await video.arrayBuffer())),n=>n.toString(16).padStart(2,'0')).join('');
  return {names:entries.map(e=>e[0]).sort(),size:video.size,hash};
 })()`);
 assert.deepEqual(generated.names,['metube-local-demo.lrc','metube-local-demo.srt','metube-local-demo.vtt','metube-local-demo.wav','metube-local-demo.webm']);
 assert(generated.size>0);
 const inject=async(selector,name)=>cdp.evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});const dt=new DataTransfer();dt.items.add(window.browserDemoFiles[${JSON.stringify(name)}]);input.files=dt.files;const count=input.files.length;input.dispatchEvent(new Event('change',{bubbles:true}));return count;})()`);
 // Native dialog focus restoration before import.
 await cdp.evaluate("window.demoImportTrigger=document.querySelector('[data-action=batch-import]');demoImportTrigger.focus();demoImportTrigger.click()");
 await cdp.awaitValue("document.querySelector('#batch-import-dialog').open",5000,'import dialog open');
 await cdp.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});
 await cdp.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});
 await cdp.awaitValue("!document.querySelector('#batch-import-dialog').open&&document.activeElement===demoImportTrigger",5000,'import Esc and focus return');
 async function importOnce(expected){
  await cdp.click('[data-action=batch-import]');
  await cdp.awaitValue("document.querySelector('#batch-import-dialog').open",5000,'import open');
  await cdp.evaluate("document.querySelector('#batch-import-category').value='1';document.querySelector('#batch-import-category').dispatchEvent(new Event('change'))");
  assert.equal(await inject('#batch-import-files','metube-local-demo.webm'),1);
  await cdp.click('#batch-import-submit');
  await cdp.awaitValue("document.querySelector('#batch-import-status').textContent.includes("+JSON.stringify(expected)+")&&!document.querySelector('#batch-import-close').disabled",20000,'import outcome');
  await cdp.click('#batch-import-close');
  await cdp.awaitValue("!document.querySelector('#batch-import-dialog').open",5000,'import close');
 }
 await importOnce('成功 1 个');
 assert.equal(generatedDigest,generated.hash);assert.equal(generatedVideo.length,generated.size);
 await cdp.awaitValue("!document.querySelector('.library-start')&&!!document.querySelector('a[href^=\"#watch/3\"]')",20000,'new media in home');
 await cdp.evaluate("location.hash='#watch/3'");
 await cdp.awaitValue("document.querySelector('#player')?.readyState>=2",20000,'browser-generated WebM native decode');
 assert.equal(await inject('[data-subtitle-file]','metube-local-demo.srt'),1);
 await cdp.awaitValue("document.querySelector('#player').textTracks[0]?.cues?.length===3",10000,'generated SRT parsed');
 await cdp.evaluateAwait("(()=>{const p=document.querySelector('#player');p.muted=true;return p.play().then(()=>true)})()");
 await cdp.awaitValue("document.querySelector('#player').currentTime>0.3",10000,'generated WebM playback');
 await cdp.fill('#danmaku-input','Generated WebM fixture');await cdp.click('#danmaku-send');
 await cdp.awaitValue("document.querySelector('#danmaku-total')?.textContent==='1'",10000,'generated video danmaku');
 await cdp.evaluate("location.hash='#uploads'");
 await cdp.awaitValue("!!document.querySelector('[data-action=batch-import]')",20000,'uploads route');
 await importOnce('重复跳过 1 个');
 assert.equal(importAttempts,2);assert.equal(danmaku[0].content,'Generated WebM fixture');
 console.log('Real Edge generated browser demo: '+JSON.stringify({files:5,videoBytes:generated.size,sha256Matched:true,imports:importAttempts,duplicates:1,danmaku:danmaku.length,fixture:'native browser encoding/decoding and real multipart UI; synthetic HTTP backend, not MySQL'}));
}
// Native browser recovery contracts. Oversize is metadata-only (no 1 GiB allocation);
 // connection and timeout are real XHR events against this disposable HTTP fixture.
async function recoveryMatrix(){
 recoveryPhase=true;await cdp.setViewport(1440,900);
 const wait=(expr,label)=>cdp.awaitValue(expr,12000,label);
 try{
  await route('home');
  await cdp.click('.library-start [data-action=upload]');
  await wait('document.querySelector("#upload-dialog").open','recovery upload dialog');
  const setFile=(selector,expr)=>cdp.evaluate("(()=>{const el=document.querySelector("+JSON.stringify(selector)+"),dt=new DataTransfer();dt.items.add("+expr+");el.files=dt.files;el.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await setFile('#video-file',"new File(['not video'],'fixture.txt',{type:'text/plain'})");
  await wait("document.querySelector('#upload-error').textContent.includes('MP4')&&document.querySelector('#video-file').files.length===0",'unsupported upload rejected');
  assert.equal(await cdp.evaluate("document.querySelector('#upload-title').value"),'','rejected file must not set title');
  // Only override the size property as the change handler reads it. No bytes are sent.
  await cdp.evaluate("(()=>{const input=document.querySelector('#video-file'),file=new File(['x'],'huge.webm',{type:'video/webm'});Object.defineProperty(file,'size',{value:1073741825});Object.defineProperty(input,'files',{configurable:true,get:()=>[file]});try{input.dispatchEvent(new Event('change',{bubbles:true}));}finally{delete input.files;}})()");
  await wait("document.querySelector('#upload-error').textContent.includes('1 GB')&&document.querySelector('#video-file').files.length===0",'oversize upload rejected');
  await setFile('#video-file',"new File([],'empty.webm',{type:'video/webm'})");
  await wait("document.querySelector('#upload-error').textContent.includes('为空')&&document.querySelector('#video-file').files.length===0",'empty upload rejected');
  assert.equal(uploadRequests,0,'validation does not upload');
  await setFile('#cover-input',"new File([Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='),x=>x.charCodeAt(0))],'fixture.png',{type:'image/png'})");
  await setFile('#video-file',"new File([new Uint8Array([26,69,223,163,1,2,3,4])],'fixture.webm',{type:'video/webm'})");
  await cdp.fill('#upload-title','Recovery draft');
  await cdp.evaluate("document.querySelector('#upload-category').value='1';document.querySelector('#upload-category').dispatchEvent(new Event('change',{bubbles:true}));");
  await cdp.click('.stepper__segment[data-step="3"]');
  await wait("window.meTubeStepper.step===3&&!document.querySelector('#upload-submit').disabled",'ready to submit draft');
  // Capture only this fixture's native XHR. Shorten timeout after send for the timeout case.
  await cdp.evaluate("(()=>{const original=XMLHttpRequest.prototype.open,send=XMLHttpRequest.prototype.send;window.fixtureRestoreOpen=()=>{XMLHttpRequest.prototype.open=original;XMLHttpRequest.prototype.send=send;};XMLHttpRequest.prototype.open=function(method,url,...rest){if(method==='POST'&&String(url).endsWith('/api/videos')){window.fixtureUploadXHR=this;for(const type of ['error','timeout'])this.addEventListener(type,()=>window.fixtureUploadEvents.push(type));}return original.call(this,method,url,...rest);};XMLHttpRequest.prototype.send=function(...args){if(this===window.fixtureUploadXHR)window.fixtureUploadSends++;return send.apply(this,args);};})()");
  for(const failure of ['disconnect','timeout']){
   uploadFailure=failure;uploadRequests=0;
   await cdp.evaluate("window.fixtureUploadEvents=[];window.fixtureUploadSends=0;window.fixtureUploadXHR=null;document.querySelector('#upload-submit').click();if(!fixtureUploadXHR)throw Error('upload did not start');"+(failure==='timeout'?'fixtureUploadXHR.timeout=800;':''));
   await wait("document.querySelector('#upload-error').textContent.includes('保存结果不确定')&&!document.querySelector('#upload-submit').disabled",'upload uncertain '+failure);
   assert.deepEqual(await cdp.evaluate('fixtureUploadEvents'),[failure==='timeout'?'timeout':'error']);
   assert(await cdp.evaluate("document.querySelector('#upload-dialog').open&&document.querySelector('#upload-title').value==='Recovery draft'&&document.querySelector('#video-file').files.length===1"),'draft retained '+failure);
   assert.equal(await cdp.evaluate('fixtureUploadSends'),1,'one application XHR send '+failure);
   assert.equal(uploadRequests,1,'one server request after headers or timeout '+failure);
   uploadResponse?.destroy();uploadResponse=null;
  }
  await cdp.evaluate("fixtureRestoreOpen();document.querySelector('#upload-dialog').close()");
  await sleep(150);
  await cdp.click('.library-start [data-action=upload]');
  await wait("document.querySelector('#upload-dialog').open&&document.querySelector('#upload-progress').hidden&&document.querySelector('#upload-error').textContent===''",'fresh upload clears prior failure');
  await cdp.evaluate("document.querySelector('#upload-dialog').close()");
  await cdp.evaluate("location.hash='#search?keyword=fixture-no-match&kind=all'");
  await wait("!!document.querySelector('[data-search-browse-default]')&&document.querySelector('.media-search-empty').textContent.includes('没有匹配')",'no search matches');
  await cdp.click('[data-search-browse-default]');
  await wait("location.hash==='#library'&&document.body.dataset.page==='library'&&!document.querySelector('.media-search')",'default video list link');
  await cdp.evaluate("location.hash='#search?keyword=&kind=all'");
  await wait("!!document.querySelector('[data-media-search]')&&!!document.querySelector('[data-search-browse-default]')",'blank search state');
  await cdp.evaluate("document.querySelector('[data-media-search]').requestSubmit()");
  await wait("location.hash==='#library'&&document.body.dataset.page==='library'&&!document.querySelector('.media-search')",'blank search submits to default library');
  await cdp.fill('#search-input','');await cdp.evaluate("document.querySelector('#search-form').requestSubmit()");
  assert.equal(await cdp.evaluate('location.hash'),'#library','blank header search');
  console.log('Real Edge recovery matrix: invalid/empty/oversize upload, native XHR error and timeout, no automatic retry, draft retained, reopen clears status, no-match/blank search returns to library.');
 }finally{
  uploadResponse?.destroy();uploadResponse=null;recoveryPhase=false;
  await cdp.evaluate('window.fixtureRestoreOpen?.()').catch(()=>{});
 }
}

async function dialogMatrix(){
 dialogPhase=true;await cdp.setViewport(1440,900);
 await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'},{name:'forced-colors',value:'active'}]});
 const checks=[];
 const q=JSON.stringify;
 const wait=async(expr,label)=>cdp.awaitValue(expr,10000,label);
 async function key(name,code){
  const physical=name==='Space'?'Space':name,key=name==='Space'?' ':name;
  const text=name==='Enter'?'\r':name==='Space'?' ':'';
  const event={key,code:physical,windowsVirtualKeyCode:code,nativeVirtualKeyCode:code};
  // Chromium needs the character payload on keyDown for native button activation.
  await cdp.send('Input.dispatchKeyEvent',{...event,type:text?'keyDown':'rawKeyDown',...(text?{text,unmodifiedText:text}:{})});
  await cdp.send('Input.dispatchKeyEvent',{...event,type:'keyUp'});
 }
 async function clickOutside(){for(const type of ['mousePressed','mouseReleased'])await cdp.send('Input.dispatchMouseEvent',{type,x:5,y:5,button:'left',clickCount:1});}
 async function go(hash,selector){
  await cdp.evaluate('location.hash='+q(hash));
  try{await wait('!!document.querySelector('+q(selector)+')&&location.hash==='+q(hash),'dialog route '+hash);}
  catch(error){
   let state={route:'unavailable',dialogs:[],recentErrors:recentBrowserErrors.slice(-5)};
   try{state=await cdp.evaluate("(()=>({route:location.hash,dialogs:[...document.querySelectorAll('dialog,[role=dialog],[aria-modal=true]')].map(d=>({tag:d.tagName,id:d.id||'',open:d.open??d.getAttribute('aria-hidden')!=='true',label:d.getAttribute('aria-label')||d.getAttribute('aria-labelledby')||''})),recentErrors:"+JSON.stringify(recentBrowserErrors.slice(-5))+"}))()");}catch{}
   throw new Error(error.message+'; browser state='+JSON.stringify(state));
  }
 }
 async function open(trigger,id,nativeMenu=false){
  await wait('!!document.querySelector('+q(trigger)+')','trigger '+id);
  if(nativeMenu){
   // Real keyboard activation of the persistent summary, then the menu item.
   await cdp.evaluate("(()=>{const t=document.querySelector("+q(trigger)+"),d=t.closest('details');if(!d)throw Error('missing menu');window.dialogTrigger=t;window.dialogReturn=d.querySelector('summary');window.dialogMenu=d;dialogReturn.focus();})()");
   if(!await cdp.evaluate('dialogMenu.open')){
    await cdp.evaluate("window.fixtureMenuToggled=false;dialogMenu.addEventListener('toggle',()=>{fixtureMenuToggled=dialogMenu.open},{once:true})");
    await key('Space',32);
    await wait('dialogMenu.open&&fixtureMenuToggled','native menu toggle completed '+id);
   }
   await wait('dialogMenu.open&&dialogTrigger.getClientRects().length>0&&(dialogTrigger.focus(),document.activeElement===dialogTrigger)','native menu item focused '+id);
   await key('Enter',13);
  }else{
   await cdp.evaluate("(()=>{const t=document.querySelector("+q(trigger)+");const d=t.closest('details');if(d)d.open=true;t.focus();window.dialogTrigger=t;window.dialogReturn=d?.querySelector('summary')||t;t.click();})()");
  }
  await wait('document.querySelector('+q(id)+').open','open '+id);
  assert(await cdp.evaluate('document.querySelector('+q(id)+').contains(document.activeElement)'),'initial focus '+id);
  await key('Tab',9);
  assert(await cdp.evaluate("(()=>{const el=document.activeElement;return matchMedia('(forced-colors: active)').matches&&document.querySelector("+q(id)+").contains(el)&&el.matches(':focus-visible')&&getComputedStyle(el).outlineStyle!=='none'&&parseFloat(getComputedStyle(el).outlineWidth)>=2})()"),'forced colors focus '+id);
 }
 async function cancel(id){
  await clickOutside();assert(await cdp.evaluate('document.querySelector('+q(id)+').open'),'outside click '+id);
  // A closed menu's item is no longer focusable: the exact summary must receive focus.
  try{
   await key('Escape',27);
   await wait('!document.querySelector('+q(id)+').open&&((dialogReturn!==dialogTrigger&&!dialogReturn.closest("details").open)?document.activeElement===dialogReturn:(document.activeElement===dialogTrigger||document.activeElement===dialogReturn))','Escape focus '+id);
  }catch(error){
   console.log('Escape focus diagnostic '+id+': '+JSON.stringify(await cdp.evaluate("({active:document.activeElement?.outerHTML.slice(0,350),triggerConnected:dialogTrigger.isConnected,returnConnected:dialogReturn.isConnected,menuOpen:dialogReturn.closest('details')?.open,open:document.querySelector("+q(id)+").open,busy:document.querySelector("+q(id)+").getAttribute('aria-busy')})")));throw error;
  }
 }
 function hold(route,method){assert.equal(held,null);held={route,method,response:null};heldCount=0;}
 async function waitHeld(){const end=Date.now()+10000;while(Date.now()<end){if(held?.response)return;await sleep(100);}throw Error('fixture mutation was not sent: '+held?.route);}
 function release(status=503){const res=held?.response;assert(res,'no held fixture request');held=null;res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify({message:'Fixture mutation rejected'}));}
 async function busy(id,trigger,endpoint,method,submit){
  hold(endpoint,method);
  if(id==='#follower-dialog'){
   await cdp.evaluate("(()=>{const el=document.querySelector("+q(submit)+");window.fixtureFollowerClicks=[];el.addEventListener('click',event=>fixtureFollowerClicks.push({trusted:event.isTrusted,detail:event.detail}),{once:true});el.focus();})()");
   assert(await cdp.evaluate('document.activeElement===document.querySelector('+q(submit)+')'),'native follower submit focused');
   await key('Enter',13);
  }else await cdp.click(submit);
  await waitHeld();
  if(id==='#follower-dialog')assert.deepEqual(await cdp.evaluate('fixtureFollowerClicks'),[{trusted:true,detail:0}],'one trusted native follower submit');
  await wait('document.querySelector('+q(id)+').getAttribute("aria-busy")==="true"','busy '+id);
  assert(await cdp.evaluate('document.querySelector('+q(submit)+').disabled'),'save lock '+id);
  await cdp.click(submit);await key('Escape',27);await clickOutside();
  assert(await cdp.evaluate('document.querySelector('+q(id)+').open'),'busy modal must not close '+id);
  assert.equal(heldCount,1);release();await wait('document.querySelector('+q(id)+').getAttribute("aria-busy")!=="true"&&!document.querySelector('+q(submit)+').disabled','unlock '+id);
  if(id==='#follower-dialog'){
   assert(await cdp.evaluate("dialogReturn.matches('summary')&&!dialogReturn.closest('details').open"),'follower menu closes while modal owns focus');
   assert(await cdp.evaluate("document.querySelector('#follower-error').textContent.includes('Fixture mutation rejected')"),'503 failure shown before Escape');
  }
  await cancel(id);checks.push({id,forcedColors:true,backdrop:true,busy:true,escapeFocus:true});
 }
 try{
  await go('#playlists','#main [data-action=playlist-create]');
  await open('#main [data-action=playlist-create]','#playlist-dialog');await cdp.fill('#playlist-form [name=name]','Draft fixture');
  await busy('#playlist-dialog','#main [data-action=playlist-create]','playlists','POST','#playlist-form button');
  await go('#watch/1','#main .watch-actions [data-action=playlist-add]');
  await open('#main .watch-actions [data-action=playlist-add]','#playlist-picker');
  await busy('#playlist-picker','#main .watch-actions [data-action=playlist-add]','playlists/4/videos/1','PUT','#playlist-picker [data-action=playlist-pick]');
  await go('#playlist/4','#main [data-action=playlist-browse-add]');
  await open('#main [data-action=playlist-browse-add]','#playlist-source-dialog');
  await wait('!!document.querySelector("#playlist-source-list input[type=checkbox]")','source candidates');
  await cdp.click('#playlist-source-list input[type=checkbox]');
  await busy('#playlist-source-dialog','#main [data-action=playlist-browse-add]','playlists/4/videos','PUT','#playlist-source-submit');
  await open('#main [data-action=playlist-delete]','#confirm-dialog');await cancel('#confirm-dialog');
  // Exercise both physical keyboard activation paths, not HTMLElement.click().
  for(const [name,code] of [['Enter',13],['Space',32]]){
   await open('#main [data-action=playlist-delete]','#confirm-dialog');hold('playlists/4','DELETE');
   await cdp.evaluate("(()=>{window.fixtureConfirmEvents=[];const ok=document.querySelector('#confirm-ok');ok.addEventListener('click',e=>fixtureConfirmEvents.push({trusted:e.isTrusted,detail:e.detail}),{once:true});ok.focus();})()");
   assert(await cdp.evaluate("document.activeElement===document.querySelector('#confirm-ok')&&!document.activeElement.disabled"),'confirm focused '+name);
   await key(name,code);
   try{await waitHeld();}catch(error){console.log('Native confirm diagnostic '+name+': '+JSON.stringify(await cdp.evaluate("({clicks:fixtureConfirmEvents,open:document.querySelector('#confirm-dialog').open,active:document.activeElement?.id,disabled:document.querySelector('#confirm-ok').disabled})")));throw error;}
   assert.deepEqual(await cdp.evaluate('fixtureConfirmEvents'),[{trusted:true,detail:0}],'one native activation '+name);
   await wait('!document.querySelector("#confirm-dialog").open&&dialogTrigger.disabled&&dialogTrigger.getAttribute("aria-busy")==="true"','confirmed mutation lock '+name);
   await cdp.evaluate('dialogTrigger.click()');assert.equal(heldCount,1);release();
   await wait('!dialogTrigger.disabled','confirmation failure unlock '+name);
   console.log('Native keyboard confirmation passed: '+name);
  }
  checks.push({id:'#confirm-dialog',forcedColors:true,backdrop:true,busy:true,escapeFocus:true,keyboard:['Enter','Space']});
  await go('#admin?tab=categories','#main [data-action=category-add]');
  await open('#main [data-action=category-add]','#category-dialog');await cdp.fill('#category-form [name=name]','Fixture category');
  await busy('#category-dialog','#main [data-action=category-add]','admin/categories','POST','#category-form button');
  await go('#admin?tab=users','#main [data-action=user-followers]');
  await open('#main [data-action=user-followers]','#follower-dialog',true);await cdp.fill('#follower-count','5');
  await busy('#follower-dialog','#main [data-action=user-followers]','admin/users/2/followers','PUT','#follower-form button');
  // Reopen from the same native menu and close through its actual close button.
  // No mutation is expected, and the original summary must receive focus again.
  await open('#main [data-action=user-followers]','#follower-dialog',true);
  try{
   await cdp.evaluate("(()=>{const d=document.querySelector('#follower-dialog'),b=d.querySelector('[data-close=follower-dialog]');window.followerCloseTrace=[];window.followerCloseButton=b;for(const type of ['keydown','keyup','click','cancel','close','focusin','focusout'])d.addEventListener(type,e=>{if(followerCloseTrace.length<40)followerCloseTrace.push({type:e.type,key:e.key,trusted:e.isTrusted,target:e.target.id||e.target.getAttribute('data-close')||e.target.tagName,active:document.activeElement?.id||document.activeElement?.tagName,open:d.open,busy:d.getAttribute('aria-busy')})},{capture:true});b.focus()})()");
   await wait("document.activeElement===followerCloseButton&&!followerCloseButton.disabled&&document.querySelector('#follower-dialog').open&&!scopedDialogs.busy('follower-dialog')",'follower close button ready');
   await key('Space',32);
   await wait("!document.querySelector('#follower-dialog').open&&document.activeElement===dialogReturn&&!dialogMenu.open&&!scopedDialogs.get('follower-dialog')",'follower close button focus and record cleanup');
   assert.equal(await cdp.evaluate("followerCloseTrace.filter(e=>e.type==='click'&&e.target==='follower-dialog'&&e.trusted).length"),1,'exactly one trusted follower close activation');
  }catch(error){
   console.log('Follower close diagnostic: '+JSON.stringify(await cdp.evaluate("(()=>{const d=document.querySelector('#follower-dialog'),r=scopedDialogs.get('follower-dialog'),a=document.activeElement;return {open:d.open,busy:d.getAttribute('aria-busy'),record:r?{locked:r.locked,returnMatches:r.returnTarget===dialogReturn,triggerMatches:r.trigger===dialogTrigger}:null,active:a?.outerHTML.slice(0,350),returnConnected:dialogReturn.isConnected,menuOpen:dialogMenu.open,buttonDisabled:followerCloseButton.disabled,trace:followerCloseTrace}})()")));throw error;
  }
  assert.equal(heldCount,1,'reopen and close must not submit another mutation');
  checks.at(-1).nativeMenu=true;checks.at(-1).nativeSubmit=true;checks.at(-1).closeButtonFocus=true;
  // Stale route response must not sign out or close a newer modal.
  await go('#playlists','#main [data-action=playlist-create]');
  await open('#main [data-action=playlist-create]','#playlist-dialog');await cdp.fill('#playlist-form [name=name]','Abandoned fixture');
  hold('playlists','POST');await cdp.click('#playlist-form button');await waitHeld();
  await go('#admin?tab=categories','#main [data-action=category-add]');
  assert(await cdp.evaluate('!document.querySelector("#playlist-dialog").open'),'old modal invalidated');
  await open('#main [data-action=category-add]','#category-dialog');release(401);await sleep(500);
  assert(await cdp.evaluate('document.querySelector("#category-dialog").open&&!document.querySelector("#shell").hidden'),'stale 401 isolated');await cancel('#category-dialog');
  await cdp.evaluate("window.dialogTrigger=document.querySelector('#visual-toggle');dialogTrigger.focus();dialogTrigger.click()");
  await wait('!document.querySelector("#visual-panel").hidden&&document.querySelector("#visual-panel").contains(document.activeElement)','visual panel initial focus');await key('Tab',9);
  try{await wait("document.querySelector('#visual-panel').contains(document.activeElement)&&document.activeElement.matches(':focus-visible')&&getComputedStyle(document.activeElement).outlineStyle!=='none'&&parseFloat(getComputedStyle(document.activeElement).outlineWidth)>=2",'visual forced-colors focus');}
  catch(error){console.log('Visual focus diagnostic: '+JSON.stringify(await cdp.evaluate("({active:document.activeElement?.outerHTML.slice(0,250),panelHidden:document.querySelector('#visual-panel').hidden,outline:getComputedStyle(document.activeElement).outline})")));throw error;}
  await key('Escape',27);await wait('document.querySelector("#visual-panel").hidden&&document.activeElement===dialogTrigger','visual Escape focus');
  checks.push({id:'#visual-panel',forcedColors:true,escapeFocus:true,busy:'not applicable; immediate preferences'});
  assert(fixtureSignedIn,'diagnostics requires signed-in admin fixture');
  await cdp.evaluate("location.hash='#admin?tab=overview'");
  await wait("location.hash==='#admin?tab=overview'&&!!document.querySelector('a[href=\\\"#admin?tab=diagnostics\\\"]')",'admin overview tab');
  assert.equal(await cdp.click('a[href="#admin?tab=diagnostics"]'),'clicked','navigate from admin overview');
  await wait("location.hash==='#admin?tab=diagnostics'&&!!document.querySelector('section[aria-label=\\\"运行自检\\\"] table.admin-table tbody tr')",'admin diagnostics table');
  const diagnostics=await cdp.evaluate("(()=>({text:document.querySelector('section[aria-label=\\\"运行自检\\\"]')?.innerText||'',html:document.querySelector('section[aria-label=\\\"运行自检\\\"]')?.outerHTML||'',copy:[...document.querySelectorAll('section[aria-label=\\\"运行自检\\\"] [data-diagnostics-copy]')].map(e=>({text:e.innerText,disabled:e.disabled}))}))()");
  assert(diagnostics.text.includes('数据库连接')&&diagnostics.text.includes('已连接')&&diagnostics.text.includes('全库启用番剧规则'),'diagnostics redacted cards and summary');
  assert(!/([A-Za-z]:\\|DO_NOT_RENDER_FIXTURE_SECRET|password\s*[:=])/i.test(diagnostics.html),'diagnostics DOM leaked drive or credential');
  assert.equal(diagnostics.copy.length,1,'one diagnostics summary copy control');
  await cdp.send('Browser.grantPermissions',{origin:new URL(url).origin,permissions:['clipboardReadWrite','clipboardSanitizedWrite']});
  await cdp.send('Page.bringToFront');
  await wait('document.hasFocus()','diagnostics document focused');
  await cdp.click('[data-diagnostics-copy]');
  await wait("document.querySelector('[data-diagnostics-copy-status]')?.textContent==='摘要已复制'",'diagnostics summary copied');
  const copied=await cdp.evaluateAwait('navigator.clipboard.readText()');
  const summaryLines=copied.split(/\r?\n/);
  assert.equal(summaryLines[0],'运行自检','summary heading');
  assert(summaryLines.includes('数据库连接: 已连接')&&summaryLines.includes('全库启用番剧规则: 3'),'structured diagnostic lines');
  assert.equal(summaryLines.length,12,'summary line count');
  assert(!/复制诊断摘要|摘要已复制|返回系统统计/.test(copied),'clipboard excludes actions');
  assert(!/([A-Za-z]:\\|DO_NOT_RENDER_FIXTURE_SECRET|password\s*[:=])/i.test(copied),'copied summary leaked local path or credential');
  checks.push({id:'#admin?tab=diagnostics',redacted:true,copyControlPresent:true,clipboardVerified:true});
  await cdp.click('#user-button');await cdp.click('#account-menu [data-action=logout]');
  await wait('!document.querySelector("#auth-page").hidden','signed out');
  await wait("[...document.querySelectorAll('.entry-cta--primary,[data-entry-open=login]')].some(x=>x.getClientRects().length)",'entry trigger');
  await cdp.evaluate("window.dialogTrigger=[...document.querySelectorAll('.entry-cta--primary,[data-entry-open=login]')].find(x=>x.getClientRects().length);dialogTrigger.focus();dialogTrigger.click()");
  await wait('!document.querySelector("#entry-panel").hidden','entry drawer');
  await key('Tab',9);assert(await cdp.evaluate("document.querySelector('#entry-panel').contains(document.activeElement)&&document.activeElement.matches(':focus-visible')&&getComputedStyle(document.activeElement).outlineStyle!=='none'"),'entry focus');
  await cdp.fill('#auth-form [name=username]','fixture_user');await cdp.fill('#auth-form [name=password]','fixture_pass_123');
  await cdp.click('#entry-panel-scrim');assert(await cdp.evaluate("!document.querySelector('#entry-panel').hidden&&document.querySelector('#auth-form [name=username]').value==='fixture_user'"),'dirty entry scrim');
  hold('auth/login','POST');await cdp.click('#auth-submit');await waitHeld();
  await key('Escape',27);await cdp.click('#entry-panel-scrim');
  assert(await cdp.evaluate("!document.querySelector('#entry-panel').hidden&&document.querySelector('#auth-submit').disabled"),'entry busy');
  await cdp.click('#auth-submit');assert.equal(heldCount,1);release();
  await wait('!document.querySelector("#auth-submit").disabled','entry unlock');await key('Escape',27);
  await wait('document.querySelector("#entry-panel").hidden&&document.activeElement===dialogTrigger','entry focus return');
  checks.push({id:'#entry-panel',forcedColors:true,backdrop:true,busy:true,escapeFocus:true});
  assert.equal(checks.length,9);console.log('Real Edge dialog matrix: '+JSON.stringify({checks,staleRoute401Isolated:true,fixture:'native browser; controlled HTTP responses; no physical GPU claim'}));
 }finally{
  if(held?.response){held.response.writeHead(503);held.response.end('{}');held=null;}
  dialogPhase=false;
 }
}

async function entryGridMatrix(){
 const errorsBefore=totalBrowserErrors;
 const wait=(expr,timeout,label)=>cdp.awaitValue(expr,timeout,label);
 async function sampleWipe(triggerExpr,expectedCaption,tag,{expectFallback=false}={}){
  await cdp.evaluate(`(()=>{
   window.__entryProbe={samples:[],deltas:[],lastFrame:0,raf:0,active:true};
   const p=window.__entryProbe;
   const track=ts=>{
    if(p.lastFrame)p.deltas.push(ts-p.lastFrame);
    p.lastFrame=ts;
    const w=document.querySelector('#entry-stage .entry-wipe');
    const c=w?.querySelector('.entry-wipe__canvas');
    let filled=0,cream=0;
    if(c){
     const ctx=c.getContext('2d');
     const d=ctx.getImageData(0,0,c.width,c.height).data;
     for(let i=0;i<d.length;i+=4){
      if(d[i+3]>0){filled++;if(d[i]===253&&d[i+1]===246&&d[i+2]===231)cream++;}
     }
    }
    const imgs=[...(w?.querySelectorAll('.entry-wipe__plate img')||[])];
    p.samples.push({t:Math.round(performance.now()-p.start),hasWipe:!!w,state:w?.getAttribute('data-wipe-state')||null,w:c?.width||0,h:c?.height||0,render:c?getComputedStyle(c).imageRendering:null,filled,cream,plates:imgs.length,decoded:imgs.every(i=>i.complete&&i.naturalWidth>0),caption:document.querySelector('.entry-controls__count')?.textContent});
    if(p.active)p.raf=requestAnimationFrame(track);
   };
   p.start=performance.now();
   p.raf=requestAnimationFrame(track);
   ${triggerExpr};
  })()`);
  // The caption can commit before React mounts the wipe.
  await wait("window.__entryProbe.samples.some(s=>s.hasWipe)&&!document.querySelector('#entry-stage .entry-wipe')&&document.querySelector('.entry-controls__count')?.textContent==="+JSON.stringify(expectedCaption),8000,tag+' wipe settle');
  const data=await cdp.evaluate('(()=>{window.__entryProbe.active=false;cancelAnimationFrame(window.__entryProbe.raf);return window.__entryProbe;})()');
  const mounted=data.samples.filter(s=>s.hasWipe);
  assert(mounted.length>=4,tag+' observed wipe frames');
  assert.equal(mounted[0].w,22,tag+' width 22');assert.equal(mounted[0].h,22,tag+' height 22');
  assert.equal(mounted[0].render,'pixelated',tag+' pixelated scaling');
  assert(mounted.some(s=>s.state==='outgoing'&&s.filled>0&&s.cream===s.filled),tag+' #fdf6e7 cover pixels');
  if(expectFallback){
   assert(mounted.some(s=>s.state==='fallback'&&s.plates===1&&s.decoded),tag+' fallback kept valid decoded outgoing plate');
   assert(!mounted.some(s=>s.state==='incoming'),tag+' failed plate never switched to incoming');
  }else{
   assert(mounted.some(s=>s.state==='incoming'&&s.plates===1&&s.decoded),tag+' incoming decoded before reveal');
   assert(mounted.some(s=>s.state==='incoming'&&s.filled===0),tag+' idle hold with cleared canvas');
  }
  const sorted=[...data.deltas].sort((a,b)=>a-b),q=p=>Math.round((sorted[Math.min(sorted.length-1,Math.floor(sorted.length*p))]||0)*100)/100;
  return {tag,frames:data.samples.length,heldAfterCoverMs:Math.max(...mounted.filter(s=>s.state==='outgoing'&&s.filled===484).map(s=>s.t),0),p50Ms:q(.5),p95Ms:q(.95),maxMs:q(1),note:'browser rAF observation; not physical 120/240Hz hardware verification'};
 }
 try{
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'},{name:'forced-colors',value:'none'}]});
  await cdp.setViewport(1440,900);
  await wait("!document.querySelector('#auth-page').hidden&&document.querySelector('#entry-panel').hidden&&!document.querySelector('.entry-root')?.classList.contains('is-reduced')&&!!document.querySelector('.entry-bg.is-on img')?.complete",10000,'entry stage ready for grid matrix');
  const desktopNext=await sampleWipe("document.querySelector('[aria-label=\"下一张场景\"]').click()",'02 / 30','desktop-next');
  await cdp.click('.entry-controls__film');
  await wait("document.querySelectorAll('.entry-strip__item').length===30",5000,'entry film strip open');
  const stripJump=await sampleWipe("document.querySelectorAll('.entry-strip__item')[11].click()",'12 / 30','desktop-strip-12');
  // Rapid repeated clicks replace prior wipe generation and leave one clean caption and zero lingering canvases.
  await cdp.evaluate("document.querySelector('[aria-label=\"下一张场景\"]').click();setTimeout(()=>document.querySelector('[aria-label=\"下一张场景\"]').click(),50)");
  await wait("!document.querySelector('#entry-stage .entry-wipe')&&document.querySelector('.entry-controls__count')?.textContent==='14 / 30'",6000,'rapid jump settled');
  // Slow incoming image (>340ms cover): verify full 484-cell opaque cover holds cleanly past 450ms until decoded!
  entrySlowSlug='nagisa-tomoya';
  await cdp.click('.entry-controls__film');
  await wait("document.querySelectorAll('.entry-strip__item').length===30",5000,'strip open for slow load');
  const slowLoad=await sampleWipe("document.querySelectorAll('.entry-strip__item')[24].click()",'25 / 30','slow-delayed-25');
  assert(slowLoad.heldAfterCoverMs>=450,'slow delayed incoming held full opaque cover past 340ms: '+JSON.stringify(slowLoad));
  entrySlowSlug='';
  // Failed incoming image (404 on unpreloaded far index 29): verify safe fallback without blank or incoming swap!
  entryFailSlug='mei-frame';allowEntry404=true;
  await cdp.click('.entry-controls__film');
  await wait("document.querySelectorAll('.entry-strip__item').length===30",5000,'strip open for failed load');
  const failedFallback=await sampleWipe("document.querySelectorAll('.entry-strip__item')[29].click()",'30 / 30','failed-fallback-30',{expectFallback:true});
  entryFailSlug='';allowEntry404=false;
  await cdp.setViewport(390,844);
  await wait("innerWidth===390&&[...document.querySelectorAll('.entry-bg.is-on img')].some(img=>img.complete&&img.naturalWidth>0)",5000,'mobile entry plate ready');
  const mobileNext=await sampleWipe("document.querySelector('[aria-label=\"下一张场景\"]').click()",'01 / 30','mobile-next');
  // Reduced motion cancels an in-flight wipe cleanly without stale canvas.
  await cdp.click('[aria-label="下一张场景"]');
  await wait("!!document.querySelector('#entry-stage .entry-wipe__canvas')",3000,'in-flight wipe mounted');
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'},{name:'forced-colors',value:'none'}]});
  await wait("!document.querySelector('#entry-stage .entry-wipe')&&document.querySelector('.entry-controls__count')?.textContent==='02 / 30'",5000,'reduced-motion cancelled wipe');
  assert.equal(totalBrowserErrors,errorsBefore,'zero console/page errors during entryGridMatrix (monotonic count)');
  console.log('Real Edge entryGridMatrix: '+JSON.stringify({desktopNext,stripJump,slowLoad,failedFallback,mobileNext,rapidJumpSettled:'14 / 30',reducedMotionCancelled:true,monotonicErrorGuard:true}));
 }finally{
  entrySlowSlug='';entryFailSlug='';allowEntry404=false;
  await cdp.setViewport(1440,900).catch(()=>{});
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'},{name:'forced-colors',value:'none'}]}).catch(()=>{});
 }
}

async function depthCarouselMatrix(){
 const errorsBefore=totalBrowserErrors;
 const wait=(expr,timeout,label)=>cdp.awaitValue(expr,timeout,label);
 async function pressKey(key,code,vk){
  await cdp.send('Input.dispatchKeyEvent',{type:'rawKeyDown',key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});
  await cdp.send('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});
 }
 const getState=(kind='video')=>cdp.evaluate('('+function(k){
  const b=document.querySelector('.depth-browser[data-depth-kind="'+k+'"]');
  const dc=b?.querySelector('.depth-carousel');
  const cards=[...(dc?.querySelectorAll('.depth-carousel__card')||[])];
  const activeIdx=cards.findIndex(c=>c.getAttribute('aria-hidden')==='false');
  const rect=dc?.getBoundingClientRect();
  return {
   cards:cards.length,
   activeIdx,
   count:b?.querySelector('.depth-count')?.textContent||'',
   perspective:dc?.style.getPropertyValue('--dc-perspective')||'',
   secondTransform:cards[1]?.style.transform||'',
   secondFilter:cards[1]?.style.filter||'',
   rect:rect?{left:rect.left,top:rect.top,width:rect.width,height:rect.height}:null,
   picsum:[...document.querySelectorAll('.depth-carousel img')].some(i=>i.src.includes('picsum'))
  };
 }.toString()+')('+JSON.stringify(kind)+')');
 try{
  depthPhase=true;fixtureSignedIn=true;
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'},{name:'forced-colors',value:'none'}]});
  await cdp.setViewport(1440,900);
  await cdp.navigate(url+'?depth=1#home');
  await wait("document.body?.dataset?.page==='home'&&document.querySelectorAll('.depth-browser[data-depth-kind=\"video\"] .depth-carousel__card').length===4",20000,'depth video carousel ready');
  await sleep(300);
  const initial=await getState('video');
  assert.equal(initial.cards,4);assert.equal(initial.activeIdx,0);assert.equal(initial.count,'01 / 04');
  assert.equal(initial.perspective,'1400px');assert.equal(initial.picsum,false,'no external picsum URLs');
  assert.match(initial.secondTransform,/translateX\(90(?:\.00)?px\) translateZ\(-220(?:\.00)?px\) rotateY\(22(?:\.000)?deg\)/);
  assert.match(initial.secondFilter,/brightness\(0\.80*\) blur\(1\.50*px\)/);

  // Arrow transition + browser rAF cadence observation
  await cdp.evaluate("(()=>{window.__depthProbe={deltas:[],last:0,active:true,raf:0};const p=window.__depthProbe;const tick=ts=>{if(p.last)p.deltas.push(ts-p.last);p.last=ts;if(p.active)p.raf=requestAnimationFrame(tick);};p.raf=requestAnimationFrame(tick);document.querySelector('.depth-browser[data-depth-kind=\"video\"] .depth-carousel__arrow--next').click();})()");
  await wait("document.querySelector('.depth-browser[data-depth-kind=\"video\"] .depth-count')?.textContent==='02 / 04'",5000,'depth arrow next');
  await sleep(800);
  const deltas=await cdp.evaluate("(()=>{window.__depthProbe.active=false;cancelAnimationFrame(window.__depthProbe.raf);return window.__depthProbe.deltas;})()");

  // Keyboard End / Home / ArrowRight on focused carousel
  await cdp.evaluate("document.querySelector('.depth-browser[data-depth-kind=\"video\"] .depth-carousel').focus()");
  await pressKey('End','End',35);
  await wait("document.querySelector('.depth-browser[data-depth-kind=\"video\"] .depth-count')?.textContent==='04 / 04'",5000,'depth keyboard End');
  await pressKey('Home','Home',36);
  await wait("document.querySelector('.depth-browser[data-depth-kind=\"video\"] .depth-count')?.textContent==='01 / 04'",5000,'depth keyboard Home');
  await pressKey('ArrowRight','ArrowRight',39);
  await wait("document.querySelector('.depth-browser[data-depth-kind=\"video\"] .depth-count')?.textContent==='02 / 04'",5000,'depth keyboard ArrowRight');
  await sleep(750);

  // Real pointer drag across stage
  await cdp.evaluate("document.querySelector('.depth-browser[data-depth-kind=\"video\"] .depth-carousel').scrollIntoView({block:'center',behavior:'instant'})");
  const {cx,cy}=await wait(`(()=>{
   const rail=document.querySelector('.depth-browser[data-depth-kind="video"] .depth-carousel');
   const box=rail?.getBoundingClientRect();if(!box||innerWidth!==1440)return null;
   const cx=Math.round(box.left+box.width*0.5),cy=Math.round(box.top+box.height*0.5);
   const ready=[80,44].every(dx=>document.elementFromPoint(cx+dx,cy)?.closest('.depth-carousel')===rail);
   return ready?{cx,cy}:null;
  })()`,5000,'depth drag start is visible');
  await cdp.send('Input.dispatchMouseEvent',{type:'mousePressed',x:cx+80,y:cy,button:'left',clickCount:1});
  for(let step=1;step<=6;step++){await sleep(16);await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:cx+80-step*36,y:cy,button:'left',buttons:1});}
  await cdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:cx-136,y:cy,button:'left',clickCount:1});
  await wait("(()=>{const count=document.querySelector('.depth-browser[data-depth-kind=\"video\"] .depth-count')?.textContent;return !!count&&count!=='02 / 04';})()",5000,'depth drag changes count');
  const afterDrag=await getState('video');
  assert.notEqual(afterDrag.activeIdx,1,'real Edge drag changed active slide');

  // Wheel scrub + debounce settle
  await cdp.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:cx,y:cy,deltaX:0,deltaY:180});
  await sleep(950);
  assert.equal((await getState('video')).cards,4,'wheel scrub remained coherent');

  // Mid-flight reduced-motion toggle cancels running transition cleanly
  await cdp.click('.depth-browser[data-depth-kind="video"] .depth-carousel__arrow--next');
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'},{name:'forced-colors',value:'none'}]});
  await sleep(100);
  assert.equal((await cdp.evaluate("location.hash")).startsWith('#home'),true);

  // Grid mode <-> Stack mode reset & responsive scale at 900x900 and 390x844
  const gridClick=await cdp.click('.depth-browser[data-depth-kind="video"] .depth-view-toggle button:last-child');
  const gridPolls=[];
  const gridDeadline=Date.now()+10000;
  for(;;){
   const s=await cdp.evaluate("(()=>{const bs=[...document.querySelectorAll('.depth-browser[data-depth-kind=\"video\"]')];const b=bs[0];return {count:bs.length,cls:b?.className,hasCarousel:!!b?.querySelector('.depth-carousel'),btns:[...(b?.querySelectorAll('.depth-view-toggle button')||[])].map(x=>x.getAttribute('aria-pressed'))};})()");
   gridPolls.push(s);
   if(s.cls?.includes('is-depth-grid')&&!s.hasCarousel)break;
   if(Date.now()>gridDeadline)throw new Error('timeout waiting: depth grid view diag='+JSON.stringify({gridClick,gridPolls,recentErrors:recentBrowserErrors.slice(-5)}));
   await sleep(250);
  }
  await cdp.click('.depth-browser[data-depth-kind="video"] .depth-view-toggle button:first-child');
  await wait("document.querySelector('.depth-browser[data-depth-kind=\"video\"] .depth-count')?.textContent==='01 / 04'",5000,'depth grid reset to stack');
  await cdp.setViewport(900,900);await sleep(250);
  const w900=await getState('video');assert(w900.rect&&w900.rect.width<=900,'900px bounded');
  await cdp.setViewport(390,844);await wait("(()=>{const c=document.querySelectorAll('.depth-browser[data-depth-kind=\"video\"] .depth-carousel__card')[1];const m=/scale\\(([\\d.]+)\\)/.exec(c?.style.transform||'');return m&&Number(m[1])<0.6;})()",5000,'depth 390px scale');
  const w390=await getState('video');assert(w390.rect&&w390.rect.width<=390,'390px bounded');
  const scaleMatch=/scale\(([\d.]+)\)/.exec(w390.secondTransform);
  assert(scaleMatch&&Number(scaleMatch[1])<0.6,'390px viewport scales stacked cards cleanly');

  // Artwork 30-card gallery + dot navigation + route unmount cleanup
  await cdp.setViewport(1440,900);
  await cdp.evaluate("document.querySelector('.depth-browser[data-depth-kind=\"image\"]').scrollIntoView({block:'center'})");
  await wait("document.querySelectorAll('.depth-browser[data-depth-kind=\"image\"] .depth-carousel__card').length===30",12000,'artwork 30-card depth carousel');
  await cdp.click('.depth-browser[data-depth-kind="image"] .depth-carousel__dot:nth-child(15)');
  await wait("document.querySelector('.depth-browser[data-depth-kind=\"image\"] .depth-count')?.textContent==='15 / 30'",5000,'artwork dot 15');
  await route('anime');
  assert.equal(await cdp.evaluate("document.querySelectorAll('.depth-carousel').length"),0,'route leave unmounts all depth carousels');
  assert.equal(totalBrowserErrors,errorsBefore,'zero console/page errors during depthCarouselMatrix');
  const sorted=[...deltas].sort((a,b)=>a-b),q=p=>Math.round((sorted[Math.min(sorted.length-1,Math.floor(sorted.length*p))]||0)*100)/100;
  console.log('Real Edge depthCarouselMatrix: '+JSON.stringify({frames:sorted.length,p50Ms:q(.5),p95Ms:q(.95),maxMs:q(1),mobileScale:Number(scaleMatch[1]),afterDragCount:afterDrag.count,artCount:'15 / 30',note:'browser rAF observation; not physical 120/240Hz verification'}));
 }finally{
  depthPhase=false;fixtureSignedIn=false;
  await cdp.setViewport(1440,900).catch(()=>{});
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'},{name:'forced-colors',value:'none'}]}).catch(()=>{});
 }
}

async function artworkOrbitMatrix(){
 const errorsBefore=totalBrowserErrors;
 const wait=(expr,timeout,label)=>cdp.awaitValue(expr,timeout,label);
 async function pressKey(key,code,vk,withChar=false){
  const text=withChar?(key==='Enter'?'\r':key==='Space'?' ':''):'';
  await cdp.send('Input.dispatchKeyEvent',{type:text?'keyDown':'rawKeyDown',key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk,...(text?{text,unmodifiedText:text}:{})});
  await cdp.send('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});
 }
 const getOrbitState=()=>cdp.evaluate("(()=>{const g=document.querySelector('[data-orbit-gallery]');const c=g?.querySelector('.orbit-container');const items=[...(g?.querySelectorAll('[data-orbit-item]')||[])];const ctr=g?.querySelector('.artwork-orbit-center');const cr=ctr?.getBoundingClientRect();const gr=g?.getBoundingClientRect();return {ready:g?.classList.contains('is-orbit-ready')||false,sizeAttr:g?.getAttribute('data-orbit-size')||'',count:items.length,staticAttr:c?.hasAttribute('data-orbit-static')||false,firstTransform:items[0]?.style.transform||'',rect:c?{left:c.getBoundingClientRect().left,top:c.getBoundingClientRect().top,width:c.getBoundingClientRect().width,height:c.getBoundingClientRect().height}:null,centerInside:!!(cr&&gr&&cr.left>=gr.left-2&&cr.right<=gr.right+2&&cr.width>40&&cr.height>40),externalImgs:items.some(i=>{const s=i.querySelector('img')?.src||'';return s&&!s.startsWith(location.origin);}),overflow:document.documentElement.scrollWidth>innerWidth+2};})()");
 try{
  depthPhase=true;fixtureSignedIn=true;
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'},{name:'forced-colors',value:'none'}]});
  await cdp.setViewport(1440,900);
  await cdp.navigate(url+'?orbit=1#home');
  await wait("document.body?.dataset?.page==='home'&&!!document.querySelector('[data-orbit-gallery]')",20000,'orbit gallery section rendered');
  await cdp.evaluate("document.querySelector('[data-orbit-gallery]').scrollIntoView({block:'center'})");
  await wait("document.querySelector('[data-orbit-gallery]')?.classList.contains('is-orbit-ready')&&document.querySelectorAll('[data-orbit-item]').length===30",20000,'orbit wide gallery ready');
  await sleep(1500);
  const wide1=await getOrbitState();
  assert.equal(wide1.sizeAttr,'wide');assert.equal(wide1.count,30);
  assert.equal(wide1.centerInside,true);assert.equal(wide1.externalImgs,false);assert.equal(wide1.overflow,false);

  // Elapsed-time rotation + rAF timing check
  await cdp.evaluate("(()=>{window.__orbitProbe={deltas:[],last:0,active:true,raf:0};const p=window.__orbitProbe;const step=ts=>{if(p.last)p.deltas.push(ts-p.last);p.last=ts;if(p.active)p.raf=requestAnimationFrame(step);};p.raf=requestAnimationFrame(step);})()");
  await sleep(600);
  const deltas=await cdp.evaluate("(()=>{window.__orbitProbe.active=false;cancelAnimationFrame(window.__orbitProbe.raf);return window.__orbitProbe.deltas;})()");
  const wide2=await getOrbitState();
  assert.notEqual(wide1.firstTransform,wide2.firstTransform,'live orbit advances transforms over elapsed time');

  // Trusted mouse drag shifts orbit phase and does NOT open artwork dialog
  await cdp.evaluate("document.querySelector('[data-orbit-gallery]').scrollIntoView({block:'center'})");
  await sleep(200);
  const ob=(await getOrbitState()).rect;
  const cx=Math.round(ob.left+ob.width*0.5),cy=Math.round(ob.top+ob.height*0.8);
  await cdp.send('Input.dispatchMouseEvent',{type:'mousePressed',x:cx-80,y:cy,button:'left',clickCount:1});
  for(let s=1;s<=6;s++){await sleep(16);await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:cx-80+s*32,y:cy,button:'left',buttons:1});}
  await cdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:cx+112,y:cy,button:'left',clickCount:1});
  await sleep(120);
  assert.equal(await cdp.evaluate("Boolean(document.querySelector('#artwork-dialog')?.open)"),false,'drag never accidentally opens artwork preview');
  await sleep(450);

  // Keyboard focus & Enter opens artwork modal, pauses orbit, and Escape restores exact focus
  await cdp.evaluate("document.querySelector('[data-orbit-item=\"4\"]').focus()");
  await pressKey('Enter','Enter',13,true);
  await wait("Boolean(document.querySelector('#artwork-dialog')?.open)&&document.querySelector('#artwork-count')?.textContent==='5 / 30'",5000,'orbit modal opens exact artwork index');
  const modalPaused=await getOrbitState();
  assert.equal(modalPaused.staticAttr,true,'open artwork dialog pauses orbit');
  await sleep(300);
  const frozenDuringModal=await getOrbitState();
  assert.equal(modalPaused.firstTransform,frozenDuringModal.firstTransform,'paused orbit stays stationary during modal');
  await pressKey('Escape','Escape',27);
  await wait("!document.querySelector('#artwork-dialog')?.open&&document.activeElement===document.querySelector('[data-orbit-item=\"4\"]')",5000,'modal Escape restores focus to exact orbit card');

  // Mid-flight reduced-motion toggle stops scheduling immediately
  await cdp.evaluate("document.activeElement?.blur?.()");
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'},{name:'forced-colors',value:'none'}]});
  await wait("document.querySelector('[data-orbit-gallery] .orbit-container')?.hasAttribute('data-orbit-static')",5000,'reduced-motion sets data-orbit-static');
  const red1=await getOrbitState();assert.equal(red1.staticAttr,true);
  await sleep(300);
  const red2=await getOrbitState();assert.equal(red1.firstTransform,red2.firstTransform,'reduced-motion keeps orbit stationary');

  // Responsive host sizes: medium (760px) and compact (390px) + vertical scroll check
  await cdp.setViewport(760,900);
  await wait("document.querySelector('[data-orbit-gallery]')?.getAttribute('data-orbit-size')==='medium'",5000,'orbit medium size');
  const med=await getOrbitState();assert.equal(med.sizeAttr,'medium');assert.equal(med.overflow,false);assert.equal(med.count,30);
  await cdp.setViewport(390,844);
  await wait("document.querySelector('[data-orbit-gallery]')?.getAttribute('data-orbit-size')==='compact'",5000,'orbit compact size');
  await cdp.evaluate("document.querySelector('[data-orbit-gallery]').scrollIntoView({block:'center'})");
  const comp=await getOrbitState();assert.equal(comp.sizeAttr,'compact');assert.equal(comp.overflow,false);assert.equal(comp.count,30);
  const scrollBefore=await cdp.evaluate("window.scrollY");
  await cdp.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:195,y:Math.round(comp.rect.top+comp.rect.height*0.5),deltaX:0,deltaY:220});
  await wait("window.scrollY>"+scrollBefore,3000,'vertical wheel over orbit gallery continues page scrolling');

  // Single broken image stays resilient without breaking 30-item container
  await cdp.evaluate("document.querySelector('[data-orbit-item=\"3\"] img').dispatchEvent(new Event('error'))");
  assert.equal(await cdp.evaluate("document.querySelector('[data-orbit-item=\"3\"]').getAttribute('data-orbit-broken')"),'true');

  // Route change completely unmounts orbit
  await route('anime');
  assert.equal(await cdp.evaluate("document.querySelectorAll('.orbit-container').length"),0,'route leave unmounts ArtworkOrbitRail');
  assert.equal(totalBrowserErrors,errorsBefore,'zero console/page errors during artworkOrbitMatrix');
  const sorted=[...deltas].sort((a,b)=>a-b),q=p=>Math.round((sorted[Math.min(sorted.length-1,Math.floor(sorted.length*p))]||0)*100)/100;
  console.log('Real Edge artworkOrbitMatrix: '+JSON.stringify({frames:sorted.length,p50Ms:q(.5),p95Ms:q(.95),maxMs:q(1),wideRect:wide1.rect,medSize:med.sizeAttr,compSize:comp.sizeAttr,note:'browser rAF observation; not physical 120/240Hz verification'}));
 }finally{
  depthPhase=false;fixtureSignedIn=false;
  await cdp.setViewport(1440,900).catch(()=>{});
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'},{name:'forced-colors',value:'none'}]}).catch(()=>{});
 }
}

async function glassSurfaceMatrix(){
 const errorsBefore=totalBrowserErrors;
 const wait=(expr,timeout,label)=>cdp.awaitValue(expr,timeout,label);
 try{
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'},{name:'forced-colors',value:'none'}]});
  await cdp.setViewport(1440,900);
  await route('home');
  await cdp.evaluate("document.querySelector('.spotlight')?.scrollIntoView({block:'end'});document.documentElement.dataset.glass='full';document.body.classList.remove('theme-dark');delete document.documentElement.dataset.glassRenderer;");
  await wait("!!document.querySelector('.home-glass-layer.is-ready .glass-surface')&&window.meTubeHomeGlass?.getDiagnostics?.()?.state==='ready'",10000,'glassDesktop ready');

  const inspect=()=>cdp.evaluate(`(()=>{
   const slot=document.querySelector('.home-glass-slot');
   const layer=slot?.querySelector('.home-glass-layer');
   const gs=layer?.querySelector('.glass-surface');
   const bar=document.querySelector('.spotlight-bottom');
   const copy=document.querySelector('.spotlight-copy');
   const rBar=bar?.getBoundingClientRect();
   const rCopy=copy?.getBoundingClientRect();
   const canvas=gs?.querySelector('canvas');
   const diag=window.meTubeHomeGlass?.getDiagnostics?.()||null;
   return {
    layers:document.querySelectorAll('.home-glass-layer').length,
    ready:layer?.classList.contains('is-ready')||false,
    renderer:gs?.dataset?.glassRenderer||'',
    state:gs?.dataset?.glassState||'',
    barRect:rBar?{left:rBar.left,right:rBar.right,top:rBar.top,bottom:rBar.bottom,width:rBar.width,height:rBar.height}:null,
    overlapCopy:Boolean(rBar&&rCopy&&!(rBar.right<=rCopy.left||rBar.left>=rCopy.right||rBar.bottom<=rCopy.top||rBar.top>=rCopy.bottom)),
    barBg:bar?getComputedStyle(bar).backgroundColor:'',
    canvasPixels:canvas?canvas.width*canvas.height:0,
    overflow:document.documentElement.scrollWidth>innerWidth+2,
    diag
   };
  })()`);

  // 1. glassDesktop & 2. glassMobile & 3. glassFirstPaint
  const desktop=await inspect();
  assert.equal(desktop.layers,1,'single glass layer desktop');
  assert.equal(desktop.ready,true,'desktop glass ready');
  assert.ok(desktop.barRect.width>=250&&desktop.barRect.height>=30,'desktop bar geometry');
  assert.equal(desktop.overlapCopy,false,'desktop bar never overlaps copy');
  assert.equal(desktop.overflow,false,'desktop no horizontal overflow');
  assert.equal(desktop.diag.activeFrameCount,0,'desktop static idle activeFrameCount=0');

  await cdp.setViewport(390,844);
  await cdp.evaluate("document.querySelector('.spotlight')?.scrollIntoView({block:'end'});");
  await wait("(()=>{const r=document.querySelector('.spotlight-bottom')?.getBoundingClientRect();return Boolean(r&&r.right<=390&&r.left>=0&&r.width>=200&&r.width<=388);})()",5000,'mobile bar reflow');
  await sleep(150);
  const mobile=await inspect();
  assert.equal(mobile.ready,true,'mobile glass ready');
  assert.ok(mobile.barRect.right<=390&&mobile.barRect.width>=200,'mobile bar fits viewport: '+JSON.stringify(mobile.barRect));
  assert.equal(mobile.overflow,false,'mobile no overflow');

  // 3. glassFirstPaint via route round-trip back to desktop
  await cdp.setViewport(1440,900);
  await route('anime');
  await route('home');
  await cdp.evaluate("document.querySelector('.spotlight')?.scrollIntoView({block:'end'});");
  await wait("document.querySelectorAll('.home-glass-layer.is-ready').length===1",10000,'glassFirstPaint after route return');

  // 4. glassHeroSwitch & 14. glassControlInput
  const countBefore=await cdp.evaluate("document.querySelector('#feature-count')?.textContent||''");
  const srcBefore=desktop.diag.backdropSrc;
  await cdp.click('[data-action="feature-next"]');
  await wait("document.querySelector('#feature-count')?.textContent!=="+JSON.stringify(countBefore)+"&&window.meTubeHomeGlass?.getDiagnostics?.()?.state==='ready'",8000,'glassHeroSwitch next slide');
  const afterSwitch=await inspect();
  assert.equal(afterSwitch.ready,true,'glass stays ready after Hero slide switch');
  assert.notEqual(afterSwitch.diag.backdropSrc,srcBefore,'backdropSrc tracks Hero image node replacement');

  // 5. glassSlowImage (650ms server delay gates .is-ready until image completes)
  entrySlowSlug='glass-slow-test';
  await cdp.evaluate("document.querySelector('#feature-content').innerHTML='<img class=\"spotlight-image\" src=\"static/images/glass-slow-test.svg\" alt=\"slow\">'");
  await wait("window.meTubeHomeGlass?.getDiagnostics?.()?.state==='pending'&&!document.querySelector('.home-glass-layer')?.classList?.contains('is-ready')",4000,'slow image drops is-ready while pending');
  await wait("document.querySelector('.home-glass-layer.is-ready')&&window.meTubeHomeGlass?.getDiagnostics?.()?.backdropSrc?.includes('glass-slow-test.svg')",8000,'slow image regains is-ready after load');
  entrySlowSlug='';

  // 6. glassBrokenImage (404 keeps fallback and never sets .is-ready)
  entryFailSlug='glass-fail-test';allowEntry404=true;
  await cdp.evaluate("document.querySelector('#feature-content').innerHTML='<img class=\"spotlight-image\" src=\"static/images/glass-fail-test.svg\" alt=\"broken\">'");
  await wait("window.meTubeHomeGlass?.getDiagnostics?.()?.backdropStatus==='broken'&&!document.querySelector('.home-glass-layer')?.classList?.contains('is-ready')",8000,'broken image never gets is-ready');
  entryFailSlug='';allowEntry404=false;
  await cdp.click('[data-action="feature-next"]');
  await wait("!!document.querySelector('.home-glass-layer.is-ready')",8000,'recovered from broken image via next slide');

  // 7. glassModeSwitch & 8. glassDarkOff
  await cdp.evaluate("document.documentElement.dataset.glass='soft'");
  await wait("document.querySelectorAll('.home-glass-layer').length===0&&window.meTubeHomeGlass?.getDiagnostics?.()?.state==='unmounted'",5000,'soft unmounts layer');
  await cdp.evaluate("document.documentElement.dataset.glass='off';document.body.classList.add('theme-dark')");
  await wait("getComputedStyle(document.querySelector('.spotlight-bottom')).backgroundColor==='rgb(11, 20, 33)'",5000,'dark-off uses dark fallback #0b1421');
  await cdp.evaluate("document.body.classList.remove('theme-dark')");
  await wait("getComputedStyle(document.querySelector('.spotlight-bottom')).backgroundColor==='rgb(255, 252, 246)'",5000,'light-off uses cream fallback #fffcf6');
  await cdp.evaluate("document.documentElement.dataset.glass='full'");
  await wait("document.querySelectorAll('.home-glass-layer.is-ready').length===1",8000,'mode full restores ready layer');

  // 9. glassReducedMotion
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'},{name:'forced-colors',value:'none'}]});
  await wait("document.querySelectorAll('.home-glass-layer').length===0&&window.meTubeHomeGlass?.getDiagnostics?.()?.reducedMotion===true",5000,'reduced motion unmounts cleanly');
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'},{name:'forced-colors',value:'none'}]});
  await wait("document.querySelectorAll('.home-glass-layer.is-ready').length===1",8000,'restoring motion remounts layer');

  // 10. glassContextLost & 11. glassContextRestored (explicit WebGL2 path in real Edge)
  await cdp.evaluate("document.documentElement.dataset.glassRenderer='webgl'");
  await wait("document.querySelector('.glass-surface--webgl')&&window.meTubeHomeGlass?.getDiagnostics?.()?.renderer==='webgl'&&window.meTubeHomeGlass?.getDiagnostics?.()?.state==='ready'",8000,'webgl glass renderer active in real Edge');
  const glDiag=await inspect();
  assert.ok(glDiag.canvasPixels>0&&glDiag.canvasPixels<=400000,'webgl canvas within 400k pixel budget');
  assert.equal(glDiag.diag.activeFrameCount,0,'webgl glass idle activeFrameCount=0');
  const lostOk=await cdp.evaluate("(()=>{const c=document.querySelector('.home-glass-layer canvas');const gl=c?.getContext('webgl2');const ext=gl?.getExtension('WEBGL_lose_context');if(!ext)return false;window.__glassExt=ext;ext.loseContext();return true;})()");
  if(lostOk){
   await wait("window.meTubeHomeGlass?.getDiagnostics?.()?.state==='lost'&&!document.querySelector('.home-glass-layer')?.classList?.contains('is-ready')",8000,'glassContextLost drops is-ready');
   await cdp.evaluate("window.__glassExt.restoreContext()");
   await wait("window.meTubeHomeGlass?.getDiagnostics?.()?.state==='ready'&&!!document.querySelector('.home-glass-layer.is-ready')",10000,'glassContextRestored recovers cleanly');
   await cdp.evaluate("delete window.__glassExt");
  }
  await cdp.evaluate("delete document.documentElement.dataset.glassRenderer");
  await wait("window.meTubeHomeGlass?.getDiagnostics?.()?.renderer==='svg'&&window.meTubeHomeGlass?.getDiagnostics?.()?.state==='ready'&&window.meTubeHomeGlass?.getDiagnostics?.()?.drawCount>=1",8000,'auto renderer restored');

  // 12. glassStaticIdle (drawCount stays constant over 400ms with activeFrameCount=0)
  const idleBefore=await inspect();
  assert.equal(idleBefore.diag.activeFrameCount,0,'idle activeFrameCount=0 before wait');
  await sleep(400);
  const drawsAfter=await inspect();
  assert.equal(drawsAfter.diag.drawCount,idleBefore.diag.drawCount,'no spurious redraws while static');
  assert.equal(drawsAfter.diag.activeFrameCount,0,'zero pending rAF while static');

  // 13. glassRouteCleanup & 15. glassOffline self-contained assets
  const extAssets=await cdp.evaluate("[...document.scripts,...document.querySelectorAll('link[rel=stylesheet]')].some(el=>/^(https?:)?\\/\\//.test(el.getAttribute('src')||el.getAttribute('href')||'')&&!(el.src||el.href).startsWith(location.origin))");
  assert.equal(extAssets,false,'zero external CDN runtime assets');
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  await cdp.evaluate("document.documentElement.dataset.glass='soft'");
  await wait("window.meTubeHomeGlass?.getDiagnostics?.()?.state==='unmounted'",3000,'offline soft switch');
  await cdp.evaluate("document.documentElement.dataset.glass='full'");
  await wait("document.querySelector('.home-glass-layer.is-ready')&&window.meTubeHomeGlass?.getDiagnostics?.()?.state==='ready'",5000,'offline full remount with zero network requests');
  await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  await route('anime');
  await wait("document.querySelectorAll('.home-glass-layer').length===0&&window.meTubeHomeGlass?.getDiagnostics?.()?.state==='unmounted'&&window.meTubeHomeGlass?.getDiagnostics?.()?.activeFrameCount===0",5000,'glassRouteCleanup clears layer');

  assert.equal(totalBrowserErrors,errorsBefore,'zero console/page errors during glassSurfaceMatrix');
  console.log('Real Edge glassSurfaceMatrix: '+JSON.stringify({desktopRect:desktop.barRect,mobileRect:mobile.barRect,webglTested:lostOk,darkOffBg:'rgb(11, 20, 33)',lightOffBg:'rgb(255, 252, 246)',staticIdle:true,offlineTested:true}));
 }finally{
  entrySlowSlug='';entryFailSlug='';allowEntry404=false;
  await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1}).catch(()=>{});
  await cdp.evaluate("document.documentElement.dataset.glass='full';document.body.classList.remove('theme-dark');delete document.documentElement.dataset.glassRenderer;").catch(()=>{});
  await cdp.setViewport(1440,900).catch(()=>{});
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'},{name:'forced-colors',value:'none'}]}).catch(()=>{});
 }
}

async function lightFieldMatrix(){
 const errorsBefore=totalBrowserErrors;
 const wait=(expr,ms=10000,label='lightField condition')=>cdp.awaitValue(expr,ms,label);
 let entryLostOk=false;
 let homeLostOk=false;
 let prevSignedIn=fixtureSignedIn;
 try{
  // 1. Entry stage desktop defaults + finite active-window sleep + SceneWipe / formOpen coexistence
  fixtureSignedIn=false;
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  await cdp.setViewport(1440,900);
  await cdp.navigate(url);
  await wait("!document.querySelector('#auth-page')?.hidden&&!!document.querySelector('.entry-rays .light-rays__canvas')&&window.__meTubeEntryRaysDiag?.()?.state==='ready'",20000,'entry lightField ready');

  const entryDesktop=await cdp.evaluate(`(()=>{
   const c=document.querySelector('.entry-rays .light-rays__canvas');
   const r=c.getBoundingClientRect();
   const d=window.__meTubeEntryRaysDiag?.()||{};
   return {cw:c.width,ch:c.height,pixels:c.width*c.height,w:Math.round(r.width),h:Math.round(r.height),diag:d};
  })()`);
  assert(entryDesktop.pixels>0&&entryDesktop.pixels<=400000,'entry canvas obeys <=400k pixel cap: '+entryDesktop.pixels);
  assert(entryDesktop.diag.effectiveDpr<=1.75,'entry DPR <= 1.75');

  // Settle past 3800ms active window -> activeFrameCount === 0
  await wait("window.__meTubeEntryRaysDiag?.()?.activeFrameCount===0",8000,'entry lightField active-window sleep');
  const entryIdleDraws=await cdp.evaluate("window.__meTubeEntryRaysDiag?.()?.drawCount||0");
  await sleep(80);
  const entryStillIdle=await cdp.evaluate("window.__meTubeEntryRaysDiag?.()");
  assert.equal(entryStillIdle.drawCount,entryIdleDraws,'entry draws stay frozen while idle');
  assert.equal(entryStillIdle.activeFrameCount,0,'entry activeFrameCount stays 0 while idle');

  // Inside pointer wake + SceneWipe + formOpen pause + reduced motion
  await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:720,y:450});
  await wait("(window.__meTubeEntryRaysDiag?.()?.drawCount||0)>"+entryIdleDraws,4000,'entry wakes on inside pointer');

  // WebGL context loss / restore on entry canvas
  entryLostOk=await cdp.evaluate("(()=>{const c=document.querySelector('.entry-rays .light-rays__canvas');const gl=c?.getContext('webgl2');const ext=gl?.getExtension('WEBGL_lose_context');if(!ext)return false;window.__entryRayCtx={c,ext};ext.loseContext();return true})()");
  if(entryLostOk){
   await wait("window.__meTubeEntryRaysDiag?.()?.state==='lost'&&document.querySelector('.entry-rays')?.dataset?.raysState==='lost'",5000,'entry webglcontextlost');
   await cdp.evaluate("window.__entryRayCtx.ext.restoreContext()");
   await wait("window.__meTubeEntryRaysDiag?.()?.state==='ready'&&document.querySelector('.entry-rays')?.dataset?.raysState==='ready'&&(window.__meTubeEntryRaysDiag?.()?.contextGeneration||0)>=1",6000,'entry webglcontextrestored');
   await cdp.evaluate("delete window.__entryRayCtx").catch(()=>{});
  }

  // Trigger manual SceneWipe -> pauses rays cleanly without error, wipe completes cleanly
  const beforeCount=await cdp.evaluate("document.querySelector('.entry-controls__count')?.textContent");
  await cdp.click('[aria-label="下一张场景"]');
  await wait("!document.querySelector('#entry-stage .entry-wipe')&&document.querySelector('.entry-controls__count')?.textContent&&document.querySelector('.entry-controls__count')?.textContent!=="+JSON.stringify(beforeCount),6000,'entry SceneWipe completes alongside lightField');

  // formOpen & reduced-motion unmount/remount on entry
  await cdp.evaluate("window.meTubeEntry?.setFormOpen?.(true)");
  await wait("document.querySelectorAll('.entry-rays').length===0",4000,'entry formOpen unmounts lightField');
  await cdp.evaluate("window.meTubeEntry?.setFormOpen?.(false)");
  // Also un-pause via toggle button so live light layer remounts cleanly
  const isPaused=await cdp.evaluate("document.querySelector('.entry-root')?.classList?.contains('is-paused')");
  if(isPaused)await cdp.click('[aria-label="恢复自动切换"]');
  await wait("document.querySelectorAll('.entry-rays').length===1&&window.__meTubeEntryRaysDiag?.()?.state==='ready'",5000,'entry resumes lightField');

  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await wait("document.querySelectorAll('.entry-rays').length===0",4000,'entry reduced-motion disables lightField');
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  await wait("document.querySelectorAll('.entry-rays').length===1&&window.__meTubeEntryRaysDiag?.()?.state==='ready'",5000,'entry restoring motion re-enables lightField');

  await cdp.setViewport(390,844);
  await wait("document.querySelectorAll('.entry-rays').length===0",4000,'entry mobile narrow viewport disables heavy background lightField');
  await cdp.setViewport(1440,900);
  await wait("document.querySelectorAll('.entry-rays').length===1",5000,'entry desktop restores lightField');

  // 2. Signed-in Home hero LightField + LocalGlassSurface coexistence + B19 outside-host isolation
  fixtureSignedIn=true;
  await cdp.navigate(url+'?lf=1#home');
  await wait("document.body?.dataset?.page==='home'&&!!document.querySelector('.spotlight')&&!!document.querySelector('.home-rays .light-rays__canvas')&&window.meTubeHomeRays?.getDiagnostics?.()?.state==='ready'",20000,'home lightField mounted');
  await cdp.evaluate("document.querySelector('.spotlight')?.scrollIntoView({block:'center',behavior:'instant'})");
  try{
   await wait("!!document.querySelector('.home-glass-layer.is-ready')",25000,'home lightField + LocalGlassSurface ready');
  }catch(err){
   const st=await cdp.evaluate("({href:location.href,page:document.body?.dataset?.page,authHidden:document.querySelector('#auth-page')?.hidden,rays:!!document.querySelector('.home-rays .light-rays__canvas'),raysDiag:window.meTubeHomeRays?.getDiagnostics?.(),glassReady:!!document.querySelector('.home-glass-layer.is-ready'),glassDiag:window.meTubeHomeGlass?.getDiagnostics?.()})").catch(()=>null);
   throw new Error(err.message+'; state='+JSON.stringify(st));
  }

  const homeDesktop=await cdp.evaluate(`(()=>{
   const c=document.querySelector('.home-rays .light-rays__canvas');
   const r=c.getBoundingClientRect();
   const g=document.querySelector('.home-glass-layer.is-ready');
   const gr=g?.getBoundingClientRect();
   const d=window.meTubeHomeRays?.getDiagnostics?.()||{};
   return {cw:c.width,ch:c.height,pixels:c.width*c.height,rect:{x:r.left,y:r.top,w:r.width,h:r.height},glassW:gr?.width||0,diag:d};
  })()`);
  assert(homeDesktop.pixels>0&&homeDesktop.pixels<=400000,'home canvas <= 400k pixels: '+homeDesktop.pixels);
  assert(homeDesktop.diag.effectiveDpr<=1,'home maxDevicePixelRatio=1 enforced');
  assert(homeDesktop.glassW>100,'LocalGlassSurface coexists on home spotlight');

  // Move pointer safely outside host before waiting for idle sleep
  await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:20,y:20});
  await wait("window.meTubeHomeRays?.getDiagnostics?.()?.activeFrameCount===0",8000,'home lightField settles past 3800ms window');
  const homeIdleDraws=await cdp.evaluate("window.meTubeHomeRays?.getDiagnostics?.()?.drawCount||0");

  // B19: Pointer move OUTSIDE .home-rays host bounds must NOT wake dormant beam
  await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:25,y:140});
  await sleep(100);
  const homeAfterOutside=await cdp.evaluate("window.meTubeHomeRays?.getDiagnostics?.()");
  assert.equal(homeAfterOutside.drawCount,homeIdleDraws,'B19 outside pointer noise does not wake dormant home rays');
  assert.equal(homeAfterOutside.activeFrameCount,0,'B19 activeFrameCount remains 0 on outside pointer move');

  // Inside pointer move DOES wake home beam cleanly
  const liveBox=await cdp.evaluate("(()=>{const q=document.querySelector('.home-rays .light-rays').getBoundingClientRect();return {x:q.left,y:q.top,w:q.width,h:q.height}})()");
  const hx=Math.round(liveBox.x+liveBox.w/2);
  const hy=Math.round(liveBox.y+liveBox.h/2);
  await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:hx,y:hy});
  await wait("(window.meTubeHomeRays?.getDiagnostics?.()?.drawCount||0)>"+homeIdleDraws,4000,'home lightField wakes on inside pointer move');

  // Home WebGL context loss / restore
  homeLostOk=await cdp.evaluate("(()=>{const c=document.querySelector('.home-rays .light-rays__canvas');const gl=c?.getContext('webgl2');const ext=gl?.getExtension('WEBGL_lose_context');if(!ext)return false;window.__homeRayCtx={c,ext};ext.loseContext();return true})()");
  if(homeLostOk){
   await wait("window.meTubeHomeRays?.getDiagnostics?.()?.state==='lost'&&document.querySelector('.home-rays .light-rays')?.dataset?.raysState==='lost'",5000,'home webglcontextlost');
   await cdp.evaluate("window.__homeRayCtx.ext.restoreContext()");
   await wait("window.meTubeHomeRays?.getDiagnostics?.()?.state==='ready'&&document.querySelector('.home-rays .light-rays')?.dataset?.raysState==='ready'&&(window.meTubeHomeRays?.getDiagnostics?.()?.contextGeneration||0)>=1",6000,'home webglcontextrestored');
   await cdp.evaluate("delete window.__homeRayCtx").catch(()=>{});
  }

  // Mobile 390x844 Home bounds
  await cdp.setViewport(390,844);
  await wait("(()=>{const c=document.querySelector('.home-rays .light-rays__canvas');const d=window.meTubeHomeRays?.getDiagnostics?.();return Boolean(c&&c.width>0&&c.width*c.height<=400000&&d?.effectiveDpr<=1)})()",6000,'home mobile 390x844 lightField');

  // Home reduced motion + restore + route cleanup
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await wait("document.querySelectorAll('.home-rays .light-rays').length===0&&window.meTubeHomeRays?.getDiagnostics?.()?.state==='reduced'",5000,'home reduced-motion unmounts rays');
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  await wait("document.querySelectorAll('.home-rays .light-rays__canvas').length===1&&window.meTubeHomeRays?.getDiagnostics?.()?.state==='ready'",6000,'home restoring motion remounts rays');

  await route('anime');
  await wait("document.querySelectorAll('.home-rays .light-rays').length===0&&window.meTubeHomeRays?.getDiagnostics?.()?.state==='unmounted'&&window.meTubeHomeRays?.getDiagnostics?.()?.activeFrameCount===0",5000,'home route cleanup disposes lightField');

  assert.equal(totalBrowserErrors,errorsBefore,'zero console/page errors during lightFieldMatrix');
  console.log('Real Edge lightFieldMatrix: '+JSON.stringify({entryPixels:entryDesktop.pixels,entryWebglTested:entryLostOk,homePixels:homeDesktop.pixels,homeWebglTested:homeLostOk,b19OutsideIsolated:true,routeCleanup:true}));
 }finally{
  fixtureSignedIn=prevSignedIn;
  await cdp.setViewport(1440,900).catch(()=>{});
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'},{name:'forced-colors',value:'none'}]}).catch(()=>{});
 }
}

async function profileBadgeMatrix(){
 const errorsBefore=totalBrowserErrors;
 const wait=(expr,ms=12000,label='profileBadge condition')=>cdp.awaitValue(expr,ms,label);
 let lostTested=false;
 const prevSignedIn=fixtureSignedIn;
 try{
  fixtureSignedIn=true;
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  await cdp.setViewport(1440,900);
  await cdp.navigate(url+'?badge=1#profile');

  // P01 + P13: Desktop 1440x900 ProfileBadgeRig takeover only after ready & canvas bounds inside stage
  await wait("document.body?.dataset?.page==='profile'&&document.querySelector('#profile-lanyard-stage')?.classList?.contains('is-webgl-ready')&&!!document.querySelector('#main canvas.lanyard-canvas')&&window.meTubeProfileLanyard?.getDiagnostics?.()?.state==='ready'&&(window.meTubeProfileLanyard?.getDiagnostics?.()?.drawCount||0)>=1",25000,'P01/P13 profile badge WebGL ready');
  await cdp.evaluate("document.querySelector('#profile-lanyard-stage')?.scrollIntoView({block:'center',behavior:'instant'})");

  const desktop=await cdp.evaluate(`(()=>{
   const c=document.querySelector('#main canvas.lanyard-canvas');
   const s=document.querySelector('#profile-lanyard-stage');
   const cr=c.getBoundingClientRect();
   const sr=s.getBoundingClientRect();
   const d=window.meTubeProfileLanyard?.getDiagnostics?.()||{};
   return {cw:c.width,ch:c.height,rect:{x:cr.left,y:cr.top,w:cr.width,h:cr.height},stage:{w:sr.width,h:sr.height},overflowX:document.documentElement.scrollWidth-window.innerWidth,diag:d,introTilt:window.meTubeProfileLanyard?.introTilt};
  })()`);
  assert(desktop.rect.w>250&&desktop.rect.h>350,'desktop canvas non-zero');
  assert(desktop.overflowX<=0,'no horizontal overflow on desktop #profile');
  assert(Math.abs(desktop.introTilt-Math.PI/9)<1e-6,'introTilt remains pi/9');

  // P04: Mouse click on badge card flips front <-> back
  const cx=Math.round(desktop.rect.x+desktop.rect.w/2);
  const cy=Math.round(desktop.rect.y+desktop.rect.h*0.58);
  await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:cx,y:cy});
  await cdp.send('Input.dispatchMouseEvent',{type:'mousePressed',x:cx,y:cy,button:'left',clickCount:1});
  await sleep(30);
  await cdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:cx,y:cy,button:'left',clickCount:1});
  await wait("window.meTubeProfileLanyard?.getDiagnostics?.()?.flipped===true",6000,'P04 mouse click flips to back');

  // P07: Accessible keyboard flip control & live region
  const a11yInfo=await cdp.evaluate("document.querySelector('.lanyard-a11y')?.textContent||''");
  assert(a11yInfo.includes('Fixture'),'P07 accessible card summary exposed');
  await cdp.evaluate("document.querySelector('.lanyard-a11y-flip')?.focus();document.querySelector('.lanyard-a11y-flip')?.click();");
  await wait("window.meTubeProfileLanyard?.getDiagnostics?.()?.flipped===false",6000,'P07 keyboard button flips back to front');

  // P05 + P06: Pointer drag + pointercancel clears grabActive cleanly
  const dragBefore=await cdp.evaluate("window.meTubeProfileLanyard?.getDiagnostics?.()?.substeps||0");
  await cdp.send('Input.dispatchMouseEvent',{type:'mousePressed',x:cx,y:cy,button:'left',clickCount:1});
  await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:cx+42,y:cy+18,button:'left'});
  await wait("(window.meTubeProfileLanyard?.getDiagnostics?.()?.substeps||0)>"+dragBefore,4000,'P05 drag advances physics');
  await cdp.evaluate("document.querySelector('#main canvas.lanyard-canvas')?.dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerId:1,pointerType:'mouse'}))");
  await cdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:cx+42,y:cy+18,button:'left',clickCount:1});
  await wait("window.meTubeProfileLanyard?.getDiagnostics?.()?.grabActive===false",4000,'P06 pointercancel releases grab state');

  // P08, P09, P10, P15, P17: Concurrent mount, account switch without PII leak, and repeated cycles on disposable host
  const raceResult=await cdp.evaluateAwait(`(async()=>{
   const h=document.createElement('div');
   h.id='badge-race-host';
   h.style.cssText='position:fixed;left:-9999px;top:0;width:430px;height:542px;';
   document.body.appendChild(h);
   const synA={id:101,username:'SyntheticUserA',role:'USER',created:'2026-01-01',initial:'A',stats:{uploads:1,favorites:2,history:3,playlists:1}};
   const synB={id:202,username:'SyntheticUserB',role:'ADMIN',created:'2026-02-02',initial:'B',stats:{uploads:9,favorites:4,history:5,playlists:2}};
   try{
    const p1=window.meTubeProfileLanyard.mount(h,synA);
    const p2=window.meTubeProfileLanyard.mount(h,synA);
    const samePromise=(p1===p2);
    const [ok1,ok2]=await Promise.all([p1,p2]);
    const genA=window.meTubeProfileLanyard.getDiagnostics(h).generation;
    const canvasCountA=h.querySelectorAll('canvas').length;
    const okB=await window.meTubeProfileLanyard.mount(h,synB);
    const diagB=window.meTubeProfileLanyard.getDiagnostics(h);
    const diagJson=JSON.stringify(diagB);
    for(let i=0;i<3;i++){
     window.meTubeProfileLanyard.unmount(h);
     await window.meTubeProfileLanyard.mount(h,synA);
     window.meTubeProfileLanyard.unmount(h);
    }
    return {samePromise,ok1,ok2,canvasCountA,okB,genB:diagB.generation,genA,noPii:!diagJson.includes('SyntheticUserB'),leftover:h.querySelectorAll('canvas').length};
   }finally{
    window.meTubeProfileLanyard.unmount(h);
    h.remove();
   }
  })()`);
  assert.equal(raceResult.samePromise,true,'P08 concurrent mounts coalesce');
  assert(raceResult.ok1&&raceResult.ok2&&raceResult.canvasCountA===1,'P08 single canvas active');
  assert(raceResult.okB&&raceResult.genB>raceResult.genA&&raceResult.noPii,'P15 account switch clean without PII');
  assert.equal(raceResult.leftover,0,'P17 repeated cycles leave zero canvas');

  // P03 (859px threshold) + P02 (390px mobile static card)
  await cdp.setViewport(859,900);
  await wait("!document.querySelector('#profile-lanyard-stage')?.classList?.contains('is-webgl-ready')&&document.querySelectorAll('#main canvas.lanyard-canvas').length===0",6000,'P03 <860px viewport falls back to static');
  await cdp.setViewport(390,844);
  await wait("getComputedStyle(document.querySelector('[data-lanyard-static]')).visibility==='visible'&&(document.documentElement.scrollWidth-window.innerWidth)<=0",6000,'P02 390px mobile static card without overflow');
  await cdp.click('[data-lanyard-flip]');
  await wait("document.querySelector('[data-lanyard-static]')?.classList?.contains('is-flipped')",4000,'P02 mobile static flip works');

  // P11 + P12: Reduced-motion toggle cancels pending/active 3D badge safely
  await cdp.setViewport(1440,900);
  await cdp.evaluate("window.meTubeLanyard.mount(document.querySelector('#main'),{id:1,username:'Fixture',role:'ADMIN',created:'2026-09-22',initial:'F',stats:{}})");
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await wait("!document.querySelector('#profile-lanyard-stage')?.classList?.contains('is-webgl-ready')&&document.querySelectorAll('#main canvas.lanyard-canvas').length===0",6000,'P11 reduced-motion cancels 3D badge');

  // P14: Real WebGL context lost immediately restores static card
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  await cdp.navigate(url+'?badge=2#profile');
  await wait("document.body?.dataset?.page==='profile'&&document.querySelector('#profile-lanyard-stage')?.classList?.contains('is-webgl-ready')&&!!document.querySelector('#main canvas.lanyard-canvas')",25000,'profile badge ready before context loss');
  lostTested=await cdp.evaluate("(()=>{const c=document.querySelector('#main canvas.lanyard-canvas');const gl=c?.getContext('webgl2')||c?.getContext('webgl');const ext=gl?.getExtension('WEBGL_lose_context');if(!ext)return false;ext.loseContext();return true})()");
  if(lostTested){
   await wait("!document.querySelector('#profile-lanyard-stage')?.classList?.contains('is-webgl-ready')&&document.querySelectorAll('#main canvas.lanyard-canvas').length===0&&getComputedStyle(document.querySelector('[data-lanyard-static]')).visibility==='visible'",8000,'P14 WebGL context loss restores native static card');
  }

  // P18 + P16: Offline remount & route leave complete disposal
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  await cdp.evaluate("window.meTubeLanyard.mount(document.querySelector('#main'),{id:1,username:'Fixture',role:'ADMIN',created:'2026-09-22',initial:'F',stats:{uploads:1}})");
  await wait("document.querySelector('#profile-lanyard-stage')?.classList?.contains('is-webgl-ready')&&!!document.querySelector('#main canvas.lanyard-canvas')",10000,'P18 offline remount succeeds with cached bundle');
  await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});

  await route('home');
  await wait("document.querySelectorAll('#main canvas.lanyard-canvas').length===0&&window.meTubeProfileLanyard?.getDiagnostics?.()?.state==='unmounted'&&window.meTubeProfileLanyard?.getDiagnostics?.()?.activeFrameCount===0",6000,'P16 route leave disposes profile badge completely');

  assert.equal(totalBrowserErrors,errorsBefore,'zero console/page errors during profileBadgeMatrix: '+JSON.stringify(recentBrowserErrors));
  console.log('Real Edge profileBadgeMatrix: '+JSON.stringify({cw:desktop.cw,ch:desktop.ch,lostTested,offlineTested:true,concurrentSafe:true,routeCleanup:true}));
 }finally{
  fixtureSignedIn=prevSignedIn;
  await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1}).catch(()=>{});
  await cdp.setViewport(1440,900).catch(()=>{});
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'},{name:'forced-colors',value:'none'}]}).catch(()=>{});
 }
}

async function multiComponentSoakMatrix(){
 const errorsBefore=totalBrowserErrors;
 const wait=(expr,ms=15000,label='soak condition')=>cdp.awaitValue(expr,ms,label);
 const prevSignedIn=fixtureSignedIn;
 const prevDepth=depthPhase;
 try{
  fixtureSignedIn=true;
  depthPhase=true;
  await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'},{name:'forced-colors',value:'none'}]});
  await cdp.setViewport(1440,900);
  await cdp.send('HeapProfiler.enable').catch(()=>{});

  // Warm up Entry lightField -> SceneWipe -> shell transition once
  fixtureSignedIn=false;
  await cdp.navigate(url+'?soak=entry');
  await wait("document.body?.dataset?.page==='auth'&&!!document.querySelector('.entry-rays .light-rays__canvas')&&window.__meTubeEntryRaysDiag?.()?.state==='ready'",20000,'soak initial entry lightField');
  await cdp.click('[aria-label="下一张场景"]');
  await wait("!document.querySelector('#entry-stage .entry-wipe')",8000,'soak entry SceneWipe settles');
  fixtureSignedIn=true;
  await cdp.navigate(url+'?soak=shell#home');
  await wait("document.body?.dataset?.page==='home'&&!!document.querySelector('.spotlight')&&!!document.querySelector('[data-orbit-gallery]')&&!!document.querySelector('.home-rays .light-rays__canvas')",20000,'soak home shell mount');
  await cdp.evaluate("document.querySelector('.spotlight')?.scrollIntoView({block:'center',behavior:'instant'});document.documentElement.dataset.glass='full';");
  await wait("window.meTubeHomeRays?.getDiagnostics?.()?.state==='ready'&&!!document.querySelector('.home-glass-layer.is-ready')&&!!document.querySelector('.depth-carousel')",20000,'soak home glass/rays/depth mount');
  await cdp.evaluate("document.querySelector('[data-orbit-gallery]')?.scrollIntoView({block:'center',behavior:'instant'})");
  try{
   await wait("!!document.querySelector('.orbit-container')&&document.querySelector('[data-orbit-gallery]')?.classList?.contains('is-orbit-ready')",20000,'soak home orbit warm mount');
  }catch(err){
   const st=await cdp.evaluate("({page:document.body?.dataset?.page,glass:document.documentElement.dataset.glass,rays:window.meTubeHomeRays?.getDiagnostics?.(),glassDiag:window.meTubeHomeGlass?.getDiagnostics?.(),depth:document.querySelectorAll('.depth-carousel').length,orbit:document.querySelectorAll('.orbit-container').length})").catch(()=>null);
   throw new Error(err.message+'; state='+JSON.stringify(st));
  }
  assert.equal(await cdp.evaluate("document.querySelectorAll('.entry-rays').length"),0,'entry rays unmounted after entering shell');

  const gcHeap=async()=>{
   await cdp.send('HeapProfiler.collectGarbage').catch(()=>{});
   await sleep(40);
   const h=await cdp.send('Runtime.getHeapUsage').catch(()=>null);
   return h?h.usedSize:0;
  };

  let heapBaseline=0;
  const cycles=20;
  for(let round=0;round<cycles;round++){
   await cdp.evaluate("location.hash='#home'");
   await wait("document.body?.dataset?.page==='home'&&!!document.querySelector('.spotlight')&&!!document.querySelector('[data-orbit-gallery]')&&!!document.querySelector('.home-rays .light-rays__canvas')",15000,'soak #home shell r'+round);
   await cdp.evaluate("document.querySelector('.spotlight')?.scrollIntoView({block:'center',behavior:'instant'});document.documentElement.dataset.glass='full';");
   await wait("window.meTubeHomeRays?.getDiagnostics?.()?.state==='ready'&&!!document.querySelector('.home-glass-layer.is-ready')&&!!document.querySelector('.depth-carousel')",15000,'soak #home glass/rays r'+round);
   await cdp.evaluate("document.querySelector('[data-orbit-gallery]')?.scrollIntoView({block:'center',behavior:'instant'})");
   await wait("!!document.querySelector('.orbit-container')",15000,'soak #home orbit r'+round);
   assert.equal(await cdp.evaluate("document.querySelectorAll('.home-glass-layer').length"),1,'single glass surface on #home r'+round);

   await cdp.evaluate("location.hash='#anime'");
   await wait("document.body?.dataset?.page==='anime'&&!!document.querySelector('.anime-page .anime-search-form')",15000,'soak #anime r'+round);
   const animeLeft=await cdp.evaluate("({rays:document.querySelectorAll('.home-rays .light-rays').length,glass:document.querySelectorAll('.home-glass-layer').length,depth:document.querySelectorAll('.depth-carousel').length,orbit:document.querySelectorAll('.orbit-container').length,raysAf:window.meTubeHomeRays?.getDiagnostics?.()?.activeFrameCount||0,glassAf:window.meTubeHomeGlass?.getDiagnostics?.()?.activeFrameCount||0})");
   assert.deepEqual(animeLeft,{rays:0,glass:0,depth:0,orbit:0,raysAf:0,glassAf:0},'zero leftover #home GPU/UI nodes on #anime r'+round);

   await cdp.evaluate("location.hash='#profile'");
   await wait("document.body?.dataset?.page==='profile'&&document.querySelector('#profile-lanyard-stage')?.classList?.contains('is-webgl-ready')&&document.querySelectorAll('#main canvas.lanyard-canvas').length===1&&window.meTubeProfileLanyard?.getDiagnostics?.()?.state==='ready'",18000,'soak #profile r'+round);
   if(round===10){
    // Verify focus loss pauses 3D badge rAF and regaining focus restores normal readiness
    await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:false});
    await cdp.evaluate("window.dispatchEvent(new Event('blur'))");
    await wait("(window.meTubeProfileLanyard?.getDiagnostics?.()?.activeFrameCount||0)===0",5000,'soak #profile blur pauses active rAF');
    await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
    await cdp.evaluate("window.dispatchEvent(new Event('focus'))");
    await wait("window.meTubeProfileLanyard?.getDiagnostics?.()?.state==='ready'",5000,'soak #profile focus resumes');
   }

   await cdp.evaluate("location.hash='#library'");
   await wait("document.body?.dataset?.page==='library'&&!document.querySelector('.media-search')",15000,'soak #library r'+round);
   const libLeft=await cdp.evaluate("({badge:document.querySelectorAll('#main canvas.lanyard-canvas').length,badgeState:window.meTubeProfileLanyard?.getDiagnostics?.()?.state,badgeAf:window.meTubeProfileLanyard?.getDiagnostics?.()?.activeFrameCount||0})");
   assert.deepEqual(libLeft,{badge:0,badgeState:'unmounted',badgeAf:0},'profile badge disposed cleanly on #library r'+round);

   await cdp.evaluate("location.hash='#music'");
   await wait("document.body?.dataset?.page==='music'&&!!document.querySelector('.cloud-music-page [data-cloud-canvas]')",15000,'soak #music r'+round);
   assert.equal(await cdp.evaluate("document.querySelectorAll('.home-rays .light-rays, .home-glass-layer, .depth-carousel, .orbit-container, #main canvas.lanyard-canvas').length"),0,'zero stray overlays on #music r'+round);

   if(round===1)heapBaseline=await gcHeap();
  }

  const heapEnd=await gcHeap();
  if(heapBaseline>0&&heapEnd>0){
   assert(heapEnd<heapBaseline*2,'post-GC heap bounded after 20 route cycles: '+heapBaseline+' -> '+heapEnd);
  }
  assert.equal(totalBrowserErrors,errorsBefore,'zero console/page errors during multiComponentSoakMatrix: '+JSON.stringify(recentBrowserErrors));
  console.log('Real Edge multiComponentSoakMatrix: '+JSON.stringify({
   cycles,
   routeTransitions:cycles*5,
   blurPauseVerified:true,
   heapBaselineBytes:heapBaseline,
   heapAfter20CyclesBytes:heapEnd,
   heapGrowthRatio:heapBaseline?Math.round((heapEnd/heapBaseline)*1000)/1000:null,
   note:'headless Edge multi-route lifecycle soak; physical display/idle power telemetry remains separate'
  }));
 }finally{
  fixtureSignedIn=prevSignedIn;
  depthPhase=prevDepth;
  await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true}).catch(()=>{});
  await cdp.setViewport(1440,900).catch(()=>{});
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'},{name:'forced-colors',value:'none'}]}).catch(()=>{});
 }
}

try{
 edge=await launchEdge(profile,9234);cdp=await Cdp.attach(9234);
cdp.on('Runtime.consoleAPICalled',event=>{
 if(event.type==='error'||event.type==='warning'){
  rememberBrowserError('console.'+event.type,(event.args||[]).map(arg=>arg.value??arg.description??'').join(' '));
 }
});
cdp.on('Runtime.exceptionThrown',event=>rememberBrowserError('page.exception',event.exceptionDetails?.text||event.exceptionDetails?.exception?.description||'uncaught page exception'));
cdp.on('Log.entryAdded',event=>{if(event.entry?.level==='error'||event.entry?.level==='warning')rememberBrowserError('page.log.'+event.entry.level,event.entry.text);});
 await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
 await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 await cdp.setViewport(1440,900);
 if(playbackDir){await playbackTest();await browserDemoTest();}else{
 await cdp.navigate(url+'#home');
 await cdp.awaitValue("!!document.querySelector('#shell')&&!document.querySelector('#shell').hidden&&!!document.querySelector('.library-start')",60000,'clean first home');
 for(const width of [1440,900,390]){
  await cdp.setViewport(width,900);
  for(const name of ['home','anime','music']){
   await route(name);await layout(width,name);
   await cdp.fill('#search-input','测试');
   await cdp.awaitValue("!document.querySelector('#global-search-results').hidden&&!!document.querySelector('#global-search-results a')",12000,'search results');
   await layout(width,name,true);
   await cdp.evaluate("document.querySelector('#search-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));document.querySelector('#search-input').value='';");
  }
 }
 // Actual browser context-loss probe, when the runner provides the extension.
 await route('music');
 const canLose=await cdp.evaluate("(()=>{const c=document.querySelector('[data-cloud-canvas]');const gl=c?.getContext('webgl2');const ext=gl?.getExtension('WEBGL_lose_context');if(c?.dataset.contextState!=='ready'||!ext)return false;window.fixtureGl={canvas:c,ext};ext.loseContext();return true})()");
 if(canLose){
  await cdp.awaitValue("fixtureGl.canvas.dataset.contextState==='lost'",8000,'music WebGL loss');
  await cdp.evaluate("fixtureGl.ext.restoreContext()");
  await cdp.awaitValue("fixtureGl.canvas.dataset.contextState==='ready'",12000,'music WebGL restored');
  await route('home');await cdp.awaitValue("fixtureGl.canvas.dataset.contextState==='disposed'",5000,'restored context disposed on route change');
  console.log('Real Edge WebGL loss/restore and route cleanup passed (not physical GPU).');
 }else console.log('Real Edge WebGL extension unavailable; deterministic mocked resource lifecycle test remains mandatory.');
 failMusic=true;await route('home');await cdp.evaluate("location.hash='#music'");
 await cdp.awaitValue("!!document.querySelector('[data-cloud-retry]')",15000,'music error recovery');
 failMusic=false;await cdp.click('[data-cloud-retry]');
 await cdp.awaitValue("!!document.querySelector('[data-cloud-open-upload]')",15000,'music retry');
 failHome=true;await cdp.evaluate("location.hash='#home'");
 await cdp.awaitValue("!!document.querySelector('.release-retry [data-action=reload]')",15000,'home error recovery');
 failHome=false;await cdp.click('.release-retry [data-action=reload]');
 await cdp.awaitValue("!!document.querySelector('.library-start')",15000,'home retry');
 console.log('Viewport real Edge fixture: '+JSON.stringify({checks:results,errorRecovery:['home','music'],fixture:'synthetic API, reduced motion; not hardware performance'}));
 await recoveryMatrix();
 await dialogMatrix();
 await entryGridMatrix();
 await depthCarouselMatrix();
 await artworkOrbitMatrix();
 await glassSurfaceMatrix();
 await lightFieldMatrix();
 await profileBadgeMatrix();
 await multiComponentSoakMatrix();
 }
}finally{
 cdp?.close();if(edge)killEdgeProfile(profile);
 await new Promise(resolve=>server.close(resolve));
 try{fs.rmSync(profile,{recursive:true,force:true});}catch{}
}
