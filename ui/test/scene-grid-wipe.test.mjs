import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startSceneGridWipe} from '../src/entry/scene-grid-wipe.mjs';

function fixture({reduced=false,hidden=false,noContext=false,getSwapState,isSwapReady=()=>true,maxSwapWaitMs=1200}={}) {
 let seq=0,now=0,swaps=0,fallbacks=[],dones=0,paints=0;const frames=new Map(),timers=new Map(),pixels=new Set();
 const signal=(key,value)=>({[key]:value,listeners:new Set(),addEventListener(type,fn){this.listeners.add(fn);},removeEventListener(type,fn){this.listeners.delete(fn);},change(value){this[key]=value;for(const fn of [...this.listeners])fn();}});
 const motion=signal('matches',reduced),visibility=signal('hidden',hidden);
 const context={fillRect(x,y,w,h){assert.equal(w,1);assert.equal(h,1);assert(x>=0&&x<22&&y>=0&&y<22);pixels.add(x+22*y);paints++;},clearRect(x,y,w,h){if(w===22&&h===22)pixels.clear();else pixels.delete(x+22*y);}};
 const canvas={getContext(kind){assert.equal(kind,'2d');return noContext?null:context;}};
 const stop=startSceneGridWipe({canvas,motion,visibility,getSwapState,isSwapReady,maxSwapWaitMs,random:()=>0.37,onSwap(){swaps++;},onFallback(reason){fallbacks.push(reason);},onDone(){dones++;},requestFrame(cb){frames.set(++seq,cb);return seq;},cancelFrame(id){frames.delete(id);},schedule(cb,delay){timers.set(++seq,{cb,at:now+delay});return seq;},unschedule(id){timers.delete(id);}});
 function step(t){now=t;const current=[...frames];frames.clear();for(const [,cb] of current)cb(t);for(const [id,timer] of [...timers])if(timer.at<=now){timers.delete(id);timer.cb();}}
 return {step,stop,motion,visibility,canvas,pixels,frames,timers,fallbacks,get swaps(){return swaps;},get dones(){return dones;},get paints(){return paints;}};
}
test('bounded 484-cell cover, one swap, reveal and idle hold at 120 Hz',()=>{
 const f=fixture();assert.equal(f.canvas.width,22);assert.equal(f.canvas.height,22);
 for(let i=0;i<=40;i++)f.step(i*1000/120);
 assert.equal(f.swaps,0);assert(f.pixels.size>0&&f.pixels.size<484);
 f.step(350);assert.equal(f.swaps,1);assert.equal(f.pixels.size,484);assert.equal(f.paints,484);
 f.step(520);assert.equal(f.pixels.size,242);f.step(690);assert.equal(f.pixels.size,0);assert.equal(f.frames.size,0);assert.equal(f.timers.size,1);assert.equal(f.dones,0);
 f.step(1600);assert.equal(f.swaps,1);assert.equal(f.dones,1);assert.equal(f.motion.listeners.size,0);assert.equal(f.visibility.listeners.size,0);assert.equal(f.timers.size,0);
});
test('elapsed-time coverage is independent of 60 vs 120 Hz sample frequency',()=>{
 const a=fixture(),b=fixture();for(let i=0;i<=12;i++)a.step(i*1000/60);for(let i=0;i<=24;i++)b.step(i*1000/120);assert.deepEqual(a.pixels,b.pixels);assert.equal(a.paints,b.paints);a.stop();b.stop();
});
test('reduced motion, hidden document or missing context complete immediately',()=>{
 for(const options of [{reduced:true},{hidden:true},{noContext:true}]){const f=fixture(options);assert.equal(f.swaps,1);assert.equal(f.dones,1);assert.equal(f.frames.size,0);assert.equal(f.timers.size,0);f.stop();assert.equal(f.dones,1);}
});
test('runtime preference change cancels outstanding animation and commits once',()=>{
 const f=fixture();f.step(0);f.step(100);f.motion.change(true);assert.equal(f.swaps,1);assert.equal(f.dones,1);assert.equal(f.pixels.size,0);assert.equal(f.frames.size,0);assert.equal(f.motion.listeners.size,0);f.step(2000);assert.equal(f.dones,1);
});
test('unmount during cover or idle hold cancels all work without stale completion',()=>{
 for(const holding of [false,true]){const f=fixture();f.step(0);f.step(holding?340:100);if(holding)f.step(680);const swapped=f.swaps;f.stop();f.step(3000);f.visibility.change(true);assert.equal(f.swaps,swapped);assert.equal(f.dones,0);assert.equal(f.frames.size,0);assert.equal(f.timers.size,0);assert.equal(f.pixels.size,0);assert.equal(f.visibility.listeners.size,0);}
});
test('unready incoming holds full 484-cell opaque cover until decoded; failed or timed-out incoming degrades safely without swap',()=>{
 let swapState='pending';
 const delayed=fixture({getSwapState:()=>swapState,maxSwapWaitMs:1200});
 delayed.step(0);delayed.step(340);
 assert.equal(delayed.pixels.size,484);assert.equal(delayed.swaps,0,'holds swap while pending');
 delayed.step(740);
 assert.equal(delayed.pixels.size,484);assert.equal(delayed.swaps,0,'continues holding without revealing pixels');
 swapState='decoded';delayed.step(840);
 assert.equal(delayed.swaps,1,'commits once decoded');assert.equal(delayed.fallbacks.length,0);assert.equal(delayed.pixels.size,484);
 delayed.step(1010);assert.equal(delayed.pixels.size,242);
 delayed.step(1180);assert.equal(delayed.pixels.size,0);assert.equal(delayed.dones,0);
 delayed.step(2100);assert.equal(delayed.dones,1,'extends hold past crossfade settle');

 const timedOut=fixture({getSwapState:()=>'pending',maxSwapWaitMs:600});
 timedOut.step(0);timedOut.step(340);assert.equal(timedOut.swaps,0);
 timedOut.step(940);assert.equal(timedOut.swaps,0,'timeout never swaps onto undecoded plate');assert.deepEqual(timedOut.fallbacks,['timeout']);
 timedOut.step(1280);assert.equal(timedOut.pixels.size,0);timedOut.step(2200);assert.equal(timedOut.dones,1);

 const failed=fixture({getSwapState:()=>'failed',maxSwapWaitMs:1200});
 failed.step(0);failed.step(340);assert.equal(failed.swaps,0,'failed image never commits broken incoming plate');assert.deepEqual(failed.fallbacks,['failed']);
 failed.step(680);assert.equal(failed.pixels.size,0);failed.step(1600);assert.equal(failed.dones,1);
});
