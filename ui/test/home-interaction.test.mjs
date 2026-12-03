import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const root = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, root), 'utf8');
const [source, css, html, app] = await Promise.all([
  read('js/home-interaction.js'), read('css/home-interaction.css'), read('index.html'), read('js/app.js')
]);

test('home interaction assets are loaded and attached to the home lifecycle', () => {
  assert.ok(html.indexOf('home-interaction.js?v=feedback1') < html.indexOf('app.js?v=interact35'));
  assert.match(html, /home-interaction\.css\?v=feedback1/);
  assert.match(app, /meTubeHomeInteraction\?\.mount\(\$\('#main'\)\)/);
  assert.match(app, /meTubeHomeInteraction\?\.unmount\(\$\('#main'\)\)/);
  assert.match(css, /pointer-events:\s*none/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /depth-carousel__card\[aria-hidden="false"\]:hover \.depth-carousel__img/);
});

test('feedback follows replaced carousel buttons without blocking clicks and cleans up', async t => {
  const win = new Window({ url: 'https://fixture.invalid/', settings: { enableJavaScriptEvaluation: true, suppressInsecureJavaScriptEnvironmentWarning: true } });
  let reduced = false;
  const listeners = new Set();
  win.matchMedia = query => ({ get matches() { return query.includes('reduced-motion') ? reduced : true; }, addEventListener(_type, cb) { listeners.add(cb); }, removeEventListener(_type, cb) { listeners.delete(cb); } });
  const frames = new Map(); let nextFrame = 0;
  win.requestAnimationFrame = cb => { frames.set(++nextFrame, cb); return nextFrame; };
  win.cancelAnimationFrame = id => frames.delete(id);
  win.document.body.innerHTML = '<main id="main"><div class="home-experience"><div class="spotlight-actions"><button type="button">预览</button></div><div class="depth-view-toggle"><button type="button">堆叠浏览</button></div></div></main>';
  win.eval(source);
  const main = win.document.querySelector('#main');
  t.after(async () => { win.meTubeHomeInteraction.unmount(main); await win.happyDOM.close(); });
  win.meTubeHomeInteraction.mount(main);
  win.meTubeHomeInteraction.mount(main);
  let button = main.querySelector('button');
  button.dispatchEvent(new win.MouseEvent('pointerover', { bubbles: true }));
  assert.equal(button.querySelectorAll('.mti-sheen').length, 1);
  const depthButton = main.querySelector('.depth-view-toggle button');
  depthButton.dispatchEvent(new win.MouseEvent('pointerover', { bubbles: true }));
  assert.ok(depthButton.querySelector('.mti-sheen'));
  let clicked = false;
  button.addEventListener('click', event => { clicked = !event.defaultPrevented; });
  button.click();
  assert.equal(clicked, true);
  main.querySelector('.spotlight-actions').innerHTML = '<button type="button">新画面</button>';
  button = main.querySelector('button');
  button.dispatchEvent(new win.MouseEvent('pointerover', { bubbles: true }));
  assert.equal(button.querySelectorAll('.mti-sheen').length, 1);
  reduced = true;
  for (const callback of [...listeners]) callback();
  assert.equal(button.querySelector('.mti-sheen'), null);
  assert.equal(depthButton.querySelector('.mti-sheen'), null);
  reduced = false;
  button.dispatchEvent(new win.MouseEvent('pointerover', { bubbles: true }));
  assert.ok(button.querySelector('.mti-sheen'));
  win.meTubeHomeInteraction.unmount(main);
  assert.equal(button.querySelector('.mti-sheen'), null);
  assert.equal(listeners.size, 0);
  button.dispatchEvent(new win.MouseEvent('pointerover', { bubbles: true }));
  assert.equal(button.querySelector('.mti-sheen'), null);
});
