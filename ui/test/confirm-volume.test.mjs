// Offline tests for the hold-to-confirm dialog and the real BGM volume stack.
// No browser, service or media playback is used.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [holdSource, volumeSource, musicSource, holdCss, volumeCss] = await Promise.all([
  read('js/hold-confirm.js'),
  read('js/bgm-volume.js'),
  read('js/music.js'),
  read('css/hold-confirm.css'),
  read('css/bgm-volume.css')
]);
const settle = () => new Promise(resolve => setImmediate(resolve));

function makeWindow() {
  return new Window({
    url: 'https://fixture.invalid/yingku/',
    settings: {
      enableJavaScriptEvaluation: true,
      suppressInsecureJavaScriptEnvironmentWarning: true,
      disableJavaScriptFileLoading: true,
      enableCSSFileLoading: false,
      enableImageFileLoading: false
    }
  });
}

const box = (left, top, width, height) => ({
  left, top, width, height,
  right: left + width,
  bottom: top + height,
  x: left,
  y: top
});

function pointer(window, target, type, init = {}) {
  const event = new window.PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerType: 'mouse',
    ...init
  });
  target.dispatchEvent(event);
  return event;
}

function holdFixture() {
  const window = makeWindow();
  const document = window.document;
  const frames = new Map();
  const timers = new Map();
  let frameId = 0;
  let timerId = 0;
  let now = 0;
  Object.defineProperty(window.performance, 'now', { configurable: true, value: () => now });
  window.requestAnimationFrame = callback => { frames.set(++frameId, callback); return frameId; };
  window.cancelAnimationFrame = id => frames.delete(id);
  window.setTimeout = (callback, delay = 0) => {
    const id = ++timerId;
    timers.set(id, { callback, at: now + Number(delay) });
    return id;
  };
  window.clearTimeout = id => timers.delete(id);
  document.body.innerHTML = `
    <dialog id="confirm-dialog">
      <h2 id="confirm-title">确认操作</h2>
      <p id="confirm-message"></p>
      <div class="dialog-actions">
        <button class="button" id="confirm-cancel">取消</button>
        <button class="button danger" id="confirm-ok">确认</button>
      </div>
    </dialog>`;
  window.eval(holdSource);
  const dialog = document.getElementById('confirm-dialog');
  const ok = document.getElementById('confirm-ok');
  const cancel = document.getElementById('confirm-cancel');
  const rect = box(0, 0, 120, 36);
  Object.defineProperty(ok, 'getBoundingClientRect', { configurable: true, value: () => rect });
  const results = [];
  const open = (title = '删除视频', message = '此操作不可撤销。') => {
    const promise = window.meTubeHoldConfirm.open(title, message);
    promise.then(value => results.push(value));
    return promise;
  };
  const runFrames = () => {
    const pending = [...frames.values()];
    frames.clear();
    for (const callback of pending) callback(now);
  };
  const advance = milliseconds => {
    const end = now + milliseconds;
    while (true) {
      const due = [...timers]
        .filter(([, timer]) => timer.at <= end)
        .sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      now = Math.max(now, due[1].at);
      timers.delete(due[0]);
      due[1].callback();
    }
    now = end;
  };
  return {
    window, document, dialog, ok, cancel, frames, timers, results, open, runFrames, advance,
    setNow(value) { now = value; },
    api: window.meTubeHoldConfirm
  };
}

const down = (id = 1) => ({ button: 0, buttons: 1, isPrimary: true, pointerId: id, clientX: 10, clientY: 10 });

test('Hold Button wires a real progress fill, accessible hint and keyboard confirmation', async () => {
  const f = holdFixture();
  try {
    f.open();
    assert.equal(f.dialog.open, true);
    assert.ok(f.ok.classList.contains('hold-confirm'));
    assert.ok(f.ok.querySelector('.hold-confirm__fill'));
    assert.equal(f.ok.querySelector('.hold-confirm__label').textContent, '按住 1 秒确认');
    assert.equal(f.ok.getAttribute('aria-describedby'), 'confirm-hold-hint');
    const hint = f.document.getElementById('confirm-hold-hint');
    assert.ok(hint);
    assert.match(hint.textContent, /按住.*1 秒/);
    assert.match(hint.textContent, /Enter.*空格/);
    assert.equal(f.document.activeElement, f.cancel);
    assert.equal(f.document.querySelectorAll('#confirm-hold-hint').length, 1);

    f.ok.focus();
    const click = new f.window.MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 });
    f.ok.dispatchEvent(click);
    await settle();
    assert.deepEqual(f.results, [true]);
    assert.equal(click.defaultPrevented, true);
    assert.equal(f.dialog.open, false);
    assert.equal(f.timers.size, 0);

    f.open('清空历史', '只清理当前账号。');
    f.ok.focus();
    f.ok.click();
    await settle();
    assert.deepEqual(f.results, [true, true], 'assistive activation works repeatedly and exactly once');
    assert.equal(f.dialog.open, false);
  } finally {
    f.api.close();
    await f.window.happyDOM.close();
  }
});

