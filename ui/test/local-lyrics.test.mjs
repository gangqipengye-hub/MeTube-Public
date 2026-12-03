import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Window} from 'happy-dom';
import lyrics from '../../src/main/webapp/static/js/local-lyrics.js';
test('LRC parses multiple timestamps, translation at the same time, metadata and offset',()=>{
 const entries=lyrics.parse('\uFEFF[ti:Test]\r\n[00:02.00][00:04.5]第一句\r\n[00:02.000]Translation\r\n[offset:+500]');
 assert.deepEqual(entries,[{ms:1500,text:'第一句\nTranslation'},{ms:4000,text:'第一句'}]);
 assert.equal(lyrics.activeIndex(entries,1.49),-1);
 assert.equal(lyrics.activeIndex(entries,1.5),0);
 assert.equal(lyrics.activeIndex(entries,4),1);
 assert.equal(lyrics.activeIndex(entries,4,1),0);
 assert.equal(lyrics.activeIndex(entries,1.2,-.5),0);
});
test('invalid lyrics and excessive embedded offsets are rejected',()=>{
 assert.throws(()=>lyrics.parse('[00:99.00]bad'));
 assert.throws(()=>lyrics.parse('[offset:999999999]\n[00:00.00]test'));
 assert.throws(()=>lyrics.decode(new Uint8Array(256*1024+1).buffer));
});
test('lyrics update on seeking; track change invalidates pending file reads and cleanup removes listeners',async t=>{
 const win=new Window({url:'https://fixture.invalid/'});
 t.after(()=>win.happyDOM.close());
 const scope=win.document.createElement('div');scope.innerHTML=lyrics.markup();
 const get=name=>scope.querySelector('[data-lyrics-'+name+']');
 const audio=new win.EventTarget();audio.currentTime=0;
 const control=lyrics.bind(audio,scope);assert.equal(get('file').disabled,true);
 control.setTrack(7);assert.equal(get('file').disabled,false);
 const bytes=new TextEncoder().encode('[00:01.00]<img>\n[00:03.00]second');
 const select=async arrayBuffer=>{Object.defineProperty(get('file'),'files',{configurable:true,value:[{name:'test.lrc',size:bytes.length,arrayBuffer}]});get('file').dispatchEvent(new win.Event('change'));await new Promise(r=>setImmediate(r));};
 await select(async()=>bytes.buffer);
 audio.currentTime=1.2;audio.dispatchEvent(new win.Event('timeupdate'));assert.equal(get('current').textContent,'<img>');assert.equal(scope.querySelector('img'),null);
 audio.currentTime=4;audio.dispatchEvent(new win.Event('seeked'));assert.equal(get('current').textContent,'second');
 let finish;const pending=new Promise(r=>finish=r);
 await select(()=>pending);control.setTrack(8);finish(bytes.buffer);await new Promise(r=>setImmediate(r));
 assert.equal(get('current').textContent,'');assert.match(get('status').textContent,/当前音轨/);
 control.dispose();audio.dispatchEvent(new win.Event('timeupdate'));assert.equal(get('current').textContent,'');
});
