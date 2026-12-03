import test from 'node:test';
import assert from 'node:assert/strict';
import audius from '../../src/main/webapp/static/js/audius.js';
const {createClient,normalize,latest,durationMatches,LIMIT}=audius;
const raw=(extra={})=>({id:'A1',title:'Fixture song',user:{name:'Fixture artist'},duration:180,permalink:'/fixture/song',is_streamable:true,...extra});
const response=(data,status=200)=>({ok:status===200,status,json:async()=>({data})});

test('empty query does not request; pagination uses raw result count and encodes query',async()=>{
 let calls=[];const client=createClient({fetcher:async(url,opts)=>{calls.push([new URL(url),opts]);return response(Array.from({length:LIMIT},(_,i)=>raw({id:'A'+i})));}});
 assert.deepEqual(await client.search('  '),{tracks:[],nextOffset:0,more:false});assert.equal(calls.length,0);
 const page=await client.search('A & B',20);assert.equal(page.nextOffset,40);assert.equal(page.more,true);assert.equal(page.tracks.length,LIMIT);
 assert.equal(calls[0][0].origin,'https://api.audius.co');assert.equal(calls[0][0].pathname,'/v1/tracks/search');assert.equal(calls[0][0].searchParams.get('query'),'A & B');assert.equal(calls[0][0].searchParams.get('offset'),'20');assert.equal(calls[0][1].credentials,'omit');assert.equal(calls[0][1].cache,'no-store');
});
test('normalization retains creator attribution, refuses restricted or malformed records',()=>{
 const track=normalize(raw());assert.equal(track.provider,'Audius');assert.equal(track.sourceUrl,'https://audius.co/fixture/song');assert.equal(track.artist,'Fixture artist');assert.equal(track.reason,'');
 for(const extra of [{is_streamable:false},{is_streamable:undefined},{is_stream_gated:true},{allowed_api_keys:['other']},{access_authorities:['authority']},{stream_conditions:{follow_user_id:2}},{access:{stream:false}},{is_delete:true},{is_available:false},{is_unlisted:true},{is_scheduled_release:true},{duration:0},{permalink:'https://evil.example/a/b'}])assert.ok(normalize(raw(extra)).reason,JSON.stringify(extra));
 assert.equal(normalize(raw({id:'../evil'})),null);assert.equal(normalize(raw({artwork:{'150x150':'http://example.com/a'}})).artwork,'');
});
test('stream resolves only after fresh authorization; requests full stream and refuses unsafe URL',async()=>{
 let paths=[];let stream='https://content.example.net/audio.mp3';const client=createClient({fetcher:async(url)=>{const u=new URL(url);paths.push(u);return response(u.pathname.endsWith('/stream')?stream:raw());}});
 assert.equal((await client.resolve('A1')).url,stream);assert.equal(paths[0].pathname,'/v1/tracks/A1');assert.equal(paths[1].pathname,'/v1/tracks/A1/stream');assert.equal(paths[1].searchParams.get('preview'),'false');assert.equal(paths[1].searchParams.get('no_redirect'),'true');assert.equal(paths[1].searchParams.has('skip_check'),false);
 stream='https://127.0.0.1/secret';await assert.rejects(client.resolve('A1'),{code:'format'});await assert.rejects(client.resolve('../x'),{code:'input'});
 let count=0;const blocked=createClient({fetcher:async()=>{count++;return response(raw({is_stream_gated:true}));}});await assert.rejects(blocked.resolve('A1'),{code:'restricted'});assert.equal(count,1);
});
test('empty result distinct from 429, 403, 404, 500 and bad data',async()=>{
 assert.deepEqual(await createClient({fetcher:async()=>response([])}).search('none'),{tracks:[],nextOffset:0,more:false});
 for(const [status,code] of [[429,'rate'],[403,'restricted'],[404,'missing'],[500,'upstream']])await assert.rejects(createClient({fetcher:async()=>response(null,status)}).search('x'),{code});
 await assert.rejects(createClient({fetcher:async()=>response({})}).search('x'),{code:'format'});
 await assert.rejects(createClient({fetcher:async()=>{throw new TypeError('offline');}}).search('x'),{code:'network'});
});
test('request timeout and cancellation are distinct',async()=>{
 const fetcher=async(url,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('abort')),{once:true}));
 await assert.rejects(createClient({fetcher,timeout:15}).search('x'),{code:'timeout'});
 const ctrl=new AbortController();const p=createClient({fetcher}).search('x',0,ctrl.signal);ctrl.abort();await assert.rejects(p,{code:'cancelled'});
});
test('latest tokens reject late search and A B C playback responses',async()=>{
 const gate=latest();const a=gate.begin(),b=gate.begin(),c=gate.begin();assert.equal(a.current(),false);assert.equal(b.current(),false);assert.equal(a.signal.aborted,true);assert.equal(c.current(),true);gate.cancel();assert.equal(c.current(),false);
});
test('duration validation refuses preview and unknown duration',()=>{
 assert.equal(durationMatches(179.2,180),true);assert.equal(durationMatches(30,180),false);assert.equal(durationMatches(Infinity,180),false);assert.equal(durationMatches(0,180),false);assert.equal(durationMatches(3,4),false);
});

