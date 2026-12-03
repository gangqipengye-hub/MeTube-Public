import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash,webcrypto} from 'node:crypto';
const require=createRequire(import.meta.url),C=require('../../src/main/webapp/static/js/personal-checkpoints-core.js'),B=require('../../src/main/webapp/static/js/personal-backup-core.js');
const Catalog=require('../../src/main/webapp/static/js/media-catalog-core.js');
const Notes=require('../../src/main/webapp/static/js/watch-notes-core.js');
const Seg=require('../../src/main/webapp/static/js/segment-player-core.js');
const validators={catalog:raw=>Catalog.parseDocument(raw),notes:raw=>Notes.readSnapshot(raw),segments:raw=>Seg.parse(raw)};
const options={owner:4,sourceOrigin:'http://127.0.0.1:8080',validators,now:123};
function storage(entries={}){const values=new Map(Object.entries(entries));return {get length(){return values.size},key:i=>[...values.keys()][i]??null,getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k),values};}
const local=()=>storage({'metube-catalog:v1:4':Catalog.serialize(Catalog.emptyDocument()),'metube-catalog:v1:5':'foreign','unrelated':'secret'});
const raw=()=>B.serialize(B.collect(local(),options),options);
const summary=(text=raw(),changes={})=>({id:7,label:'本周',sha256:createHash('sha256').update(text).digest('hex'),bytes:Buffer.byteLength(text),createdAt:'2026-11-29 01:00:00.000000',...changes});
const context={backup:B,options,cryptoImpl:webcrypto};
test('real WebCrypto SHA-256 agrees with Node for multilingual text',async()=>{
    const text='{"note":"本地😀"}';assert.equal(await C.hash(text,webcrypto),createHash('sha256').update(text).digest('hex'));assert.equal(C.bytes(text).byteLength,Buffer.byteLength(text));
});
test('checkpoint size bounded in UTF-8 bytes, not just JS length',()=>{
    assert.throws(()=>C.bytes(''));assert.throws(()=>C.bytes('汉'.repeat(700000)));assert.equal(C.bytes('a'.repeat(C.MAX_BYTES)).byteLength,C.MAX_BYTES);
});
test('names and digest strict, Unicode preserved',()=>{
    assert.equal(C.label('  学习😀  '),'学习😀');for(const x of ['','a\nb','a\u0085b','a\ud800','x'.repeat(101)])assert.throws(()=>C.label(x));assert.throws(()=>C.digest('A'.repeat(64)));assert.equal(C.digest('a'.repeat(64)),'a'.repeat(64));
});
test('checkpoint summary projection excludes unknown payload, owner and credentials',()=>{
    const row=C.summary({...summary(),raw:'private',owner:5,password:'secret'});assert.deepEqual(Object.keys(row),['id','label','sha256','bytes','createdAt']);
});
test('metadata list capped and duplicate identities refused',()=>{
    assert.throws(()=>C.list([summary(),summary()]));assert.throws(()=>C.list(Array.from({length:6},(_,i)=>summary(raw(),{id:i+1}))));assert.throws(()=>C.summary(summary(raw(),{createdAt:'<img>'})));assert.throws(()=>C.summary(summary(raw(),{bytes:0})));
});
test('prepare selects only current account module keys',async()=>{
    const value=await C.prepare({backup:B,storage:local(),options,name:' 本周 ',cryptoImpl:webcrypto});const parsed=JSON.parse(value.raw);assert.equal(value.recordCount,1);assert.equal(parsed.owner,'4');assert.equal(parsed.records[0].type,'catalog');assert.equal(value.raw.includes('foreign'),false);assert.equal(value.raw.includes('secret'),false);
});
test('create request carries raw JSON exactly and keeps label out of URL',async()=>{
    const value=await C.prepare({backup:B,storage:local(),options,name:'A & B / 测试',cryptoImpl:webcrypto});const req=C.createRequest(value);assert.equal(req.path,'/personal-checkpoints');assert.equal(Buffer.from(req.headers['X-MeTube-Checkpoint-Label'],'base64url').toString('utf8'),value.label);assert.equal(req.headers['X-MeTube-Checkpoint-Sha256'],value.sha256);assert.equal(req.body,value.raw);assert.equal(req.method,'POST');
});
test('create result must echo exact byte count and digest',async()=>{
    const value=await C.prepare({backup:B,storage:local(),options,name:'本周',cryptoImpl:webcrypto});assert.equal(C.verifyCreated(value,summary(value.raw)).id,7);assert.throws(()=>C.verifyCreated(value,summary(value.raw,{sha256:'0'.repeat(64)})));assert.throws(()=>C.verifyCreated(value,summary(value.raw,{bytes:1})));
});
test('verify real bytes and full original module schema before restore',async()=>{
    const text=raw(),row=summary(text),value=await C.verifyDetail(row,{summary:row,raw:text},context);assert.equal(value.document.records.length,1);assert.equal(value.document.owner,'4');assert.equal(B.preview(storage(),value.document,options).counts.missing,1);
});
test('corrupt bytes or altered metadata refuse restoration',async()=>{
    const text=raw(),row=summary(text);await assert.rejects(()=>C.verifyDetail(row,{summary:row,raw:text.replace('catalog','xatalog')},context),{code:'DIGEST'});await assert.rejects(()=>C.verifyDetail(row,{summary:{...row,label:'other'},raw:text},context),{code:'STALE'});
});
test('valid hash with different account or origin still refuses',async()=>{
    const text=raw(),row=summary(text);await assert.rejects(()=>C.verifyDetail(row,{summary:row,raw:text},{...context,options:{...options,owner:5}}),{code:'SOURCE_MISMATCH'});await assert.rejects(()=>C.verifyDetail(row,{summary:row,raw:text},{...context,options:{...options,sourceOrigin:'http://127.0.0.1:9090'}}),{code:'SOURCE_MISMATCH'});
});
test('valid hash does not authorize arbitrary localStorage key',async()=>{
    const data=JSON.parse(raw());data.records.push({type:'password',media:'1',raw:'secret'});const text=JSON.stringify(data),row=summary(text);await assert.rejects(()=>C.verifyDetail(row,{summary:row,raw:text},context));
});
test('bad module JSON with valid digest rejected',async()=>{
    const data=JSON.parse(raw());data.records[0].raw='{}';const text=JSON.stringify(data),row=summary(text);await assert.rejects(()=>C.verifyDetail(row,{summary:row,raw:text},context),{code:'INVALID_MODULE_DATA'});
});
test('restore only missing keys even after checkpoint round trip',async()=>{
    const text=raw(),row=summary(text),value=await C.verifyDetail(row,{summary:row,raw:text},context);const target=storage({'metube-catalog:v1:4':'keep existing'});const result=B.restoreMissing(target,value.document,{...options,confirmSameLibrary:true});assert.equal(result.conflicts,1);assert.equal(target.getItem('metube-catalog:v1:4'),'keep existing');
});
test('crypto unavailable cannot silently bypass integrity',async()=>await assert.rejects(()=>C.hash(raw(),{}),{code:'CRYPTO'}));
test('delete sends only the immutable identity and digest',()=>{
    const row=summary(),request=C.deleteRequest(row);assert.equal(request.path,'/personal-checkpoints/7');assert.equal(request.method,'DELETE');assert.deepEqual(JSON.parse(request.body),{sha256:row.sha256});
});
