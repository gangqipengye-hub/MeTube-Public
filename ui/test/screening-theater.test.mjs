// 放映室剧场层：注册、挂载钩子与减弱动效约束的契约测试。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, appJs, theaterCss, theaterJs] = await Promise.all([
  read('index.html'), read('js/app.js'), read('css/screening-theater.css'), read('js/screening-theater.js')
]);

test('剧场层样式与脚本都从 index.html 注册', () => {
  assert.match(indexHtml, /screening-theater\.css\?v=theater2/);
  assert.match(indexHtml, /screening-theater\.js\?v=theater2/);
});

test('app.js 只在放映室挂载，并在三处生命周期里卸载', () => {
  assert.match(appJs, /if\(route==='screening'\)\{[^}]*meTubeScreeningTheater\?\.mount/);
  const unmounts = appJs.match(/meTubeScreeningTheater\?\.unmount\(\$\('#main'\)\)/g) || [];
  assert.equal(unmounts.length, 3, 'showAuth、render 头与错误分支都应卸载');
});

test('剧场层不改既有节点，只叠加自有 class', () => {
  assert.match(theaterJs, /class="sc-theater"|className = 'sc-theater'|className='sc-theater'/);
  assert.match(theaterJs, /hero\.insertBefore\(theater, hero\.firstChild\)/);
  assert.match(theaterCss, /pointer-events: none/);
});

test('幕布、光锥、颗粒与浮尘都有独立样式', () => {
  for (const cls of ['.sc-beam', '.sc-vignette', '.sc-grain', '.sc-dust', '.sc-curtain', '.sc-frame-sheen']) {
    assert.ok(theaterCss.includes(cls), `缺少 ${cls}`);
  }
});

test('系统偏好与站内开关都能关闭动效', () => {
  assert.match(theaterCss, /html\[data-motion="reduced"\]/);
  assert.match(theaterCss, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(theaterJs, /dataset\.motion === 'reduced'/);
  assert.match(theaterJs, /prefers-reduced-motion: reduce/);
});
