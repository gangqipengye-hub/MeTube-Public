import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const C=require('../../src/main/webapp/static/js/workspace-transfer-core.js');
const W=require('../../src/main/webapp/static/js/video-workspace-core.js');
const N=require('../../src/main/webapp/static/js/watch-notes-core.js');
const M=require('../../src/main/webapp/static/js/media-catalog-core.js');
const deps={workspace:W,notes:N,catalog:M};
function storage(){const map=new Map();return {get length(){return map.size;},key:i=>[...map.keys()][i]??null,getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,String(value)),removeItem:key=>map.delete(key)};}
const note=(id='note0001',text='Body')=>({id,start:1000,end:null,title:'Title',text,tags:['Study'],color:'teal'});
function fixture(){
    const s=storage();N.createStore({storage:s,owner:1,media:5}).commit(0,[note()]);N.createStore({storage:s,owner:2,media:8}).commit(0,[note()]);
    const m=M.store(s,1),prev=m.read();m.commit(prev,{...M.emptyDocument(),entries:[M.entry({id:'5',tags:['Java'],rating:5,status:'watching',note:'Review',updated:1}),M.entry({id:'7',tags:['Other'],rating:0,status:'none',note:'',updated:1})]});
    s.setItem('metube-segments:v1:1:9','unrelated');s.setItem('metube-watch-notes:v1:1:bad','ignored');return s;
}
function plan(payload){return payload.rows.map(r=>({videoId:r.videoId,title:'Video '+r.videoId,revision:0,changes:{notesAdded:r.source.notes.length,notesIdentical:0,notesConflicts:0,tagsAdded:r.source.tags.length,tagsSkipped:0,fieldsAdded:Number(!!r.source.rating)+Number(r.source.status!=='none')+Number(!!r.source.summary),fieldsConflicts:0}}));}
test('scan current owner only, merges catalog and note identities',()=>{
    const s=fixture(),snap=C.scan(s,1,deps);assert.deepEqual(snap.rows,[{videoId:7,hasCatalog:true,hasNotes:false},{videoId:5,hasCatalog:true,hasNotes:true}]);
    assert.deepEqual(C.scan(s,2,deps).rows,[{videoId:8,hasCatalog:false,hasNotes:true}]);
});
test('read source from real legacy stores, sorted and no writes',()=>{
    const s=fixture(),snap=C.scan(s,1,deps),before=Array.from({length:s.length},(_,i)=>[s.key(i),s.getItem(s.key(i))]);
    const p=C.prepare(s,snap,[7,5],deps);assert.deepEqual(p.rows.map(r=>r.videoId),[5,7]);assert.equal(p.rows[0].source.notes[0].title,'Title');assert.equal(p.rows[0].source.rating,5);assert.equal(p.rows[0].source.summary,'Review');assert.equal(p.rows[1].source.notes.length,0);
    assert.deepEqual(Array.from({length:s.length},(_,i)=>[s.key(i),s.getItem(s.key(i))]),before);
});
test('rejects unknown, duplicate or oversized selections',()=>{
    const s=fixture(),snap=C.scan(s,1,deps);for(const ids of [[],[5,5],[8],Array(11).fill(5)])assert.throws(()=>C.prepare(s,snap,ids,deps));
});
test('corrupt catalog fails safely',()=>{
    const s=fixture();s.setItem('metube-catalog:v1:1','corrupt');assert.throws(()=>C.scan(s,1,deps));
});
test('corrupt selected notes fail safely',()=>{
    const s=fixture(),snap=C.scan(s,1,deps);s.setItem(N.storageKey(1,5),'corrupt');assert.throws(()=>C.prepare(s,snap,[5],deps));
});
test('catalog changes after scanning require new scan',()=>{
    const s=fixture(),snap=C.scan(s,1,deps);s.removeItem('metube-catalog:v1:1');assert.throws(()=>C.prepare(s,snap,[5],deps));
});
test('note key added or removed after scan rejected',()=>{
    const s=fixture(),snap=C.scan(s,1,deps);s.removeItem(N.storageKey(1,5));assert.throws(()=>C.prepare(s,snap,[5],deps));
    N.createStore({storage:s,owner:1,media:7}).commit(0,[note()]);assert.throws(()=>C.prepare(s,snap,[7],deps));
});
test('detected concurrent note mutation during preparation',()=>{
    const s=fixture(),snap=C.scan(s,1,deps),original=s.getItem;let count=0;
    s.getItem=key=>key===N.storageKey(1,5)&&++count===2?null:original(key);
    assert.throws(()=>C.prepare(s,snap,[5],deps));
});
test('previews carry exact identities and expected stats',()=>{
    const s=fixture(),p=C.prepare(s,C.scan(s,1,deps),[5,7],deps),rows=plan(p);
    assert.deepEqual(C.preview({rows},p),rows);
    assert.throws(()=>C.preview({rows:rows.toReversed()},p));assert.throws(()=>C.preview({rows:[{...rows[0],revision:-1},rows[1]]},p));
});
test('preview rejects impossible counts',()=>{
    const s=fixture(),p=C.prepare(s,C.scan(s,1,deps),[5],deps),rows=plan(p);rows[0].changes.notesAdded=0;
    assert.throws(()=>C.preview({rows},p));
});
test('commit requires explicit confirmation and binds every revision',()=>{
    const s=fixture(),p=C.prepare(s,C.scan(s,1,deps),[5,7],deps),rows=plan(p);rows[0].revision=7;
    assert.throws(()=>C.commit(p,rows,false));const body=C.commit(p,rows,true);
    assert.deepEqual(body.rows.map(r=>r.expectedRevision),[7,0]);assert.equal(p.rows[0].expectedRevision,null);
});
test('response confirms changed or unchanged exact revisions',()=>{
    const s=fixture(),p=C.prepare(s,C.scan(s,1,deps),[5,7],deps),rows=plan(p);
    assert.deepEqual(C.result({rows:[{videoId:5,revision:1,changed:true},{videoId:7,revision:1,changed:true}]},rows),{updated:2,unchanged:0});
    assert.throws(()=>C.result({rows:[{videoId:5,revision:2,changed:true},{videoId:7,revision:1,changed:true}]},rows));
});
test('no-op import response must keep current revision',()=>{
    const c={notesAdded:0,notesIdentical:1,notesConflicts:0,tagsAdded:0,tagsSkipped:1,fieldsAdded:0,fieldsConflicts:2};
    assert.deepEqual(C.result({rows:[{videoId:5,revision:9,changed:false}]},[{videoId:5,revision:9,changes:c}]),{updated:0,unchanged:1});
});
test('invalid storage count and IDs fail',()=>{
    assert.throws(()=>C.scan({length:10001},1,deps));for(const id of [0,'01',-2,'1e3',Number.MAX_SAFE_INTEGER+1])assert.throws(()=>C.id(id));
});
