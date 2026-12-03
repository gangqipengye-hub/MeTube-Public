import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Window} from 'happy-dom';
import subtitles from '../../src/main/webapp/static/js/subtitles.js';
test('SRT CRLF/BOM, optional index, multiline and offsets',()=>{
 const cues=subtitles.parse('\uFEFF1\r\n00:00:00,500 --> 00:00:02,000\r\n你好\r\nworld\r\n\r\n00:00:03,000 --> 00:00:04,000\r\nnext','a.SRT');
 assert.deepEqual(cues,[{start:500,end:2000,text:'你好\nworld'},{start:3000,end:4000,text:'next'}]);
 assert.deepEqual(subtitles.shift(cues,-1),[{start:0,end:1000,text:'你好\nworld'},{start:2000,end:3000,text:'next'}]);
 assert.equal(subtitles.shift(cues,2)[0].start,2500);
 assert.deepEqual(subtitles.shift(cues,-10),[]);
});
test('WebVTT optional cue ID, metadata and short/long timestamps',()=>{
 const cues=subtitles.parse('WEBVTT fixture\n\nNOTE comment\nignored\n\nSTYLE\n::cue {color:red}\n\none\n00:01.000 --> 00:02.000 align:start\nlocal\n\n01:00:00.000 --> 01:00:01.000\nlong','a.vtt');
 assert.deepEqual(cues,[{start:1000,end:2000,text:'local'},{start:3600000,end:3601000,text:'long'}]);
});
test('rejects malformed timestamps, backwards cues, unsupported format and out-of-range offsets',()=>{
 for(const s of ['00:00:60,000 --> 00:01:00,000\nbad','00:00:03,000 --> 00:00:02,000\nbad','not a subtitle'])assert.throws(()=>subtitles.parse(s,'x.srt'));
 assert.throws(()=>subtitles.parse('00:00.000 --> 00:01.000\nbad','x.vtt'));
 assert.throws(()=>subtitles.parse('x','x.txt'));
 assert.throws(()=>subtitles.shift([],601));
 assert.throws(()=>subtitles.shift([],NaN));
});
test('decodes UTF-8 and UTF-16 BOM, rejects invalid UTF-8',()=>{
 assert.equal(subtitles.decode(new TextEncoder().encode('字幕').buffer),'字幕');
 assert.equal(subtitles.decode(Uint8Array.from([255,254,65,0]).buffer),'A');
 assert.throws(()=>subtitles.decode(Uint8Array.from([255,0]).buffer));
});
test('native track integration: safe cue text, offset, failed replacement and cleanup',async t=>{
 const win=new Window({url:'https://fixture.invalid/'});
 t.after(()=>win.happyDOM.close());
 const scope=win.document.createElement('div');scope.innerHTML=subtitles.markup();
 const file=scope.querySelector('[data-subtitle-file]'),offset=scope.querySelector('[data-subtitle-offset]'),status=scope.querySelector('[data-subtitle-status]');
 const track={mode:'disabled',cues:[],addCue(c){this.cues.push(c);},removeCue(c){this.cues.splice(this.cues.indexOf(c),1);}};
 let trackCount=0;const player={addTextTrack(){trackCount++;return track;}};
 win.VTTCue=class{constructor(startTime,endTime,text){Object.assign(this,{startTime,endTime,text});}};
 const cleanup=subtitles.bind(player,scope,win);
 const select=async(name,text)=>{
  const b=new TextEncoder().encode(text);
  Object.defineProperty(file,'files',{configurable:true,value:[{name,size:b.length,arrayBuffer:async()=>b.buffer}]});
  file.dispatchEvent(new win.Event('change'));await new Promise(resolve=>setImmediate(resolve));
 };
 await select('a.srt','1\n00:00:01,000 --> 00:00:02,000\n<img>&');
 assert.equal(track.mode,'showing');assert.equal(track.cues[0].text,'&lt;img&gt;&amp;');
 offset.value='-0.5';offset.dispatchEvent(new win.Event('change'));assert.equal(track.cues[0].startTime,.5);
 await select('bad.srt','bad');assert.equal(track.cues[0].startTime,.5);assert.match(status.textContent,/原字幕保持不变/);
 cleanup();assert.equal(track.mode,'disabled');assert.equal(track.cues.length,0);assert.equal(trackCount,1);
});
