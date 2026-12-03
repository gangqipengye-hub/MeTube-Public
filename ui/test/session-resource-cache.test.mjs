
import {test} from 'node:test';
import assert from 'node:assert/strict';
import cache from '../../src/main/webapp/static/js/session-resource-cache.js';
test('coalesces simultaneous category loads, expires and invalidates per-session without reviving stale entries',async()=>{
 let time=0,n=0,finish;
 const c=cache.create({ttl:10,now:()=>time});
 const p=c.get('owner1',()=>{n++;return new Promise(r=>finish=r);});
 const q=c.get('owner1',()=>{throw Error('duplicate request');});assert.equal(p,q);
 await Promise.resolve();finish(['category']);const result=await p;assert.equal(n,1);assert.equal(c.current('owner1',result.token),true);
 assert.equal(await c.get('owner1',()=>{throw Error('fresh cache');}),result);
 time=11;const next=await c.get('owner1',()=>{n++;return ['new']});assert.equal(n,2);
 c.clear();assert.equal(c.current('owner1',next.token),false);
 let oldFinish;const old=c.get('owner1',()=>new Promise(r=>oldFinish=r));await Promise.resolve();
 const other=await c.get('owner2',()=>['other']);oldFinish(['old']);const stale=await old;
 assert.equal(c.current('owner1',stale.token),false);assert.equal(c.current('owner2',other.token),true);
});
test('failed loads retry and bounded parallel map preserves order',async()=>{
 const c=cache.create();await assert.rejects(c.get('owner',()=>{throw Error('offline')}));
 assert.deepEqual((await c.get('owner',()=>[1])).value,[1]);
 let active=0,peak=0;const results=await cache.mapLimited([1,2,3,4,5],2,async n=>{active++;peak=Math.max(peak,active);await Promise.resolve();active--;return n*2;});
 assert.equal(peak,2);assert.deepEqual(results,[2,4,6,8,10]);
});
