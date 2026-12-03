import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const folder='../../src/main/webapp/static/js/';
const core=require(folder+'personal-backup-core.js');
const notes=require(folder+'watch-notes-core.js');
const catalog=require(folder+'media-catalog-core.js');
const segments=require(folder+'segment-player-core.js');
const integrity=require(folder+'media-integrity-panel.js');
const opts={owner:1,sourceOrigin:'http://127.0.0.1:8080',now:123,validators:{notes:notes.readSnapshot,catalog:catalog.parseDocument,segments:segments.parse}};
const K={catalog:core.keyFor(1,'catalog',null),notes:core.keyFor(1,'notes',2),segments:core.keyFor(1,'segments',2)};
const RAW={catalog:catalog.serialize(catalog.emptyDocument()),notes:JSON.stringify({version:1,revision:1,notes:[]}),segments:segments.serialize([])};
function storage(initial={}){
    const map=new Map(Object.entries(initial));let writes=0;
    return {get length(){return map.size;},key:i=>[...map.keys()][i]??null,getItem:k=>map.get(k)??null,setItem(k,v){writes++;map.set(k,String(v));},removeItem(k){map.delete(k);},get writes(){return writes;},map};
}
function full(){return storage({[K.catalog]:RAW.catalog,[K.notes]:RAW.notes,[K.segments]:RAW.segments});}
function pack(){return core.collect(full(),opts);}
test('export only exact owner and recognized keys, with actual previous-module validators',()=>{
    const s=full();s.map.set('metube-catalog:v1:10',RAW.catalog);s.map.set('password','private');s.map.set('metube-watch-notes:v1:1:2:3','invalid');
    const result=core.collect(s,opts);assert.equal(result.records.length,3);assert.equal(s.writes,0);
    assert.doesNotMatch(JSON.stringify(result),/password|private|2:3/);
});
test('backup roundtrip preserves exact module records',()=>{
    const value=pack();assert.deepEqual(core.parse(core.serialize(value,opts),opts),value);
    assert.equal(value.owner,'1');assert.equal(value.createdAt,123);
});
test('other accounts and origins rejected',()=>{
    assert.throws(()=>core.validate(pack(),{...opts,owner:2}),/SOURCE_MISMATCH/);
    assert.throws(()=>core.validate(pack(),{...opts,sourceOrigin:'http://localhost:8080'}),/SOURCE_MISMATCH/);
});
test('invalid or non-loopback origins rejected',()=>{
    for(const value of ['https://example.com','http://127.0.0.1:8080/path','http://user:pass@localhost','file://','http://localhost.evil.test'])assert.throws(()=>core.origin(value));
    assert.equal(core.origin('http://[::1]:8080'),'http://[::1]:8080');
});
test('unknown keys and types not accepted',()=>{
    assert.equal(core.classify('metube-catalog:v1:10',1),null);assert.equal(core.classify('metube-segments:v1:1:02',1),null);
    assert.throws(()=>core.keyFor(1,'password',null),/TYPE/);
});
test('missing validator fails closed',()=>{
    assert.throws(()=>core.validate(pack(),{...opts,validators:{catalog:catalog.parseDocument}}),/VALIDATOR_UNAVAILABLE/);
});
test('malformed known module data rejected by actual module',()=>{
    const value=pack();value.records.find(x=>x.type==='notes').raw='{"revision":1}';assert.throws(()=>core.validate(value,opts),/INVALID_MODULE_DATA/);
});
test('duplicates rejected',()=>{
    const value=pack();value.records.push(value.records[0]);assert.throws(()=>core.validate(value,opts),/DUPLICATE/);
});
test('unexpected fields rejected',()=>{
    const value=pack();value.records[0].key='password';assert.throws(()=>core.validate(value,opts),/FIELDS/);
});
test('malformed JSON and oversized input rejected',()=>{
    assert.throws(()=>core.parse('{',opts),/JSON/);assert.throws(()=>core.parse('a'.repeat(core.MAX_BYTES+1),opts),/BYTE_LIMIT/);
});
test('preview is read-only and distinguishes all three states',()=>{
    const s=storage({[K.notes]:RAW.notes,[K.catalog]:'corrupt'});const p=core.preview(s,pack(),opts);
    assert.deepEqual(p.counts,{missing:1,identical:1,conflicts:1});assert.equal(s.writes,0);
});
test('restore needs explicit same-library confirmation',()=>{
    const s=storage();assert.throws(()=>core.restoreMissing(s,pack(),opts),/CONFIRM_LIBRARY/);assert.equal(s.writes,0);
});
test('restore preserves conflict, writes only absent records',()=>{
    const s=storage({[K.notes]:'already-existing'});const result=core.restoreMissing(s,pack(),{...opts,confirmSameLibrary:true});
    assert.equal(result.written,2);assert.equal(result.conflicts,1);assert.equal(s.getItem(K.notes),'already-existing');assert.equal(s.writes,2);
});
test('repeat recovery idempotent',()=>{
    const s=storage();const config={...opts,confirmSameLibrary:true};core.restoreMissing(s,pack(),config);const r=core.restoreMissing(s,pack(),config);
    assert.equal(r.written,0);assert.equal(r.identical,3);assert.equal(s.writes,3);
});
test('invalid final record aborts before any write',()=>{
    const s=storage();const value=pack();value.records.at(-1).raw='invalid';assert.throws(()=>core.restoreMissing(s,value,{...opts,confirmSameLibrary:true}));assert.equal(s.writes,0);
});
test('quota failure accurately reports partial progress without rollback deletion',()=>{
    const s=storage(),original=s.setItem;let calls=0;s.setItem=(k,v)=>{if(++calls===2)throw Error('quota');original(k,v);};
    const r=core.restoreMissing(s,pack(),{...opts,confirmSameLibrary:true});assert.equal(r.written,1);assert.equal(r.failed,true);assert.equal(r.unprocessed,2);assert.equal(s.length,1);
});
test('stale account prevents remaining writes',()=>{
    const s=storage();let calls=0;const r=core.restoreMissing(s,pack(),{...opts,confirmSameLibrary:true,current:()=>++calls===1});
    assert.equal(r.written,1);assert.equal(r.failed,true);assert.equal(r.unprocessed,2);
});
test('observed concurrent key change during export rejected',()=>{
    const s=full();let calls=0;const original=s.getItem;s.getItem=k=>++calls>3?null:original(k);assert.throws(()=>core.collect(s,opts),/STORAGE_CHANGED/);
});
test('existing invalid data not silently skipped on export',()=>{
    const s=full();s.map.set(K.notes,'not-json');assert.throws(()=>core.collect(s,opts),/INVALID_MODULE_DATA/);
});
test('production browser validators use actual module globals',()=>{
    const validators=core.browserValidators({meTubeCatalogCore:catalog,meTubeWatchNotesCore:notes,meTubeSegmentCore:segments});
    assert.deepEqual(core.validate(pack(),{...opts,validators}),pack());
});
const baseReport=()=>({schemaVersion:1,findings:Object.fromEntries(Object.keys(integrity.labels).map(k=>[k,0])),...Object.fromEntries(Object.keys(integrity.counters).map(k=>[k,0])),referencesComplete:true,filesystemComplete:true,timedOut:false,entryLimitReached:false,referenceLimitReached:false,deepRequested:false,orphanCandidatesAvailable:true});
test('integrity report accepts exact nonnegative counts',()=>{const data=baseReport();assert.deepEqual(integrity.normalize(data),data);});
test('integrity rejects bogus counts, unavailable data and contradictory orphan results',()=>{
    for(const v of [-1,NaN,1.5,Number.MAX_SAFE_INTEGER+1,'0'])assert.throws(()=>integrity.normalize({...baseReport(),managedBytes:v}));
    assert.throws(()=>integrity.normalize({...baseReport(),referencesComplete:false}));
    const r=baseReport();r.orphanCandidatesAvailable=false;r.findings.UNREFERENCED_CANDIDATE=1;assert.throws(()=>integrity.normalize(r));
});
test('integrity accepts partial scans without claiming zero orphan count available',()=>{
    const data={...baseReport(),referencesComplete:false,orphanCandidatesAvailable:false};assert.deepEqual(integrity.normalize(data),data);
});
