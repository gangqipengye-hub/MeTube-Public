import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const C=require('../../src/main/webapp/static/js/video-workspace-core.js');
const N=require('../../src/main/webapp/static/js/watch-notes-core.js');
const M=require('../../src/main/webapp/static/js/media-catalog-core.js');
const note=(id='note0001',start=0,end=null)=>({id,start,end,title:'重点',text:'例题\n解析',tags:['Java'],color:'teal'});
const draft=(revision=0,notes=[])=>({revision,rating:0,status:'none',summary:'',tags:[],notes});
const item=(videoId=3,revision=0,notes=[])=>({videoId,title:'Video title',...draft(revision,notes)});
const row=(videoId=3)=>({videoId,title:'Title',revision:1,rating:4,status:'watching',summary:'Example',noteCount:2});
const fail=(fn)=>assert.throws(fn);
test('normalization and deterministic ordering',()=>{
    const d=C.draft({...draft(0,[note('note0002',4),note('note0001',0)]),tags:['Ｚ','a'],summary:' a\r\nb '});
    assert.deepEqual(d.notes.map(n=>n.id),['note0001','note0002']);assert.deepEqual(d.tags,['a','Ｚ']);assert.equal(d.summary,'a\nb');
});
test('invalid note ranges and time upper bound',()=>{
    fail(()=>C.note(note('note0001',5,5)));fail(()=>C.note(note('note0001',-1)));fail(()=>C.note(note('note0001',C.LIMITS.ms+1)));
    assert.equal(C.note(note('note0001',C.LIMITS.ms)).start,C.LIMITS.ms);
});
test('milliseconds round trip from hours to seven days',()=>{
    for(const time of [0,1,999,1000,61501,3600001,C.LIMITS.ms])assert.equal(C.parseTime(C.formatTime(time)),time);
    assert.equal(C.parseTime('1:02.7'),62700);fail(()=>C.parseTime('00:60'));fail(()=>C.parseTime('3.1'));
});
test('duplicate normalized tags are rejected',()=>fail(()=>C.tags(['Ａ','a'])));
test('control and malformed unicode rejected',()=>{
    for(const s of ['a\u0000','a\u0080','\ud800','\udc00'])fail(()=>C.text(s,100));
    assert.equal(C.text('😀',100),'😀');
});
test('invalid revision and rating rejected',()=>{
    fail(()=>C.draft(draft(-1)));fail(()=>C.draft({...draft(),rating:6}));fail(()=>C.draft({...draft(),revision:Number.MAX_SAFE_INTEGER}));
});
test('duplicate note ID and excessive array rejected',()=>{
    fail(()=>C.draft(draft(0,[note(),note()])));fail(()=>C.draft(draft(0,Array.from({length:201},(_,i)=>note('note000'+i)))));
});
test('byte budget checks Unicode bytes',()=>{
    const ns=Array.from({length:200},(_,i)=>({...note('note000'+i),text:'汉'.repeat(1000)}));fail(()=>C.draft(draft(0,ns)));
});
test('response identity mismatch and title validation',()=>{
    assert.equal(C.item(item(),3).videoId,3);fail(()=>C.item(item(),4));fail(()=>C.item({...item(),title:''},3));
});
test('keyset page accepts descending ids and next cursor',()=>{
    assert.deepEqual(C.page({items:[row(8),row(7)],nextBefore:7},0,2).items.map(r=>r.videoId),[8,7]);
    assert.equal(C.page({items:[],nextBefore:null}).nextBefore,null);
});
test('keyset cursor refuses duplicate/out of order records',()=>{
    fail(()=>C.page({items:[row(3),row(3)],nextBefore:null}));fail(()=>C.page({items:[row(4)],nextBefore:null},4));
    fail(()=>C.page({items:[row(3),row(4)],nextBefore:null}));
});
test('malformed cursor, revision or count refused',()=>{
    fail(()=>C.page({items:[row(3)],nextBefore:4},0,1));fail(()=>C.page({items:[row(3)],nextBefore:3}));
    fail(()=>C.page({items:[{...row(),revision:0}],nextBefore:null}));fail(()=>C.page({items:[{...row(),noteCount:201}],nextBefore:null}));
});
test('private query preserved as structured POST body',()=>{
    const body=C.searchBody({query:'x&tag=y%_',tag:'学习',status:'finished',minRating:3,notesOnly:true},12,5);
    assert.deepEqual(body,{query:'x&tag=y%_',tag:'学习',status:'finished',minRating:3,notesOnly:true,before:12,limit:5});
});
test('invalid filter inputs refused',()=>{
    fail(()=>C.filters({status:'bad'}));fail(()=>C.filters({minRating:6}));fail(()=>C.filters({notesOnly:'false'}));
});
test('batch sorts unique IDs and verifies returned versions',()=>{
    const b=C.batch([row(5),row(3)],'paused');assert.deepEqual(b.targets,[{videoId:3,revision:1},{videoId:5,revision:1}]);
    assert.equal(C.checkBatch({updated:[{videoId:3,revision:2},{videoId:5,revision:2}]},b),2);
    fail(()=>C.checkBatch({updated:[{videoId:3,revision:3},{videoId:5,revision:2}]},b));
});
test('batch rejects duplicates, empty selection, unknown status',()=>{
    fail(()=>C.batch([row(),row()],'none'));fail(()=>C.batch([],'none'));fail(()=>C.batch([row()],'admin'));fail(()=>C.batch([{videoId:3,revision:0}],'none'));
});
test('local import uses existing R8 and R9 validated records',()=>{
    const localNotes=N.normalizeNotes([note()]);const localCatalog=M.entry({id:'3',rating:4,status:'watching',tags:['学习'],note:'Review',updated:0});
    const m=C.mergeLocal(draft(),localNotes,localCatalog);assert.equal(m.report.notesAdded,1);assert.equal(m.report.fieldsAdded,3);assert.equal(m.draft.summary,'Review');
});
test('local import never replaces a conflicting remote note',()=>{
    const m=C.mergeLocal({...draft(7,[note()]),rating:3,status:'finished',summary:'server',tags:['Java']},[{...note(),text:'local'}],{rating:5,status:'paused',note:'local',tags:['java','Other']});
    assert.equal(m.report.notesConflicts,1);assert.equal(m.report.fieldsConflicts,3);assert.equal(m.report.tagsAdded,1);assert.equal(m.draft.notes[0].text,'例题\n解析');assert.equal(m.draft.revision,7);assert.equal(m.draft.rating,3);
});
test('local import identical notes recognized',()=>{
    const m=C.mergeLocal(draft(1,[note()]),[note()],null);assert.equal(m.report.notesIdentical,1);assert.equal(m.draft.notes.length,1);
});
test('tag import cap keeps current tags',()=>{
    const tags=Array.from({length:12},(_,i)=>'Tag'+i);const m=C.mergeLocal({...draft(),tags},[],{rating:0,status:'none',note:'',tags:['New']});
    assert.equal(m.report.tagsSkipped,1);assert.equal(m.draft.tags.length,12);
});
test('local import does not mutate input on invalid data',()=>{
    const old=draft(0,[note()]),before=JSON.stringify(old);fail(()=>C.mergeLocal(old,[{...note('note0002'),start:-1}],null));assert.equal(JSON.stringify(old),before);
});
test('note edit creates, updates and deletes without changing revision',()=>{
    const a=C.noteOperation(draft(3),{type:'put',note:note()});const b=C.noteOperation(a,{type:'put',note:{...note(),title:'Edited'}});assert.equal(b.notes[0].title,'Edited');
    const c=C.noteOperation(b,{type:'delete',id:'note0001'});assert.equal(c.revision,3);assert.equal(c.notes.length,0);assert.equal(a.notes[0].title,'重点');fail(()=>C.noteOperation(c,{type:'delete',id:'note0001'}));
});
test('search notes normalizes text and tags',()=>{
    const d=draft(0,[note(),{...note('note0002'),tags:['ＡＢＣ']}]);assert.equal(C.filteredNotes(d,'abc').length,1);assert.equal(C.filteredNotes(d,'解析').length,2);
});
test('seek requires finite valid duration and does not clamp silently',()=>{
    assert.equal(C.seek(1234,2),1.234);fail(()=>C.seek(1234,1));fail(()=>C.seek(1,Infinity));fail(()=>C.seek(0,0));
});
test('text export is readable and does not evaluate markup',()=>{
    const out=C.exportText({...item(3,1,[{...note(),title:'<script>test</script>'}]),summary:'plain'});assert.match(out,/00:00:00\.000/);assert.match(out,/<script>test<\/script>/);assert.match(out,/视频编号：3/);
});
