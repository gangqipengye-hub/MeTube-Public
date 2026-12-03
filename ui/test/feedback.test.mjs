// Offline tests of the real status-message module and its CSS. No page or network access.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const source=await readFile(new URL('../../src/main/webapp/static/js/feedback.js',import.meta.url),'utf8');
const css=await readFile(new URL('../../src/main/webapp/static/css/feedback.css',import.meta.url),'utf8');
const legacy=(await Promise.all(['app','motion','geo','scifi','deepdive'].map(name=>readFile(new URL(`../../src/main/webapp/static/css/${name}.css`,import.meta.url),'utf8')))).join('\n');
function fixture(){
 const window=new Window({url:'https://fixture.invalid/yingku/',settings:{enableJavaScriptEvaluation:true,suppressInsecureJavaScriptEnvironmentWarning:true,disableJavaScriptFileLoading:true,disableCSSFileLoading:true,enableImageFileLoading:false}});
 const document=window.document,motion=new window.EventTarget();motion.matches=false;window.matchMedia=()=>motion;
 Object.defineProperty(document,'hidden',{value:false,writable:true,configurable:true});
 document.head.innerHTML=`<style>${legacy}</style><style>${css}</style><style>:root{--font-sans:Arial}.toast{font-family:Arial;letter-spacing:0}</style>`;
 document.body.innerHTML='<button id="trigger">Save video</button><main id="main" tabindex="-1"></main><div id="toast" class="toast" role="status" hidden></div><button id="outside">Another action</button>';
 const toast=document.getElementById('toast'),trigger=document.getElementById('trigger'),outside=document.getElementById('outside');
 const timers=new Map(),callbacks=new Map(),docAdds=new Map(),rootAdds=new Map();let now=0,sequence=0,fetches=0;
 Object.defineProperty(window.performance,'now',{value:()=>now,configurable:true});
 window.setTimeout=(fn,delay=0)=>{const id=++sequence;timers.set(id,{fn,at:now+Number(delay)});callbacks.set(id,fn);return id;};
 window.clearTimeout=id=>timers.delete(id);
 const docAdd=document.addEventListener.bind(document),rootAdd=toast.addEventListener.bind(toast);
 document.addEventListener=(type,...args)=>{docAdds.set(type,(docAdds.get(type)||0)+1);return docAdd(type,...args);};
 toast.addEventListener=(type,...args)=>{rootAdds.set(type,(rootAdds.get(type)||0)+1);return rootAdd(type,...args);};
 window.fetch=()=>{fetches++;throw new Error('Unexpected network request');};
 window.eval(source);const api=window.meTubeFeedback;
 const advance=milliseconds=>{
  const end=now+milliseconds;
  while(true){const next=[...timers].sort((a,b)=>a[1].at-b[1].at).find(([,timer])=>timer.at<=end);if(!next)break;now=next[1].at;timers.delete(next[0]);next[1].fn();}
  now=end;
 };
 const hover=()=>toast.dispatchEvent(new window.PointerEvent('pointerenter',{pointerType:'mouse'}));
 const leave=()=>toast.dispatchEvent(new window.PointerEvent('pointerleave',{pointerType:'mouse'}));
 const hidden=value=>{document.hidden=value;document.dispatchEvent(new window.Event('visibilitychange'));};
 return {window,document,motion,toast,trigger,outside,timers,callbacks,docAdds,rootAdds,api,advance,hover,leave,hidden,fetches:()=>fetches,close:async()=>{api.hide();await window.happyDOM.close();}};
}

test('safe message content, accessible structure, and four-second automatic dismissal never steal focus',async()=>{
 const f=fixture(),{document,toast,trigger,api}=f;
 try{
  trigger.focus();api.show('<img src=x onerror=alert(1)> 收藏成功');
  assert.equal(document.activeElement,trigger);assert.equal(toast.hidden,false);assert.equal(toast.getAttribute('role'),'status');
  assert.equal(toast.getAttribute('aria-atomic'),'true');assert.equal(toast.querySelector('.feedback-message').textContent,'<img src=x onerror=alert(1)> 收藏成功');
  assert.equal(toast.querySelector('img'),null);assert.equal(toast.querySelector('.feedback-icon').getAttribute('aria-hidden'),'true');
  assert.equal(toast.querySelector('.feedback-dismiss').getAttribute('aria-label'),'关闭提示');
  assert.equal(toast.querySelector('.feedback-lifetime').getAttribute('aria-hidden'),'true');assert.equal(toast.classList.contains('error'),false);
  assert.equal(f.timers.size,1);f.advance(3999);assert.equal(toast.hidden,false);f.advance(1);
  assert.equal(toast.hidden,true);assert.equal(f.timers.size,0);assert.equal(document.activeElement,trigger);assert.equal(f.fetches(),0);
 }finally{await f.close();}
});