test('Hold Button requires a full pointer hold and cancels cleanly on every interruption', async () => {
  const f = holdFixture();
  try {
    f.open();
    f.ok.dispatchEvent(pointer(f.window, f.ok, 'pointerdown', down()));
    assert.ok(f.ok.classList.contains('is-holding'));
    assert.equal(f.ok.getAttribute('aria-busy'), 'true');
    assert.equal(f.ok.querySelector('.hold-confirm__label').textContent, '继续按住…');
    assert.equal(f.ok.style.getPropertyValue('--hold-progress'), '0.0000');
    assert.equal(f.timers.size, 1);
    assert.equal(f.frames.size, 1);

    f.setNow(620);
    f.runFrames();
    assert.equal(f.ok.style.getPropertyValue('--hold-progress'), '0.6200');
    assert.equal(f.results.length, 0, 'pointerdown alone never resolves the dialog');

    f.ok.dispatchEvent(pointer(f.window, f.ok, 'pointerup', { pointerId: 1 }));
    assert.equal(f.ok.classList.contains('is-holding'), false);
    assert.equal(f.ok.getAttribute('aria-busy'), 'false');
    assert.equal(f.ok.style.getPropertyValue('--hold-progress'), '0.0000');
    assert.equal(f.ok.querySelector('.hold-confirm__label').textContent, '按住 1 秒确认');
    assert.equal(f.timers.size, 0);
    assert.equal(f.frames.size, 0);

    const earlyClick = new f.window.MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 });
    f.ok.dispatchEvent(earlyClick);
    assert.equal(earlyClick.defaultPrevented, true, 'the click that follows a release cannot confirm');
    await settle();
    assert.equal(f.results.length, 0);
    assert.equal(f.dialog.open, true);

    f.setNow(1200);
    f.ok.dispatchEvent(pointer(f.window, f.ok, 'pointerdown', down(2)));
    f.ok.dispatchEvent(pointer(f.window, f.ok, 'pointermove', { pointerId: 2, clientX: 500, clientY: 10 }));
    assert.equal(f.ok.classList.contains('is-holding'), false, 'moving far outside cancels');
    assert.equal(f.timers.size, 0);

    f.ok.dispatchEvent(pointer(f.window, f.ok, 'pointerdown', down(3)));
    f.ok.dispatchEvent(pointer(f.window, f.ok, 'pointerleave', { pointerId: 3 }));
    assert.equal(f.ok.classList.contains('is-holding'), false, 'leaving the button cancels');

    f.ok.dispatchEvent(pointer(f.window, f.ok, 'pointerdown', down(4)));
    f.ok.dispatchEvent(new f.window.Event('blur'));
    assert.equal(f.ok.classList.contains('is-holding'), false, 'focus leaving cancels');

    f.ok.dispatchEvent(pointer(f.window, f.ok, 'pointerdown', down(5)));
    f.window.dispatchEvent(new f.window.Event('blur'));
    assert.equal(f.ok.classList.contains('is-holding'), false, 'window blur cancels');

    f.ok.dispatchEvent(pointer(f.window, f.ok, 'pointerdown', down(6)));
    f.ok.dispatchEvent(pointer(f.window, f.ok, 'pointercancel', { pointerId: 6 }));
    assert.equal(f.ok.classList.contains('is-holding'), false, 'pointercancel cancels');

    f.ok.dispatchEvent(pointer(f.window, f.ok, 'pointerdown', down(7)));
    assert.equal(f.timers.size, 1);
    f.ok.dispatchEvent(pointer(f.window, f.ok, 'pointerdown', down(8)));
    assert.equal(f.timers.size, 1, 'a second pointerdown cannot start a duplicate timer');
    f.ok.dispatchEvent(pointer(f.window, f.ok, 'pointerup', { pointerId: 8 }));
    assert.equal(f.timers.size, 1, 'a different pointer cannot end the active hold');
    f.ok.dispatchEvent(pointer(f.window, f.ok, 'pointerup', { pointerId: 7 }));

    assert.equal(f.timers.size, 0);
    assert.equal(f.frames.size, 0);
    assert.equal(f.results.length, 0);
    assert.equal(f.dialog.open, true);
  } finally {
    f.api.close();
    await f.window.happyDOM.close();
  }
});

