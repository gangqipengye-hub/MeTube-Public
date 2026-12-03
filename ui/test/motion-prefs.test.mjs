// Offline contract and behaviour tests for the forced-motion preference.
// The module has to answer both window.matchMedia and real CSS rules, because
// CSS media queries never pass through matchMedia.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [source, css, appSource, indexHtml] = await Promise.all([
  read('js/motion-prefs.js'),
  read('css/motion-prefs.css'),
  read('js/app.js'),
  read('index.html')
]);

const REDUCE = '(prefers-reduced-motion: reduce)';
const NO_PREFERENCE = '(prefers-reduced-motion: no-preference)';
const FINE = '(hover: hover) and (pointer: fine)';

function nativeMatches(query, systemReduced, fine) {
  const text = String(query);
  if (text === 'all') return true;
  if (text === 'not all') return false;
  if (text.includes('prefers-reduced-motion: no-preference')) return !systemReduced;
  if (text.includes('prefers-reduced-motion: reduce')) return systemReduced;
  if (text.includes('hover: hover') || text.includes('hover:hover')) return fine;
  return false;
}

function makeWindow({ mode = 'auto', stored = null, systemReduced = false, fine = true, style = '' } = {}) {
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
  window.localStorage.clear();
  if (stored !== null) window.localStorage.setItem('metube-motion', stored);
  else if (mode !== 'auto') window.localStorage.setItem('metube-motion', mode);
  const calls = [];
  window.matchMedia = query => {
    calls.push(String(query));
    const entry = {
      media: String(query),
      matches: nativeMatches(query, systemReduced, fine),
      listeners: new Set()
    };
    entry.addEventListener = (type, listener) => { if (type === 'change') entry.listeners.add(listener); };
    entry.removeEventListener = (type, listener) => { if (type === 'change') entry.listeners.delete(listener); };
    entry.addListener = entry.addEventListener;
    entry.removeListener = entry.removeEventListener;
    return entry;
  };
  if (style) window.document.head.innerHTML = `<style>${style}</style>`;
  window.eval(source);
  return { window, calls };
}

const STYLE = [
  '@media (prefers-reduced-motion: reduce) { .a { animation: none } }',
  '@media (prefers-reduced-motion: no-preference) { .b { animation: spin 1s } }',
  '@media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) { .c { transform: none } }'
].join('\n');

