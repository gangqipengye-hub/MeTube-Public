// Contract and runtime tests for the upload stepper (React Bits Stepper adaptation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, css, source, appSource] = await Promise.all([
  read('index.html'), read('css/stepper.css'), read('js/stepper.js'), read('js/app.js')
]);

// The dialog is lifted out of the real shell, so the test tracks the page it runs on.
const dialogStart = indexHtml.indexOf('<dialog id="upload-dialog"');
const dialogMarkup = indexHtml.slice(dialogStart, indexHtml.indexOf('</dialog>', dialogStart) + 9);

function makeWindow(reduced) {
  const window = new Window({
    url: 'https://fixture.invalid/yingku/',
    settings: {
      enableJavaScriptEvaluation: true,
      suppressInsecureJavaScriptEnvironmentWarning: true,
      disableJavaScriptFileLoading: true,
      enableCSSFileLoading: false,
      enableImageFileLoading: false
    }
  });
  window.matchMedia = query => ({
    matches: query.includes('reduced-motion') ? reduced : false,
    addEventListener() {},
    removeEventListener() {}
  });
  const animations = [];
  window.Element.prototype.animate = function(keyframes, options) {
    animations.push({ element: this, keyframes, options });
    const control = { cancelled: false, cancel() { control.cancelled = true; } };
    Object.defineProperty(control, 'onfinish', { set(handler) { if (handler) setTimeout(handler, 0); } });
    return control;
  };
  // happy-dom builds a real tooltip here and takes tens of seconds per call; the
  // module only needs the browser to be told which field rejected the step.
  for (const ctor of ['HTMLInputElement', 'HTMLSelectElement', 'HTMLTextAreaElement']) {
    window[ctor].prototype.reportValidity = () => false;
  }
  return { window, animations };
}

function fixture({ reduced = false, edit = false, touchedFile = false, filled = false } = {}) {
  const { window, animations } = makeWindow(reduced);
  window.document.body.innerHTML = dialogMarkup;
  const form = window.document.getElementById('upload-form');
  const field = name => form.elements[name];
  const option = window.document.createElement('option');
  option.value = '';
  option.textContent = '请选择分类';
  const music = window.document.createElement('option');
  music.value = '7';
  music.textContent = '音乐';
  field('categoryId').append(option, music);
  // Mirror exactly what app.js does to the dialog before it hands over to the stepper.
  window.document.querySelector('.video-file-field').hidden = edit;
  field('file').required = touchedFile ? false : !edit;
  const before = [...form.querySelectorAll('input,select,textarea')]
    .map(node => `${node.tagName}:${node.id}:${node.getAttribute('name')}`);
  window.eval(source);
  const module = window.meTubeStepper;
  module.open(edit);
  if (filled) {
    field('title').value = '测试标题';
    field('categoryId').value = '7';
  }
  const panes = [...window.document.querySelectorAll('.stepper__pane')];
  const segments = () => [...window.document.querySelectorAll('.stepper__segment')];
  const titles = () => segments().map(node => node.querySelector('.stepper__title').textContent);
  // Compared as indices: asserting on element objects makes Node diff a circular DOM graph.
  const shown = () => panes.map((pane, index) => (pane.hidden ? -1 : index)).filter(index => index >= 0);
  const leaving = () => panes
    .map((pane, index) => (pane.classList.contains('stepper__pane--leaving') ? index : -1))
    .filter(index => index >= 0);
  const focused = () => {
    const node = window.document.activeElement;
    return node ? node.id || node.className || node.tagName : null;
  };
  const requiredFields = () => [...form.querySelectorAll('input,select,textarea')]
    .filter(node => node.required).map(node => node.id);
  return {
    window,
    form,
    module,
    animations,
    panes,
    segments,
    titles,
    shown,
    leaving,
    focused,
    requiredFields,
    before,
    field,
    fileField: window.document.querySelector('.video-file-field'),
    actions: form.querySelector('.dialog-actions'),
    shell: window.document.querySelector('.stepper'),
    viewport: window.document.querySelector('.stepper__viewport'),
    back: window.document.querySelector('.stepper__button--back'),
    next: window.document.querySelector('.stepper__button--next'),
    dialog: window.document.getElementById('upload-dialog')
  };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 5));

