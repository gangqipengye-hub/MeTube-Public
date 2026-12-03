// Contract tests for the watch-page info block and the mobile danmaku bar layout.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, appSource, interactionsCss] = await Promise.all([
  read('index.html'), read('js/app.js'), read('css/video-interactions.css')
]);

test('the stylesheet ships with a fresh cache version', () => {
  assert.match(indexHtml, /static\/css\/video-interactions\.css\?v=yt9/);
});

test('the stacked watch info lets the copy shrink to its content', () => {
  assert.match(interactionsCss, /\.watch-copy\{flex:1 1 320px\}/);
  assert.ok(interactionsCss.includes('@media(max-width:1180px){.watch-info{flex-direction:column;gap:14px}.watch-copy{flex:0 1 auto;width:100%}.watch-actions{justify-content:flex-start;margin-left:0}.watch-layout{gap:22px}}'));
});

test('an empty description renders as plain text without a dead expand toggle', () => {
  assert.ok(appSource.includes("const description=String(v.description||'').trim();"));
  assert.ok(appSource.includes('${description?`<details class="watch-description">'));
  assert.ok(appSource.includes('`<div class="watch-description"><strong>视频简介</strong><p>这个视频还没有简介。</p>'));
  assert.ok(!appSource.includes("escapeHtml(v.description)||'这个视频还没有简介。'"));
});