test('hover pauses once and resumes only the unconsumed lifetime',async()=>{
 const f=fixture();try{
  f.api.show('已加入稍后观看');f.advance(1000);f.hover();assert.equal(f.timers.size,0);assert.equal(f.toast.dataset.feedbackPaused,'true');
  assert.equal(f.toast.querySelector('.feedback-progress').style.transform,'scaleX(0.75)');
  f.advance(20000);f.hover();f.advance(10000);assert.equal(f.toast.hidden,false);
  f.leave();assert.equal(f.timers.size,1);assert.equal(f.toast.dataset.feedbackPaused,'false');
  f.advance(2999);assert.equal(f.toast.hidden,false);f.advance(1);assert.equal(f.toast.hidden,true);
 }finally{await f.close();}
});

test('focus and hover are independent pause reasons; movement inside the toast never resumes the clock',async()=>{
 const f=fixture();try{
  f.trigger.focus();f.api.show('播放顺序已保存');f.advance(500);
  const close=f.toast.querySelector('button');close.focus();assert.equal(f.timers.size,0);
  const extra=f.document.createElement('button');extra.textContent='Fixture action';f.toast.append(extra);extra.focus();
  assert.equal(f.timers.size,0);f.hover();f.outside.focus();assert.equal(f.timers.size,0,'hover still holds the clock after focus leaves');
  f.advance(15000);assert.equal(f.toast.hidden,false);f.leave();assert.equal(f.timers.size,1);
  f.advance(3499);assert.equal(f.toast.hidden,false);f.advance(1);assert.equal(f.toast.hidden,true);
  assert.equal(f.document.activeElement,f.outside,'automatic dismissal preserves outside focus');
 }finally{await f.close();}
});

test('hidden documents pause existing messages and newly shown messages until visible again',async()=>{
 const f=fixture();try{
  f.api.show('视频已准备好');f.advance(1200);f.hidden(true);assert.equal(f.timers.size,0);
  f.advance(50000);assert.equal(f.toast.hidden,false);f.hidden(false);f.advance(2799);assert.equal(f.toast.hidden,false);f.advance(1);assert.equal(f.toast.hidden,true);
  f.hidden(true);f.api.show('后台更新完成');assert.equal(f.timers.size,0);f.advance(20000);assert.equal(f.toast.hidden,false);
  f.hidden(false);f.advance(3999);assert.equal(f.toast.hidden,false);f.advance(1);assert.equal(f.toast.hidden,true);
 }finally{await f.close();}
});

test('new messages replace old timers and stale callbacks cannot hide the newer message',async()=>{
 const f=fixture();try{
  f.api.show('第一条');const oldCallback=f.callbacks.values().next().value;
  const button=f.toast.querySelector('button');f.advance(2500);f.api.show('第二条',true);
  assert.equal(f.toast.querySelector('button'),button,'message replacement keeps an existing focused control stable');
  assert.equal(f.toast.querySelector('.feedback-message').textContent,'第二条');assert.ok(f.toast.classList.contains('error'));assert.equal(f.toast.querySelector('.feedback-icon').textContent,'!');
  assert.equal(f.timers.size,1);oldCallback();assert.equal(f.toast.hidden,false);assert.equal(f.timers.size,1);
  f.advance(3999);assert.equal(f.toast.hidden,false);f.advance(1);assert.equal(f.toast.hidden,true);
  f.api.show('恢复正常');assert.equal(f.toast.classList.contains('error'),false);assert.equal(f.toast.querySelector('.feedback-icon').textContent,'✓');
 }finally{await f.close();}
});

