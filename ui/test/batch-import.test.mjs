import {test} from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';
import batch from '../../src/main/webapp/static/js/batch-import.js';
const file=(name,size=10)=>({name,size});
test('validates local video extensions, bytes and batch limit',()=>{
 const items=batch.planFiles([file('电影.MP4'),file('x.webm'),file('x.mov'),file('x.exe'),file('empty.mp4',0),file('large.mp4',1073741825)]);
 assert.deepEqual(items.map(i=>i.status),['pending','pending','pending','invalid','invalid','invalid']);
 assert.equal(items[0].title,'电影');assert.throws(()=>batch.planFiles(Array(51).fill(file('x.mp4'))),/50/);
});
test('imports serially, continues only on explicit safe rejection and reports outcomes',async()=>{
 const items=batch.planFiles([file('a.mp4'),file('b.mov'),file('bad.txt'),file('c.webm')]);
 let active=0;const seen=[];
 const result=await batch.runQueue(items,{categoryId:'7',upload:async(f,title,cat)=>{
  assert.equal(active++,0);assert.equal(cat,'7');seen.push(title);await Promise.resolve();active--;
  if(title==='b')throw Object.assign(new Error('invalid'),{stop:false});
 }});
 assert.deepEqual(seen,['a','b','c']);
 assert.deepEqual(result,{saved:2,skipped:0,failed:1,invalid:1,remaining:0,unauthorized:false});
});
test('does not retry an ambiguous network failure or send later files',async()=>{
 const items=batch.planFiles([file('a.mp4'),file('b.mp4'),file('c.mp4')]);
 const seen=[];
 const result=await batch.runQueue(items,{categoryId:'1',upload:async(f,title)=>{seen.push(title);throw new Error('connection lost');}});
 assert.deepEqual(seen,['a']);assert.equal(result.failed,1);assert.equal(result.remaining,2);
});
test('stop request waits for the current upload without starting another',async()=>{
 const items=batch.planFiles([file('a.mp4'),file('b.mp4')]);let stopping=false;
 const result=await batch.runQueue(items,{categoryId:'1',shouldStop:()=>stopping,upload:async()=>{stopping=true;}});
 assert.equal(result.saved,1);assert.equal(result.remaining,1);
});
test('expired authentication stops the queue and is reported',async()=>{
 const items=batch.planFiles([file('a.mp4'),file('b.mp4')]);
 const result=await batch.runQueue(items,{categoryId:'1',upload:async()=>{throw Object.assign(new Error('expired'),{stop:true,unauthorized:true});}});
 assert.equal(result.unauthorized,true);assert.equal(result.remaining,1);
});

test('folder selection filters unrelated files, sorts episode numbers and preserves original filename',()=>{
 const f=(name,webkitRelativePath,size=10)=>({name,webkitRelativePath,size});
 const result=batch.planFolderFiles([f('10.mp4','Shows/10.mp4'),f('notes.txt','Shows/notes.txt'),f('2.MP4','Shows/2.MP4'),f('bad.mov','Shows/bad.mov',0)]);
 assert.equal(result.ignored,1);
 assert.deepEqual(result.items.map(i=>i.displayName),['Shows/2.MP4','Shows/10.mp4','Shows/bad.mov']);
 assert.deepEqual(result.items.map(i=>i.name),['2.MP4','10.mp4','bad.mov']);
 assert.equal(result.items[2].status,'invalid');
 assert.equal(batch.planFolderFiles(Array(80).fill(f('notes.txt','A/notes.txt'))).ignored,80);
 assert.throws(()=>batch.planFolderFiles(Array(51).fill(f('x.mp4','A/x.mp4'))),/超过 50/);
});

