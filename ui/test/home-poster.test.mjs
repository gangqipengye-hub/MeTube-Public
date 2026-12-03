import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const root = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, root), 'utf8');

test('the home poster styles follow the shared glass styles and preserve motion preferences', async () => {
  const [html, css] = await Promise.all([read('index.html'), read('css/home-poster.css')]);
  assert.ok(html.indexOf('home-poster.css?v=poster6') > html.indexOf('glass-shell.css?v='));
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.spotlight-image \{ animation: none/);
  assert.match(css, /@supports not \(\(backdrop-filter: blur\(1px\)\)/);
});

test('compact close-up hero keeps its copy out of the card flow on narrow screens', async () => {
  const [app, poster] = await Promise.all([read('js/app.js'), read('css/home-poster.css')]);
  assert.match(app, /\{art:2,heroFile:'entry\/clannad-stream\.jpg'[^\n]*compact:true\}/);
  assert.match(app, /function syncFeatureCompact\(index\)\{[\s\S]*?classList\.toggle\('is-compact'/);
  assert.match(app, /syncFeatureCompact\(featureIndex\)/);
  assert.match(poster, /\.spotlight\.is-compact \.spotlight-copy \.spotlight-kicker,[\s\S]*?\.spotlight-copy p \{/);
  for (const [width, compact] of [[390, true], [1440, false]]) {
    const win = new Window({ width, height: 844 });
    win.document.body.dataset.page = 'home';
    const style = win.document.createElement('style');
    style.textContent = poster;
    win.document.head.appendChild(style);
    win.document.body.innerHTML = '<div class="home-experience"><section class="spotlight is-compact"><div class="spotlight-copy"><span class="spotlight-kicker">夏天</span><p>溪水边</p></div></section></div>';
    assert.equal(win.getComputedStyle(win.document.querySelector('.spotlight-kicker')).position === 'absolute', compact);
    assert.equal(win.getComputedStyle(win.document.querySelector('.spotlight-copy p')).position === 'absolute', compact);
    await win.happyDOM.close();
  }
});

test('desktop and mobile retain readable glass and a recognizable scene background', async () => {
  const [html, poster] = await Promise.all([read('index.html'), read('css/home-poster.css')]);
  const paths = [...html.matchAll(/href="static\/(css\/[^?\"]+)\?[^\"]*"/g)].map(match => match[1]);
  const styles = await Promise.all(paths.map(read));
  for (const [width, height, blur] of [[1440, 900, 'blur(21px)'], [390, 844, 'blur(16px)']]) {
    const win = new Window({ width, height });
    win.document.body.dataset.page = 'home';
    for (const css of styles) {
      const style = win.document.createElement('style');
      style.textContent = css;
      win.document.head.appendChild(style);
    }
    win.document.body.innerHTML = '<div class="scene-field"><span class="scene-frame is-active"></span></div><div class="home-experience"><section class="spotlight"><div class="spotlight-copy"></div></section></div>';
    assert.ok(win.getComputedStyle(win.document.querySelector('.spotlight-copy')).backdropFilter.includes(blur));
    assert.match(win.getComputedStyle(win.document.querySelector('.scene-frame')).filter, /blur\((5|7|9)px\)/);
    await win.happyDOM.close();
  }
  assert.match(poster, /home-poster-drift/);
  assert.match(poster, /\.spotlight-copy \{\s*display: block;[\s\S]*?width: min\(440px, 37%\)/);
  assert.match(poster, /\.spotlight \.rb-seal \{ display: none; \}/);
});
