import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const staticRoot = new URL('../../src/main/webapp/static/', import.meta.url);
const read = path => readFile(new URL(path, staticRoot), 'utf8');
const [bundle, css, html, app] = await Promise.all([
  read('js/home-rays.js'), read('css/home-rays.css'), read('index.html'), read('js/app.js')
]);
const settle = () => new Promise(resolve => setTimeout(resolve, 25));

test('the home island is decorative and follows the route lifecycle', () => {
  assert.ok(html.indexOf('home-rays.js?v=rays3') < html.indexOf('app.js?v=interact35'));
  assert.match(html, /home-rays\.css\?v=rays3/);
  assert.match(app, /class="home-rays" aria-hidden="true"/);
  assert.match(app, /meTubeHomeRays\?\.mount\(hero\.querySelector\('\.home-rays'\)\)/);
  assert.match(app, /featureCleanup=\(\)=>\{[^}]*meTubeHomeRays\?\.unmount\(\)/);
  assert.match(css, /pointer-events:none/);
});

test('the hero light aims subtly at the pointer but never shadows or pulses over the artwork', () => {
  assert.match(bundle, /followMouse:!0,mouseInfluence:\.1,cursorShadow:!1,clickPulse:!1/);
});

test('WebGL failure and reduced-motion changes leave the image and controls alone', async t => {
  const win = new Window({ url: 'https://fixture.invalid/', settings: { enableJavaScriptEvaluation: true, suppressInsecureJavaScriptEnvironmentWarning: true } });
  let reduced = false;
  const listeners = new Set();
  win.matchMedia = () => ({ get matches() { return reduced; }, addEventListener(_type, cb) { listeners.add(cb); }, removeEventListener(_type, cb) { listeners.delete(cb); } });
  win.HTMLCanvasElement.prototype.getContext = () => null;
  win.document.body.innerHTML = '<div class="spotlight"><img id="art"><div class="home-rays" aria-hidden="true"></div><button id="play">播放</button></div>';
  win.eval(bundle);
  const host = win.document.querySelector('.home-rays');
  t.after(async () => { win.meTubeHomeRays.unmount(); await win.happyDOM.close(); });
  win.meTubeHomeRays.mount(host);
  win.meTubeHomeRays.mount(host);
  await settle();
  assert.equal(host.querySelectorAll('canvas').length, 1);
  assert.ok(win.document.querySelector('#art'));
  assert.ok(win.document.querySelector('#play'));
  reduced = true;
  for (const listener of listeners) listener();
  await settle();
  assert.equal(host.querySelectorAll('canvas').length, 0);
  reduced = false;
  for (const listener of listeners) listener();
  await settle();
  assert.equal(host.querySelectorAll('canvas').length, 1);
  win.meTubeHomeRays.unmount();
  assert.equal(host.childElementCount, 0);
  assert.equal(listeners.size, 0);
});