test('real batch dialog safely previews file names, blocks duplicate submit, and stops after current file',async t=>{
 const window=new Window({url:'https://fixture.invalid/yingku/',settings:{disableJavaScriptFileLoading:true,enableCSSFileLoading:false,enableImageFileLoading:false}});
 t.after(()=>window.happyDOM.close());
 const document=window.document;
 const html=await readFile(new URL('../../src/main/webapp/static/index.html',import.meta.url),'utf8');
 document.write(html);
 const get=id=>document.getElementById(id);
 const api=batch.createDialog(window);
 if(document.readyState==='loading')document.dispatchEvent(new window.Event('DOMContentLoaded'));
 const seen=[];let finish;
 const pending=new Promise(resolve=>{finish=resolve;});
 assert.equal(api.open({categories:[{id:7,name:'视频'}],upload:async(f,title,categoryId)=>{seen.push([f.name,title,categoryId]);await pending;}}),true);
 get('batch-import-category').value='7';
 const input=get('batch-import-files');
 Object.defineProperty(input,'files',{configurable:true,value:[new window.File(['x'],'<img>.mp4'),new window.File(['x'],'2.mp4')]});
 input.dispatchEvent(new window.Event('change'));
 assert.equal(get('batch-import-list').querySelectorAll('li').length,2);
 assert.equal(get('batch-import-list').querySelector('img'),null);
 assert.match(get('batch-import-list').textContent,/<img>.mp4/);
 assert.equal(get('batch-import-submit').disabled,false);
 const form=get('batch-import-form');
 const submit=()=>form.dispatchEvent(new window.Event('submit',{cancelable:true,bubbles:true}));
 submit();submit();
 assert.equal(api.isRunning(),true);
 assert.equal(get('batch-import-close').disabled,true);
 assert.equal(seen.length,1);
 const cancel=new window.Event('cancel',{cancelable:true});
 get('batch-import-dialog').dispatchEvent(cancel);
 assert.equal(cancel.defaultPrevented,true);
 get('batch-import-stop').click();finish();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(api.isRunning(),false);
 assert.equal(get('batch-import-close').disabled,false);
 assert.deepEqual(seen,[['<img>.mp4','<img>','7']]);
 assert.match(get('batch-import-status').textContent,/成功 1 个.*未处理 1 个/);
 assert.equal(get('batch-import-submit').disabled,false);
 assert.match(get('batch-import-submit').textContent,/继续未处理/);
 submit();await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(seen,[['<img>.mp4','<img>','7'],['2.mp4','2','7']]);
 assert.match(get('batch-import-status').textContent,/成功 2 个.*未处理 0 个/);
 assert.equal(get('batch-import-submit').disabled,true);
});

test('a confirmed duplicate is skipped and the queue continues',async()=>{
 const items=batch.planFiles([file('a.mp4'),file('renamed.mp4'),file('b.mp4')]);
 const result=await batch.runQueue(items,{categoryId:'1',upload:async(f)=>f.name==='renamed.mp4'?{duplicate:true}:{id:1}});
 assert.deepEqual(items.map(i=>i.status),['saved','skipped','saved']);
 assert.deepEqual(result,{saved:2,skipped:1,failed:0,invalid:0,remaining:0,unauthorized:false});
});

test('batch session reset discards stale queue completion without sending later files',async t=>{
 const win=new Window({url:'https://fixture.invalid/',settings:{disableJavaScriptFileLoading:true,enableCSSFileLoading:false,enableImageFileLoading:false}});
 t.after(()=>win.happyDOM.close());
 win.document.write(await readFile(new URL('../../src/main/webapp/static/index.html',import.meta.url),'utf8'));
 const get=id=>win.document.getElementById('batch-import-'+id),api=batch.createDialog(win);
 if(win.document.readyState==='loading')win.document.dispatchEvent(new win.Event('DOMContentLoaded'));
 let resolveOld;const pending=new Promise(resolve=>resolveOld=resolve),seen=[];
 api.open({categories:[{id:1,name:'Old'}],upload:async file=>{seen.push(file.name);return pending;}});
 get('category').value='1';
 Object.defineProperty(get('files'),'files',{configurable:true,value:[new win.File(['a'],'old.webm'),new win.File(['b'],'later.webm')]});
 get('files').dispatchEvent(new win.Event('change'));
 get('form').dispatchEvent(new win.Event('submit',{cancelable:true}));
 assert.equal(api.isRunning(),true);
 api.reset();assert.equal(api.isRunning(),false);assert.equal(get('dialog').open,false);
 api.open({categories:[{id:2,name:'New'}],upload:async()=>({id:2})});
 resolveOld({id:1});await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(seen,['old.webm']);assert.equal(get('dialog').open,true);assert.match(get('status').textContent,/请选择本地视频/);
 assert.equal(get('list').children.length,0);
});
