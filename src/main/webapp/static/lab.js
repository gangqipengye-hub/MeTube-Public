'use strict';
const $=id=>document.getElementById(id),form=$('form');
const base=new URL('../api/auth/',location.href);
let register=false,csrf='',busy=false;
function message(text,error=false){
 $('message').textContent=text;$('message').classList.toggle('error',error);
}
function mode(value){register=value;const text=value?'注册':'登录';
 $('title').textContent='用户'+text;$('submit').textContent=text;
 $('mode').textContent=value?'已有账号？登录':'没有账号？注册';
 form.elements.password.autocomplete=value?'new-password':'current-password';message('');}
function show(user){
 $('auth').hidden=!!user;$('welcome').hidden=!user;
 $('name').textContent=user?.username||'';
}
function lock(value){
 busy=value;document.querySelectorAll('input,button').forEach(e=>e.disabled=value);
}
async function api(name,data){
 const options={credentials:'same-origin'};
 if(data){options.method='POST';options.body=JSON.stringify(data);
  options.headers={'Content-Type':'application/json','X-CSRF-Token':csrf};}
 let response;try{response=await fetch(new URL(name,base),options);}
 catch{throw Error('无法连接服务，请稍后重试。');}
 const result=await response.json();
 if(!response.ok)throw Error(result.message||'请求失败');return result;
}
async function session(){const data=await api('me');csrf=data.csrf;return data.user;}
$('mode').onclick=()=>{if(!busy)mode(!register);};
form.onsubmit=async event=>{
 event.preventDefault();if(busy)return;lock(true);message('正在提交…');
 try{await session();const data=await api(register?'register':'login',{
  username:form.elements.username.value.trim(),
  password:form.elements.password.value});
  csrf=data.csrf;show(data.user);form.reset();
  message(register?'注册成功！':'登录成功！');
 }catch(error){message(error.message,true);}finally{lock(false);}
};
$('logout').onclick=async()=>{
 if(busy)return;lock(true);message('');
 try{if(await session())await api('logout',{});
  csrf='';show(null);mode(false);await session();message('已退出登录。');}
 catch(error){message(error.message,true);}finally{lock(false);}
};
lock(true);session().then(show).catch(error=>message(error.message,true))
 .finally(()=>lock(false));
