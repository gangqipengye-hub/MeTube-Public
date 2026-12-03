import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../../', import.meta.url);
const read = file => readFile(new URL(file, root), 'utf8');
const [index, app, jsx, css, build, license] = await Promise.all([
  read('src/main/webapp/static/index.html'),
  read('src/main/webapp/static/js/app.js'),
  read('ui/src/home-glass.jsx'),
  read('src/main/webapp/static/css/official-glass-bar.css'),
  read('ui/build.mjs'),
  read('ui/third-party/react-bits-LICENSE.md')
]);

test('official GlassSurface is wired into the carousel bar, not a placeholder', () => {
  assert.match(index, /official-glass-bar\.css\?v=glassbar\d/);
  assert.match(index, /home-rays\.js\?v=rays3/);
  assert.match(app, /class="home-glass-slot"/);
  assert.match(app, /meTubeHomeGlass\?\.mount\(hero\.querySelector\('\.home-glass-slot'\)\)/);
  assert.match(app, /meTubeHomeGlass\?\.unmount\(\)/);
  assert.match(build, /src\/home-rays\.jsx/);
  assert.doesNotMatch(build, /bundle\('src\/home-glass\.jsx'/);
});

test('the island uses LocalGlassSurface with gated readiness and respects reduced motion', () => {
  assert.match(jsx, /import LocalGlassSurface from '\.\/glass\/LocalGlassSurface'/);
  assert.doesNotMatch(jsx, /GlassSurface from '\.\/components\/GlassSurface'/);
  assert.match(jsx, /prefers-reduced-motion: reduce/);
  assert.match(jsx, /enabled = glassMode === 'full' && !reduced/);
  assert.match(jsx, /if \(!enabled\) return null;/);
  assert.match(jsx, /attributeFilter:\s*\['data-glass', 'data-motion', 'data-glass-renderer'\]/);
  assert.match(jsx, /isReady = effectiveState === 'ready'/);
  assert.match(jsx, /renderer=\{preferredRenderer\}/);
  assert.match(jsx, /aria-hidden="true"/);
  assert.match(css, /html\[data-glass="full"\][\s\S]*:has\(\.home-glass-layer\.is-ready\)/);
  assert.match(css, /html\[data-glass="soft"\][\s\S]*home-glass-slot/);
  assert.match(css, /html\[data-glass="off"\][\s\S]*home-glass-slot/);
  assert.match(css, /html\[data-glass="off"\]\s+\.home-glass-layer\s+\.glass-surface[\s\S]*backdrop-filter:\s*none\s*!important/);
  assert.match(css, /html\[data-glass="off"\]\s+body\.theme-dark\s+\.home-experience\s+\.spotlight-bottom/);
});

test('the React Bits source ships with its restrictive license notice', () => {
  assert.match(license, /MIT \+ Commons Clause/);
  assert.match(license, /Copyright \(c\) 2026 David Haz/);
  assert.match(license, /do not sell, sublicense, or redistribute the components themselves/);
});
