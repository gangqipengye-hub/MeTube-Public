// Contract and runtime tests for the danmaku engine, its settings panel and the watch-page social strip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, appSource, danmakuSource, danmakuCss, socialCss] = await Promise.all([
  read('index.html'), read('js/app.js'), read('js/danmaku.js'), read('css/danmaku.css'), read('css/social.css')
]);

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

function frameFixture(window) {
  const frames = new Map();
  let id = 0;
  window.requestAnimationFrame = callback => { frames.set(++id, callback); return id; };
  window.cancelAnimationFrame = which => frames.delete(which);
  return {
    get size() { return frames.size; },
    run() { const pending = [...frames.values()]; frames.clear(); for (const callback of pending) callback(); }
  };
}

function rect(left, top, width, height) {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top };
}

function barMarkup() {
  return `<div class="danmaku-bar">
    <button id="danmaku-toggle" aria-pressed="true"></button><span id="danmaku-count"></span>
    <span class="jelly-radio" id="danmaku-mode" role="radiogroup" aria-label="样式"><button type="button" class="jelly-radio__chip" role="radio" aria-checked="true" data-on="true" data-value="1"><span class="jelly-radio__skin"><span class="jelly-radio__label">滚动</span></span></button><button type="button" class="jelly-radio__chip" role="radio" aria-checked="false" data-on="false" data-value="4"><span class="jelly-radio__skin"><span class="jelly-radio__label">高级</span></span></button></span>
    <span class="jelly-radio" id="danmaku-color" role="radiogroup" aria-label="颜色"><button type="button" class="jelly-radio__chip" role="radio" aria-checked="true" data-on="true" data-value=""><span class="jelly-radio__skin"><span class="jelly-radio__label">默认</span></span></button><button type="button" class="jelly-radio__chip" role="radio" aria-checked="false" data-on="false" data-value="#7ad3ff"><span class="jelly-radio__skin"><span class="jelly-radio__label">蓝</span></span></button></span>
    <input id="danmaku-input"><button id="danmaku-send"></button><button id="danmaku-undo" disabled></button><button id="danmaku-settings"></button>
  </div>
  <dialog id="danmaku-settings-dialog"><button data-dm-filter="scroll" aria-pressed="true"></button><button data-dm-filter="fixed" aria-pressed="true"></button>
    <button data-dm-filter="color" aria-pressed="true"></button><button data-dm-filter="advanced" aria-pressed="true"></button>
    <input id="dm-scale" type="checkbox"><input id="dm-area" type="range" value="50"><output id="dm-area-out"></output>
    <input id="dm-opacity" type="range" value="100"><output id="dm-opacity-out"></output>
    <input id="dm-size" type="range" value="100"><output id="dm-size-out"></output>
    <input id="dm-speed" type="range" value="1"><output id="dm-speed-out"></output>
    <textarea id="dm-block"></textarea><button id="dm-reset"></button></dialog>`;
}

function playerFixture() {
  const listeners = new Map();
  return {
    currentTime: 0,
    addEventListener(type, fn) { listeners.set(type, [...(listeners.get(type) || []), fn]); },
    removeEventListener(type, fn) { listeners.set(type, (listeners.get(type) || []).filter(item => item !== fn)); },
    emit(type) { for (const fn of listeners.get(type) || []) fn(); },
    get bound() { return [...listeners.entries()].filter(([, list]) => list.length).map(([type]) => type).sort(); }
  };
}