test('the two files are hooked in once and in a safe order', () => {
  assert.equal((indexHtml.match(/<link rel="stylesheet" href="static\/css\/stepper\.css\?v=stepper3">/g) || []).length, 1);
  assert.equal((indexHtml.match(/<script src="static\/js\/stepper\.js\?v=stepper3" defer>/g) || []).length, 1);
  assert.ok(indexHtml.indexOf('halftone-reveal.css?v=halftone3') < indexHtml.indexOf('stepper.css?v=stepper3'),
    'stepper.css lands with the other React Bits layers');
  assert.ok(indexHtml.indexOf('stepper.css?v=stepper3') < indexHtml.indexOf('<script src="static/js/music.js'),
    'stepper.css stays inside the head stylesheet block');
  assert.ok(indexHtml.indexOf('stepper.js?v=stepper3') < indexHtml.indexOf('app.js?v=interact35'),
    'the stepper registers its submit guard before app.js installs its own handler');
  assert.ok(indexHtml.indexOf('rubber-segment.js') < indexHtml.indexOf('app.js?v=interact35'));
  assert.ok(indexHtml.indexOf('squish-switch.js') < indexHtml.indexOf('app.js?v=interact35'));
});

test('app.js hands the dialog over after it has decided the edit mode', () => {
  const hook = appSource.indexOf('window.meTubeStepper?.open(!!video);');
  assert.ok(hook > -1, 'uploadDialog calls the stepper');
  assert.ok(appSource.indexOf("$('.video-file-field').hidden=!!video") < hook,
    'the group visibility the stepper reads is already decided');
  assert.ok(appSource.indexOf("$('#upload-dialog').showModal()") > hook,
    'the stepper is rebuilt before the dialog is on screen');
  assert.equal((appSource.match(/window\.meTubeStepper\?\.open/g) || []).length, 1, 'one handover only');
});

test('wrapping the groups does not move a single control', () => {
  const page = fixture();
  assert.deepEqual([...page.form.querySelectorAll('input,select,textarea')]
    .map(node => `${node.tagName}:${node.id}:${node.getAttribute('name')}`), page.before,
  'every field keeps its tag, id and name');
  assert.equal(page.form.parentElement.tagName, 'DIALOG', 'the form is still the dialog form');
  assert.equal(page.form.firstElementChild.className, 'stepper', 'the rail is the first thing in the form');
  for (const id of ['upload-progress', 'upload-error']) {
    assert.ok(page.form.querySelector(`#${id}`), `${id} is still inside the form`);
  }
  assert.equal(page.actions.parentElement.id, 'upload-form', 'the real submit row was not re-parented');
  assert.equal(page.form.querySelector('#upload-submit').getAttribute('type'), 'submit');
  for (const pane of page.panes) assert.equal(pane.children.length, 1, 'one field group per pane');
});

test('upload mode gets four steps and edit mode drops the file group', () => {
  const upload = fixture();
  assert.equal(upload.module.steps, 4);
  assert.deepEqual(upload.titles(), ['视频文件', '基本信息', '视频简介', '封面']);
  assert.deepEqual(upload.shown(), [0], 'only the current pane is laid out');
  assert.equal(upload.segments()[0].getAttribute('aria-current'), 'step');
  assert.equal(upload.segments()[1].hasAttribute('aria-current'), false);

  const edit = fixture({ edit: true });
  assert.equal(edit.module.steps, 3);
  assert.deepEqual(edit.titles(), ['基本信息', '视频简介', '封面']);
  assert.equal(edit.fileField.closest('.stepper__pane').hidden, true, 'the hidden group stays out of the flow');
  assert.deepEqual(edit.shown(), [1], 'step one is the basic info pane');
  assert.deepEqual(edit.requiredFields(), ['upload-title', 'upload-category']);
});

test('the required flags travel with the visible pane', () => {
  const armed = fixture();
  assert.deepEqual(armed.requiredFields(), ['video-file'], 'step one asks for the file only');
  armed.next.click();
  assert.equal(armed.module.step, 0, 'and it holds until a file is picked');

  const page = fixture({ touchedFile: true });
  assert.deepEqual(page.requiredFields(), [], 'a satisfied step leaves nothing required behind');
  page.segments()[1].click();
  assert.equal(page.module.step, 1);
  assert.deepEqual(page.requiredFields(), ['upload-title', 'upload-category'],
    'nothing invisible is still marked required, so the browser can report on it');
  page.field('title').value = '测试标题';
  page.field('categoryId').value = '7';
  page.segments()[2].click();
  assert.equal(page.module.step, 2);
  assert.deepEqual(page.requiredFields(), [], 'the optional summary asks for nothing');
  page.segments()[3].click();
  assert.equal(page.module.step, 3);
  assert.deepEqual(page.requiredFields(), []);
});

