import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),C=require('../../src/main/webapp/static/js/subtitle-workbench-core.js');
const e=code=>error=>error.code===code;
const cue=(id='a',start=1000,end=2000,text='测试字幕')=>({id,start,end,text});
const base=[cue('a',1000,2000,'Hello 世界'),cue('b',2500,3500,'HELLO 第二行'),cue('c',4000,6000,'第三行')];

test('millisecond parser accepts editing timestamps, comma or decimal; rejects malformed',()=>{
 assert.equal(C.parseTime('00:01:02,125'),62125);assert.equal(C.parseTime('01:02.1'),62100);assert.equal(C.formatTime(62125,','),'00:01:02,125');
 for(const value of ['-01:00','00:99','01:02.1234','1','1:02:03.2x'])assert.throws(()=>C.parseTime(value),e('TIME'));
});
test('strict cue schema rejects invalid spans, blank/control text, unknown fields',()=>{
 assert.throws(()=>C.cue(cue('a',1000,1000)),e('RANGE'));assert.throws(()=>C.cue(cue('a',0,1000,' ')),e('TEXT'));assert.throws(()=>C.cue(cue('a',0,1000,'a\n\nb')),e('TEXT'));assert.throws(()=>C.cue({...cue(),sourcePath:'private'}),e('FIELDS'));
 assert.equal(C.cue(cue('a',0,1000,' <i>文本</i> ')).text,'<i>文本</i>');
});
test('import adapter creates stable distinct IDs and orders source cues',()=>{
 const source=[{start:2000,end:3000,text:'two'},{start:0,end:1000,text:'one'}];const result=C.fromParsed(source);assert.deepEqual(result.map(c=>c.id),['cue2','cue1']);assert.equal(source[0].start,2000);
});
test('normalize enforces cue count, byte capacity and identity uniqueness',()=>{
 assert.throws(()=>C.normalize([cue(),cue()]),e('DUPLICATE'));assert.throws(()=>C.normalize(Array.from({length:10001},(_,i)=>cue(String(i)))),e('CUE_LIMIT'));assert.throws(()=>C.normalize(Array.from({length:200},(_,i)=>cue(String(i),0,1000,'字'.repeat(4000)))),e('BYTE_LIMIT'));
});
test('insert, update and remove do not mutate previous snapshot',()=>{
 const before=JSON.stringify(base);const added=C.insert(base,cue('d',0,500,'start'));assert.equal(added[0].id,'d');assert.equal(C.update(added,{...added[0],text:'changed'})[0].text,'changed');assert.equal(C.remove(added,['d']).length,3);assert.equal(JSON.stringify(base),before);
 assert.throws(()=>C.update(base,cue('missing')),e('NOT_FOUND'));assert.throws(()=>C.remove(base,['missing']),e('NOT_FOUND'));
});
test('split enforces strictly internal boundary and explicit text',()=>{
 const result=C.split(base,'a',1500,'new','first','second');assert.deepEqual(result.slice(0,2).map(x=>[x.start,x.end,x.text]),[[1000,1500,'first'],[1500,2000,'second']]);assert.throws(()=>C.split(base,'a',2000,'new','first','second'),e('RANGE'));
});
test('merge only adjacent cues; preserves outer time envelope and text',()=>{
 const result=C.join(base,['b','a'],'merged');assert.equal(result.length,2);assert.deepEqual(result[0],cue('merged',1000,3500,'Hello 世界\nHELLO 第二行'));assert.throws(()=>C.join(base,['a','c'],'merged'),e('ADJACENT'));
});
test('offset preview refuses invalid global edits without partial mutation',()=>{
 const result=C.transform(base,1,-1500);assert.equal(result.valid,false);assert.equal(result.summary.invalid,1);assert.deepEqual(result.cues,base);
});
test('explicit clipping reports discarded and truncated rows',()=>{
 const result=C.transform(base,1,-3000,{clip:true,duration:2000});assert.equal(result.valid,true);assert.deepEqual(result.summary,{moved:2,clipped:2,dropped:1,invalid:0});assert.deepEqual(result.cues.map(c=>[c.start,c.end]),[[0,500],[1000,2000]]);
});
test('two-anchor mapping corrects linear drift and offset exactly at anchors',()=>{
 const t=C.anchorTransform(1000,2000,10000,11900);assert.equal(t.scale,1.1);assert.ok(Math.abs(t.offset-900)<1e-6);const next=C.transform([cue('a',1000,10000)],t.scale,t.offset);assert.deepEqual(next.cues.map(c=>[c.start,c.end]),[[2000,11900]]);assert.throws(()=>C.anchorTransform(1000,2000,1100,2200),e('ANCHORS'));
});
test('selected-only adjustments preserve nonselected cue timing',()=>{
 const r=C.transform(base,1,500,{ids:['b']});assert.deepEqual(r.cues.map(c=>[c.id,c.start,c.end]),[['a',1000,2000],['b',3000,4000],['c',4000,6000]]);assert.throws(()=>C.transform(base,1,100,{ids:['missing']}),e('NOT_FOUND'));
});
test('search and literal replace support case sensitivity and literal metacharacters',()=>{
 assert.equal(C.find(base,'hello').length,2);assert.equal(C.find(base,'hello',true).length,0);const r=C.replace([cue('a',0,1000,'a.b a.b axb')],'a.b','$&');assert.equal(r.cues[0].text,'$& $& axb');assert.equal(r.matches,2);assert.equal(r.changed,1);
 const selected=C.replace(base,'hello','你好',{ids:['a']});assert.equal(selected.cues[0].text,'你好 世界');assert.equal(selected.cues[1].text,base[1].text);
 assert.throws(()=>C.replace(base,'Hello 世界',''),e('TEXT'));
});
test('diagnostics expose overlap, short, beyond-duration and reading-speed flags',()=>{
 const d=C.diagnostics([cue('a',0,2000,'first'),cue('b',1000,1100,'abcdefghijk'),cue('c',3000,4000,'last')],3500);assert.equal(d.overlap,1);assert.equal(d.tooShort,1);assert.equal(d.outside,1);assert.equal(d.fast,1);assert.deepEqual(d.issues.find(x=>x.id==='b').flags,['overlap','short','fast']);
});
test('active index handles nested and overlapping cues and half-open boundaries',()=>{
 const rows=[cue('a',0,10000,'long'),cue('b',1000,2000,'short'),cue('c',3000,4000,'next')];const index=C.buildIndex(rows);
 assert.deepEqual(index.active(1500).map(c=>c.id),['a','b']);assert.deepEqual(index.active(2000).map(c=>c.id),['a']);assert.deepEqual(index.active(3000).map(c=>c.id),['a','c']);assert.deepEqual(index.active(10000),[]);
});
test('indexed results agree with naive scan for deterministic varied intervals',()=>{
 const rows=C.normalize(Array.from({length:300},(_,i)=>cue('c'+i,i*19,i*19+300+(i*13)%1000,'text')));const index=C.buildIndex(rows);
 for(let t=0;t<7000;t+=31)assert.deepEqual(index.active(t).map(c=>c.id),rows.filter(c=>c.start<=t&&t<c.end).map(c=>c.id));
});
test('SRT and VTT export correct timestamps, VTT escapes markup, no empty export',()=>{
 const rows=[cue('a',1000,2000,'<b>& 文本')];assert.equal(C.serialize(rows,'srt'),'1\n00:00:01,000 --> 00:00:02,000\n<b>& 文本\n');assert.equal(C.serialize(rows,'vtt'),'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n&lt;b&gt;&amp; 文本\n');assert.throws(()=>C.serialize([],'srt'),e('EMPTY'));
});
test('undo redo preserve snapshots; new edit after undo truncates redo',()=>{
 const h=C.history(base);assert.equal(h.commit(base),false);assert.equal(h.commit(C.remove(base,['a'])),true);assert.equal(h.snapshot().length,2);assert.equal(h.undo(),true);assert.deepEqual(h.snapshot(),base);assert.equal(h.redo(),true);assert.equal(h.snapshot().length,2);h.undo();h.commit(C.remove(base,['b']));assert.equal(h.canRedo(),false);assert.deepEqual(h.snapshot().map(c=>c.id),['a','c']);
});
test('history snapshot is isolated and history count bounded',()=>{
 const h=C.history([cue()]);h.snapshot()[0].text='evil';assert.equal(h.snapshot()[0].text,'测试字幕');for(let i=0;i<40;i++)h.commit([cue('a',0,1000,String(i))]);let count=0;while(h.undo())count++;assert.equal(count,C.MAX_HISTORY);h.reset();assert.equal(h.canUndo(),false);assert.deepEqual(h.snapshot(),[]);
});