async function danmakuFixture({ reduced = false, userId = 7, items = [] } = {}) {
  const window = makeWindow();
  window.matchMedia = query => ({ matches: query.includes('reduced-motion') && reduced, addEventListener() {}, removeEventListener() {} });
  window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  const frames = frameFixture(window);
  const draws = [];
  const ctx = {
    font: '', textBaseline: '', shadowColor: '', shadowBlur: 0, globalAlpha: 1,
    setTransform() {}, clearRect() {},
    measureText(text) { return { width: text.length * 10 }; },
    fillText(text, x, y) { draws.push({ text, x, y }); }
  };
  window.HTMLCanvasElement.prototype.getContext = () => ctx;
  window.document.body.innerHTML = `<main id="main"><div class="player-wrap"><video id="player"></video></div>${barMarkup()}<section class="watch-social"><strong id="comment-total">0</strong><strong id="danmaku-total">0</strong></section></main>`;
  const root = window.document.querySelector('#main');
  const wrap = root.querySelector('.player-wrap');
  wrap.getBoundingClientRect = () => rect(0, 0, 1280, 720);
  window.eval(danmakuSource);
  const player = playerFixture();
  const calls = { load: 0, sent: [], removed: [], nextId: 90 };
  const api = {
    async load() { calls.load += 1; return items.map((item, index) => ({ id: index + 1, mode: 1, color: '', content: '弹幕', ...item })); },
    async send(payload) { calls.sent.push(payload); return { id: ++calls.nextId, offsetMs: payload.offset, mode: payload.mode, color: payload.color, content: payload.content }; },
    async remove(id) { calls.removed.push(id); }
  };
  const notify = [];
  const engine = window.meTubeDanmaku.attach({ player, root, userId, api, notify: (message, bad) => notify.push([message, bad]) });
  await new Promise(resolve => window.setTimeout(resolve, 0));
  return { window, root, wrap, player, frames, draws, api, calls, notify, engine, engineWindow: window };
}

const content = draws => draws.map(draw => draw.text);
const frame = fixture => { fixture.frames.run(); return [...fixture.draws]; };
const clear = fixture => { fixture.draws.length = 0; };