test('request cancellation wins even when upstream ignores AbortSignal or stalls parsing JSON',async()=>{
 let calls=0;const ignored=createClient({timeout:10,fetcher:async()=>{calls++;return new Promise(()=>{});}});
 const ctrl=new AbortController();ctrl.abort();await assert.rejects(ignored.search('x',0,ctrl.signal),{code:'cancelled'});assert.equal(calls,0);
 await assert.rejects(ignored.search('x'),{code:'timeout'});
 const stalled=createClient({timeout:10,fetcher:async()=>({ok:true,status:200,json:()=>new Promise(()=>{})})});
 await assert.rejects(stalled.search('x'),{code:'timeout'});
 await assert.rejects(createClient({fetcher:async()=>({ok:true,status:200,json:async()=>{throw new SyntaxError('bad JSON');}})}).search('x'),{code:'format'});
});
test('rejects private tracks, nonnumeric duration, and local-address hostnames with trailing dot',async()=>{
 for(const extra of [{is_private:true},{stream:false},{duration:true},{duration:'180'}])assert.ok(normalize(raw(extra)).reason);
 for(const host of ['https://sub.localhost./x','https://private.corp/x','https://127.1/x','https://[::1]/x','https://user:pw@example.com/x']){
  const client=createClient({fetcher:async(url)=>response(url.includes('/stream?')?host:raw())});
  await assert.rejects(client.resolve('A1'),{code:'format'});
 }
});
test('pagination lookahead handles server-filtered pages and prefers crisp HTTPS artwork mirrors',async()=>{
 const client=createClient({fetcher:async url=>{
  const u=new URL(url);assert.equal(u.searchParams.get('limit'),String(LIMIT+2));
  return response(Array.from({length:LIMIT+1},(_,i)=>raw({id:'P'+i})));
 }});
 const page=await client.search('lofi',0);
 assert.equal(page.tracks.length,LIMIT);assert.equal(page.nextOffset,LIMIT);assert.equal(page.more,true);
 const sparse=await createClient({fetcher:async()=>response(Array.from({length:LIMIT-1},(_,i)=>raw({id:'S'+i})))}).search('rare',0);
 assert.equal(sparse.tracks.length,LIMIT-1);assert.equal(sparse.nextOffset,LIMIT-1);assert.equal(sparse.more,false);
 const norm=normalize(raw({license:'Attribution CC BY',artwork:{'150x150':'https://cdn1.example.net/c/150x150.jpg','480x480':'https://cdn1.example.net/c/480x480.jpg',mirrors:['https://cdn2.example.net','http://insecure.example.net','https://127.0.0.1','https://cdn1.example.net']}}));
 assert.equal(norm.artwork,'https://cdn1.example.net/c/480x480.jpg');
 assert.deepEqual(norm.artworkMirrors,['https://cdn2.example.net/c/480x480.jpg']);
 assert.equal(norm.license,'Attribution CC BY');
});

test('an invalid preferred artwork URL falls back to the next valid supplied size', () => {
 const artwork = {
  '480x480':'http://cdn.example.net/480.jpg',
  '150x150':'https://cdn.example.net/150.jpg',
  '1000x1000':'https://cdn.example.net/1000.jpg'
 };
 assert.equal(normalize(raw({artwork})).artwork, artwork['150x150']);
 delete artwork['150x150'];
 assert.equal(normalize(raw({artwork})).artwork, artwork['1000x1000']);
});