test('Hold Button confirms once at one second, clears timers and ignores the release click', async () => {
  const f = holdFixture();
  try {
    f.open();
    f.ok.dispatchEvent(pointer(f.window, f.ok, 'pointerdown', down()));
    f.setNow(620);
    f.runFrames();
    f.setNow(1000);
    f.runFrames();
    await settle();
    assert.deepEqual(f.results, [true]);
    assert.equal(f.dialog.open, false);
    assert.equal(f.timers.size, 0);
    assert.equal(f.frames.size, 0);
    assert.equal(f.ok.style.getPropertyValue('--hold-progress'), '0');

    const lateClick = new f.window.MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 });
    f.ok.dispatchEvent(lateClick);
    await settle();
    assert.equal(f.results.length, 1);
    assert.equal(lateClick.defaultPrevented, true, 'the release click stays inside the tap guard');

    f.advance(5000);
    await settle();
    assert.equal(f.results.length, 1, 'the scheduled fallback cannot resolve twice');
    f.ok.dispatchEvent(new f.window.MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    await settle();
    assert.equal(f.results.length, 1, 'a stale click with no pending dialog is ignored');
  } finally {
    f.api.close();
    await f.window.happyDOM.close();
  }
});

test('Hold Button close/reopen race, cancel button, Escape and route changes settle only their own dialog', async () => {
  const f = holdFixture();
  try {
    f.open('操作 A');
    f.dialog.close();
    await settle();
    assert.deepEqual(f.results, [false]);
    assert.equal(f.dialog.open, false);

    f.open('操作 B');
    f.dialog.dispatchEvent(new f.window.Event('close'));
    await settle();
    assert.deepEqual(f.results, [false], 'a stale close event cannot resolve the newly opened dialog');
    assert.equal(f.dialog.open, true);
    f.ok.focus();
    f.ok.dispatchEvent(new f.window.MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }));
    await settle();
    assert.deepEqual(f.results, [false, true]);
    assert.equal(f.dialog.open, false);

    f.open('操作 C');
    f.cancel.click();
    await settle();
    assert.deepEqual(f.results, [false, true, false]);
    assert.equal(f.dialog.open, false);

    f.open('操作 D');
    const cancelEvent = new f.window.Event('cancel', { bubbles: true, cancelable: true });
    f.dialog.dispatchEvent(cancelEvent);
    await settle();
    assert.equal(cancelEvent.defaultPrevented, true);
    assert.deepEqual(f.results, [false, true, false, false]);
    assert.equal(f.dialog.open, false);

    f.open('操作 E');
    f.window.dispatchEvent(new f.window.Event('hashchange'));
    await settle();
    assert.deepEqual(f.results, [false, true, false, false, false]);
    assert.equal(f.dialog.open, false);

    f.open('操作 F');
    f.ok.dispatchEvent(pointer(f.window, f.ok, 'pointerdown', down()));
    assert.equal(f.timers.size, 1);
    Object.defineProperty(f.document, 'hidden', { configurable: true, value: true, writable: true });
    f.document.dispatchEvent(new f.window.Event('visibilitychange'));
    assert.equal(f.ok.classList.contains('is-holding'), false);
    assert.equal(f.timers.size, 0);
    assert.equal(f.results.length, 5, 'backgrounding cancels the hold without deciding the action');
    assert.equal(f.dialog.open, true);
  } finally {
    f.api.close();
    await f.window.happyDOM.close();
  }
});