test('the engine ships as its own deferred module with a canvas layer', () => {
  assert.match(indexHtml, /<link rel="stylesheet" href="static\/css\/danmaku\.css\?v=danmaku5">/);
  assert.match(indexHtml, /<link rel="stylesheet" href="static\/css\/jelly-radio\.css\?v=jelly1">/);
  assert.match(indexHtml, /<link rel="stylesheet" href="static\/css\/social\.css\?v=social3">/);
  assert.match(indexHtml, /<link rel="stylesheet" href="static\/css\/pulse-heart\.css\?v=pulse1">/);
  assert.match(indexHtml, /<script src="static\/js\/danmaku\.js\?v=danmaku2-idle1" defer><\/script>/);
  assert.ok(indexHtml.indexOf('danmaku.js?v=danmaku2') < indexHtml.indexOf('app.js?v=interact35'));
  assert.ok(indexHtml.indexOf('danmaku.css?v=danmaku5') < indexHtml.indexOf('<script src="static/js/music.js'));
  assert.match(danmakuCss, /\.danmaku-bar \.danmaku-count\{order:0;min-width:0\}/);
  assert.match(danmakuCss, /\.danmaku-bar \.danmaku-group\{flex:1 1 100%;display:flex;flex-direction:column;align-items:flex-start;gap:6px\}/);
  assert.match(danmakuCss, /\.danmaku-bar \.jelly-radio\{flex-wrap:wrap;row-gap:6px;max-width:100%;padding:2px 0\}/);
  assert.match(danmakuCss, /\.danmaku-canvas\{position:absolute;inset:0;width:100%;height:100%;pointer-events:none/);
  assert.match(danmakuCss, /body\.danmaku-off \.danmaku-canvas\{display:none\}/);
  assert.doesNotMatch(danmakuSource, /style="|innerHTML=[^`]*style=/);
  assert.doesNotMatch(danmakuSource, /setTimeout\(|setInterval\(/);
});

test('the watch page renders the bar, the settings dialog and the social strip', () => {
  for (const id of ['danmaku-toggle', 'danmaku-count', 'danmaku-input', 'danmaku-send', 'danmaku-undo', 'danmaku-settings',
    'danmaku-settings-dialog', 'dm-scale', 'dm-area', 'dm-opacity', 'dm-size', 'dm-speed', 'dm-block', 'dm-reset',
    'coin-button', 'coin-count', 'comment-total', 'danmaku-total', 'comment-form', 'comment-parent', 'comment-reply-hint', 'comment-input', 'comment-counter', 'comment-list', 'comment-more']) {
    assert.ok(appSource.includes(`id="${id}"`), `missing markup id ${id}`);
  }
  // The two pickers are generated by one helper, so their ids arrive as arguments.
  assert.match(appSource, /jellyGroup\('danmaku-mode','样式',\[\[1,'滚动'\],\[2,'顶部固定'\],\[3,'底部固定'\],\[4,'高级（反向）'\]\],false\)/);
  assert.match(appSource, /jellyGroup\('danmaku-color','颜色',\[\['','默认'\]/);
  assert.match(appSource, /socialSection\(v\)\}\$\{playerHelpDialog\(\)\}<\/section>/);
  assert.match(appSource, /window\.meTubeDanmaku\?\.attach\(\{player,root:\$\('#main'\)/);
  assert.match(appSource, /const social=bindSocial\(v\)/);
  assert.match(appSource, /danmaku\.destroy\(\);social\?\.destroy\(\)/);
  assert.match(socialCss, /\.comment-body p\{[^}]*white-space:pre-wrap/);
});

test('preferences default per account, survive a reload and honour reduced motion', () => {
  const window = makeWindow();
  window.matchMedia = query => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  window.eval(danmakuSource);
  const { prefsFor, DEFAULTS } = window.meTubeDanmaku;
  assert.equal(JSON.stringify(prefsFor(9)), JSON.stringify({ ...DEFAULTS, filters: { ...DEFAULTS.filters } }));
  window.localStorage.setItem('metube-danmaku:9', JSON.stringify({ area: 30, filters: { scroll: false } }));
  const saved = prefsFor(9);
  assert.equal(saved.area, 30);
  assert.equal(saved.filters.scroll, false);
  assert.equal(saved.filters.fixed, true, 'a stored filter must not erase the other defaults');
  assert.equal(prefsFor(10).area, 50, 'another account must not inherit these preferences');
  window.document.body.innerHTML = '';
});

test('reduced motion starts the layer off unless the account already chose', () => {
  const window = makeWindow();
  window.matchMedia = query => ({ matches: query.includes('reduced-motion'), addEventListener() {}, removeEventListener() {} });
  window.eval(danmakuSource);
  assert.equal(window.meTubeDanmaku.prefsFor(9).on, false);
  window.localStorage.setItem('metube-danmaku:9', JSON.stringify({ on: true }));
  assert.equal(window.meTubeDanmaku.prefsFor(9).on, true);
});

test('filters and the local blocklist decide what the canvas may draw', () => {
  const window = makeWindow();
  window.matchMedia = query => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  window.eval(danmakuSource);
  const { visible, DEFAULTS } = window.meTubeDanmaku;
  const prefs = { ...DEFAULTS, filters: { ...DEFAULTS.filters } };
  const item = mode => ({ mode, color: '', content: '测试' });
  assert.ok(visible(item(1), prefs));
  assert.ok(visible(item(2), prefs));
  assert.ok(visible(item(4), prefs));
  prefs.filters.fixed = false;
  assert.equal(visible(item(2), prefs), false);
  assert.equal(visible(item(3), prefs), false);
  assert.equal(visible(item(1), prefs), true);
  prefs.filters.fixed = true;
  prefs.filters.advanced = false;
  assert.equal(visible(item(4), prefs), false);
  prefs.filters.advanced = true;
  assert.equal(visible({ mode: 1, color: '#7ad3ff', content: '测试' }, { ...prefs, filters: { ...prefs.filters, color: false } }), false);
  assert.equal(visible(item(1), { ...prefs, block: '剧透 结局' }), true);
  assert.equal(visible({ mode: 1, color: '', content: '第三集结局亮了' }, { ...prefs, block: '剧透,结局' }), false);
  assert.equal(visible(item(1), { ...prefs, on: false }), false);
});

test('the scroll duration follows the speed dial and the font follows the player width', () => {
  const window = makeWindow();
  window.matchMedia = query => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  window.eval(danmakuSource);
  const { durationOf, fontSize, SPEEDS, DEFAULTS } = window.meTubeDanmaku;
  const prefs = { ...DEFAULTS, filters: { ...DEFAULTS.filters } };
  assert.equal(SPEEDS.map(item => item.ms).join(','), '12000,9000,7000,5000');
  for (const speed of [0, 1, 2, 3]) {
    assert.equal(durationOf({ mode: 1 }, { ...prefs, speed }), SPEEDS[speed].ms);
    assert.equal(durationOf({ mode: 2 }, { ...prefs, speed }), 5000, 'fixed rows ignore the speed dial');
  }
  assert.equal(fontSize(prefs, 1280), 25);
  assert.equal(fontSize({ ...prefs, size: 80 }, 1280), 20);
  assert.equal(fontSize({ ...prefs, scale: false }, 640), 25, 'off means a constant font');
  assert.equal(fontSize(prefs, 640), 15);
  assert.equal(fontSize(prefs, 5120), 40, 'scaling is capped so a huge player cannot fill the screen');
});

test('attaching draws every mode onto lanes sized from the player box', async t => {
  const fixture = await danmakuFixture({
    items: [
      { offsetMs: 0, content: '第一条' },
      { offsetMs: 0, content: '第二条' },
      { offsetMs: 0, content: '第三条' },
      { offsetMs: 500, mode: 2, content: '顶部' },
      { offsetMs: 500, mode: 4, content: '倒着走' }
    ]
  });
  t.after(() => fixture.engine.destroy());
  fixture.player.currentTime = 2;
  const draws = frame(fixture);
  assert.equal(draws.length, 5);
  assert.equal(fixture.root.querySelector('#danmaku-count').textContent, '5 条弹幕');
  assert.deepEqual(draws.slice(0, 3).map(draw => draw.y), [0, 36, 72], 'three rows at the same instant take three lanes');
  assert.ok(draws.slice(0, 3).every(draw => draw.x < 1280 && draw.x > 0), 'scrolling rows travel left from the right edge');
  const top = draws.find(draw => draw.text === '顶部');
  assert.equal(top.y, 0, 'a fixed row parks on the first row');
  assert.ok(Math.abs(top.x - (1280 - 20) / 2) < 20, 'fixed rows are centred');
  const reverse = draws.find(draw => draw.text === '倒着走');
  assert.ok(reverse.x > -40 && reverse.x < 1280, 'the advanced row travels in from the left edge');
  clear(fixture);
  fixture.player.currentTime = 4;
  const later = frame(fixture);
  assert.ok(later.find(draw => draw.text === '第一条').x < draws.find(draw => draw.text === '第一条').x, 'scrolling keeps moving left');
  assert.ok(later.find(draw => draw.text === '倒着走').x > reverse.x, 'the advanced row keeps moving right');
});

test('a lane that is still busy pushes the next row down instead of overlapping', async t => {
  const long = '一'.repeat(40);
  const fixture = await danmakuFixture({ items: [{ offsetMs: 0, content: long }, { offsetMs: 600, content: long }, { offsetMs: 1200, content: long }] });
  t.after(() => fixture.engine.destroy());
  fixture.player.currentTime = 1.5;
  const draws = frame(fixture);
  assert.deepEqual(draws.map(draw => draw.y), [0, 36, 72], 'a slow row blocks its lane for the whole trip');
});

test('pause holds the frame, a seek re-places the rows and the loop stops on destroy', async t => {
  const fixture = await danmakuFixture({ items: [{ offsetMs: 1000, content: '后半段' }] });
  t.after(() => fixture.engine.destroy());
  fixture.player.currentTime = 0.2;
  assert.equal(frame(fixture).length, 0, 'nothing before its own timestamp');
  fixture.player.currentTime = 3;
  assert.equal(frame(fixture).length, 1);
  const before = [...fixture.engine.items()];
  fixture.player.emit('seeked');
  assert.ok(fixture.engine.items().every(item => item.placed === null), 'a seek clears the lane table');
  assert.equal(before.length, fixture.engine.items().length);
  fixture.player.emit('ratechange');
  assert.ok(fixture.engine.items().every(item => item.placed === null));
  const boundBefore = fixture.player.bound.length;
  fixture.engine.destroy();
  assert.equal(fixture.frames.size, 0, 'the render loop is cancelled');
  assert.equal(fixture.wrap.querySelector('canvas.danmaku-canvas'), null, 'the layer leaves with the page');
  assert.equal(fixture.player.bound.length, 0, 'player listeners are detached');
  assert.ok(boundBefore > 0);
});

test('sending uses the current position and retracting deletes that one row', async t => {
  const fixture = await danmakuFixture();
  t.after(() => fixture.engine.destroy());
  const input = fixture.root.querySelector('#danmaku-input');
  input.value = '   ';
  input.dispatchEvent(new fixture.window.Event('input'));
  await fixture.engine.send();
  assert.equal(fixture.calls.sent.length, 0, 'blank danmaku never reach the server');
  assert.equal(fixture.notify.at(-1)[1], true);
  input.value = '这条有颜色';
  fixture.root.querySelector('#danmaku-mode').value = '4';
  fixture.root.querySelector('#danmaku-color').value = '#7ad3ff';
  fixture.player.currentTime = 12.4;
  await fixture.engine.send();
  assert.deepEqual({ ...fixture.calls.sent[0] }, { offset: 12400, mode: 4, color: '#7ad3ff', content: '这条有颜色' });
  assert.equal(input.value, '', 'the box clears after a post');
  assert.equal(fixture.root.querySelector('#danmaku-undo').disabled, false);
  assert.equal(fixture.engine.items().length, 1);
  input.value = '第二条';
  await fixture.engine.send();
  assert.equal(fixture.engine.items().length, 2);
  const undo = fixture.root.querySelector('#danmaku-undo');
  undo.dispatchEvent(new fixture.window.MouseEvent('click'));
  await new Promise(resolve => fixture.window.setTimeout(resolve, 0));
  assert.deepEqual(fixture.calls.removed, [92], 'only the last row sent from this device is retracted');
  assert.deepEqual([...fixture.engine.items()].map(item => item.content), ['这条有颜色']);
  assert.equal(fixture.root.querySelector('#danmaku-undo').disabled, true);
});

test('the settings dialog stores what the dial was moved to and reset undoes it', async t => {
  const fixture = await danmakuFixture();
  t.after(() => fixture.engine.destroy());
  const root = fixture.root;
  root.querySelector('#danmaku-settings').dispatchEvent(new fixture.window.MouseEvent('click'));
  assert.ok(root.querySelector('#danmaku-settings-dialog').open, 'the button opens its own dialog');
  const area = root.querySelector('#dm-area');
  area.value = '20';
  area.dispatchEvent(new fixture.window.Event('input'));
  assert.equal(root.querySelector('#dm-area-out').textContent, '20%');
  let stored = JSON.parse(fixture.window.localStorage.getItem('metube-danmaku:7'));
  assert.equal(stored.area, 20);
  const scroll = root.querySelector('[data-dm-filter="scroll"]');
  scroll.dispatchEvent(new fixture.window.MouseEvent('click'));
  assert.equal(scroll.getAttribute('aria-pressed'), 'false');
  stored = JSON.parse(fixture.window.localStorage.getItem('metube-danmaku:7'));
  assert.equal(stored.filters.scroll, false);
  const block = root.querySelector('#dm-block');
  block.value = '剧透';
  block.dispatchEvent(new fixture.window.Event('change'));
  stored = JSON.parse(fixture.window.localStorage.getItem('metube-danmaku:7'));
  assert.equal(stored.block, '剧透');
  const toggle = root.querySelector('#danmaku-toggle');
  toggle.dispatchEvent(new fixture.window.MouseEvent('click'));
  assert.equal(toggle.getAttribute('aria-pressed'), 'false');
  assert.ok(fixture.window.document.body.classList.contains('danmaku-off'));
  clear(fixture);
  assert.equal(frame(fixture).length, 0, 'a closed layer draws nothing');
  root.querySelector('#dm-reset').dispatchEvent(new fixture.window.MouseEvent('click'));
  stored = JSON.parse(fixture.window.localStorage.getItem('metube-danmaku:7'));
  assert.equal(stored.area, 50);
  assert.equal(stored.filters.scroll, true);
  assert.equal(stored.block, '');
  assert.equal(fixture.window.document.body.classList.contains('danmaku-off'), false);
  assert.equal(root.querySelector('#dm-speed-out').textContent, '正常');
});

test('danmaku cancels queued animation on blur/hidden and restarts only when visible',async t=>{
 const f=await danmakuFixture({items:[{offsetMs:1000,content:'fixture'}]});
 t.after(()=>f.engine.destroy());
 assert(f.frames.size>0);
 f.window.dispatchEvent(new f.window.Event('blur'));assert.equal(f.frames.size,0);
 f.player.emit('play');assert.equal(f.frames.size,0);
 f.window.dispatchEvent(new f.window.Event('focus'));assert(f.frames.size>0);
 Object.defineProperty(f.window.document,'hidden',{configurable:true,value:true});
 f.window.document.dispatchEvent(new f.window.Event('visibilitychange'));assert.equal(f.frames.size,0);
 f.window.dispatchEvent(new f.window.Event('focus'));assert.equal(f.frames.size,0);
 Object.defineProperty(f.window.document,'hidden',{configurable:true,value:false});
 f.window.document.dispatchEvent(new f.window.Event('visibilitychange'));assert(f.frames.size>0);
 f.engine.destroy();f.window.dispatchEvent(new f.window.Event('focus'));assert.equal(f.frames.size,0);
});
