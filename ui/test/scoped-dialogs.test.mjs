import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Window} from 'happy-dom';
const root=new URL('../../src/main/webapp/static/',import.meta.url);
const source=await readFile(new URL('js/app.js',root),'utf8');
const helper=source.slice(source.indexOf('function createScopedDialogs('),source.indexOf('const scopedDialogs=createScopedDialogs'));
function fixture(t){
 const win=new Window({url:'https://fixture.invalid/',settings:{enableJavaScriptEvaluation:true,suppressInsecureJavaScriptEnvironmentWarning:true,disableJavaScriptFileLoading:true,enableImageFileLoading:false}});
 const doc=win.document;
 doc.body.innerHTML='<button id="trigger">Open</button><dialog id="fixture"><input value="draft"><button id="save">Save</button><button id="disabled" disabled>Unavailable</button></dialog>';
 let session='a';win.eval(helper+';window.makeDialogs=createScopedDialogs;');const api=win.makeDialogs(doc,()=>session);
 t.after(()=>win.happyDOM.close());return {win,doc,api,change:()=>{session='b';},trigger:doc.getElementById('trigger'),dialog:doc.getElementById('fixture'),save:doc.getElementById('save')};
}
test('native modal locks all controls, blocks Escape while saving, restores original disabled state',t=>{
 const f=fixture(t);f.trigger.focus();const record=f.api.open('fixture',f.trigger);assert.equal(f.api.begin('fixture'),record);assert.equal(f.api.begin('fixture'),null);
 assert.equal(f.save.disabled,true);assert.equal(f.dialog.getAttribute('aria-busy'),'true');
 const cancel=new f.win.Event('cancel',{cancelable:true});f.dialog.dispatchEvent(cancel);assert.equal(cancel.defaultPrevented,true);
 f.api.unlock(record);assert.equal(f.save.disabled,false);assert.equal(f.doc.getElementById('disabled').disabled,true);
 const idle=new f.win.Event('cancel',{cancelable:true});f.dialog.dispatchEvent(idle);assert.equal(idle.defaultPrevented,true);
 assert.equal(f.doc.activeElement,f.trigger);assert.equal(f.dialog.open,false);assert.equal(f.api.get('fixture'),undefined);
});
test('route or account reset makes late completions inert without unlocking a newer dialog',t=>{
 const f=fixture(t),old=f.api.open('fixture',f.trigger);f.api.begin('fixture');f.change();assert.equal(f.api.current(old),false);f.api.reset();
 const fresh=f.api.open('fixture',f.trigger);f.api.begin('fixture');assert.equal(f.api.current(old),false);assert.equal(f.api.current(fresh),true);
 f.api.unlock(old);assert.equal(f.save.disabled,true);f.api.unlock(fresh);assert.equal(f.save.disabled,false);
});


test('queued native close does not steal focus from a newly opened panel',t=>{
 const f=fixture(t);f.trigger.focus();f.api.open('fixture',f.trigger);
 // Model native closure followed by a different focused control before close dispatch.
 f.dialog.removeAttribute('open');
 const next=f.doc.createElement('button');next.id='new-panel-control';f.doc.body.append(next);next.focus();
 f.dialog.dispatchEvent(new f.win.Event('close'));
 assert.equal(f.doc.activeElement,next);assert.equal(f.api.get('fixture'),undefined);
});

test('menu modal preserves persistent summary through busy failure and Escape',t=>{
 const f=fixture(t);const menu=f.doc.createElement('details');menu.className='video-menu admin-row-menu';menu.innerHTML='<summary>Actions</summary><div></div>';f.doc.body.append(menu);menu.querySelector('div').append(f.trigger);menu.open=true;
 const summary=menu.querySelector('summary');f.trigger.focus();const record=f.api.open('fixture',f.trigger);
 assert.equal(record.returnTarget,summary);assert.equal(menu.open,false);
 f.save.focus();f.api.begin('fixture');assert.equal(f.save.disabled,true);
 const blocked=new f.win.Event('cancel',{cancelable:true});f.dialog.dispatchEvent(blocked);assert.equal(blocked.defaultPrevented,true);assert.equal(f.dialog.open,true);
 f.api.unlock(record);assert.equal(f.save.disabled,false);assert.equal(f.dialog.open,true);
 // Simulate a focus-losing backdrop click followed by native cancel dispatch.
 f.doc.activeElement?.blur();const cancel=new f.win.Event('cancel',{cancelable:true});f.dialog.dispatchEvent(cancel);
 assert.equal(cancel.defaultPrevented,true);assert.equal(f.dialog.open,false);assert.equal(f.doc.activeElement,summary);assert.equal(menu.open,false);
});
test('cancel after a scope change never restores a stale menu or trigger',t=>{
 const f=fixture(t);f.api.open('fixture',f.trigger);f.change();
 const cancel=new f.win.Event('cancel',{cancelable:true});f.dialog.dispatchEvent(cancel);
 assert.equal(cancel.defaultPrevented,true);assert.equal(f.api.get('fixture'),undefined);assert.equal(f.dialog.open,false);
});

test('explicit scoped close clears record synchronously and restores menu summary on immediate reopen',t=>{
 const f=fixture(t),menu=f.doc.createElement('details');menu.innerHTML='<summary>Actions</summary><div></div>';f.doc.body.append(menu);menu.querySelector('div').append(f.trigger);menu.open=true;
 const summary=menu.querySelector('summary');f.trigger.focus();f.api.open('fixture',f.trigger);
 f.api.invalidate('fixture',{focus:true});assert.equal(f.api.get('fixture'),undefined);assert.equal(f.doc.activeElement,summary);
 menu.open=true;f.trigger.focus();const next=f.api.open('fixture',f.trigger);
 f.dialog.dispatchEvent(new f.win.Event('close'));assert.equal(f.api.get('fixture'),next);
 f.api.invalidate('fixture',{focus:true});assert.equal(f.api.get('fixture'),undefined);assert.equal(f.doc.activeElement,summary);
});