test('the next button refuses to step past an untouched required field', () => {
  const page = fixture({ touchedFile: true });
  assert.equal(page.module.step, 0);
  page.next.click();
  assert.equal(page.module.step, 1, 'the file group was satisfied by the picker');
  page.next.click();
  assert.equal(page.module.step, 1, 'the empty title and category hold');
  assert.equal(page.focused(), 'upload-title', 'and the first offender gets the focus');
  page.field('title').value = '测试标题';
  page.next.click();
  assert.equal(page.module.step, 1, 'the category still holds');
  page.field('categoryId').value = '7';
  page.next.click();
  assert.equal(page.module.step, 2, 'both fields satisfied, it moves');
});

test('jumping ahead stops on the first step that is not ready', async () => {
  const page = fixture({ touchedFile: true });
  page.segments()[3].click();
  assert.equal(page.module.step, 1, 'it walks into the step that is missing input');
  assert.deepEqual(page.leaving(), [0], 'and it plays the move into that step');
  assert.equal(page.focused(), 'upload-title');
  await settle();
  assert.deepEqual(page.shown(), [1]);
  page.field('title').value = '测试标题';
  page.field('categoryId').value = '7';
  page.segments()[3].click();
  assert.equal(page.module.step, 3);
  await settle();
  assert.deepEqual(page.shown(), [3]);
  page.segments()[0].click();
  assert.equal(page.module.step, 0, 'going back never needs validation');
});

test('the rail marks the path and the footer swaps on the last step', () => {
  const page = fixture({ touchedFile: true, filled: true });
  assert.equal(page.back.hasAttribute('data-hidden'), true, 'no way back from step one');
  assert.equal(page.next.hasAttribute('data-hidden'), false);
  assert.equal(page.actions.hasAttribute('data-stepper-hidden'), true, 'the upload button waits');
  page.segments()[2].click();
  assert.equal(page.module.step, 2);
  assert.deepEqual(page.segments().map(node => node.querySelector('.stepper__badge').dataset.status),
    ['complete', 'complete', 'active', 'upcoming']);
  assert.ok(page.segments()[0].querySelector('.stepper__badge svg'), 'done steps carry a tick');
  assert.equal(page.segments()[3].querySelector('.stepper__badge').textContent, '4');
  page.segments()[3].click();
  assert.equal(page.module.step, 3);
  assert.equal(page.next.hasAttribute('data-hidden'), true, 'the last step hands over');
  assert.equal(page.actions.hasAttribute('data-stepper-hidden'), false, 'the real submit row is back');
  assert.equal(page.back.hasAttribute('data-hidden'), false);
});

test('enter advances instead of uploading from a middle step', async () => {
  const page = fixture({ touchedFile: true, filled: true });
  const send = () => new page.window.Event('submit', { bubbles: true, cancelable: true });
  const first = send();
  page.form.dispatchEvent(first);
  assert.equal(first.defaultPrevented, true, 'enter is swallowed while a step is still ahead');
  assert.equal(page.module.step, 1, 'and it moved the stepper instead');
  await settle();
  page.segments()[3].click();
  await settle();
  const last = send();
  page.form.dispatchEvent(last);
  assert.equal(page.module.step, 3);
  assert.equal(last.defaultPrevented, false, 'on the final step the untouched upload handler runs');
});

test('the real Enter key steps, because a hidden footer cannot be submitted to', async () => {
  const page = fixture({ touchedFile: true, filled: true });
  const key = (node, init = {}) => {
    const event = new page.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init });
    node.dispatchEvent(event);
    return event;
  };
  assert.equal(key(page.field('file')).defaultPrevented, false,
    'enter on the file picker still belongs to the picker');
  assert.equal(key(page.next).defaultPrevented, false, 'a focused button keeps its own click');
  assert.equal(key(page.field('description')).defaultPrevented, false, 'the summary is a textarea and wants a newline');
  assert.equal(key(page.field('title'), { shiftKey: true }).defaultPrevented, false, 'shift-enter is nobody else business');
  const stepped = key(page.field('title'));
  assert.equal(stepped.defaultPrevented, true, 'a plain enter on a text field is the step key');
  assert.equal(page.module.step, 1);
  assert.equal(key(page.field('categoryId')).defaultPrevented, true, 'and it works on the select too');
  assert.equal(page.module.step, 2, 'the optional summary lets it through');
  await settle();
  page.segments()[3].click();
  await settle();
  assert.equal(key(page.field('title')).defaultPrevented, false,
    'on the last step the browser keeps the key so enter really uploads');
});

