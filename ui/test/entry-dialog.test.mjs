import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const root = new URL('../../src/main/webapp/static/', import.meta.url);
const [html, source] = await Promise.all(['index.html', 'js/entry-dialog.js'].map(file => readFile(new URL(file, root), 'utf8')));

function fixture(t) {
  const window = new Window({ url: 'https://fixture.invalid/yingku/', settings: {
    enableJavaScriptEvaluation: true, suppressInsecureJavaScriptEnvironmentWarning: true,
    disableJavaScriptFileLoading: true, enableCSSFileLoading: false, enableImageFileLoading: false
  } });
  const { document } = window;
  document.write(html);
  document.querySelector('#auth-page').hidden = false;
  const changes = [], timers = new Map();
  let serial = 0;
  window.setTimeout = callback => { timers.set(++serial, callback); return serial; };
  window.clearTimeout = id => timers.delete(id);
  window.meTubeEntry = { setFormOpen: value => changes.push(value) };
  window.eval(source);
  const api = window.meTubeEntryDialog;
  t.after(async () => { api.reset(); await window.happyDOM.close(); });
  return { window, document, api, changes, timers, panel: document.querySelector('#entry-panel') };
}

test('the real auth drawer focuses username and isolates the visual stage without replacing its form', t => {
  const f = fixture(t), trigger = f.document.querySelector('#motion-toggle');
  trigger.focus();
  assert.equal(f.api.open(), true);
  assert.equal(f.panel.hidden, false);
  assert.equal(f.document.activeElement.name, 'username');
  assert.equal(f.document.querySelector('#entry-stage').inert, true);
  assert.equal(f.document.querySelector('.entry-top').inert, true);
  assert.deepEqual(f.changes, [true]);
  const form = f.document.querySelector('#auth-form');
  form.elements.username.value = 'existing-user';
  f.api.open();
  assert.equal(form.elements.username.value, 'existing-user');
  assert.equal(f.document.querySelectorAll('#auth-form').length, 1);
});

test('Tab and Shift-Tab wrap inside the modal and an outside focus attempt returns inside', t => {
  const f = fixture(t);
  f.api.open();
  const first = f.document.querySelector('#entry-panel-close'), last = f.document.querySelector('#auth-toggle');
  last.focus();
  f.document.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
  assert.ok(f.document.activeElement === first);
  f.document.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
  assert.ok(f.document.activeElement === last);
  f.document.querySelector('#bgm-toggle').focus();
  assert.ok(f.panel.contains(f.document.activeElement));
});

test('close restores its trigger; reopening cancels an old close and reset releases every timer', t => {
  const f = fixture(t), trigger = f.document.querySelector('#motion-toggle');
  trigger.focus(); f.api.open(); f.api.close();
  assert.ok(f.document.activeElement === trigger);
  assert.equal(f.document.querySelector('#entry-stage').inert, false);
  assert.equal(f.timers.size, 1);
  f.api.open();
  assert.equal(f.timers.size, 0);
  assert.equal(f.panel.hidden, false);
  assert.equal(f.panel.classList.contains('is-open'), true);
  f.api.close(); f.api.reset();
  assert.equal(f.panel.hidden, true);
  assert.equal(f.document.querySelector('#entry-panel-scrim').hidden, true);
  assert.equal(f.timers.size, 0);
});

test('manual reduced motion closes immediately and restores pre-existing inert state', t => {
  const f = fixture(t), stage = f.document.querySelector('#entry-stage');
  stage.inert = true;
  f.document.querySelector('#auth-page').dataset.reducedMotion = 'true';
  f.api.open(); f.api.close();
  assert.equal(f.panel.hidden, true);
  assert.equal(f.timers.size, 0);
  assert.equal(stage.inert, true);
});