test('a replacement message gets a full lifetime while retaining active hover or focus pauses',async()=>{
 const f=fixture();try{
  f.trigger.focus();f.api.show('第一条');f.advance(1500);f.hover();f.api.show('第二条');assert.equal(f.timers.size,0);
  assert.equal(f.toast.querySelector('.feedback-progress').style.transform,'scaleX(1)');f.advance(9000);assert.equal(f.toast.hidden,false);
  f.leave();f.advance(1000);f.toast.querySelector('button').focus();f.api.show('第三条');assert.equal(f.timers.size,0);
  f.advance(8000);f.outside.focus();f.advance(3999);assert.equal(f.toast.hidden,false);f.advance(1);assert.equal(f.toast.hidden,true);
 }finally{await f.close();}
});

test('Escape only dismisses inside toast focus and returns focus to a usable trigger',async()=>{
 const f=fixture(),{window,document,toast,trigger,outside,api}=f;
 try{
  trigger.focus();api.show('收藏已更新');
  const outsideEscape=new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true});trigger.dispatchEvent(outsideEscape);
  assert.equal(outsideEscape.defaultPrevented,false);assert.equal(toast.hidden,false);
  toast.querySelector('button').focus();
  const escape=new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true});document.activeElement.dispatchEvent(escape);
  assert.equal(escape.defaultPrevented,true);assert.equal(toast.hidden,true);assert.equal(document.activeElement,trigger);assert.equal(f.timers.size,0);
  api.show('手动关闭');toast.querySelector('button').focus();toast.querySelector('button').click();assert.equal(toast.hidden,true);assert.equal(document.activeElement,trigger);
  api.show('保持外部焦点');outside.focus();api.hide();api.hide();assert.equal(document.activeElement,outside);assert.equal(f.timers.size,0);
 }finally{await f.close();}
});

test('dismissal skips disconnected or hidden triggers and uses the existing main focus target',async t=>{
 for(const condition of ['removed','hidden','closed dialog'])await t.test(condition,async()=>{
  const f=fixture();try{
   f.trigger.focus();f.api.show('提示');f.toast.querySelector('button').focus();
   if(condition==='removed')f.trigger.remove();else if(condition==='hidden')f.trigger.hidden=true;else{const dialog=f.document.createElement('dialog');f.document.body.append(dialog);dialog.append(f.trigger);}
   f.api.hide();assert.equal(f.document.activeElement,f.document.getElementById('main'));
  }finally{await f.close();}
 });
});

test('repeated shows and repeated module loading install persistent listeners only once',async()=>{
 const f=fixture();try{
  for(let i=0;i<30;i++)f.api.show(`消息 ${i}`);
  assert.equal(f.docAdds.get('visibilitychange'),1);for(const type of ['pointerenter','pointerleave','focusin','focusout','keydown'])assert.equal(f.rootAdds.get(type),1,type);
  assert.equal(f.timers.size,1);f.window.eval(source);assert.equal(f.window.meTubeFeedback,f.api);assert.equal(f.docAdds.get('visibilitychange'),1);
  f.api.hide();assert.equal(f.timers.size,0);f.toast.remove();f.api.show('没有容器也不会报错');assert.equal(f.timers.size,0);
 }finally{await f.close();}
});

test('new CSS preserves centering and unclipped controls over the real legacy styles; reduced motion keeps timing',async()=>{
 const f=fixture();try{
  f.api.show('样式检查');let style=f.window.getComputedStyle(f.toast);
  assert.equal(style.clipPath,'none');assert.equal(style.transform,'translateX(-50%)');assert.match(style.animation,/feedback-in/);
  // Happy DOM does not resolve pseudo-element computed styles; inspect its parsed CSS rule.
  const prefix=[...f.document.styleSheets[1].cssRules].find(rule=>rule.selectorText?.includes('#toast.feedback-toast::before'));
  assert.equal(prefix.style.content,'none');
  f.motion.matches=true;f.motion.dispatchEvent(new f.window.Event('change'));
  assert.ok(f.toast.classList.contains('feedback-reduced'));style=f.window.getComputedStyle(f.toast);assert.equal(style.animation,'none');
  assert.equal(f.window.getComputedStyle(f.toast.querySelector('.feedback-progress')).transition,'none');
  f.advance(3999);assert.equal(f.toast.hidden,false);f.advance(1);assert.equal(f.toast.hidden,true);
 }finally{await f.close();}
});
