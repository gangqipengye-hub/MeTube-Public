// Offline contract for the full-width animated glass stage on the home hero.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, appJs, homeCss] = await Promise.all([
  read('index.html'), read('js/app.js'), read('css/home-cinematic.css')
]);

test('the glass stage spans the hero and keeps the cinematic copy above the blur', () => {
  assert.match(indexHtml, /home-cinematic\.css\?v=home6/);
  assert.match(indexHtml, /app\.js\?v=interact35/);
  assert.match(homeCss, /\.home-experience \.spotlight-copy \{\s*left: clamp\(16px, 2\.4vw, 40px\);\s*right: clamp\(16px, 2\.4vw, 40px\);\s*top: auto;\s*bottom: clamp\(16px, 2\.2vh, 28px\);\s*width: auto;/);
  assert.match(homeCss, /backdrop-filter: blur\(30px\) saturate\(140%\) brightness\(\.9\);/);
  assert.match(homeCss, /\.home-experience \.spotlight-copy > \.spotlight-actions \{\s*position: relative;\s*z-index: 3;/);
});

test('the stage renders aurora, pointer, sheen and edge layers plus its reel index', () => {
  assert.match(appJs, /<span class="glass-light" aria-hidden="true"><i><\/i><i><\/i><i><\/i><\/span><span class="glass-cursor" aria-hidden="true"><\/span><span class="glass-sheen" aria-hidden="true"><\/span><span class="glass-edge" aria-hidden="true"><\/span>/);
  assert.match(appJs, /<div class="glass-stage-index" aria-hidden="true"><span>正在放映<\/span><strong>0\$\{index\+1\}<\/strong><small>MeTube · CLANNAD<\/small><\/div>/);
  assert.match(homeCss, /\.home-experience \.glass-light \{[\s\S]*?position: absolute;[\s\S]*?z-index: 0;/);
  assert.match(homeCss, /\.home-experience \.glass-cursor \{[\s\S]*?z-index: 1;[\s\S]*?transform: translate3d\(var\(--glass-x, 120px\), var\(--glass-y, 120px\), 0\);/);
  assert.match(homeCss, /\.home-experience \.glass-edge \{[\s\S]*?z-index: 4;/);
  assert.match(homeCss, /\.home-experience \.spotlight-copy::after \{[\s\S]*?feTurbulence[\s\S]*?opacity: \.07;/);
});

test('the wordmark label keeps a glass tag over bright artwork', () => {
  assert.match(homeCss, /\.home-experience \.spotlight-wordmark small \{[\s\S]*?padding: 4px 10px;[\s\S]*?border-radius: 999px;[\s\S]*?background: rgba\(5, 10, 18, \.42\);[\s\S]*?backdrop-filter: blur\(10px\) saturate\(130%\);/);
});

test('slow aurora, a swept highlight and a mouse light keep the surface moving', () => {
  assert.match(homeCss, /animation: home-glass-aurora-a 19s ease-in-out infinite alternate;/);
  assert.match(homeCss, /animation: home-glass-aurora-b 25s ease-in-out infinite alternate;/);
  assert.match(homeCss, /animation: home-glass-aurora-c 22s ease-in-out infinite alternate;/);
  assert.match(homeCss, /animation: home-glass-sheen 15s cubic-bezier\(\.45, 0, \.2, 1\) infinite;/);
  assert.match(homeCss, /@keyframes home-glass-aurora-a \{[\s\S]*?@keyframes home-glass-aurora-c \{[\s\S]*?@keyframes home-glass-sheen \{/);
  assert.match(appJs, /if\(event\.pointerType==='touch'\|\|motion\.matches\)return;/);
  assert.match(appJs, /setProperty\('--glass-x'/);
  assert.match(appJs, /setProperty\('--glass-y'/);
  assert.match(appJs, /classList\.add\('is-glass-active'\)/);
  assert.match(appJs, /classList\.remove\('is-cycling','is-glass-active'\)/);
  assert.match(appJs, /addEventListener\('pointermove',glassMove,\{passive:true\}\)/);
  assert.match(appJs, /removeEventListener\('pointermove',glassMove\)/);
});

test('reduced motion stops every glass animation and drops the pointer light', () => {
  assert.match(appJs, /if\(reduced\)hero\.classList\.remove\('is-glass-active'\)/);
  assert.match(homeCss, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.home-experience \.glass-light i,\s*\.home-experience \.glass-sheen \{ animation: none; transform: none; \}/);
  assert.match(homeCss, /\.home-experience \.glass-sheen,\s*\.home-experience \.glass-cursor \{ display: none; \}/);
});

test('narrow screens keep the paragraph, preview action and a lighter blur', () => {
  assert.match(homeCss, /@media \(max-width: 600px\) \{[\s\S]*?backdrop-filter: blur\(18px\) saturate\(130%\);/);
  assert.match(homeCss, /\.home-experience \.spotlight-copy p \{ display: block; max-width: 100%; font-size: 12px; line-height: 1\.5; \}/);
  assert.match(homeCss, /\.home-experience \.spotlight-preview \{ display: inline-flex; \}/);
  assert.match(homeCss, /@media \(max-width: 1100px\) \{\s*\.home-experience \.glass-stage-index \{ display: none; \}/);
});
