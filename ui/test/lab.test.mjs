import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Window} from 'happy-dom';

const root=new URL('../../src/main/webapp/static/',import.meta.url);
const [html,js]=await Promise.all(['lab.html','lab.js'].map(name=>readFile(new URL(name,root),'utf8')));
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
 const window=new Window({url:'https://fixture.invalid/yingku/static/lab.html',settings:{enableJavaScriptEvaluation:true,suppressInsecureJavaScriptEnvironmentWarning:true,disableJavaScriptFileLoading:true,enableCSSFileLoading:false,enableImageFileLoading:false}});
 const {document}=window,requests=[];
 document.write(html);window.fetch=(url,options)=>new Promise((resolve,reject)=>requests.push({url:String(url),options,resolve,reject}));
 window.eval(js);
 const respond=async(index,result,status=200)=>{requests[index].resolve({ok:status>=200&&status<300,status,json:async()=>result});await settle();};
 const submit=()=>document.querySelector('form').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
 return {window,document,requests,respond,submit};
}
test('lab uses same-origin external assets and keeps native input constraints',async()=>{
 const f=fixture();try{
  assert.match(html,/src="lab\.js"/);assert.match(html,/href="lab\.css"/);assert.doesNotMatch(html,/<script[^>]*>\s*[^<\s]/);
  assert.doesNotMatch(html,/\son(?:click|submit)\s*=|\sstyle\s*=|<style/);
  assert.equal(f.document.querySelector('[name=password]').minLength,8);assert.equal(f.document.querySelector('[name=username]').maxLength,32);
  assert.equal(f.requests[0].url,'https://fixture.invalid/yingku/api/auth/me');
  await f.respond(0,{user:null,csrf:'anonymous'});assert.equal(f.document.querySelector('#auth').hidden,false);assert.equal(f.document.querySelector('#welcome').hidden,true);
 }finally{await f.window.happyDOM.close();}
});
test('registration accepts 201, preserves password spaces, prevents duplicate submission and enters real welcome state',async()=>{
 const f=fixture(),{document,requests}=f;
 try{
  await f.respond(0,{user:null,csrf:'first'});document.querySelector('#mode').click();
  assert.equal(document.querySelector('h2').textContent,'用户注册');assert.equal(document.querySelector('[name=password]').autocomplete,'new-password');
  const form=document.querySelector('form');form.elements.username.value='  student1  ';form.elements.password.value=' A12345678 ';
  f.submit();f.submit();assert.equal(requests.length,2);assert.equal(document.querySelector('#submit').disabled,true);
  await f.respond(1,{user:null,csrf:'fresh'});assert.equal(requests[2].url.endsWith('/register'),true);
  assert.equal(requests[2].options.headers['X-CSRF-Token'],'fresh');assert.deepEqual(JSON.parse(requests[2].options.body),{username:'student1',password:' A12345678 '});
  await f.respond(2,{user:{id:9,username:'<student>'},csrf:'registered'},201);
  assert.equal(document.querySelector('#auth').hidden,true);assert.equal(document.querySelector('#welcome').hidden,false);
  assert.equal(document.querySelector('#name').textContent,'<student>');assert.equal(document.querySelector('#name').children.length,0);
  assert.equal(form.elements.password.value,'');assert.equal(document.querySelector('#logout').disabled,false);
 }finally{await f.window.happyDOM.close();}
});
test('logout uses rotated CSRF, refreshes the anonymous session and returns to login for the next submit',async()=>{
 const f=fixture(),{document,requests}=f;
 try{
  await f.respond(0,{user:{id:9,username:'student'},csrf:'logged-in'});assert.equal(document.querySelector('#welcome').hidden,false);
  document.querySelector('#logout').click();await f.respond(1,{user:{id:9,username:'student'},csrf:'rotated'});
  assert.equal(requests[2].options.method,'POST');assert.equal(requests[2].options.headers['X-CSRF-Token'],'rotated');
  await f.respond(2,{message:'bye'});await f.respond(3,{user:null,csrf:'new-anonymous'});
  assert.equal(document.querySelector('#auth').hidden,false);assert.equal(document.querySelector('#welcome').hidden,true);
  assert.equal(document.querySelector('#title').textContent,'用户登录');
  document.querySelector('[name=username]').value='student';document.querySelector('[name=password]').value='A12345678';f.submit();
  await f.respond(4,{user:null,csrf:'latest'});assert.equal(requests[5].url.endsWith('/login'),true);assert.equal(requests[5].options.headers['X-CSRF-Token'],'latest');
  await f.respond(5,{user:{id:9,username:'student'},csrf:'next-login'});assert.equal(document.querySelector('#welcome').hidden,false);
 }finally{await f.window.happyDOM.close();}
});
test('an expired session leaves welcome without sending a stale logout request',async()=>{
 const f=fixture(),{document,requests}=f;
 try{
  await f.respond(0,{user:{id:9,username:'student'},csrf:'expired'});document.querySelector('#logout').click();
  await f.respond(1,{user:null,csrf:'anonymous'});await f.respond(2,{user:null,csrf:'anonymous'});
  assert.equal(requests.length,3);assert.ok(requests.every(r=>!r.options.method));
  assert.equal(document.querySelector('#welcome').hidden,true);assert.equal(document.querySelector('#auth').hidden,false);
 }finally{await f.window.happyDOM.close();}
});
test('server validation and offline errors stay on the form and release controls for retries',async()=>{
 const f=fixture(),{document,requests}=f;
 try{
  requests[0].reject(new Error('offline'));await settle();assert.match(document.querySelector('#message').textContent,/无法连接/);assert.equal(document.querySelector('#submit').disabled,false);
  f.submit();await f.respond(1,{user:null,csrf:'fresh'});await f.respond(2,{message:'用户名或密码不正确'},401);
  assert.equal(document.querySelector('#auth').hidden,false);assert.equal(document.querySelector('#welcome').hidden,true);
  assert.equal(document.querySelector('#message').textContent,'用户名或密码不正确');assert.equal(document.querySelector('#submit').disabled,false);
  f.submit();await f.respond(3,{user:null,csrf:'retry'});await f.respond(4,{user:{id:3,username:'valid'},csrf:'ok'});
  assert.equal(document.querySelector('#name').textContent,'valid');
 }finally{await f.window.happyDOM.close();}
});