test('saving from the last step walks back to the field that went bad', async () => {
  const page = fixture({ touchedFile: true, filled: true });
  page.segments()[3].click();
  await settle();
  assert.equal(page.field('title').required, false, 'the title is parked in a hidden pane and asks for nothing');
  page.field('title').value = '';
  const blocked = new page.window.Event('submit', { bubbles: true, cancelable: true });
  page.form.dispatchEvent(blocked);
  assert.equal(blocked.defaultPrevented, true, 'so the upload never starts on a field the browser cannot report on');
  assert.equal(page.module.step, 1, 'the stepper lands on the step that holds the title');
  assert.deepEqual(page.leaving(), [3], 'and it plays the walk back out of the cover step');
  await settle();
  assert.deepEqual(page.shown(), [1]);
  assert.deepEqual(page.requiredFields(), ['upload-title', 'upload-category'],
    'and the field is required again, which is what makes the browser message possible');
  assert.equal(page.field('title').checkValidity(), false);
  page.field('title').value = '测试标题';
  page.segments()[3].click();
  await settle();
  assert.equal(page.module.step, 3, 'and the walk back is recoverable');
  const saved = new page.window.Event('submit', { bubbles: true, cancelable: true });
  page.form.dispatchEvent(saved);
  assert.equal(saved.defaultPrevented, false, 'a complete form reaches the untouched upload handler');
  assert.equal(page.module.step, 3);
});

test('the guard shuts the hand-rolled upload handler out, not just the default', async () => {
  const page = fixture({ touchedFile: true, filled: true });
  let fired = 0;
  // app.js does not rely on the browser submitting; its own onsubmit fetches.
  page.form.onsubmit = () => { fired += 1; };
  const early = new page.window.Event('submit', { bubbles: true, cancelable: true });
  page.form.dispatchEvent(early);
  assert.equal(early.defaultPrevented, true);
  assert.equal(fired, 0, 'a step that is still ahead cannot reach the network');

  page.segments()[3].click();
  await settle();
  page.field('title').value = '';
  const broken = new page.window.Event('submit', { bubbles: true, cancelable: true });
  page.form.dispatchEvent(broken);
  assert.equal(broken.defaultPrevented, true);
  assert.equal(fired, 0, 'a field cleared after its step was left is caught too');

  page.field('title').value = '测试标题';
  page.segments()[3].click();
  await settle();
  assert.equal(page.module.step, 3, 'the walk back is recoverable');
  const good = new page.window.Event('submit', { bubbles: true, cancelable: true });
  page.form.dispatchEvent(good);
  assert.equal(good.defaultPrevented, false);
  assert.equal(fired, 1, 'and a real upload is left completely alone');
});

test('the glider is laid out the moment the dialog becomes visible', () => {
  const page = fixture({ touchedFile: true });
  const glider = page.window.document.querySelector('.stepper__glider');
  const flip = () => page.dialog.dispatchEvent(new page.window.Event('toggle'));
  glider.style.transform = 'translate3d(777px, 0, 0)';
  flip();
  assert.equal(glider.style.transform, 'translate3d(777px, 0, 0)', 'closing the dialog is nobody to re-measure');
  page.dialog.open = true;
  flip();
  assert.notEqual(glider.style.transform, 'translate3d(777px, 0, 0)',
    'the first frame after showModal re-seats the tile under the current step');
});

