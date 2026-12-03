// Contract tests for the staggered menu entrance (React Bits Staggered Menu adaptation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, css, appSource] = await Promise.all([
  read('index.html'), read('css/stagger-menu.css'), read('js/app.js')
]);

const BOUND = /details\[open\] > \.video-menu-content|\.account-menu:not\(\[hidden\]\)/;

function makeWindow(html) {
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
  window.document.body.innerHTML = html;
  return window;
}

test('the stylesheet is hooked in once, after the other React Bits layers', () => {
  const tags = indexHtml.match(/<link rel="stylesheet" href="static\/css\/stagger-menu\.css\?v=stagger1">/g) || [];
  assert.equal(tags.length, 1, 'exactly one stagger-menu link');
  assert.ok(indexHtml.indexOf('curved-input.css?v=curve5') < indexHtml.indexOf('stagger-menu.css?v=stagger1'),
    'stagger-menu loads after curved-input');
  assert.ok(indexHtml.indexOf('stagger-menu.css?v=stagger1') < indexHtml.indexOf('<script src="static/js/music.js'),
    'stagger-menu is still inside the head stylesheet block');
});

test('both menus are animated by class-scoped selectors, never by a blanket popover rule', () => {
  const selectors = [...css.matchAll(/(^|[}\n])([^\n{}]+)\{/gm)].map(m => m[2].trim());
  const scoped = selectors.filter(line => line.includes('.video-menu-content') || line.includes('.account-menu'));
  assert.ok(scoped.length >= 10, `expected the stagger rules to be spelled out, saw ${scoped.length}`);
  for (const line of scoped) {
    assert.ok(BOUND.test(line), `selector stays inside the two menu containers: ${line}`);
  }
  assert.ok(!/\.popover\s*[,{]/.test(css), 'no blanket .popover rule that would hijack the scene picker');
  assert.ok(!/notification-panel|scene-picker|\.toast/.test(css), 'untouched neighbours');
});

test('item delays ascend by a fixed step and the whole entrance stays short', () => {
  const rows = [...css.matchAll(/:nth-child\((\d+|n\+\d+)\)\s*\{[^}]*animation-delay:\s*(\d+)ms/g)].map(m => ({
    slot: m[1], delay: Number(m[2])
  }));
  assert.equal(rows.length, 8, 'seven slots plus a cap');
  assert.deepEqual(rows.map(row => row.slot), ['1', '2', '3', '4', '5', '6', '7', 'n+8']);
  const delays = rows.map(row => row.delay);
  assert.deepEqual(delays, [18, 50, 82, 114, 146, 178, 210, 242]);
  for (let i = 1; i < delays.length; i += 1) assert.ok(delays[i] > delays[i - 1], 'monotonic');
  assert.equal(delays[1] - delays[0], 32, 'one shared cadence');
  const item = css.match(/animation: rb-item-in (\.?\d+(?:\.\d+)?)s/);
  assert.ok(item, 'item duration is declared');
  assert.ok(delays[delays.length - 1] / 1000 + Number(item[1]) <= 0.5,
    'the last item settles within half a second');
});

test('fill mode keeps items visible once the entrance is over', () => {
  const bindings = [...css.matchAll(/animation: (rb-[a-z-]+) ([^;]+);/g)];
  assert.ok(bindings.length >= 2, 'two animation bindings');
  for (const binding of bindings) {
    assert.match(binding[2], /\bboth\b/, `${binding[1]} must hold its end state`);
  }
  assert.match(css, /@keyframes rb-item-in\s*\{\s*from \{ opacity: 0;[\s\S]*to \{ opacity: 1;/,
    'items fade in rather than pop');
});

test('nothing in the effect blocks input or hides a hit target', () => {
  assert.ok(!/pointer-events/.test(css), 'menu items stay clickable while they arrive');
  assert.ok(!/visibility: hidden|display: none/.test(css), 'no visibility trick that could strand an item');
  assert.ok(!/overflow: hidden/.test(css), 'a scaled container must not clip the clip-path shell');
  const origins = [...css.matchAll(/transform-origin: ([^;]+);/g)].map(m => m[1]);
  assert.ok(origins.length && origins.every(value => value.startsWith('top')), 'panels grow downward from the trigger');
});

test('coarse pointers, touch and reduced motion fall back to the plain menu', () => {
  const block = css.match(/@media \(([^)]+)\)([^{]*)\{([\s\S]*)\}\s*$/);
  assert.ok(block, 'a trailing fallback media block');
  const queries = css.match(/@media [^{]+\{/g).join(' ');
  assert.match(queries, /\(hover: none\)/);
  assert.match(queries, /\(pointer: coarse\)/);
  assert.match(queries, /\(prefers-reduced-motion: reduce\)/);
  const rules = block[3].match(/animation: none/g) || [];
  assert.equal(rules.length, 1);
  const selectors = block[3].slice(0, block[3].indexOf('{')).split(',').map(line => line.trim());
  assert.deepEqual(selectors, [
    'details[open] > .video-menu-content',
    'details[open] > .video-menu-content > *',
    '.account-menu:not([hidden]) > *'
  ], 'the container, the items and the account menu all opt out together');
});

test('every menu in the app markup is a direct details child the selector can reach', () => {
  const fixtures = [
    indexHtml.match(/<section class="popover account-menu"[^>]*>[\s\S]*?<\/section>/)[0],
    ...appSource.matchAll(/<details class="(video-menu|video-menu admin-row-menu|watch-manage)[^"]*">[\s\S]*?<\/details>/g)
      .map(match => match[0])
  ].filter(Boolean);
  assert.ok(fixtures.length >= 5, `found ${fixtures.length} menu templates`);
  const window = makeWindow(fixtures.join('\n'));
  const menus = window.document.querySelectorAll('.video-menu-content, .account-menu');
  assert.equal(menus.length, fixtures.length, 'each fixture contributes one animated container');
  for (const menu of menus) {
    if (menu.tagName === 'DIV') {
      assert.equal(menu.parentElement.tagName, 'DETAILS', 'video menus live directly under <details>');
      assert.equal(menu.parentElement.open, false, 'templates parse closed');
    } else {
      assert.equal(menu.hidden, true, 'the account menu starts hidden so the gate works');
      assert.equal(menu.children.length, 5, 'summary, three actions and the motion group');
    }
    assert.ok(menu.children.length > 0 && menu.children.length <= 8, 'item count fits the delay table');
    for (const item of menu.children) assert.equal(item.parentElement, menu, 'items are direct children');
  }
});

test('opening a details menu reveals already-styled items and closing keeps them intact', () => {
  const window = makeWindow('<details class="video-menu"><summary>more</summary><div class="video-menu-content">'
    + '<button data-action="watch-later">稍后观看</button><button data-action="favorite">喜欢</button>'
    + '<button data-action="playlist-add">加入播放列表</button></div></details>');
  const { document } = window;
  const menu = document.querySelector('details');
  const items = document.querySelectorAll('.video-menu-content > *');
  assert.equal(items.length, 3);
  menu.open = true;
  assert.ok(menu.matches('details[open]'), 'the selector keys off the native open state');
  for (const item of items) assert.equal(item.hidden, false, 'the effect never owns visibility');
  assert.deepEqual([...items].map(item => item.getAttribute('data-action')),
    ['watch-later', 'favorite', 'playlist-add'], 'click targets stay in DOM order');
  menu.open = false;
  assert.ok(!menu.matches('details[open]'), 'closing drops the animation and the native menu is back');
});

test('toggling the account menu changes only the attribute the gate reads', () => {
  const html = indexHtml.match(/<section class="popover account-menu"[^>]*>[\s\S]*?<\/section>/)[0];
  const window = makeWindow(html);
  const menu = window.document.querySelector('.account-menu');
  assert.ok(!menu.matches('.account-menu:not([hidden])'), 'hidden first');
  menu.hidden = false;
  assert.ok(menu.matches('.account-menu:not([hidden])'), 'revealed by the same flag app.js flips');
  assert.ok(!/\b(display|visibility)\s*:/.test(css),
    'the stylesheet cannot fight the app over who shows the menu');
  const labels = [...menu.querySelectorAll('a,button')].map(node => node.textContent.trim());
  assert.deepEqual(labels, ['个人中心 →', '切换深色模式', '跟随系统', '完整', '减弱', '退出登录'],
    'actions keep their order around the motion group');
});

test('app.js still drives the popovers the way the gate expects', () => {
  const line = appSource.split('\n').find(text => text.includes("['notification-panel','account-menu','scene-picker']"));
  assert.ok(line, 'the account menu is toggled through the hidden property');
  assert.match(line, /el\.hidden=true/, 'hiding goes back through [hidden], not a class');
});
