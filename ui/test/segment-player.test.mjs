import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const c=require('../../src/main/webapp/static/js/segment-player-core.js');
const error=code=>e=>e.code===code;
const segment=(id='segment1',start=1000,end=2000,repeats=1,title='片段')=>({id,title,start,end,repeats});
class FakePlayer extends EventTarget {
  constructor(){super();this.position=0;this.duration=10;this.readyState=4;this.paused=true;this.seeking=false;this.loop=false;this.playbackRate=1;this.pauseCalls=0;this.seekWrites=[];this.playCalls=0;}
  get currentTime(){return this.position;}
  set currentTime(value){this.seekWrites.push(value);this.position=value;this.seeking=true;this.dispatchEvent(new Event('seeking'));}
  finishSeek(){this.seeking=false;this.dispatchEvent(new Event('seeked'));}
  play(){this.playCalls++;this.paused=false;this.dispatchEvent(new Event('playing'));return Promise.resolve();}
  pause(){this.pauseCalls++;this.paused=true;this.dispatchEvent(new Event('pause'));}
  advance(value){this.position=value;this.dispatchEvent(new Event('timeupdate'));}
  userSeek(value){this.position=value;this.seeking=true;this.dispatchEvent(new Event('seeking'));this.finishSeek();}
}
function fixture(){
  const player=new FakePlayer(),document=new EventTarget(),events=[],timers=new Map();let id=0;document.hidden=false;
  const engine=c.controller({player,document,onChange:value=>events.push(value),setTimer:(fn,wait)=>{timers.set(++id,{fn,wait});return id;},clearTimer:id=>timers.delete(id)});
  const runTimer=()=>{const entry=timers.entries().next().value;if(!entry)return;timers.delete(entry[0]);entry[1].fn();};
  return {player,document,engine,events,timers,runTimer};
}
const memory=()=>{const values=new Map();return {values,getItem:k=>values.has(k)?values.get(k):null,setItem:(k,v)=>values.set(k,v)};};

