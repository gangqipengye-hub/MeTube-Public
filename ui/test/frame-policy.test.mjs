import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {framePolicy,wakeVisibleFrame} from '../src/components/frame-policy.mjs';
test('visible blurred initial frame paints exactly once and queues no continuous RAF',()=>{
 let paints=0,requests=0;
 const state={visible:true,pageVisible:true,blurred:true,dirty:true};
 const wake=()=>wakeVisibleFrame(state,{pending:0,paint:()=>{paints++;state.dirty=false;},request:()=>requests++});
 wake();wake();assert.equal(paints,1);assert.equal(requests,0);
 state.dirty=true;wake();assert.equal(paints,2);assert.equal(requests,0);
 state.blurred=false;wake();assert.equal(requests,1);
 state.pageVisible=false;state.dirty=true;wake();assert.equal(paints,2);assert.equal(requests,1);
});
test('hidden, lost, offscreen and disposed components cannot paint a static frame',()=>{
 for(const state of [{visible:false},{pageVisible:false},{lost:true},{alive:false}]){
  assert.deepEqual(framePolicy({visible:true,pageVisible:true,blurred:true,...state}),{paint:false,animate:false});
 }
});
test('active GPU and surface modules use the shared frame policy and removed legacy components are absent',async()=>{
 for(const rel of ['../src/badge/badge-scheduler.mjs','../src/rays/ray-scheduler.mjs']){
  const s=await readFile(new URL(rel,import.meta.url),'utf8');
  assert.match(s,/import .*wakeVisibleFrame.*frame-policy\.mjs/);
  assert.match(s,/wakeVisibleFrame\(/);
 }
 const glassSched=await readFile(new URL('../src/glass/glass-scheduler.mjs',import.meta.url),'utf8');
 assert.match(glassSched,/import \{ framePolicy \} from '\.\.\/components\/frame-policy\.mjs'/);
 assert.match(glassSched,/framePolicy\(/);
 for(const removed of ['../src/components/SoftAurora.jsx','../src/components/SoftAurora.css','../_rb/SoftAurora.json','../src/components/LightRays.jsx','../src/components/LightRays.css','../src/components/Lanyard.jsx','../src/components/Lanyard.css']){
  await assert.rejects(()=>readFile(new URL(removed,import.meta.url),'utf8'),{code:'ENOENT'});
 }
});
