import {test} from 'node:test';
import assert from 'node:assert/strict';
import subtitles from '../../src/main/webapp/static/js/subtitles.js';
import lyrics from '../../src/main/webapp/static/js/local-lyrics.js';
const enc=new TextEncoder();
const chinese=[0xd6,0xd0,0xce,0xc4]; // 中文 in GBK and GB18030
const gb=(head,tail='')=>Uint8Array.from([...enc.encode(head),...chinese,...enc.encode(tail)]);
for(const [name,codec] of [['subtitles',subtitles],['lyrics',lyrics]]){
 test(name+' keeps valid UTF-8 and UTF-16 BOM, falls back to strict GB18030',()=>{
  assert.equal(codec.decode(enc.encode('中文😀')),'中文😀');
  assert.equal(codec.decode(Uint8Array.from([0xef,0xbb,0xbf,...enc.encode('中文')])),'中文');
  assert.equal(codec.decode(Uint8Array.from([255,254,0x2d,0x4e,0x87,0x65])),'中文');
  assert.equal(codec.decode(Uint8Array.from([254,255,0x4e,0x2d,0x65,0x87])),'中文');
  assert.equal(codec.decode(Uint8Array.from(chinese)),'中文');
  assert.equal(codec.decode(Uint8Array.from([0x94,0x39,0xfc,0x36])),'😀');
  assert.throws(()=>codec.decode(Uint8Array.from([0xef,0xbb,0xbf,...chinese])));
  assert.throws(()=>codec.decode(Uint8Array.from([0xff,0xfe,0x41])));
  assert.throws(()=>codec.decode(Uint8Array.from([0x81])));
 });
}
test('GBK SRT, WebVTT and LRC keep Chinese cue content',()=>{
 assert.equal(subtitles.parse(subtitles.decode(gb('1\n00:00:01,000 --> 00:00:02,000\n','\n')),'fixture.srt')[0].text,'中文');
 assert.equal(subtitles.parse(subtitles.decode(gb('WEBVTT\n\n00:01.000 --> 00:02.000\n','\n')),'fixture.vtt')[0].text,'中文');
 assert.equal(lyrics.parse(lyrics.decode(gb('[00:01.00]')))[0].text,'中文');
});
