import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const C=require('../../src/main/webapp/static/js/anime-watch-plan-core.js');
const p=(changes={})=>({revision:0,status:'none',rating:0,priority:0,targetDate:null,note:'',...changes});
const ep=(id,road='A',changes={})=>({id,name:`第 ${id} 集`,road,index:id,position:0,duration:100,...changes});
const detail=(changes={})=>({id:7,title:'番剧',plan:p(),episodes:[ep(1),ep(2,'A',{position:90}),ep(3,'B')],markedIds:[1],...changes});
const row=(id,changes={})=>({id,title:'番剧 '+id,ruleName:'本地',plan:p(changes),episodeCount:12,manualCount:0});
test('Gregorian dates, nullable date, full year range',()=>{
    assert.equal(C.date('2024-02-29'),'2024-02-29');assert.equal(C.date(''),null);assert.equal(C.date('1900-01-01'),'1900-01-01');
    for(const value of ['2025-02-29','2100-02-29','2026-13-01','2026-01-00','1899-12-31','2026-2-2','0000-01-01'])assert.throws(()=>C.date(value));
});
test('date grouping uses a local calendar day, not UTC elapsed seconds',()=>{
    const d=new Date(2026,10,29,23,50);assert.equal(C.today(d),'2026-11-29');assert.equal(C.dateState('2026-11-28','2026-11-29'),'overdue');assert.equal(C.dateState('2026-11-29','2026-11-29'),'today');assert.equal(C.dateState(null,'2026-11-29'),'none');
});
test('reject unsafe IDs, noninteger revisions and out-of-range rating',()=>{
    for(const id of [0,-1,'1',2.5,NaN,Number.MAX_SAFE_INTEGER+1])assert.throws(()=>C.id(id));
    for(const changes of [{revision:-1},{rating:6},{priority:4},{status:'other'},{rating:'5'}])assert.throws(()=>C.plan(p(changes)));
});
test('multiline text canonicalized; surrogate and control checks',()=>{
    assert.equal(C.text('  hello\r\n你好😀  ',30,true),'hello\n你好😀');
    for(const value of ['x\ud800','x\udc00','a\u0085b','a\0b'])assert.throws(()=>C.text(value,100,true));
    assert.throws(()=>C.text('a\nb',100));assert.throws(()=>C.text(' '.repeat(4),100,false,true));
});
test('library strips private network and filesystem fields',()=>{
    const r=C.library({items:[{...row(1),sourceUrl:'private',filePath:'private'}],truncated:false});assert.equal('sourceUrl' in r.items[0],false);assert.equal('filePath' in r.items[0],false);
});
test('library count cap and duplicates',()=>{
    assert.throws(()=>C.library({items:[row(1),row(1)],truncated:false}));assert.throws(()=>C.library({items:Array.from({length:1001},(_,i)=>row(i+1)),truncated:false}));assert.throws(()=>C.summary({...row(1),manualCount:13}));
});
test('episode progress normalized and private data not projected',()=>{
    const raw={...ep(1),pageUrl:'private',resolvedUrl:'private'};const actual=C.episode(raw);assert.equal('pageUrl' in actual,false);assert.equal('resolvedUrl' in actual,false);assert.throws(()=>C.episode({...ep(2),duration:Infinity}));
});
test('episode marks must belong to current detail',()=>{
    assert.throws(()=>C.detail(detail({markedIds:[999]})));assert.throws(()=>C.detail(detail({markedIds:[1,1]})));assert.throws(()=>C.detail(detail({episodes:[ep(1),ep(1)]})));
});
test('automatic completion uses duration and 90 percent threshold',()=>{
    assert.equal(C.autoFinished(ep(1,'A',{position:89.999})),false);assert.equal(C.autoFinished(ep(1,'A',{position:90})),true);assert.equal(C.autoFinished(ep(1,'A',{position:90,duration:0})),false);assert.equal(C.percent(ep(1,'A',{position:120})),100);
});
test('per-road aggregation never double counts one record',()=>{
    const groups=C.roadGroups(detail().episodes,[1,2,3]);assert.deepEqual(groups.map(({road,manual,automatic,done})=>({road,manual,automatic,done})),[{road:'A',manual:2,automatic:1,done:2},{road:'B',manual:1,automatic:0,done:1}]);
});
test('road order and episode sorting stable',()=>{
    const list=[ep(9,'B',{index:2}),ep(7,'A',{index:1}),ep(8,'B',{index:1}),ep(6,'B',{index:1})];const groups=C.roadGroups(list,[]);assert.deepEqual(groups.map(g=>g.road),['B','A']);assert.deepEqual(groups[0].episodes.map(e=>e.id),[6,8,9]);assert.equal(list[0].id,9);
});
test('episode filter combines manual, auto and search',()=>{
    const list=detail().episodes;assert.deepEqual(C.filterEpisodes(list,[1],{completion:'done'}).map(x=>x.id),[1,2]);assert.deepEqual(C.filterEpisodes(list,[1],{completion:'todo'}).map(x=>x.id),[3]);assert.deepEqual(C.filterEpisodes(list,[1],{completion:'manual'}).map(x=>x.id),[1]);assert.deepEqual(C.filterEpisodes(list,[1],{query:'第 ２ 集'}).map(x=>x.id),[2]);
});
test('marking one filtered road preserves other road selection',()=>{
    const current=[3],updated=C.selectionFor(current,[ep(1),ep(2)],true);assert.deepEqual(updated,[1,2,3]);assert.deepEqual(C.selectionFor(updated,[ep(1)],false),[2,3]);assert.deepEqual(current,[3]);
});
test('draft does not mutate loaded detail and edit carries prior membership',()=>{
    const source=detail({plan:p({revision:3})}),draft=C.draft(source);draft.plan.rating=5;draft.markedIds=[2,1];
    assert.deepEqual(C.edit(source,draft),{...p({revision:3,rating:5}),previousMarkedIds:[1],markedIds:[1,2]});assert.equal(source.plan.rating,0);assert.deepEqual(source.markedIds,[1]);
});
test('dirty check handles invalid form fields and normalized no-op',()=>{
    const source=detail(),draft=C.draft(source);assert.equal(C.changed(source,draft),false);draft.plan.note='  ';assert.equal(C.changed(source,draft),false);draft.plan.targetDate='2026-99-99';assert.equal(C.changed(source,draft),true);assert.throws(()=>C.edit(source,draft));
});
test('save result must match version and all intended fields',()=>{
    const source=detail(),draft=C.draft(source);draft.plan.status='planned';draft.markedIds=[3];
    const result=C.saveResponse(source,draft,p({revision:1,status:'planned'}));assert.deepEqual(result.markedIds,[3]);assert.equal(result.episodes[1].position,90);assert.throws(()=>C.saveResponse(source,draft,p({revision:2,status:'planned'})));assert.throws(()=>C.saveResponse(source,draft,p({revision:1,status:'finished'})));
});
test('draft cannot change revision or inject a nonexistent episode',()=>{
    const source=detail(),draft=C.draft(source);draft.plan.revision=3;assert.throws(()=>C.edit(source,draft));draft.plan.revision=0;draft.markedIds=[44];assert.throws(()=>C.edit(source,draft));
});
test('statistics exclude finished and dropped titles from due counts',()=>{
    const data=[row(1,{status:'watching',targetDate:'2026-11-28',rating:4}),row(2,{status:'planned',targetDate:'2026-11-29'}),row(3,{status:'finished',targetDate:'2026-11-28',rating:2}),row(4,{status:'dropped',targetDate:'2026-11-28'})];
    const result=C.stats(data,'2026-11-29');assert.equal(result.overdue,1);assert.equal(result.dueToday,1);assert.equal(result.averageRating,3);assert.equal(result.counts.finished,1);
});
test('filter and date ordering',()=>{
    const data=[row(1,{rating:1}),row(2,{status:'planned',targetDate:'2026-12-01',rating:4}),row(3,{status:'planned',targetDate:'2026-11-30',rating:3})];
    assert.deepEqual(C.filterRows(data,{status:'planned',sort:'date',day:'2026-11-29'}).map(r=>r.id),[3,2]);assert.deepEqual(C.filterRows(data,{sort:'rating'}).map(r=>r.id),[2,3,1]);assert.deepEqual(C.filterRows(data,{query:'番剧 ２'}).map(r=>r.id),[2]);
});
test('pagination clamps stale page; bounded page size',()=>{
    const data=Array.from({length:91},(_,i)=>row(i+1));assert.equal(C.page(data,999).page,3);assert.equal(C.page(data,3).items.length,11);assert.equal(C.page([],3).pages,1);assert.throws(()=>C.page(data,0));assert.throws(()=>C.page(data,1,101));
});
test('batch includes exact revisions in stable order',()=>{
    const data=[row(2,{revision:4}),row(1,{revision:8})];assert.deepEqual(C.batch(data,new Set([2,1]),'finished'),{items:[{id:1,revision:8},{id:2,revision:4}],status:'finished'});assert.throws(()=>C.batch(data,new Set([9]),'finished'));assert.throws(()=>C.batch(data,new Set(),'finished'));
});
test('batch selection and maximum marks bounded',()=>{
    const data=Array.from({length:51},(_,i)=>row(i+1));assert.throws(()=>C.batch(data,new Set(data.map(r=>r.id)),'planned'));assert.equal(C.marks(Array.from({length:2000},(_,i)=>i+1)).length,2000);assert.throws(()=>C.marks(Array.from({length:2001},(_,i)=>i+1)));
});
