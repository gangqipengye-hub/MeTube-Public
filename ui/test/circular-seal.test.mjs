// Contract tests for the home spotlight circular seal (React Bits "Circular Text" adaptation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, appJs, sealCss] = await Promise.all([
  read('index.html'), read('js/app.js'), read('css/circular-seal.css')
]);

function sealMarkup() {
  const source = /function circularSeal\(\)\{return `([\s\S]*?)`;\}/.exec(appJs);
  assert.ok(source, 'app.js must define circularSeal() returning one template literal');
  return source[1].replace(/\$\{icon\('film'\)\}/g, '<svg class="ui-icon" viewBox="0 0 24 24"></svg>');
}

function sealDocument(markup) {
  const window = new Window({ url: 'https://fixture.invalid/yingku/' });
  const host = window.document.createElement('div');
  host.innerHTML = markup;
  return host;
}

test('the entry page loads the seal stylesheet ahead of the app bundle with a fresh cache version', () => {
  assert.match(indexHtml, /<link rel="stylesheet" href="static\/css\/circular-seal\.css\?v=seal2">/);
  assert.match(indexHtml, /app\.js\?v=interact35/);
  assert.ok(indexHtml.indexOf('circular-seal.css?v=seal2') < indexHtml.indexOf('app.js?v=interact35'));
});

test('the home spotlight mounts exactly one decorative seal and keeps the real signal text', () => {
  assert.match(appJs, /<div class="spotlight-signal" aria-hidden="true"><i><\/i> 精选放映 <span>本地片单<\/span><\/div>\$\{circularSeal\(\)\}<div id="feature-content"/);
  assert.equal(appJs.split('${circularSeal()}').length - 1, 1);
});

test('the seal is a single aria-hidden SVG ring whose text follows a closed circular path', () => {
  const host = sealDocument(sealMarkup());
  const seals = host.querySelectorAll('.rb-seal');
  assert.equal(seals.length, 1);
  assert.equal(seals[0].getAttribute('aria-hidden'), 'true');
  const svg = seals[0].querySelector('svg');
  assert.equal(svg.getAttribute('viewBox'), '0 0 100 100');
  assert.equal(svg.getAttribute('focusable'), 'false');
  const track = svg.querySelector('defs path');
  assert.equal(track.id, 'rb-seal-track');
  assert.match(track.getAttribute('d'), /^M50 50m-36 0a36 36 0 1 1 72 0a36 36 0 1 1-72 0$/);
  const textPath = svg.querySelector('textPath');
  assert.equal(textPath.getAttribute('href'), '#rb-seal-track');
  assert.ok(textPath.textContent.includes('精选放映'));
  assert.ok(textPath.textContent.includes('MEITU'));
  assert.equal(svg.querySelectorAll('circle').length, 3, 'one plate plus two hairlines');
  assert.equal(svg.querySelector('.rb-seal-orbit text').classList.contains('rb-seal-text'), true);
  assert.equal(seals[0].querySelector('.rb-seal-core .ui-icon') ? true : false, true);
});

test('the seal rotates on a slow linear orbit anchored to the ring centre', () => {
  assert.match(sealCss, /\.rb-seal-orbit\s*\{[^}]*transform-box:\s*view-box;[^}]*transform-origin:\s*50% 50%;[^}]*animation:\s*rb-seal-orbit\s+26s linear infinite;/s);
  assert.match(sealCss, /@keyframes rb-seal-orbit\s*\{\s*to\s*\{\s*transform:\s*rotate\(360deg\);\s*\}\s*\}/);
  assert.match(sealCss, /\.rb-seal\s*\{[^}]*pointer-events:\s*none;/s);
});

test('the seal stays readable over bright artwork and never covers the artwork itself', () => {
  assert.match(sealCss, /\.rb-seal-plate\s*\{[^}]*fill:\s*rgba\(4, 9, 16, \.3\);[^}]*stroke:\s*rgba\(113, 230, 238, \.34\);[^}]*\}/s);
  assert.match(sealCss, /\.rb-seal-text\s*\{[^}]*fill:\s*rgba\(240, 250, 253, \.94\);[^}]*paint-order:\s*stroke fill;[^}]*stroke:\s*rgba\(2, 6, 12, \.62\);[^}]*\}/s);
  assert.match(sealCss, /\.rb-seal\s*\{[^}]*width:\s*88px;[^}]*filter:\s*drop-shadow\(0 8px 18px rgba\(0, 0, 0, \.34\)\);/s);
});

test('narrow viewports drop the seal and reduced motion freezes the orbit', () => {
  assert.match(sealCss, /@media \(max-width: 900px\)\s*\{\s*\.rb-seal\s*\{\s*display:\s*none;\s*\}\s*\}/);
  assert.match(sealCss, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.rb-seal-orbit\s*\{\s*animation:\s*none;\s*\}\s*\}/);
});