test('millisecond timestamp parsing and formatting round trip',()=>{
  assert.equal(c.parseTime('01:02.345'),62345);
  assert.equal(c.parseTime('12:01:02.005'),43262005);
  assert.equal(c.formatTime(43262005),'12:01:02.005');
  assert.equal(c.seconds(1.23456),1235);
  for(const v of ['1','00:60','-1:00','1:02.1234','01:00:00.1x','169:00:00'])assert.throws(()=>c.parseTime(v),error('TIME'));
});
test('validates duration, range length and repeats',()=>{
  assert.deepEqual(c.range(0,500,2),{start:0,end:500});
  assert.throws(()=>c.range(1000,1200,2),error('RANGE'));
  assert.throws(()=>c.range(0,2000,1),error('OUTSIDE_MEDIA'));
  assert.throws(()=>c.range(0,1000,Infinity),error('MEDIA_NOT_READY'));
  assert.throws(()=>c.segment(segment('segment1',0,1000,0)),error('REPEATS'));
  assert.throws(()=>c.segment(segment('segment1',0,1000,21)),error('REPEATS'));
});
test('strict schema refuses paths or unknown fields',()=>{
  assert.throws(()=>c.segment({...segment(),filePath:'private'}),error('FIELDS'));
  assert.throws(()=>c.segment(segment('bad')),error('SEGMENT_ID'));
  assert.throws(()=>c.segment(segment('segment1',0,1000,1,' ')),error('TITLE'));
  assert.equal(c.segment(segment('segment1',0,1000,1,'<img>')).title,'<img>');
});
test('queue ordering and edit/delete are deterministic and immutable',()=>{
  const list=[segment('segment1'),segment('segment2',2000,3000)];
  const reordered=c.move(list,'segment2',-1);assert.equal(reordered[0].id,'segment2');assert.equal(list[0].id,'segment1');
  assert.deepEqual(c.move(list,'segment1',-1),list);
  assert.equal(c.saveItem(list,{...list[0],title:'edited'})[0].title,'edited');
  assert.equal(c.removeItem(list,'segment2').length,1);
  assert.throws(()=>c.removeItem(list,'missing1'),error('NOT_FOUND'));
});
test('import/export preserves order and validates duplicates and byte limits',()=>{
  const list=[segment('segment2'),segment('segment1')];
  assert.deepEqual(c.parse('\uFEFF'+c.serialize(list)),list);
  assert.throws(()=>c.parse('{'),error('JSON'));
  assert.throws(()=>c.parse('a'.repeat(c.MAX_BYTES+1)),error('BYTE_LIMIT'));
  assert.throws(()=>c.segments([segment(),segment()]),error('DUPLICATE'));
  assert.throws(()=>c.segments(Array.from({length:101},(_,i)=>segment('segment'+i))),error('LIMIT'));
});
test('merge remaps conflicting identities and skips exact semantic duplicates',()=>{
  const original=[segment()];
  const incoming=[segment('segment2'),segment('segment1',2000,3000,3,'other')];
  const plan=c.planMerge(original,incoming,()=> 'remapped1');
  assert.equal(plan.duplicate,1);assert.equal(plan.added,1);assert.equal(plan.items[1].id,'remapped1');assert.equal(original.length,1);
});
test('separate owner and media storage keys and stale snapshot protection',()=>{
  const s=memory(),a=c.store(s,1,2),b=c.store(s,2,2),d=c.store(s,1,3);const stale=a.read();
  a.commit(stale,[segment()]);assert.equal(a.read().items.length,1);assert.deepEqual(b.read().items,[]);assert.deepEqual(d.read().items,[]);
  assert.throws(()=>a.commit(stale,[]),error('CONFLICT'));
  assert.throws(()=>c.store(s,'01',2),error('IDENTITY'));
});
test('storage failure refuses false success',()=>{
  const s=memory(),a=c.store(s,1,2);s.setItem=()=>{throw Error('quota');};assert.throws(()=>a.commit(a.read(),[segment()]),error('STORAGE'));assert.deepEqual(a.read().items,[]);
});
test('inactive media events never seek, pause, play or schedule timers',()=>{
  const f=fixture();f.player.play();f.player.advance(5);f.player.userSeek(3);f.player.dispatchEvent(new Event('ratechange'));
  assert.equal(f.engine.diagnostics().mode,'idle');assert.equal(f.player.seekWrites.length,0);assert.equal(f.player.pauseCalls,0);assert.equal(f.timers.size,0);
});
test('explicit activation seeks but never starts playback or overwrites native options',()=>{
  const f=fixture();f.player.playbackRate=1.5;
  assert.equal(f.engine.startLoop(1000,3000),true);assert.deepEqual(f.player.seekWrites,[1]);assert.equal(f.player.playCalls,0);assert.equal(f.player.loop,false);assert.equal(f.player.playbackRate,1.5);
  f.player.finishSeek();assert.equal(f.timers.size,0);assert.equal(f.engine.diagnostics().pendingSeek,false);
});
test('infinite A-B loop counts boundary transitions and maintains one pending wakeup',()=>{
  const f=fixture();f.engine.startLoop(1000,3000);f.player.finishSeek();f.player.play();assert.equal(f.timers.size,1);
  f.player.advance(2);assert.equal(f.timers.size,1);f.player.advance(3.02);assert.deepEqual(f.player.seekWrites,[1,1]);assert.equal(f.engine.diagnostics().pass,2);assert.equal(f.timers.size,0);
  f.player.finishSeek();assert.equal(f.timers.size,1);f.player.advance(3.1);assert.equal(f.engine.diagnostics().pass,3);assert.equal(f.player.pauseCalls,0);
});
test('finite queue repeats first segment then advances, final completion pauses exactly once',()=>{
  const f=fixture();f.engine.startQueue([segment('segment1',1000,2000,2),segment('segment2',5000,6000,1)]);f.player.finishSeek();f.player.play();
  f.player.advance(2);assert.equal(f.engine.diagnostics().pass,2);f.player.finishSeek();f.player.advance(2.01);assert.equal(f.engine.diagnostics().index,1);assert.equal(f.player.currentTime,5);f.player.finishSeek();f.player.advance(6.01);
  assert.equal(f.engine.diagnostics().mode,'idle');assert.equal(f.engine.diagnostics().reason,'completed');assert.equal(f.player.pauseCalls,1);assert.equal(f.timers.size,0);f.player.advance(9);assert.equal(f.player.pauseCalls,1);
});
test('external seek exits training without forcing a seek back',()=>{
  const f=fixture();f.engine.startLoop(1000,2000);f.player.finishSeek();f.player.play();f.player.userSeek(5);
  assert.equal(f.engine.diagnostics().reason,'manual-seek');assert.equal(f.player.currentTime,5);assert.deepEqual(f.player.seekWrites,[1]);assert.equal(f.timers.size,0);
});
test('pause, waiting and stalled cancel pending timer; resume keeps one wakeup',()=>{
  const f=fixture();f.engine.startLoop(1000,4000);f.player.finishSeek();f.player.play();assert.equal(f.timers.size,1);
  f.player.dispatchEvent(new Event('waiting'));assert.equal(f.timers.size,0);f.player.dispatchEvent(new Event('playing'));assert.equal(f.timers.size,1);f.player.pause();assert.equal(f.timers.size,0);
  f.player.play();assert.equal(f.timers.size,1);f.player.dispatchEvent(new Event('stalled'));assert.equal(f.timers.size,0);assert.equal(f.engine.diagnostics().mode,'loop');
});
test('wakeups use actual media time, not wall-clock assumptions',()=>{
  const f=fixture();f.engine.startLoop(1000,2000);f.player.finishSeek();f.player.play();f.runTimer();assert.deepEqual(f.player.seekWrites,[1]);assert.equal(f.timers.size,1);
  f.player.position=2.1;f.runTimer();assert.deepEqual(f.player.seekWrites,[1,1]);assert.equal(f.timers.size,0);
});
test('native loop is not modified; conflict rejected or stops an existing training session',()=>{
  const f=fixture();f.player.loop=true;assert.throws(()=>f.engine.startLoop(1000,2000),error('NATIVE_LOOP'));assert.equal(f.player.loop,true);
  f.player.loop=false;f.engine.startLoop(1000,2000);f.player.finishSeek();f.player.play();f.player.loop=true;f.player.advance(1.5);assert.equal(f.engine.diagnostics().reason,'native-loop');assert.equal(f.player.loop,true);assert.equal(f.timers.size,0);
});
test('hidden document cancels training and refuses background restart',()=>{
  const f=fixture();f.engine.startLoop(1000,2000);f.player.finishSeek();f.player.play();f.document.hidden=true;f.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(f.engine.diagnostics().reason,'hidden');assert.equal(f.timers.size,0);assert.throws(()=>f.engine.startLoop(1000,2000),error('HIDDEN'));
});
test('duration changes, source changes and errors stop without modifying media',()=>{
  for(const event of ['emptied','error','abort','loadstart','durationchange']){const f=fixture();f.engine.startLoop(1000,2000);f.player.finishSeek();f.player.play();if(event==='durationchange')f.player.duration=1;f.player.dispatchEvent(new Event(event));assert.equal(f.engine.diagnostics().reason,'media-changed');assert.equal(f.timers.size,0);}
});
test('native ended hands control back to host without auto-resume',()=>{
  const f=fixture();f.engine.startLoop(1000,10000);f.player.finishSeek();f.player.play();f.player.position=10;f.player.paused=true;f.player.dispatchEvent(new Event('ended'));
  assert.equal(f.engine.diagnostics().reason,'native-ended');assert.equal(f.player.playCalls,1);assert.equal(f.player.pauseCalls,0);assert.deepEqual(f.player.seekWrites,[1]);
});
test('dispose cancels timer and listeners and rejects further activation',()=>{
  const f=fixture();f.engine.startLoop(1000,2000);f.player.finishSeek();f.player.play();const callback=[...f.timers.values()][0].fn;f.engine.dispose();f.engine.dispose();f.player.advance(2.3);callback();assert.equal(f.timers.size,0);assert.deepEqual(f.player.seekWrites,[1]);assert.throws(()=>f.engine.startLoop(1000,2000),error('DISPOSED'));
});
test('unready video and invalid queue do not disturb existing playback',()=>{
  const f=fixture();f.player.readyState=0;assert.throws(()=>f.engine.startLoop(1000,2000),error('MEDIA_NOT_READY'));f.player.readyState=4;assert.throws(()=>f.engine.startQueue([]),error('EMPTY_QUEUE'));assert.throws(()=>f.engine.startQueue([segment('segment1',1000,11000)]),error('OUTSIDE_MEDIA'));assert.deepEqual(f.player.seekWrites,[]);
});