test('Hold Button CSS keeps reduced-motion timing and never touches the network on its own', () => {
  assert.match(holdCss, /#confirm-ok\.hold-confirm[\s\S]*?touch-action:\s*none/);
  assert.match(holdCss, /scaleX\(var\(--hold-progress, 0\)\)/);
  assert.match(holdCss, /@media \(prefers-reduced-motion: reduce\)/);
  assert.doesNotMatch(holdSource, /fetch\(/);
  assert.match(holdSource, /HOLD_MS = 1000/);
});

function volumeFixture() {
  const window = makeWindow();
  const document = window.document;
  window.localStorage.clear();
  Object.defineProperty(document, 'currentScript', {
    configurable: true,
    value: { src: 'https://fixture.invalid/yingku/static/js/music.js' }
  });
  document.body.innerHTML = `
    <header><button id="theme-toggle" aria-label="切换深色模式"></button></header>
    <main><button id="outside">外部按钮</button></main>
    <audio id="login-bgm" preload="none"></audio>`;
  let playCalls = 0;
  let pauseCalls = 0;
  window.HTMLMediaElement.prototype.play = function () {
    playCalls += 1;
    Object.defineProperty(this, 'paused', { configurable: true, value: false, writable: true });
    return Promise.resolve();
  };
  window.HTMLMediaElement.prototype.pause = function () {
    pauseCalls += 1;
    Object.defineProperty(this, 'paused', { configurable: true, value: true, writable: true });
  };
  Object.defineProperty(document, 'hidden', { configurable: true, value: false, writable: true });
  window.eval(musicSource);
  window.eval(volumeSource);
  const audio = document.getElementById('site-bgm');
  const login = document.getElementById('login-bgm');
  login.volume = 0.8;
  const toggle = document.getElementById('site-bgm-toggle');
  const button = document.getElementById('bgm-volume-toggle');
  const panel = document.getElementById('bgm-volume-panel');
  const range = document.getElementById('bgm-volume-range');
  const output = panel.querySelector('.bgm-volume__output');
  const badge = button.querySelector('.bgm-volume__badge');
  const track = panel.querySelector('.bgm-volume__track');
  const outside = document.getElementById('outside');
  const setValue = value => {
    range.value = String(value);
    range.dispatchEvent(new window.Event('input', { bubbles: true }));
  };
  return {
    window, document, audio, login, toggle, button, panel, range, output, badge, track, outside,
    music: window.meTubeMusic,
    api: window.meTubeBgmVolume,
    setValue,
    playCalls: () => playCalls,
    pauseCalls: () => pauseCalls
  };
}

test('Elastic Slider wraps the actual site audio with one native range and visual-only elasticity', async () => {
  const f = volumeFixture();
  try {
    assert.equal(f.document.querySelectorAll('#site-bgm').length, 1);
    assert.equal(f.document.querySelectorAll('#bgm-volume-range').length, 1);
    assert.equal(f.document.querySelectorAll('#bgm-volume-panel').length, 1);
    assert.ok(f.button.closest('.bgm-volume'));
    assert.ok(f.toggle.closest('.bgm-volume'));
    assert.equal(f.panel.contains(f.range), true);
    assert.equal(f.panel.hidden, true);
    assert.equal(f.button.getAttribute('aria-expanded'), 'false');
    assert.equal(f.button.getAttribute('aria-controls'), 'bgm-volume-panel');
    assert.equal(f.range.type, 'range');
    assert.equal(f.range.min, '0');
    assert.equal(f.range.max, '100');
    assert.equal(f.range.step, '1');
    assert.equal(f.range.value, '22');
    assert.equal(f.range.getAttribute('aria-valuetext'), '22%');
    assert.equal(f.output.textContent, '22%');
    assert.equal(f.badge.textContent, '22');
    assert.equal(f.track.style.getPropertyValue('--value'), '22');
    assert.match(f.button.title, /22%/);
    assert.equal(f.music.getVolume(), 0.22);
    assert.equal(f.audio.volume, 0.22);
    assert.equal(f.audio.paused, true);
    assert.equal(f.audio.muted, false);
    assert.equal(f.playCalls(), 0);
    assert.equal(f.login.volume, 0.8, 'the login BGM remains untouched');
    assert.equal(f.document.querySelectorAll('audio').length, 2);

    f.button.click();
    assert.equal(f.panel.hidden, false);
    assert.equal(f.button.getAttribute('aria-expanded'), 'true');
    assert.equal(f.document.activeElement, f.range);

    f.setValue(37);
    assert.equal(f.music.getVolume(), 0.37);
    assert.equal(f.audio.volume, 0.37);
    assert.equal(f.range.value, '37');
    assert.equal(f.range.getAttribute('aria-valuetext'), '37%');
    assert.equal(f.output.textContent, '37%');
    assert.equal(f.badge.textContent, '37');
    assert.equal(f.track.style.getPropertyValue('--value'), '37');
    assert.match(f.button.title, /37%/);
    assert.equal(f.audio.paused, true, 'changing volume never starts playback');
    assert.equal(f.playCalls(), 0);
    assert.equal(f.audio.muted, false);
    assert.equal(f.login.volume, 0.8);

    f.setValue(96);
    assert.equal(f.track.style.getPropertyValue('--elastic'), '1.021');
    pointer(f.window, f.range, 'pointerdown', { pointerId: 1 });
    assert.ok(f.track.classList.contains('is-dragging'));
    pointer(f.window, f.range, 'pointerup', { pointerId: 1 });
    assert.equal(f.track.classList.contains('is-dragging'), false);
    assert.equal(f.track.style.getPropertyValue('--elastic'), '1');

    const escape = new f.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    f.range.dispatchEvent(escape);
    assert.equal(escape.defaultPrevented, true);
    assert.equal(f.panel.hidden, true);
    assert.equal(f.document.activeElement, f.button);

    f.api.open();
    f.outside.dispatchEvent(pointer(f.window, f.outside, 'pointerdown', { pointerId: 2 }));
    assert.equal(f.panel.hidden, true, 'an outside pointer closes the panel');
    f.api.open();
    f.outside.focus();
    assert.equal(f.panel.hidden, true, 'moving focus outside closes the panel');
    f.api.open();
    f.window.dispatchEvent(new f.window.Event('hashchange'));
    assert.equal(f.panel.hidden, true);
    f.api.open();
    f.document.hidden = true;
    f.document.dispatchEvent(new f.window.Event('visibilitychange'));
    assert.equal(f.panel.hidden, true);
    f.document.hidden = false;
    assert.equal(f.playCalls(), 0);
    assert.equal(f.audio.paused, true);
    assert.equal(f.audio.muted, false);
    assert.equal(f.login.volume, 0.8);
  } finally {
    f.api.close();
    await f.window.happyDOM.close();
  }
});

test('Elastic Slider persists the real volume per account and never writes another account', async () => {
  const f = volumeFixture();
  try {
    f.music.setAccount(1);
    assert.equal(f.range.value, '22');
    f.setValue(41);
    assert.equal(f.music.getVolume(), 0.41);
    assert.equal(f.window.localStorage.getItem('metube-site-volume:1'), '0.41');

    f.music.setAccount(2);
    assert.equal(f.music.getVolume(), 0.22, 'a new account starts from the default');
    assert.equal(f.range.value, '22');
    f.setValue(50);
    assert.equal(f.window.localStorage.getItem('metube-site-volume:2'), '0.5');
    assert.equal(f.window.localStorage.getItem('metube-site-volume:1'), '0.41');

    f.music.setAccount(1);
    assert.equal(f.music.getVolume(), 0.41, 'returning to the first account restores its preference');
    assert.equal(f.range.value, '41');
    assert.equal(f.output.textContent, '41%');
    assert.equal(f.badge.textContent, '41');

    f.music.setAccount(null);
    assert.equal(f.music.getVolume(), 0.22);
    f.setValue(63);
    assert.equal(f.window.localStorage.getItem('metube-site-volume:null'), null);
    assert.equal(f.window.localStorage.getItem('metube-site-volume:2'), '0.5');
    assert.equal(f.audio.volume, 0.63);
    assert.equal(f.playCalls(), 0);
    assert.equal(f.audio.paused, true);
    assert.equal(f.audio.muted, false);
    assert.equal(f.login.volume, 0.8);
  } finally {
    f.api.close();
    await f.window.happyDOM.close();
  }
});

test('Elastic Slider CSS keeps a fixed accessible panel, native range hit area and touch-only scrolling guard', () => {
  assert.match(volumeCss, /\.bgm-volume__panel\s*\{[\s\S]*?position:\s*fixed/);
  assert.match(volumeCss, /z-index:\s*10040/);
  assert.match(volumeCss, /\.bgm-volume__slider input\[type="range"\][\s\S]*?touch-action:\s*none/);
  assert.match(volumeCss, /\.bgm-volume__slider\s*\{[\s\S]*?touch-action:\s*none/);
  assert.match(volumeCss, /\.bgm-volume__slider input\[type="range"\][\s\S]*?width:\s*100%/);
  assert.match(volumeCss, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(volumeCss, /@media \(max-width: 600px\)/);
  assert.match(volumeSource, /if \(event\.key === 'Escape'\)/);
  assert.doesNotMatch(volumeSource, /ArrowRight|ArrowLeft|PageUp|PageDown/);
});


test('Hold Button ignores auto-repeat and late activation after closing',async()=>{
 const f=holdFixture();
 try{
  const pending=f.open();f.ok.focus();
  for(const key of ['Enter',' ']){
   const event=new f.window.KeyboardEvent('keydown',{key,repeat:true,bubbles:true,cancelable:true});
   f.ok.dispatchEvent(event);assert.equal(event.defaultPrevented,true);
  }
  assert.equal(f.dialog.open,true);
  f.ok.click();assert.equal(await pending,true);
  const late=new f.window.MouseEvent('click',{detail:0,bubbles:true,cancelable:true});
  f.ok.dispatchEvent(late);assert.equal(late.defaultPrevented,true);await settle();assert.deepEqual(f.results,[true]);
 }finally{f.api.close();await f.window.happyDOM.close();}
});
