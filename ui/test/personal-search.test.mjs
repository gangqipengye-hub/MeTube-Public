import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const C=require('../../src/main/webapp/static/js/personal-search-core.js');
const hit=(id=4,noteId='note0001')=>({id,title:'Title',subtitle:'Note',excerpt:'Text',noteId,start:1200,end:null,status:'watching',rating:4});
const anime=(id=3)=>({id,title:'Series',subtitle:'追番计划',excerpt:'Note',noteId:null,start:null,end:null,status:'dropped',rating:3});
const collection=(id=3)=>({...anime(id),title:'Collection',subtitle:'2 首音乐',status:null,rating:null});
test('private body input and cursor preserve type',()=>{
    assert.deepEqual(C.input('note','a%_&b',{id:4,noteId:'note0001'},20),{kind:'note',query:'a%_&b',after:{id:4,noteId:'note0001'},limit:20});
});
test('invalid kind query cursor or limit refused',()=>{
    for(const args of [['checkpoint',''],['note','a\nb'],['note','',{id:4,noteId:null}],['anime','',{id:4,noteId:'note0001'}],['note','',null,31],['note','',null,0]])assert.throws(()=>C.input(...args));
});
test('notes may share a video ID but must follow note order',()=>{
    const q=C.input('note','',null,2),p=C.page({kind:'note',items:[hit(5,'note0001'),hit(5,'note0002')],next:{id:5,noteId:'note0002'}},q);
    assert.equal(p.next.noteId,'note0002');
    assert.throws(()=>C.page({kind:'note',items:[hit(5,'note0002'),hit(5,'note0001')],next:null},q));
});
test('next page accepts lower IDs or higher note IDs only',()=>{
    const q=C.input('note','',{id:5,noteId:'note0002'},2);
    assert.equal(C.page({kind:'note',items:[hit(5,'note0003'),hit(4,'note0001')],next:null},q).items.length,2);
    assert.throws(()=>C.page({kind:'note',items:[hit(5,'note0002')],next:null},q));
    assert.throws(()=>C.page({kind:'note',items:[hit(6,'note0003')],next:null},q));
});
test('kind or pagination mismatch refused',()=>{
    assert.throws(()=>C.page({kind:'anime',items:[],next:null},C.input('note','')));
    assert.throws(()=>C.page({kind:'note',items:[hit()],next:{id:4,noteId:'note0001'}},C.input('note','')));
    assert.throws(()=>C.page({kind:'note',items:[hit()],next:{id:4,noteId:'note0002'}},C.input('note','',null,1)));
});
test('non-note result has no timestamp fields',()=>{
    assert.equal(C.hit('anime',anime()).status,'dropped');assert.equal(C.hit('collection',collection()).rating,null);
    assert.throws(()=>C.hit('anime',{...anime(),start:3}));assert.throws(()=>C.hit('collection',{...collection(),rating:3}));
});
test('invalid ids, ranges and oversized excerpts refused',()=>{
    for(const x of [{...hit(),id:0},{...hit(),noteId:'../bad'},{...hit(),end:100},{...hit(),excerpt:'a'.repeat(225)}])assert.throws(()=>C.hit('note',x));
});
test('navigation links are local and precise',()=>{
    assert.equal(C.href('note',hit()),'#watch/4?workspaceNote=note0001');assert.equal(C.href('anime',anime()),'#animeDetail/3');assert.equal(C.href('collection',collection()),'#music?collection=3');
    assert.throws(()=>C.href('note',{...hit(),noteId:'x&evil=1'}));
});
test('text markup is not treated as a URL',()=>{
    const h={...hit(),title:'<script>evil</script>',subtitle:'javascript:alert(1)'};
    assert.equal(C.hit('note',h).title,h.title);assert.equal(C.href('note',h),'#watch/4?workspaceNote=note0001');
});
test('empty valid page with null cursor accepted',()=>{
    assert.deepEqual(C.page({kind:'collection',items:[],next:null},C.input('collection','')),{kind:'collection',items:[],next:null});
});
