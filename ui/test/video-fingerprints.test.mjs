import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Window} from 'happy-dom';
import fingerprints from '../../src/main/webapp/static/js/video-fingerprints.js';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('fingerprint dialog safely renders and scans serially; failure stops and preserves results',async t=>{
 const win=new Window({url:'https://fixture.invalid/',settings:{disableJavaScriptFileLoading:true,enableCSSFileLoading:false,enableImageFileLoading:false}});
 t.after(()=>win.happyDOM.close());
 win.document.write(await readFile(new URL('../../src/main/webapp/static/index.html',import.meta.url),'utf8'));
 const get=id=>win.document.getElementById('video-fingerprint-'+id);
 const api=fingerprints.createDialog(win),seen=[];
 let complete;
 const pending=new Promise(resolve=>complete=resolve);
 assert.equal(api.open(async(path,options)=>{
  seen.push(path);
  if(path.includes('mode=duplicates'))return {items:[{id:1,title:'<img>',canonicalId:1}],nextAfter:1,hasMore:false};
  if(path.includes('mode=missing'))return {items:[{id:1,title:'<img>'},{id:2,title:'bad'},{id:3,title:'later'}],nextAfter:3,hasMore:false};
  assert.equal(options.method,'POST');
  if(path.includes('/1/')){await pending;return {id:1,status:'INDEXED'};}
  throw new Error('file missing');
 }),true);
 await tick();assert.equal(get('list').querySelector('img'),null);assert.match(get('list').textContent,/<img>/);
 get('scan').click();get('scan').click();
 assert.equal(api.isRunning(),true);assert.equal(get('close').disabled,true);
 const cancel=new win.Event('cancel',{cancelable:true});get('dialog').dispatchEvent(cancel);assert.equal(cancel.defaultPrevented,true);
 complete();await tick();
 assert.equal(api.isRunning(),false);assert.deepEqual(seen.slice(1),['/videos/1/fingerprint','/videos/2/fingerprint']);
 assert.match(get('status').textContent,/已确认 1 个.*处理停止/);assert.match(get('list').textContent,/已补建/);
 get('duplicates').click();await tick();assert.match(get('list').textContent,/同组基准 #1/);assert.equal(get('scan').hidden,true);
});

test('storage sharing and audited cleanup are distinct confirmed actions',async t=>{
 const win=new Window({url:'https://fixture.invalid/',settings:{disableJavaScriptFileLoading:true,enableCSSFileLoading:false,enableImageFileLoading:false}});
 t.after(()=>win.happyDOM.close());
 win.document.write(await readFile(new URL('../../src/main/webapp/static/index.html',import.meta.url),'utf8'));
 const get=id=>win.document.getElementById('video-fingerprint-'+id);
 const api=fingerprints.createDialog(win),seen=[];let confirm=false;win.confirm=()=>confirm;
 api.open(async(path,options)=>{
  if(path.includes('mode=missing'))return {items:[],nextAfter:0,hasMore:false,pendingCleanup:0};
  if(path.includes('mode=duplicates'))return {items:[{id:1,canonicalId:1,title:'base'},{id:2,canonicalId:1,title:'copy',mergeable:true}],nextAfter:2,hasMore:false,pendingCleanup:0};
  seen.push(path);
  if(path.endsWith('/share-storage')){assert.deepEqual(JSON.parse(options.body),{canonicalId:1});return {id:2,status:'SHARED',pendingCleanup:1};}
  return {removed:1,blocked:0,pendingCleanup:0};
 });
 await tick();get('duplicates').click();await tick();
 const button=get('list').querySelector('[data-storage-share]');
 button.click();await tick();assert.deepEqual(seen,[]);
 confirm=true;button.click();await tick();
 assert.deepEqual(seen,['/videos/2/share-storage']);assert.equal(get('cleanup').disabled,false);
 assert.match(get('status').textContent,/视频记录保留/);
 get('cleanup').click();await tick();
 assert.deepEqual(seen,['/videos/2/share-storage','/videos/fingerprints/cleanup']);assert.equal(get('cleanup').disabled,true);
});

test('session reset releases fingerprint dialog and ignores delayed old-account scan',async t=>{
 const win=new Window({url:'https://fixture.invalid/',settings:{disableJavaScriptFileLoading:true,enableCSSFileLoading:false,enableImageFileLoading:false}});
 t.after(()=>win.happyDOM.close());
 win.document.write(await readFile(new URL('../../src/main/webapp/static/index.html',import.meta.url),'utf8'));
 const get=id=>win.document.getElementById('video-fingerprint-'+id),api=fingerprints.createDialog(win),seen=[];
 let resolveOld;const old=new Promise(resolve=>resolveOld=resolve);
 api.open(async p=>{seen.push(p);if(p.includes('mode=missing'))return {items:[{id:1,title:'Old account'},{id:2,title:'Old next'}],nextAfter:2,hasMore:false};return old;});
 await tick();get('scan').click();assert.equal(api.isRunning(),true);api.reset();
 assert.equal(get('dialog').open,false);assert.equal(api.isRunning(),false);
 api.open(async()=>({items:[{id:8,title:'New account'}],nextAfter:8,hasMore:false}));
 await tick();resolveOld({id:1,status:'INDEXED'});await tick();
 assert.match(get('list').textContent,/New account/);assert.doesNotMatch(get('list').textContent,/Old account|Old next|已补建/);
 assert.deepEqual(seen.filter(p=>p.endsWith('/fingerprint')),['/videos/1/fingerprint']);
});
