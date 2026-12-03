// Offline contract for the calm Gemini-style ambient background.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, motionCss, cyberCss, orbSource, emberSource] = await Promise.all([
  read('index.html'), read('css/motion.css'), read('css/cyber-ui.css'), read('js/orb.js'), read('js/ember.js')
]);

test('the calm field remains at body level alongside the separate cinematic entry', () => {
  assert.match(indexHtml, /static\/css\/motion\.css\?v=motion14/);
  assert.match(indexHtml, /<html lang="zh-CN" data-ambient="calm">/);
  assert.match(indexHtml, /<body><div class="light-field" aria-hidden="true"><i><\/i><i><\/i><i><\/i><\/div><div class="app-shell" id="shell" hidden>/);
  assert.match(indexHtml, /class="auth-page metube-entry"/);
  assert.doesNotMatch(indexHtml, /<div class="workspace"><div class="light-field"/);
  assert.doesNotMatch(indexHtml, /<div class="light-field"[^>]*><b>/);
  assert.match(motionCss, /\.light-field\{\s*position:fixed;inset:0;z-index:0;pointer-events:none;overflow:hidden;isolation:isolate;\s*background:\s*radial-gradient\(ellipse 96% 60% at 18% -18%,rgba\(40,104,232,\.84\),rgba\(18,58,150,\.3\) 44%,transparent 70%\),\s*radial-gradient\(ellipse 86% 58% at 86% -14%,rgba\(0,170,110,\.7\),rgba\(0,104,72,\.24\) 48%,transparent 76%\),\s*radial-gradient\(ellipse 120% 50% at 54% 28%,rgba\(8,86,96,\.2\),transparent 70%\),\s*linear-gradient\(180deg,#04121f 0%,#020b14 30%,#010507 60%,#000 100%\)/);
  assert.match(motionCss, /animation:ambient-breathe 24s ease-in-out infinite alternate/);
  assert.match(motionCss, /\.app-shell \.workspace\{background-color:color-mix\(in srgb,var\(--bg-page\) 34%,transparent\)\}/);
  assert.match(motionCss, /\.auth-page\{background:transparent;overflow-x:clip\}/);
  assert.match(motionCss, /\.auth-page::before,\.auth-page::after\{display:none;animation:none\}/);
  assert.doesNotMatch(motionCss, /body:has\(\.auth-page:not\(\[hidden\]\)\) \.light-field\{display:none\}/);
});

test('three slow blue, green and teal clouds provide the colour shift', () => {
  assert.match(motionCss, /\.light-field i\{position:absolute;z-index:1;display:block;border-radius:50%;filter:blur\(90px\) saturate\(1\.18\);mix-blend-mode:screen/);
  assert.match(motionCss, /i:nth-child\(1\)\{[^}]*rgba\(34,104,240,\.78\)[^}]*ambient-blue 30s/);
  assert.match(motionCss, /i:nth-child\(2\)\{[^}]*rgba\(0,182,116,\.64\)[^}]*ambient-green 38s/);
  assert.match(motionCss, /i:nth-child\(3\)\{[^}]*rgba\(0,140,158,\.3\)[^}]*ambient-teal 46s/);
  assert.match(motionCss, /@keyframes ambient-blue\{[\s\S]*?@keyframes ambient-green\{[\s\S]*?@keyframes ambient-teal\{/);
  assert.doesNotMatch(motionCss, /conic-gradient|rgb-orbit|flag-billow|light-drift-/);
});

test('film grain and a bottom fade keep the field dark and readable', () => {
  assert.match(motionCss, /\.light-field::before\{[^}]*opacity:\.06;mix-blend-mode:soft-light[^}]*feTurbulence/);
  assert.match(motionCss, /\.light-field::after\{[^}]*radial-gradient\(ellipse 84% 70% at 50% 30%,transparent 30%,rgba\(0,2,5,\.12\) 62%,rgba\(0,0,0,\.52\) 100%\),linear-gradient\(180deg,transparent 0 38%,rgba\(0,2,4,\.28\) 60%,rgba\(0,0,0,\.72\) 84%,#000 100%\)/);
  assert.match(motionCss, /body::before,body::after\{display:none\}/);
});

test('login drops the photo, ember and orb while keeping a translucent form', () => {
  assert.match(motionCss, /\.auth-intro\{background-image:none;background:linear-gradient\(90deg,rgba\(0,3,7,\.5\),rgba\(0,3,7,\.16\) 56%,transparent 78%\);border-right:0\}/);
  assert.match(motionCss, /\.auth-form-wrap\{background:color-mix\(in srgb,var\(--bg-surface\) 58%,transparent\);backdrop-filter:blur\(24px\) saturate\(1\.05\)\}/);
  assert.match(orbSource, /function autoMount\(\) \{\s*if \(document\.documentElement\.dataset\.ambient === 'calm'\) return;/);
  assert.match(emberSource, /function autoMount\(\) \{\s*if \(document\.documentElement\.dataset\.ambient === 'calm'\) return;/);
});

test('scan beams and the previous rainbow field stay gone', () => {
  assert.doesNotMatch(motionCss, /scan-beam|sidebar-scan|flag-billow|rgb-orbit|light-drift/);
  assert.doesNotMatch(cyberCss, /scan-beam|sidebar-scan|body::before\{opacity|sidebar::after/);
});

test('mobile and reduced-motion fallbacks keep the calm field readable and still', () => {
  assert.match(motionCss, /@media\(max-width:700px\)\{\.light-field\{opacity:\.98\}\.light-field i\{filter:blur\(64px\) saturate\(1\.12\)\}\.app-shell \.workspace\{background-color:color-mix\(in srgb,var\(--bg-page\) 42%,transparent\)\}/);
  assert.match(motionCss, /\.page-heading h1,\.page-heading p,\.discover-heading h1,\.discover-eyebrow,\.discover-terminal\{text-shadow:/);
  assert.doesNotMatch(motionCss, /\.auth-form-wrap::before/);
  assert.match(motionCss, /\.auth-form-wrap::after\{display:none\}/);
  assert.match(motionCss, /prefers-reduced-motion:reduce\)\{[\s\S]*?\.light-field,\.light-field i,\.light-field::before,\.light-field::after,/);
});