test('index loads the preference module before every effect and exposes the menu', () => {
  assert.ok(indexHtml.includes('static/css/motion-prefs.css?v=motion1'));
  assert.ok(indexHtml.includes('static/js/motion-prefs.js?v=motion1'));
  assert.ok(indexHtml.indexOf('motion-prefs.js?v=motion1') < indexHtml.indexOf('music.js?v=volume2'));
  assert.ok(indexHtml.indexOf('motion-prefs.js?v=motion1') < indexHtml.indexOf('text-pressure.js?v=tp2'));
  assert.match(indexHtml, /app\.js\?v=[^"]*motion2[^"]*"/);
  for (const mode of ['auto', 'full', 'reduced']) {
    assert.ok(indexHtml.includes(`id="motion-menu-${mode}"`), `${mode} choice exists`);
    assert.ok(indexHtml.includes(`data-action="motion-${mode}"`), `${mode} action exists`);
  }
  assert.ok(indexHtml.includes('id="motion-menu-note"'));
  assert.ok(indexHtml.includes('id="motion-notice"'));
  assert.ok(indexHtml.includes('data-action="motion-full"'));
  assert.ok(indexHtml.includes('data-action="motion-reduced"'));
  assert.ok(indexHtml.indexOf('motion-prefs.js') < indexHtml.indexOf('app.js?v='));
});

test('app syncs the controls from the effective preference and replaces the local-only toggle', () => {
  assert.ok(appSource.includes('function syncMotionControls()'));
  assert.ok(appSource.includes("if(action==='motion-auto'){window.meTubeMotion?.set('auto');return;}"));
  assert.ok(appSource.includes("if(action==='motion-full'){window.meTubeMotion?.set('full');return;}"));
  assert.ok(appSource.includes("if(action==='motion-reduced'){window.meTubeMotion?.set('reduced');return;}"));
  assert.ok(appSource.includes('syncMotionControls();renderScenePicker();'));
  assert.ok(appSource.includes("$('#motion-toggle').addEventListener('click',()=>{window.meTubeMotion?.toggle();});"));
  assert.ok(appSource.includes("auth.dataset.reducedMotion=String(reduced)"));
  assert.ok(!appSource.includes("$('#auth-page').dataset.reducedMotion=String(pressed)"));
  assert.match(css, /html\[data-motion="reduced"\] \*/);
  assert.match(css, /animation-duration: 1ms !important/);
  assert.match(css, /transition-duration: 1ms !important/);
});

test('auto follows the system and does not touch native media queries', () => {
  const { window, calls } = makeWindow({ systemReduced: true });
  assert.equal(window.meTubeMotion.mode, 'auto');
  assert.equal(window.meTubeMotion.systemReduced, true);
  assert.equal(window.meTubeMotion.effective, 'reduced');
  assert.equal(window.document.documentElement.dataset.motion, 'reduced');
  assert.equal(window.matchMedia(REDUCE).matches, true);
  assert.equal(window.matchMedia(NO_PREFERENCE).matches, false);
  assert.equal(calls.at(-2), REDUCE);
  assert.equal(calls.at(-1), NO_PREFERENCE);
});

test('full overrides both directions of the preference', () => {
  const { window } = makeWindow({ mode: 'full', systemReduced: true, fine: true });
  assert.equal(window.meTubeMotion.effective, 'full');
  assert.equal(window.document.documentElement.dataset.motion, 'full');
  assert.equal(window.matchMedia(REDUCE).matches, false);
  assert.equal(window.matchMedia(NO_PREFERENCE).matches, true);
  assert.equal(window.matchMedia(`${FINE} and ${NO_PREFERENCE}`).matches, true);
});

test('reduced forces reduction even when the system allows motion', () => {
  const { window } = makeWindow({ mode: 'reduced', systemReduced: false, fine: true });
  assert.equal(window.meTubeMotion.effective, 'reduced');
  assert.equal(window.matchMedia(REDUCE).matches, true);
  assert.equal(window.matchMedia(NO_PREFERENCE).matches, false);
  assert.equal(window.matchMedia(`${FINE} and ${NO_PREFERENCE}`).matches, false);
});

test('rewriteMediaQuery removes only the motion clause and keeps the rest', () => {
  const { window } = makeWindow();
  const rewrite = (text, target) => window.meTubeMotion.rewriteMediaQuery(text, target);
  assert.equal(rewrite(REDUCE, 'full'), 'not all');
  assert.equal(rewrite(REDUCE, 'reduced'), 'all');
  assert.equal(rewrite(NO_PREFERENCE, 'full'), 'all');
  assert.equal(rewrite(NO_PREFERENCE, 'reduced'), 'not all');
  assert.equal(rewrite(`${FINE} and ${NO_PREFERENCE}`, 'full'), FINE);
  assert.equal(rewrite(`(hover:none) and ${REDUCE}`, 'reduced'), '(hover:none)');
  assert.equal(rewrite(`${REDUCE}, (hover: none)`, 'full'), '(hover: none)');
  assert.equal(rewrite(`not ${REDUCE}`, 'full'), 'all');
  assert.equal(rewrite(`not ${NO_PREFERENCE}`, 'full'), 'not all');
  assert.equal(rewrite(REDUCE, 'full').includes('prefers-reduced-motion'), false);
  assert.equal(rewrite('(max-width: 600px)', 'full'), null);
});

test('full deletes reduce-only CSS rules and enables no-preference rules', () => {
  const { window } = makeWindow({ mode: 'full', systemReduced: true, style: STYLE });
  const rules = [...window.document.styleSheets[0].cssRules];
  assert.equal(rules.length, 2);
  assert.ok(rules.every(rule => !rule.media.mediaText.includes('prefers-reduced-motion')));
  assert.ok(rules.some(rule => rule.cssText.includes('.b') && rule.media.mediaText === 'all'));
  const combined = rules.find(rule => rule.cssText.includes('.c'));
  assert.ok(combined);
  assert.ok(combined.media.mediaText.includes('hover'));
  assert.ok(!combined.media.mediaText.includes('prefers-reduced-motion'));
});

test('reduced enables reduce-only CSS rules and deletes no-preference rules', () => {
  const { window } = makeWindow({ mode: 'reduced', systemReduced: false, style: STYLE });
  const rules = [...window.document.styleSheets[0].cssRules];
  assert.equal(rules.length, 1);
  assert.equal(rules[0].media.mediaText, 'all');
  assert.ok(rules[0].cssText.includes('.a'));
});

test('set persists the mode, updates the document, rewrites CSS and notifies', () => {
  const { window } = makeWindow({ systemReduced: true, style: STYLE });
  let notified = null;
  window.addEventListener('metube:motionchange', event => { notified = event.detail; });
  window.meTubeMotion.set('full', { reload: false });
  assert.equal(window.localStorage.getItem('metube-motion'), 'full');
  assert.equal(window.meTubeMotion.mode, 'full');
  assert.equal(window.meTubeMotion.effective, 'full');
  assert.equal(window.document.documentElement.dataset.motion, 'full');
  assert.equal(window.document.documentElement.dataset.motionMode, 'full');
  assert.equal(notified.mode, 'full');
  assert.equal(notified.effective, 'full');
  assert.equal(window.document.styleSheets[0].cssRules.length, 2);
  assert.equal(window.matchMedia(REDUCE).matches, false);
});

test('an invalid stored value falls back to auto', () => {
  const { window } = makeWindow({ stored: 'loud', systemReduced: true });
  assert.equal(window.meTubeMotion.mode, 'auto');
  assert.equal(window.meTubeMotion.effective, 'reduced');
  assert.equal(window.document.documentElement.dataset.motion, 'reduced');
});
