import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../../src/main/webapp/static/js/watch-notes-core.js');
const note = (overrides = {}) => ({ id: 'note0001', start: 1000, end: null, title: '片段', text: '笔记', tags: ['学习'], color: 'neutral', ...overrides });
const throws = (fn, code) => assert.throws(fn, e => e.code === code);
const memory = () => {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), values };
};
const json = notes => JSON.stringify({ format: C.FORMAT, version: 1, notes });
test('safe positive canonical identities only', () => {
  for (const id of [1, '1', Number.MAX_SAFE_INTEGER]) assert.equal(C.accountId(id), String(id));
  for (const id of [0, -1, true, false, null, '', '01', '1e3', '1.0', ' 1', '9007199254740992', 1.5, Infinity, {}, []]) throws(() => C.accountId(id), 'INVALID_IDENTITY');
});
test('stream identity matches MeTube context path and static document path', () => {
  for (const page of ['http://127.0.0.1:8080/yingku/', 'http://127.0.0.1:8080/yingku/static/index.html', 'http://127.0.0.1:8080/yingku']) {
    assert.deepEqual(C.mediaIdentity(5, '/yingku/api/videos/17/stream?playback=abc', page), { owner: '5', media: '17' });
  }
  assert.deepEqual(C.mediaIdentity('5', '/api/videos/17/stream', 'http://localhost/'), { owner: '5', media: '17' });
});
test('wrong origin, route, account and path rejected', () => {
  const page = 'http://localhost:8080/yingku/';
  for (const source of ['http://other/yingku/api/videos/1/stream', 'http://localhost:8081/yingku/api/videos/1/stream', '/api/videos/1/stream', '/yingku/api/videos/01/stream', '/yingku/api/videos/1/stream/extra', '/yingku/api/videos/9007199254740992/stream', '/yingku/api/anime/1/stream', 'blob:http://localhost:8080/1', '/yingku/api/videos/1%2f2/stream', null]) assert.equal(C.mediaIdentity(1, source, page), null);
  assert.equal(C.mediaIdentity(0, '/yingku/api/videos/1/stream', page), null);
});
test('parse and format exact timestamps', () => {
  for (const [input, output] of [['00:00',0], ['1:02',62000], ['12:34.5',754500], ['02:03:04.005',7384005], ['168:00:00.000',C.MAX_TIME]]) assert.equal(C.parseTime(input), output);
  for (const ms of [0, 999, 60000, 3600000, 3800245, C.MAX_TIME]) assert.equal(C.parseTime(C.formatTime(ms)), ms);
  assert.equal(C.formatTime(62001,false),'00:01:02');
});
test('invalid timestamps and seconds rejected', () => {
  for (const input of ['', '1', '0:60', '60:00', '00:00.1234', '1:2:3', '-1:00', '169:00:00', '0:00e3', 0]) throws(() => C.parseTime(input), 'INVALID_TIME');
  for (const v of [NaN, Infinity, -1, '2', null]) throws(() => C.fromSeconds(v), 'INVALID_TIME');
  assert.equal(C.fromSeconds(1.2345),1235);
});
test('normalize plain text and case-insensitive tags without mutating original', () => {
  const input = note({title:'  标题  ',text:'a\r\nb',tags:[' Test ', 'test','中文']});
  const output = C.normalizeNote(input);
  assert.equal(output.title,'标题');
  assert.equal(output.text,'a\nb');
  assert.deepEqual(output.tags,['Test','中文']);
  assert.equal(input.title,'  标题  ');
});
test('reject malformed fields and range', () => {
  for (const v of [null, 4, [], {...note(), extra: 1}]) throws(() => C.normalizeNote(v), 'INVALID_FIELDS');
  throws(() => C.normalizeNote(note({id:'x'})), 'INVALID_NOTE_ID');
  throws(() => C.normalizeNote(note({end:1000})), 'INVALID_RANGE');
  throws(() => C.normalizeNote(note({start:-1})), 'INVALID_TIME');
  throws(() => C.normalizeNote(note({end:undefined})), 'INVALID_TIME');
  throws(() => C.normalizeNote(note({title:'\n'})), 'INVALID_TEXT');
  throws(() => C.normalizeNote(note({title:'a\nb'})), 'INVALID_TEXT');
  throws(() => C.normalizeNote(note({text:'\u0000'})), 'INVALID_TEXT');
  throws(() => C.normalizeNote(note({color:'red'})), 'INVALID_COLOR');
  throws(() => C.normalizeNote(note({tags:['x,y']})), 'INVALID_TAGS');
  throws(() => C.normalizeNote(note({tags:Array(9).fill('t')})), 'INVALID_TAGS');
});
test('normalize deterministic ordering and duplicate IDs', () => {
  assert.deepEqual(C.normalizeNotes([note({start:2000}), note({id:'note0002',start:1000})]).map(n => n.id), ['note0002','note0001']);
  throws(() => C.normalizeNotes([note(),note()]), 'DUPLICATE_ID');
  throws(() => C.normalizeNotes(Array(201).fill(note())), 'NOTE_LIMIT');
});
test('JSON round trip includes no account or file path metadata', () => {
  const rows = [note({text:'<img src=x onerror=alert(1)>\n学习'})];
  const exported = C.exportJson(rows);
  assert.deepEqual(C.parseJson(exported),rows);
  assert.deepEqual(C.parseJson('\uFEFF'+exported),rows);
  assert.deepEqual(Object.keys(JSON.parse(exported)), ['format','version','notes']);
});
test('JSON import strict schema and UTF-8 byte cap', () => {
  throws(() => C.parseJson('{'), 'INVALID_JSON');
  throws(() => C.parseJson('{"format":"metube-watch-notes","version":2,"notes":[]}'), 'UNSUPPORTED_FORMAT');
  throws(() => C.parseJson('{"format":"metube-watch-notes","version":1,"notes":[],"owner":1}'), 'INVALID_FIELDS');
  throws(() => C.parseJson('{"format":"metube-watch-notes","version":1,"notes":[],"__proto__":{}}'), 'INVALID_FIELDS');
  throws(() => C.parseJson('中'.repeat(C.MAX_BYTES)), 'BYTE_LIMIT');
  throws(() => C.parseJson(json([note(),note()])), 'DUPLICATE_ID');
});
test('plain WebVTT chapter parsing handles identifiers, notes and CRLF', () => {
  let id = 0;
  const rows = C.parseVtt('\uFEFFWEBVTT\r\n\r\nNOTE ignore\r\ncomment\r\n\r\na\r\n00:00.000 --> 00:02.000\r\n开头\r\n\r\n00:02.000 --> 00:03.000\r\nA &lt; B &amp; C\r\n', () => `note000${++id}`);
  assert.deepEqual(rows.map(n => [n.start,n.end,n.title]), [[0,2000,'开头'],[2000,3000,'A < B & C']]);
});
test('VTT markup, settings, unsupported directives and multiline refused', () => {
  const make = () => 'note0001';
  for (const payload of ['WEBVTT\n\n00:00.000 --> 00:01.000\n<b>Hi</b>','WEBVTT\n\n00:00.000 --> 00:01.000 align:start\nHi','WEBVTT\n\n00:00.000 --> 00:01.000\nA\nB','WEBVTT\n\n00:00.000 --> 00:01.000\n']) throws(() => C.parseVtt(payload,make),'INVALID_VTT');
  throws(() => C.parseVtt('WEBVTT\n\nSTYLE\n::cue {color:red}',make),'UNSUPPORTED_FORMAT');
  throws(() => C.parseVtt('SRT\n\n',make),'UNSUPPORTED_FORMAT');
});
test('export chapters resolves point notes against next chapter and duration', () => {
  let id=0;
  const rows=[note({start:0,title:'<开始>&'}),note({id:'note0002',start:1000,end:2000})];
  const output=C.exportVtt(rows,3000);
  const back=C.parseVtt(output,()=>`note000${++id}`);
  assert.deepEqual(back.map(n=>[n.start,n.end,n.title]),[[0,1000,'<开始>&'],[1000,2000,'片段']]);
  throws(()=>C.exportVtt([note()],null),'MISSING_CHAPTER_END');
});
test('overlapping chapter and duration overflow rejected instead of silently truncating', () => {
  throws(()=>C.exportVtt([note({start:0,end:3000}),note({id:'note0002',start:2000,end:4000})],5000),'OVERLAPPING_CHAPTERS');
  throws(()=>C.exportVtt([note({end:3000})],2000),'MISSING_CHAPTER_END');
  throws(()=>C.exportVtt([note({end:2000}),note({id:'note0002',end:2000})],3000),'OVERLAPPING_CHAPTERS');
});
test('semantic deduplication and ID collision handling during merge', () => {
  const before=[note()];
  const plan=C.planMerge(before,[note({id:'duplicate'}),note({title:'不同'})],()=> 'newnote01');
  assert.equal(plan.added,1);
  assert.equal(plan.duplicates,1);
  assert.equal(plan.notes.find(n=>n.title==='不同').id,'newnote01');
  assert.deepEqual(before,[note()]);
});
test('merge refuses full store and unresolved collisions', () => {
  throws(()=>C.planMerge([note()],[note({title:'另一个'})],()=> 'note0001'),'DUPLICATE_ID');
  const full=Array.from({length:200},(_,i)=>note({id:`note${String(i).padStart(4,'0')}`,start:i}));
  throws(()=>C.planMerge(full,[note({id:'newnote01',start:5000})],()=> 'newnote02'),'NOTE_LIMIT');
});
test('edit operation keeps unrelated rows', () => {
  const rows=C.editNotes([note()],{type:'add',note:note({id:'note0002'})});
  const modified=C.editNotes(rows,{type:'update',note:note({title:'changed'})});
  assert.equal(modified[0].title,'changed');
  assert.equal(modified[1].title,'片段');
  assert.deepEqual(C.editNotes(modified,{type:'remove',id:'note0001'}),[note({id:'note0002'})]);
  throws(()=>C.editNotes(rows,{type:'remove',id:'missing'}),'NOT_FOUND');
});
test('search by text, tags, time and color', () => {
  const rows=[note({title:'Alpha',color:'amber'}),note({id:'note0002',start:8000,text:'Beta',tags:['Review'],color:'teal'})];
  assert.equal(C.filterNotes(rows,'review')[0].id,'note0002');
  assert.equal(C.filterNotes(rows,'00:00:08').length,1);
  assert.equal(C.filterNotes(rows,'ALPHA','amber').length,1);
  assert.equal(C.filterNotes(rows,'ALPHA','teal').length,0);
});
test('storage isolates accounts and media, revisions and empty documents', () => {
  const storage=memory();
  const a=C.createStore({storage,owner:1,media:2});
  const b=C.createStore({storage,owner:2,media:2});
  const c=C.createStore({storage,owner:1,media:3});
  assert.deepEqual(a.read(),{revision:0,notes:[]});
  assert.deepEqual(a.commit(0,[note()]),{revision:1,notes:[note()]});
  assert.equal(b.read().notes.length,0);
  assert.equal(c.read().notes.length,0);
  assert.deepEqual(a.commit(1,[]),{revision:2,notes:[]});
  assert.equal(a.read().revision,2);
});
test('stale edits never overwrite more recent snapshot', () => {
  const storage=memory();
  const a=C.createStore({storage,owner:1,media:1});
  const b=C.createStore({storage,owner:1,media:1});
  const old=a.read();
  b.commit(0,[note()]);
  throws(()=>a.commit(old.revision,[note({title:'old'})]),'STALE_REVISION');
  assert.equal(b.read().notes[0].title,'片段');
});
test('detect change between optimistic reads', () => {
  let reads=0;
  const storage={getItem(){return ++reads===1?null:JSON.stringify({version:1,revision:1,notes:[note()]});},setItem(){assert.fail('must not write');}};
  const a=C.createStore({storage,owner:1,media:1});
  throws(()=>a.commit(0,[note()]),'STALE_REVISION');
});
test('corrupt storage not silently erased', () => {
  const storage=memory();
  const a=C.createStore({storage,owner:1,media:1});
  storage.setItem(a.key,'{"broken":true}');
  throws(()=>a.read(),'CORRUPT_STORAGE');
  throws(()=>a.commit(0,[note()]),'CORRUPT_STORAGE');
  assert.equal(storage.getItem(a.key),'{"broken":true}');
});
test('quota denial propagates without fabricated success', () => {
  const storage=memory();
  const a=C.createStore({storage,owner:1,media:1});
  a.commit(0,[note()]);
  storage.setItem=()=>{throw Error('quota');};
  throws(()=>a.commit(1,[]),'STORAGE_UNAVAILABLE');
  assert.equal(a.read().notes.length,1);
});
test('seek requires metadata and never automatically plays', () => {
  assert.equal(C.seekTarget(1250,2),1.25);
  throws(()=>C.seekTarget(2500,2),'OUTSIDE_MEDIA');
  throws(()=>C.seekTarget(0,NaN),'MEDIA_NOT_READY');
  throws(()=>C.seekTarget(0,Infinity),'MEDIA_NOT_READY');
});
test('chapter titles and tags reject embedded tabs for lossless round trip', () => {
  throws(()=>C.normalizeNote(note({title:'a\tb'})),'INVALID_TEXT');
  throws(()=>C.normalizeNote(note({tags:['a\tb']})),'INVALID_TAGS');
});
test('long blank VTT is processed without quadratic shift operations', () => {
  const content='WEBVTT\n\n'+'\n'.repeat(300000)+'00:00.000 --> 00:01.000\nStart\n';
  assert.equal(C.parseVtt(content,()=> 'note0001').length,1);
});
test('storage cannot discard valid notes on invalid mutation', () => {
  const storage=memory(); const a=C.createStore({storage,owner:1,media:1});
  a.commit(0,[note()]);
  throws(()=>a.commit(1,[note({color:'invalid'})]),'INVALID_COLOR');
  assert.deepEqual(a.read(),{revision:1,notes:[note()]});
});
