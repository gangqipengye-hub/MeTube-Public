// Exercise real packaged startup against a simulated pre-009 database, not a real user library.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn,execFileSync,spawnSync} from 'node:child_process';
import {sleep} from './lib/cdp.mjs';
const image=fs.realpathSync(process.argv[2]),root=fs.mkdtempSync(path.join(os.tmpdir(),'metube-upgrade-fixture-'));
const oldImage=path.join(root,'pre-009 image'),data=path.join(root,'legacy library');
const jarEntries=execFileSync(process.platform==='win32'?'tar.exe':'tar',['-tf',path.join(image,'app/yingku.jar')],{encoding:'utf8',timeout:30000,maxBuffer:8*1024*1024}).split(/\r?\n/);
const expectedClean=jarEntries.includes('metube-clean-template.flag');
const token=crypto.randomBytes(32).toString('hex'),password=crypto.randomBytes(24).toString('hex');
const username='legacy_'+crypto.randomBytes(6).toString('hex'),salt=crypto.randomBytes(16);
const hash='pbkdf2$210000$'+salt.toString('base64')+'$'+crypto.pbkdf2Sync(password,salt,210000,32,'sha256').toString('base64');
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
const video=Buffer.from('000000186674797069736f6d0000020069736f6d6d703431','hex'); // deterministic stream bytes, not a playable movie
const audio=Buffer.alloc(46);audio.write('RIFF');audio.writeUInt32LE(38,4);audio.write('WAVEfmt ',8);audio.writeUInt32LE(16,16);audio.writeUInt16LE(1,20);audio.writeUInt16LE(1,22);audio.writeUInt32LE(8000,24);audio.writeUInt32LE(16000,28);audio.writeUInt16LE(2,32);audio.writeUInt16LE(16,34);audio.write('data',36);audio.writeUInt32LE(2,40);
const videoRel='videos/'+crypto.randomUUID()+'.mp4',audioRel='music/'+crypto.randomUUID()+'.wav';
const ready=path.join(data,'.browser-smoke-ready'),done=path.join(data,'.browser-smoke-done');
let proc,exit,error,passed=false;
async function wait(fn,ms,label){const deadline=Date.now()+ms;while(Date.now()<deadline){if(error)throw Error('Launcher spawn failed');const v=fn();if(v)return v;await sleep(200);}throw Error('Timeout: '+label);}
async function start(folder,arg){
 exit=null;error=null;
 proc=spawn(path.join(folder,'MeTube.exe'),[arg],{env:{...process.env,METUBE_DATA_DIR:data,METUBE_NO_WINDOW:'1',METUBE_CLEAN_MODE:'',METUBE_BROWSER_UPGRADE_TOKEN:token},stdio:'ignore',windowsHide:true});
 proc.once('error',e=>{error=e;});proc.once('exit',code=>{exit={code};});
 const port=await wait(()=>{if(exit)throw Error('Launcher stopped before startup: '+exit.code);if(!fs.existsSync(ready))return false;const p=Number(fs.readFileSync(ready,'utf8'));return Number.isInteger(p)&&p>0&&p<65536?p:false;},150000,'startup API');
 return 'http://127.0.0.1:'+port+'/yingku/api/';
}
async function stop(){if(!proc||exit||error)return;fs.writeFileSync(done,'done',{flag:'wx'});await wait(()=>exit,90000,'ordered shutdown');assert.equal(exit.code,0);assert(fs.existsSync(path.join(data,'.desktop-clean')));}
function sql(query){
 const output=execFileSync(path.join(image,'app/mysql/bin/mysql.exe'),['--defaults-file=client.ini','--no-login-paths','--default-character-set=utf8mb4','--batch','--skip-column-names','--raw','media_platform'],{cwd:path.join(data,'mysql'),input:query,encoding:'utf8',timeout:30000,windowsHide:true,stdio:['pipe','pipe','ignore']});
 return output.trim();
}
function identityMatches(bytes,nativeEncoding,expected){
 const aliases={'ms936':'gbk','windows-936':'gbk','cp936':'gbk','ms932':'shift_jis','windows-31j':'shift_jis','ms950':'big5','x-windows-950':'big5','ms949':'euc-kr','x-windows-949':'euc-kr'};
 const candidates=new Set();
 for(const name of ['utf-8',nativeEncoding]){
  const decoder=new TextDecoder(aliases[name.toLowerCase()]||name,{fatal:true,ignoreBOM:true});
  try{candidates.add(decoder.decode(bytes));}catch(error){if(!(error instanceof TypeError))throw error;}
 }
 const canonical=fs.realpathSync.native(expected);
 let matched=false;
 for(const candidate of candidates){
  if(!path.isAbsolute(candidate))continue;
  try{
   const actual=fs.realpathSync.native(candidate);
   if(!fs.statSync(actual).isDirectory()||actual!==canonical)return false;
   matched=true;
  }catch(error){if(!['ENOENT','ENOTDIR','EINVAL'].includes(error.code))throw error;}
 }
 return matched;
}
function verifyIdentity(){
 const raw=sql('SELECT HEX(@@datadir);');
 assert(raw.length>0&&raw.length<=65536&&raw.length%2===0&&/^[0-9A-F]+$/i.test(raw),'database identity shape');
 const bytes=Buffer.from(raw,'hex');
 let nativeEncoding='utf-8';
 if(bytes.some(b=>b>=128)&&process.platform==='win32'){
  // Use the packaged JVM's native code page, not the terminal's active code page.
  const settings=spawnSync(path.join(image,'runtime/bin/java.exe'),['-XshowSettings:properties','-version'],{encoding:'utf8',timeout:10000,windowsHide:true});
  assert.equal(settings.status,0,'read native encoding');
  nativeEncoding=/^\s*native\.encoding\s*=\s*(\S+)\s*$/m.exec(settings.stderr)?.[1];
  assert(nativeEncoding,'native encoding declared by packaged JVM');
 }
 assert(identityMatches(bytes,nativeEncoding,path.join(data,'mysql/data')),'isolated datadir identity must be unambiguous');
}
try{
 fs.cpSync(image,oldImage,{recursive:true,errorOnExist:true,force:false});
 // Deliberately omit the two newest migrations only from the temporary copied image.
 for(const name of ['009_video_content_sha256.sql','010_video_shared_storage.sql'])fs.unlinkSync(path.join(oldImage,'app/database/migrations',name));
 await start(oldImage,'--verify-browser-smoke');verifyIdentity();
 assert.equal(sql("SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='media_platform' AND TABLE_NAME='video' AND COLUMN_NAME='content_sha256';"),'0');
 for(const [relative,bytes] of [[videoRel,video],[audioRel,audio]]){const file=path.join(data,'media',relative);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,bytes,{flag:'wx'});}
 const title='\u65e7\u7248\u5f71\u50cf',musicTitle='\u65e7\u7248\u97f3\u4e50';
 sql("INSERT INTO `user`(id,username,password,role) VALUES(101,'"+username+"','"+hash+"','ADMIN');"+
 "INSERT INTO category(id,name) VALUES(101,'Legacy fixture');"+
 "INSERT INTO video(id,user_id,category_id,title,file_name,file_path,file_size,file_type,play_count) VALUES(201,101,101,'"+title+"','legacy.mp4','"+videoRel+"',"+video.length+",'video/mp4',4);"+
 "INSERT INTO music(id,user_id,title,file_name,file_path,file_size,file_type) VALUES(301,101,'"+musicTitle+"','legacy.wav','"+audioRel+"',"+audio.length+",'audio/wav');"+
 "INSERT INTO favorite(user_id,video_id) VALUES(101,201); INSERT INTO watch_later(user_id,video_id) VALUES(101,201);"+
 "INSERT INTO play_history(user_id,video_id,progress) VALUES(101,201,12.5);"+
 "INSERT INTO playlist(id,user_id,name) VALUES(401,101,'Legacy list'); INSERT INTO playlist_item(playlist_id,video_id) VALUES(401,201);"+
 "INSERT INTO danmaku(video_id,user_id,offset_ms,mode,content) VALUES(201,101,1000,1,'Legacy danmaku');");
 await stop();const state=fs.readFileSync(path.join(data,'desktop.properties'),'utf8');
 const url=await start(image,'--verify-browser-upgrade');verifyIdentity();
 assert.equal(sql("SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='media_platform' AND TABLE_NAME='video' AND COLUMN_NAME='content_sha256';"),'1');
 assert.equal(sql('SELECT COUNT(*) FROM video_storage_guard WHERE id=1;'),'1');
 assert.equal(sql('SELECT content_sha256 IS NULL FROM video WHERE id=201;'),'1');
 let cookie='',csrf='';
 async function req(route,options={},expected=200){
  const res=await fetch(url+route,{...options,headers:{...options.headers,...(cookie?{cookie}:{}),...(csrf?{'X-CSRF-Token':csrf}:{})}});
  const cookies=res.headers.getSetCookie();if(cookies.length)cookie=cookies.map(v=>v.split(';')[0]).join('; ');
  assert.equal(res.status,expected,route);return res;
 }
 const me=await(await req('auth/me')).json();assert.equal(me.needsSetup,false);assert.equal(me.cleanMode,expectedClean);csrf=me.csrf;
 const login=await(await req('auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password})})).json();assert.equal(login.user.id,101);
 const current=await(await req('auth/me')).json();csrf=current.csrf;assert.equal(current.user.id,101);
 const v=await(await req('videos/201')).json();assert.equal(v.title,title);assert.equal(v.playCount,4);assert.equal(v.progress,12.5);assert.equal(v.favorite,true);assert.equal(v.watchLater,true);
 const list=await(await req('playlists/401')).json();assert.deepEqual(list.items.map(v=>v.id),[201]);
 assert.equal((await(await req('videos/201/danmaku')).json())[0].content,'Legacy danmaku');
 assert.equal((await(await req('music')).json()).find(m=>m.id===301).title,musicTitle);
 const noStore=res=>assert.equal(res.headers.get('cache-control'),'private, no-store','private media cache policy');
 for(const [route,bytes] of [['videos/201/stream',video],['music/301/stream',audio]]){
  const full=await req(route);noStore(full);assert.equal(digest(Buffer.from(await full.arrayBuffer())),digest(bytes));
  const head=await req(route,{method:'HEAD'});noStore(head);assert.equal(Number(head.headers.get('content-length')),bytes.length);assert.equal((await head.arrayBuffer()).byteLength,0);
  const partial=await req(route,{headers:{Range:'bytes=0-3'}},206);noStore(partial);assert.deepEqual(Buffer.from(await partial.arrayBuffer()),bytes.subarray(0,4));
  const invalid=await req(route,{headers:{Range:'bytes='+bytes.length+'-'}},416);noStore(invalid);
 }
 const audioFile=path.join(data,'media',audioRel),movedAudio=path.join(root,'moved-fixture.wav');
 fs.renameSync(audioFile,movedAudio);
 try{const missing=await req('music/301/stream',{},404);noStore(missing);await missing.arrayBuffer();assert.equal((await(await req('music')).json()).some(m=>m.id===301),true);}
 finally{fs.renameSync(movedAudio,audioFile);}
 const restoredAudio=await req('music/301/stream');noStore(restoredAudio);assert.equal(digest(Buffer.from(await restoredAudio.arrayBuffer())),digest(audio));
 // A cover's URL stays constant across replacement/removal, even though its stored file changes.
 const coverA='covers/'+crypto.randomUUID()+'.png',coverB='covers/'+crypto.randomUUID()+'.png';
 const bytesA=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
 const bytesB=Buffer.concat([bytesA,Buffer.from([0,1])]); // distinct stream fixture, not an image decode test
 for(const [relative,bytes] of [[coverA,bytesA],[coverB,bytesB]])fs.writeFileSync(path.join(data,'media',relative),bytes,{flag:'wx'});
 for(const [relative,bytes] of [[coverA,bytesA],[coverB,bytesB]]){
  sql("UPDATE video SET cover_path='"+relative+"' WHERE id=201;");
  const cover=await req('videos/201/cover');noStore(cover);assert.equal(cover.headers.get('content-type')?.split(';')[0].trim(),'image/png');assert.equal(digest(Buffer.from(await cover.arrayBuffer())),digest(bytes));
 }
 sql('UPDATE video SET cover_path=NULL WHERE id=201;');
 const fallback=await req('videos/201/cover',{redirect:'manual'},302);noStore(fallback);assert(fallback.headers.get('location')?.endsWith('/static/images/cover.svg'));
 console.log('Actual private media cache checks: video/audio GET HEAD 206 416, moved/restored audio, cover replacement and redirect.');
 const indexed=await(await req('videos/201/fingerprint',{method:'POST'})).json();assert.equal(indexed.status,'INDEXED');
 assert.equal(sql('SELECT content_sha256 FROM video WHERE id=201;'),digest(video));
 // Verify idempotent SQL replay on populated data as well as actual launcher replay above.
 for(let pass=0;pass<2;pass++)for(const name of fs.readdirSync(path.join(image,'app/database/migrations')).filter(n=>n.endsWith('.sql')).sort())sql(fs.readFileSync(path.join(image,'app/database/migrations',name),'utf8'));
 assert.equal(sql('SELECT COUNT(*) FROM video WHERE id=201;'),'1');assert.equal(sql('SELECT COUNT(*) FROM playlist_item WHERE playlist_id=401 AND video_id=201;'),'1');
 assert.equal(digest(fs.readFileSync(path.join(data,'media',videoRel))),digest(video));assert.equal(digest(fs.readFileSync(path.join(data,'media',audioRel))),digest(audio));
 await stop();
 const after=fs.readFileSync(path.join(data,'desktop.properties'),'utf8');
 for(const key of ['root\\ password','app\\ password']){const line=s=>s.split(/\r?\n/).find(l=>l.startsWith(key+'='));assert(line(state));assert.equal(line(after),line(state),'credentials unchanged');}
 console.log('Actual packaged pre-009 migration passed: existing account, 2 media hashes, favorite/history/watch later/danmaku/playlist, fingerprint backfill, double migration replay, credentials unchanged and ordered shutdown. Synthetic stream bytes, not native decode.');
 passed=true;
}finally{
 if(proc&&!exit&&!error&&fs.existsSync(ready))await stop();
 if(passed)fs.rmSync(root,{recursive:true,force:true});else console.log('Disposable upgrade fixture failed; no real user library was opened.');
}
