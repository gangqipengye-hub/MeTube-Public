import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {webcrypto} from 'node:crypto';
const require=createRequire(import.meta.url),C=require('../../src/main/webapp/static/js/music-history-core.js');
const track=(id,title='Track '+id)=>({id,title,artist:'Artist',username:'Local',fileSize:42});
const row=(id,positionMs=1000,durationMs=5000)=>({track:track(id),positionMs,durationMs,lastPlayed:'2026-11-29 01:00:00.123456'});
const pos=(positionMs,durationMs=5000)=>({positionMs,durationMs});
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};}
function fixture(options={}){
    let now=0,nonce=0,errors=0;
    const calls=[],transport={start:async payload=>{calls.push({kind:'start',payload});return {accepted:true};},checkpoint:async (id,payload)=>{calls.push({kind:'checkpoint',id,payload});return {accepted:true};},...options};
    const recorder=C.createRecorder({transport,clock:()=>now,makeToken:()=> (++nonce).toString(16).padStart(32,'0'),onError:()=>errors++});
    return {recorder,calls,setTime:value=>now=value,errors:()=>errors,transport};
}
test('cryptographic token shape and uniqueness',()=>{const a=C.newToken(webcrypto),b=C.newToken(webcrypto);assert.match(a,/^[a-f0-9]{32}$/);assert.notEqual(a,b);assert.throws(()=>C.token('x'));});
test('position is bounded, not a raw duration statistic',()=>{assert.deepEqual(C.fromAudio({currentTime:2.3456,duration:5}),pos(2346));assert.deepEqual(C.fromAudio({currentTime:9,duration:5}),pos(5000));assert.deepEqual(C.fromAudio({currentTime:0,duration:NaN}),pos(0,0));assert.equal(C.fromAudio({currentTime:0,duration:8*24*60*60}),null);assert.throws(()=>C.position(1,0));});
test('metadata projection excludes stream URL and user identity',()=>{const raw={...row(1),token:'secret',track:{...track(1),filePath:'private',streamUrl:'private',ownerId:4}};const value=C.recent(raw);assert.equal('token' in value,false);assert.equal('streamUrl' in value.track,false);assert.equal('ownerId' in value.track,false);});
test('history rejects duplicate identities and malformed settings',()=>{assert.throws(()=>C.history({setting:{enabled:true,revision:1},items:[row(1),row(1)]}));assert.throws(()=>C.setting({enabled:'true',revision:1}));assert.throws(()=>C.recent({...row(1),lastPlayed:'<img>'}));});
test('resume restarts a completed track and preserves partial position',()=>{assert.equal(C.resume(row(1,5000,5000)),0);assert.equal(C.resume(row(1,4200,5000)),0);assert.equal(C.resume(row(1,2000,5000)),2000);assert.equal(C.time(65432),'1:05');});
test('search uses normalized title/artist/username',()=>{assert.deepEqual(C.search([row(1),row(2)],'Ｔｒａｃｋ ２').map(r=>r.track.id),[2]);assert.equal(C.search([row(1),row(2)],'artist').length,2);});
test('no request when never enabled',async()=>{const f=fixture();f.recorder.playing(1,'local',pos(1));f.recorder.observe(1,'local',pos(2),true);await f.recorder.idle();assert.equal(f.calls.length,0);});
test('enable records only on explicit playing event, with minimal body',async()=>{
    const f=fixture();f.recorder.setSetting({enabled:true,revision:1});assert.equal(f.calls.length,0);f.recorder.playing(1,'private-url',pos(100));await f.recorder.idle();assert.deepEqual(Object.keys(f.calls[0].payload).sort(),['durationMs','positionMs','revision','token','trackId']);assert.equal(f.calls[0].payload.revision,1);assert.equal(JSON.stringify(f.calls).includes('private-url'),false);
});
test('timeupdate throttled, pause and seek checkpoint immediately',async()=>{
    const f=fixture(),r=f.recorder;r.setSetting({enabled:true,revision:1});r.playing(1,'a',pos(0));await r.idle();f.setTime(14999);r.observe(1,'a',pos(100));await r.idle();assert.equal(f.calls.length,1);
    f.setTime(15000);r.observe(1,'a',pos(200));await r.idle();assert.equal(f.calls[1].payload.sequence,1);r.observe(1,'a',pos(300),true);await r.idle();assert.equal(f.calls[2].payload.sequence,2);assert.equal(f.calls[2].payload.positionMs,300);
});
test('no duplicate start for resume same source and no duplicate unchanged checkpoint',async()=>{
    const f=fixture(),r=f.recorder;r.setSetting({enabled:true,revision:1});r.playing(1,'a',pos(100));await r.idle();r.playing(1,'a',pos(100));r.observe(1,'a',pos(100),true);await r.idle();assert.equal(f.calls.length,1);
});
test('source switch refuses stale event for previous track',async()=>{
    const f=fixture(),r=f.recorder;r.setSetting({enabled:true,revision:1});r.playing(1,'a',pos(0));r.playing(2,'b',pos(0));r.observe(1,'a',pos(300),true);await r.idle();assert.deepEqual(f.calls.map(x=>x.payload.trackId),[1,2]);assert.notEqual(f.calls[0].payload.token,f.calls[1].payload.token);
});
test('pause while start pending is coalesced into latest sample',async()=>{
    const d=deferred(),calls=[];const f=fixture({start:async p=>{calls.push(['start',p]);return d.promise;},checkpoint:async(id,p)=>{calls.push(['checkpoint',p]);return {accepted:true};}}),r=f.recorder;
    r.setSetting({enabled:true,revision:1});r.playing(1,'a',pos(0));await Promise.resolve();r.observe(1,'a',pos(100),true);r.observe(1,'a',pos(200),true);r.observe(1,'a',pos(300),true);d.resolve({accepted:true});await r.idle();assert.deepEqual(calls.map(([kind,p])=>[kind,p.positionMs]),[['start',0],['checkpoint',300]]);
});
test('returning to last saved position while newer sample is in-flight is preserved',async()=>{
    const d=deferred(),sent=[];const f=fixture({checkpoint:async(id,p)=>{sent.push(p.positionMs);return sent.length===1?d.promise:{accepted:true};}}),r=f.recorder;
    r.setSetting({enabled:true,revision:1});r.playing(1,'a',pos(100));await r.idle();r.observe(1,'a',pos(200),true);await Promise.resolve();await Promise.resolve();r.observe(1,'a',pos(100),true);d.resolve({accepted:true});await r.idle();assert.deepEqual(sent,[200,100]);
});
test('settings change invalidates queued samples and late start replies',async()=>{
    const d=deferred(),sent=[];const f=fixture({start:()=>d.promise,checkpoint:async(id,p)=>{sent.push(p);return {accepted:true};}}),r=f.recorder;
    r.setSetting({enabled:true,revision:1});r.playing(1,'a',pos(0));r.observe(1,'a',pos(500),true);r.suspend();r.setSetting({enabled:true,revision:2});d.resolve({accepted:true});await r.idle();assert.equal(sent.length,0);r.observe(1,'a',pos(600),true);await r.idle();assert.equal(sent.length,0);
});
test('disabled recording cannot reappear on stale player event',async()=>{const f=fixture(),r=f.recorder;r.setSetting({enabled:true,revision:1});r.playing(1,'a',pos(0));await r.idle();r.setSetting({enabled:false,revision:2});r.playing(2,'b',pos(0));r.observe(1,'a',pos(200),true);await r.idle();assert.equal(f.calls.length,1);});
test('end captures final position and same-source loop begins new token',async()=>{
    const f=fixture(),r=f.recorder;r.setSetting({enabled:true,revision:1});r.playing(1,'a',pos(0));await r.idle();r.finish(1,'a',pos(5000));r.playing(1,'a',pos(0));await r.idle();assert.deepEqual(f.calls.map(x=>[x.kind,x.payload.positionMs]),[['start',0],['checkpoint',5000],['start',0]]);assert.notEqual(f.calls[0].payload.token,f.calls[2].payload.token);
});
test('server rejection is not silently retried',async()=>{
    let starts=0;const f=fixture({start:async()=>{starts++;return {accepted:false};}}),r=f.recorder;r.setSetting({enabled:true,revision:1});r.playing(1,'a',pos(0));await r.idle();r.playing(1,'a',pos(100));r.observe(1,'a',pos(200),true);await r.idle();assert.equal(starts,1);assert.equal(f.errors(),1);
});
test('network failure does not enqueue additional writes',async()=>{
    const f=fixture({checkpoint:async()=>{throw Error('offline');}}),r=f.recorder;r.setSetting({enabled:true,revision:1});r.playing(1,'a',pos(0));await r.idle();r.observe(1,'a',pos(100),true);r.observe(1,'a',pos(200),true);await r.idle();assert.equal(f.errors(),1);
});
test('dispose ignores in-flight response and removes ability to start',async()=>{
    const d=deferred(),sent=[];const f=fixture({start:()=>d.promise,checkpoint:async(id,p)=>{sent.push(p);return {accepted:true};}}),r=f.recorder;r.setSetting({enabled:true,revision:1});r.playing(1,'a',pos(0));r.observe(1,'a',pos(100),true);r.dispose();d.resolve({accepted:true});await r.idle();r.playing(2,'b',pos(0));await r.idle();assert.equal(sent.length,0);assert.equal(r.enabled(),false);
});
