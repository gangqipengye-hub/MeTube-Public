const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../src/main/webapp/static/js/app.js'),'utf8');
const bootstrap=source.trimEnd().split('\n').at(-1);
test('failed initial session check opens visible login guidance and never assumes an empty library',async()=>{
 const state={user:{id:1},csrf:'stale',needsSetup:true},error={textContent:''},events=[];
 await vm.runInNewContext(bootstrap,{state,refreshSession:async()=>{throw Error('private diagnostic')},render:async()=>{throw Error('unexpected render')},showInitialAuth:()=>events.push('initial'),showAuth:()=>events.push('auth'),openEntryForm:mode=>events.push(mode),$:selector=>{assert.equal(selector,'#auth-error');return error}});
 assert.deepEqual(events,['auth','login']);assert.equal(state.user,null);assert.equal(state.csrf,'');assert.equal(state.needsSetup,false);
 assert.match(error.textContent,/MeTube/);assert.doesNotMatch(error.textContent,/private diagnostic/);
});
test('successful bootstrap preserves existing first-run branch',async()=>{
 const state={user:null,csrf:'fixture',needsSetup:true},events=[];
 await vm.runInNewContext(bootstrap,{state,refreshSession:async()=>{},render:async()=>events.push('render'),showInitialAuth:()=>events.push('initial'),showAuth:()=>events.push('auth')});
 assert.deepEqual(events,['initial']);assert.equal(state.needsSetup,true);
});