test('a step left parked still remembers what it was asked for', () => {
  const page = fixture({ touchedFile: true, filled: true });
  page.segments()[3].click();
  assert.equal(page.module.step, 3, 'parked on the cover step');
  assert.equal(page.field('title').required, false, 'the title stopped asking while it was hidden');
  page.dialog.dispatchEvent(new page.window.Event('close'));
  // Exactly what app.js does before it hands the same dialog over as an editor.
  page.fileField.hidden = true;
  page.field('file').required = false;
  page.module.open(true);
  assert.equal(page.module.steps, 3);
  page.segments()[2].click();
  assert.equal(page.module.step, 2, 'the editor has nothing to complain about yet');
  page.field('title').value = '';
  const blocked = new page.window.Event('submit', { bubbles: true, cancelable: true });
  page.form.dispatchEvent(blocked);
  assert.equal(blocked.defaultPrevented, true,
    'a requirement that was only hidden by the last step is still a requirement');
  assert.equal(page.module.step, 0, 'and the save walks back to the basic info step');
});

test('a pane never stays mid-flight once the move is over', async () => {
  const page = fixture({ touchedFile: true, filled: true });
  page.segments()[2].click();
  assert.equal(page.leaving().length, 1, 'the outgoing pane rides on top while both animate');
  assert.equal(page.shown().length, 2, 'and it is still counted as shown until the exit lands');
  await settle();
  assert.equal(page.leaving().length, 0, 'the exit cleaned it up');
  assert.deepEqual(page.shown(), [2]);
  page.module.open(false);
  assert.equal(page.module.step, 0);
  assert.deepEqual(page.shown(), [0]);
  page.dialog.dispatchEvent(new page.window.Event('close'));
  assert.equal(page.module.step, 0, 'the close listener rewinds too');
  assert.equal(page.leaving().length, 0);
});

test('reduced motion cuts the travel but keeps the same destination', () => {
  const page = fixture({ touchedFile: true, filled: true, reduced: true });
  const before = page.animations.length;
  page.segments()[2].click();
  assert.equal(page.module.step, 2);
  assert.equal(page.shown().length, 1);
  assert.deepEqual(page.shown(), [2]);
  assert.equal(page.animations.length, before, 'no pane slide, no exit, no height morph');
  assert.equal(page.leaving().length, 0, 'the outgoing pane is put away synchronously');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
});

test('the stylesheet is scoped to the upload form and borrows the house palette', () => {
  const selectors = [...css.matchAll(/(^|[}\n])([^\n{}]+)\{/gm)].map(match => match[2].trim())
    .filter(line => line && !line.startsWith('@'));
  assert.ok(selectors.length >= 20, `rules spelled out, saw ${selectors.length}`);
  for (const line of selectors) assert.match(line, /#upload-form/, `scoped to the dialog: ${line}`);
  assert.match(css, /--stepper-solid: #2ec8da/, 'the blue-green house colour, not the official zinc');
  assert.match(css, /--stepper-ink: var\(--text-primary/);
  assert.match(css, /--stepper-muted: var\(--text-muted/);
  assert.match(css, /\.stepper__glider \{[^}]*pointer-events: none/, 'the tile never eats a click');
  assert.match(css, /\.stepper__pane--leaving \{[^}]*position: absolute/, 'the outgoing pane leaves the flow');
  assert.match(css, /\.stepper__viewport \{[^}]*overflow: hidden/, 'the morph clips');
  assert.match(css, /\.dialog-actions\[data-stepper-hidden\] \{\s*display: none/, 'the submit row hides by attribute');
  assert.doesNotMatch(css, /animation:|@keyframes/, 'motion is driven by the module, not by CSS keyframes');
});

test('the rail re-measures the step it is riding on, not just its own width', () => {
  assert.match(source, /observer\?\.observe\(segment\)/,
    'every step box is watched: a webfont re-shares the rail without resizing it');
  assert.match(source, /observer\?\.disconnect\(\);\s*observer\?\.observe\(track\);/,
    'a rebuilt rail stops reporting on the buttons it threw away');
});

test('the module keeps the official spring language and degrades when it is unsupported', () => {
  assert.match(source, /const SPRING = 'linear\(0, 0\.0603/);
  assert.match(source, /CSS\?\.supports\?\.\('transition-timing-function', 'linear\(0, 1\)'\)/);
  assert.match(source, /'cubic-bezier\(0\.34, 1\.4, 0\.64, 1\)'/, 'a bounce-shaped fallback');
  assert.match(source, /const SETTLE = 'cubic-bezier\(0\.22, 1, 0\.36, 1\)'/);
  assert.match(source, /duration: soft \? 200 : 560/, 'the morph halves under reduced motion');
  assert.match(source, /if \(visible\[current\]\.pane !== entering\) return;/,
    'a late finish cannot hide the pane the user already moved into');
});
