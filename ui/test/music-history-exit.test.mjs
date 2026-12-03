import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const C=require('../../src/main/webapp/static/js/music-history-core.js');
const pos=(positionMs)=>({positionMs,durationMs:60000});
function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};}
function fixture(override={}){
    const sent=[],final=[];
    const r=C.createRecorder({transport:{start:async()=>({accepted:true}),checkpoint:async(id,p)=>{sent.push(p);return {accepted:true};},...override},makeToken:()=> 'a'.repeat(32),clock:()=>10000});
    r.setSetting({enabled:true,revision:1});
    const send=(id,p)=>{final.push({id,...p});return Promise.resolve({accepted:true});};
    return {r,sent,final,send};
}
test('route exit dispatches final progress immediately before disposal',async()=>{
    const {r,final,send}=fixture();r.playing(1,'source',pos(0));await r.idle();
    assert.equal(r.flushFinal(1,'source',pos(10000),send),true);r.dispose();
    assert.deepEqual(final,[{id:1,revision:1,token:'a'.repeat(32),sequence:1,positionMs:10000,durationMs:60000}]);
});
test('ended then immediate exit retains the final acknowledged session',async()=>{
    const {r,final,send,sent}=fixture();r.playing(1,'source',pos(0));await r.idle();
    r.finish(1,'source',pos(60000));assert.equal(r.flushFinal(1,'source',pos(60000),send),true);r.dispose();await r.idle();
    assert.equal(final[0].positionMs,60000);assert.equal(final[0].sequence,2);assert.equal(sent.length,0);
});
test('final write has newer sequence than an already dispatched older update',async()=>{
    const old=deferred(),wire=[];const {r,final,send}=fixture({checkpoint:async(id,p)=>{wire.push(p);return old.promise;}});
    r.playing(1,'source',pos(0));await r.idle();r.observe(1,'source',pos(5000),true);
    await Promise.resolve();await Promise.resolve();assert.equal(wire[0].sequence,1);
    assert.equal(r.flushFinal(1,'source',pos(3000),send),true);r.dispose();old.resolve({accepted:true});await r.idle();
    assert.equal(final[0].sequence,2);assert.equal(final[0].positionMs,3000);assert.equal(wire.length,1);
});
test('pending start is never flushed or retried after disposal',async()=>{
    const d=deferred();const {r,final,send}=fixture({start:()=>d.promise});r.playing(1,'source',pos(0));
    assert.equal(r.flushFinal(1,'source',pos(10000),send),false);r.dispose();d.resolve({accepted:true});await r.idle();assert.equal(final.length,0);
});
test('settings revision change invalidates exit write',async()=>{
    const {r,final,send}=fixture();r.playing(1,'source',pos(0));await r.idle();r.setSetting({enabled:true,revision:2});
    assert.equal(r.flushFinal(1,'source',pos(10000),send),false);assert.equal(final.length,0);
});
test('disabled or suspended recording never sends a final write',async()=>{
    const {r,final,send}=fixture();r.playing(1,'source',pos(0));await r.idle();r.suspend();assert.equal(r.flushFinal(1,'source',pos(10000),send),false);
    r.setSetting({enabled:false,revision:2});assert.equal(r.flushFinal(1,'source',pos(10000),send),false);assert.equal(final.length,0);
});
test('wrong track, wrong source, unchanged sample and duplicate flush are rejected',async()=>{
    const {r,final,send}=fixture();r.playing(1,'source',pos(0));await r.idle();
    assert.equal(r.flushFinal(2,'source',pos(10000),send),false);assert.equal(r.flushFinal(1,'other',pos(10000),send),false);assert.equal(r.flushFinal(1,'source',pos(0),send),false);
    assert.equal(r.flushFinal(1,'source',pos(10000),send),true);assert.equal(r.flushFinal(1,'source',pos(20000),send),false);assert.equal(final.length,1);
});
test('detached or failed start cannot create history during exit',async()=>{
    const {r,send,final}=fixture({start:async()=>({accepted:false})});r.playing(1,'source',pos(0));await r.idle();assert.equal(r.flushFinal(1,'source',pos(10000),send),false);r.detach();assert.equal(r.flushFinal(1,'source',pos(10000),send),false);assert.equal(final.length,0);
});
test('rejected transport promise is handled without delayed retry',async()=>{
    const {r}=fixture();r.playing(1,'source',pos(0));await r.idle();let calls=0;
    assert.equal(r.flushFinal(1,'source',pos(10000),()=>{calls++;return Promise.reject(Error('offline'));}),true);r.dispose();await r.idle();assert.equal(calls,1);
});
