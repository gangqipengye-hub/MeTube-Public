/* LIVE Audius acceptance probe. Reuses the project's Windows Edge CDP helper.
 * No fixtures, no disabled browser security, no media download or authentication logging.
 * Real audio output still requires a human listening on a visible browser. */
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import {Cdp, launchEdge, killEdgeProfile, sleep} from './lib/cdp.mjs';

const user=process.env.METUBE_TEST_USER, password=process.env.METUBE_TEST_PASSWORD;
const base=new URL(process.env.METUBE_TEST_URL||'http://127.0.0.1:8080/yingku/');
const query=(process.env.METUBE_MUSIC_QUERY||'lofi').trim();
const port=Number(process.env.METUBE_CDP_PORT||'9249');
if(process.platform!=='win32')throw Error('Requires Windows Edge; run on an isolated test instance.');
if(!user||!password)throw Error('Set METUBE_TEST_USER and METUBE_TEST_PASSWORD to an existing isolated MeTube test account.');
if(!['127.0.0.1','localhost','[::1]'].includes(base.hostname)||!['http:','https:'].includes(base.protocol)||base.username||base.password||base.search||base.hash||!base.pathname.endsWith('/'))throw Error('METUBE_TEST_URL must be the local app root URL ending in /.');
if(!query||query.length>120||!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid search or CDP port.');
// Do not attach to another browser already using this debugging port.
if(await fetch(`http://127.0.0.1:${port}/json/version`,{signal:AbortSignal.timeout(500)}).then(()=>true,()=>false))throw Error('CDP port already occupied. Choose another METUBE_CDP_PORT.');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'metube-music-cdp-'));
const report={started:new Date().toISOString(),platform:os.platform(),release:os.release(),browser:null,query,tracks:[],checks:{},audibility:'manual-required',result:'INCOMPLETE'};
let edge,cdp;
const media=`(()=>{const a=document.querySelector('#om-audio audio');return a?{duration:a.duration,time:a.currentTime,paused:a.paused,ended:a.ended,muted:a.muted,volume:a.volume,readyState:a.readyState}:null})()`;
const rows=`[...document.querySelectorAll('#om-results .om-track')].filter(r=>!r.querySelector('button').disabled&&r.querySelector('a')).map(r=>({id:r.dataset.id,title:r.querySelector('strong').textContent,artist:r.querySelector('small').textContent,expected:Number(r.dataset.duration),source:r.querySelector('a').href}))`;
const state=`document.querySelector('#om-play-status')?.textContent`;
async function press(selector){
 const point=await cdp.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e||e.disabled||e.hidden)return null;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
 assert.ok(point,'Missing or disabled control: '+selector);
 for(const type of ['mousePressed','mouseReleased'])await cdp.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
}
async function wait(expression,label,timeout=30000){return cdp.awaitValue(expression,timeout,label);}
async function seekNearEnd(){
 return cdp.evaluate(`(() => {
  const seek=document.querySelector('#om-seek');
  seek.value=document.querySelector('#om-audio audio').duration-4;
  seek.dispatchEvent(new Event('input',{bubbles:true}));
  return Number(seek.value);
 })()`);
}
async function playing(track){
 await wait(`document.querySelector('#om-title')?.textContent===${JSON.stringify(track.title)} && document.querySelector('#om-audio audio')?.readyState>=1`,'track metadata');
 await sleep(800);
 if((await cdp.evaluate(media))?.paused)await press('#om-toggle');
 await wait(`(()=>{const a=document.querySelector('#om-audio audio');return a&&!a.paused&&a.currentTime>0.3})()`,'real audio progression');
 const m=await cdp.evaluate(media);
 assert.ok(m&&!m.muted&&m.volume>0,'Media is muted');
 assert.ok(Math.abs(m.duration-track.expected)<=Math.min(3,Math.max(.25,track.expected*.02)),'Media duration differs from full track');
 return m;
}
try{
 edge=await launchEdge(profile,port);cdp=await Cdp.attach(port);
 const v=await cdp.send('Browser.getVersion');report.browser=v.product;
 await cdp.navigate(base.href);await cdp.login(user,password);
 await press('[data-nav="onlineMusic"]');
 await wait(`location.pathname.endsWith('/static/online-music.html') && document.querySelector('#om-enable') && !document.querySelector('#om-enable').disabled`,'online music page');
 assert.equal(await cdp.evaluate(`document.querySelector('#om-workspace').hidden`),true);report.checks.optIn=true;
 await press('#om-enable');await cdp.fill('#om-query',query);await press('#om-search button[type=submit]');
 await wait(`(${rows}).length>=2 && document.querySelector('#om-results').getAttribute('aria-busy')==='false'`,'two playable candidates');
 const candidates=await cdp.evaluate(rows);
 const [first,second]=candidates.filter(t=>/^[A-Za-z0-9]{1,64}$/.test(t.id)&&t.expected>=12);
 assert.ok(first&&second&&first.id!==second.id,'Need two different tracks of at least 12 seconds');
 const selector=t=>`#om-results [data-id="${t.id}"] button`;
 await press(selector(first));const before=await playing(first);await sleep(1200);const after=await cdp.evaluate(media);
 assert.ok(after.time>before.time+.4,'Audio clock did not advance');report.tracks.push({...first,actual:after.duration});report.checks.firstProgress=true;
 await press('#om-toggle');await wait(`document.querySelector('#om-audio audio')?.paused`,'pause');const paused=await cdp.evaluate(media);await sleep(800);assert.ok(Math.abs((await cdp.evaluate(media)).time-paused.time)<.2);report.checks.pause=true;
 await press('#om-toggle');await wait(`(()=>{const a=document.querySelector('#om-audio audio');return a&&!a.paused&&a.currentTime>${paused.time+.3}})()`,'resume');report.checks.resume=true;
 // Drive the actual range input handler, not a replacement audio source.
 const nearEnd=await seekNearEnd();
 await wait(`(()=>{const a=document.querySelector('#om-audio audio');return a&&!a.seeking&&!a.paused&&a.currentTime>${nearEnd+.3}&&a.currentTime<a.duration})()`,'near-end progression',20000);
 await wait(`document.querySelector('#om-audio audio')?.ended && document.querySelector('#om-play-status').textContent==='播放结束'`,'ended',20000);report.checks.seekAndEnded=true;
 // Start the first track again, then switch to a different real result.
 await press('#om-toggle');await playing(first);await cdp.evaluate(`window.__omProbeOld=document.querySelector('#om-audio audio');true`);
 await press(selector(second));await wait(`window.__omProbeOld.paused && !window.__omProbeOld.isConnected && !window.__omProbeOld.getAttribute('src')`,'old audio released');
 const secondMedia=await playing(second);report.tracks.push({...second,actual:secondMedia.duration});report.checks.switchAndRelease=true;
 assert.equal(await cdp.evaluate(`document.querySelectorAll('#om-audio audio').length`),1);
 // Finish the second track and require the queued track to start without a manual play click.
 await press(`#om-results [data-id="${first.id}"] [data-enqueue]`);
 await wait(`document.querySelector('#om-queue li')?.dataset.queueId===${JSON.stringify(first.id)}`,'first track queued');
 await cdp.evaluate(`window.__omProbeOld=document.querySelector('#om-audio audio');true`);
 await seekNearEnd();
 await wait(`(() => {
  const audio=document.querySelector('#om-audio audio'), old=window.__omProbeOld;
  return audio && audio!==old && !audio.paused && audio.currentTime>0.3
   && old.paused && !old.isConnected && !old.hasAttribute('src')
   && document.querySelector('#om-results [aria-current="true"]')?.dataset.id===${JSON.stringify(first.id)}
   && document.querySelectorAll('#om-audio audio').length===1 && document.querySelector('#om-queue').children.length===0;
 })()`,'queued track playing after the previous track ended',45000);
 report.checks.queueAutoAdvance=true;
 await cdp.setViewport(390,844);await sleep(300);assert.ok(await cdp.evaluate(`document.documentElement.scrollWidth<=innerWidth+1`),'Narrow viewport overflow');report.checks.narrowViewport=true;
 await press(`#om-results [data-id="${second.id}"] [data-enqueue]`);
 await wait(`document.querySelector('#om-queue li')?.dataset.queueId===${JSON.stringify(second.id)}`,'pending track before disabling');
 await press('#om-enable');assert.ok(await cdp.evaluate(`document.querySelector('#om-workspace').hidden && !document.querySelector('#om-audio audio') && !document.querySelector('#om-queue li')`));report.checks.disable=true;
 await press('.om-top nav a[href="../#library"]');await wait(`location.hash==='#library' && document.querySelector('#main') && !document.querySelector('#shell').hidden`,'library navigation');report.checks.libraryNavigation=true;
 await cdp.evaluate(`location.hash='#music';true`);await wait(`document.querySelector('[data-cloud-page]')`,'local music navigation');report.checks.localMusicNavigation=true;
 report.result='LIVE_MEDIA_AUTOMATION_PASS_AUDIBILITY_MANUAL_REQUIRED';
}catch(e){
 // Do not print upstream stream URLs, auth data, or browser exception stacks.
 report.error=String(e.message||'Probe failed').replace(/https?:\/\/\S+/g,'[url omitted]').slice(0,300);
 if(cdp)report.lastPlaybackStatus=await cdp.evaluate(state).catch(()=>null);
 process.exitCode=1;
}finally{
 report.finished=new Date().toISOString();console.log(JSON.stringify(report,null,2));
 cdp?.close();if(edge){killEdgeProfile(edge.profile);await sleep(500);}try{fs.rmSync(profile,{recursive:true,force:true});}catch{}
}
