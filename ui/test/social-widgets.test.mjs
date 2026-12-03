// Jelly Radio and Pulse Heart: the two React Bits micro-interactions the danmaku bar and the coin control are built from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, appSource, jellySource, jellyCss, pulseSource, pulseCss] = await Promise.all([
  read('index.html'), read('js/app.js'), read('js/jelly-radio.js'), read('css/jelly-radio.css'),
  read('js/pulse-heart.js'), read('css/pulse-heart.css')
]);

function makeWindow() {
  return new Window({
    url: 'https://fixture.invalid/yingku/',
    settings: {
      enableJavaScriptEvaluation: true,
      suppressInsecureJavaScriptEnvironmentWarning: true,
      disableJavaScriptFileLoading: true,
      enableCSSFileLoading: false,
      enableImageFileLoading: false
    }
  });
}

function frameFixture(window) {
  const frames = new Map();
  let id = 0;
  window.requestAnimationFrame = callback => { frames.set(++id, callback); return id; };
  window.cancelAnimationFrame = which => frames.delete(which);
  return {
    get size() { return frames.size; },
    run() { const pending = [...frames.values()]; frames.clear(); for (const callback of pending) callback(); }
  };
}

function animationFixture(window) {
  const created = [];
  window.Element.prototype.animate = function (frames, options) {
    const animation = { frames, options, cancelled: false, cancel() { this.cancelled = true; } };
    created.push(animation);
    return animation;
  };
  return { created };
}

const chip = (value, label, { on = false, disabled = false, tint } = {}) =>
  `<button type="button" class="jelly-radio__chip" role="radio" aria-checked="${on}" data-on="${on}" tabindex="${on ? 0 : -1}" data-value="${value}"${disabled ? ' disabled' : ''}>` +
  `<span class="jelly-radio__skin">${tint === undefined ? '' : `<span class="jelly-radio__swatch" data-tint="${tint}"></span>`}<span class="jelly-radio__label">${label}</span></span></button>`;

async function jellyFixture({ reduced = false, disabled = [], count = 4 } = {}) {
  const window = makeWindow();
  window.matchMedia = query => ({ matches: query.includes('reduced-motion') && reduced, addEventListener() {}, removeEventListener() {} });
  window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  const animations = animationFixture(window);
  window.eval(jellySource);
  const root = window.document.createElement('div');
  root.innerHTML = `<span class="jelly-radio" id="danmaku-mode" role="radiogroup" aria-label="样式">` +
    [0, 1, 2, 3].slice(0, count).map(i => chip(String(i + 1), `样式${i + 1}`, {
      on: i === 0,
      disabled: disabled.includes(String(i + 1)),
      tint: i === 1 ? '#7ad3ff' : undefined
    })).join('') + '</span>';
  window.document.body.append(root);
  const group = root.querySelector('#danmaku-mode');
  const mounted = window.meTubeJellyRadio.mount(root);
  const chips = [...group.querySelectorAll('.jelly-radio__chip')];
  const changes = [];
  group.addEventListener('jelly-change', () => changes.push(group.value));
  return { window, group, chips, changes, animations, mounted };
}

const transformOf = el => el.style.transform;
const place = el => {
  const event = new el.ownerDocument.defaultView.MouseEvent('click', { bubbles: true, detail: 1 });
  el.dispatchEvent(event);
};
const key = (el, which) => {
  const event = new el.ownerDocument.defaultView.KeyboardEvent('keydown', { key: which, bubbles: true, cancelable: true });
  el.dispatchEvent(event);
};

test('both widgets ship as their own deferred modules with scoped styles', () => {
  assert.match(indexHtml, /<link rel="stylesheet" href="static\/css\/jelly-radio\.css\?v=jelly1">/);
  assert.match(indexHtml, /<link rel="stylesheet" href="static\/css\/pulse-heart\.css\?v=pulse1">/);
  assert.match(indexHtml, /<script src="static\/js\/jelly-radio\.js\?v=jelly1" defer><\/script>/);
  assert.match(indexHtml, /<script src="static\/js\/pulse-heart\.js\?v=pulse1" defer><\/script>/);
  for (const script of ['jelly-radio.js?v=jelly1', 'pulse-heart.js?v=pulse1']) {
    assert.ok(indexHtml.indexOf(script) < indexHtml.indexOf('app.js?v=interact35'), `${script} loads after the app`);
  }
  for (const sheet of ['jelly-radio.css?v=jelly1', 'pulse-heart.css?v=pulse1']) {
    assert.ok(indexHtml.indexOf(sheet) < indexHtml.indexOf('<script src="static/js/music.js'), `${sheet} loads after the first script`);
  }
  // The CSP is style-src 'self': nothing may be styled through a markup attribute.
  for (const source of [jellySource, pulseSource]) assert.doesNotMatch(source, /style="/);
  assert.match(jellyCss, /@media\(prefers-reduced-motion:reduce\)/);
  assert.match(pulseCss, /@media\(prefers-reduced-motion:reduce\)/);
  assert.match(jellyCss, /\.jelly-radio__chip\[data-on="true"\] \.jelly-radio__skin/);
  assert.match(pulseCss, /\.pulse-heart\[data-liked="true"\] \.pulse-heart__icon\{color:var\(--amber\)\}/);
  assert.match(appSource, /window\.meTubeJellyRadio\?\.mount\(\$\('#main'\)\);window\.meTubePulseHeart\?\.mount\(\$\('#main'\)\)/);
  assert.match(appSource, /window\.meTubeJellyRadio\?\.unmount\(\$\('#main'\)\);window\.meTubePulseHeart\?\.unmount\(\$\('#main'\)\)/);
});

test('the group starts on the checked chip and its value is readable without a form control', async () => {
  const fixture = await jellyFixture();
  assert.equal(fixture.group.value, '1');
  assert.equal(fixture.chips.filter(el => el.getAttribute('aria-checked') === 'true').length, 1);
  assert.deepEqual(Array.from(fixture.mounted, el => el.id), [fixture.group.id], 'mount() reports the groups it took over');
  // Re-mounting the same group must not stack a second set of listeners.
  assert.deepEqual([...fixture.window.meTubeJellyRadio.mount(fixture.window.document.body)], []);
});

test('choosing a chip swells it, barges the neighbours and reports the new value', async () => {
  const fixture = await jellyFixture();
  const { group, chips, animations } = fixture;
  place(chips[2]);
  assert.equal(group.value, '3');
  assert.equal(chips[2].getAttribute('aria-checked'), 'true');
  assert.equal(chips[2].getAttribute('data-on'), 'true');
  assert.equal(chips[0].getAttribute('aria-checked'), 'false');
  assert.deepEqual(fixture.changes, ['3']);
  // The chosen chip grows, the others shrink and are pushed away from the selection.
  assert.match(transformOf(chips[2]), /scale\(1\.16, 1\.16\)/);
  assert.match(transformOf(chips[0]), /translateX\(-9px\) scale\(0\.95, 0\.95\)/);
  assert.match(transformOf(chips[1]), /translateX\(-9px\) scale\(0\.95, 0\.95\)/);
  assert.match(transformOf(chips[3]), /translateX\(9px\) scale\(0\.95, 0\.95\)/);
  assert.equal(animations.created.length, chips.length - 1, 'the chip that stays where it was does not travel again');
  const delays = animations.created.map(animation => animation.options.delay);
  assert.ok(delays.includes(0) && delays.includes(26) && delays.includes(52), `staggered travel: ${delays.join(',')}`);
  // The mid keyframe is the jelly: stretched along the travel axis, squashed across it.
  const middle = animations.created[0].frames[1];
  assert.match(middle.transform, /scale\(0\.818, 1\.182\)/);
  assert.equal(animations.created[0].options.easing, 'cubic-bezier(0.23, 1, 0.32, 1)');
});

test('arrow keys, Home and End move the selection and keep focus on the group', async () => {
  const fixture = await jellyFixture();
  const { chips } = fixture;
  key(chips[0], 'ArrowRight');
  assert.equal(fixture.group.value, '2');
  assert.equal(chips[1].tabIndex, 0, 'roving tabindex follows the selection');
  assert.equal(chips[0].tabIndex, -1);
  key(chips[1], 'ArrowLeft');
  assert.equal(fixture.group.value, '1');
  key(chips[0], 'End');
  assert.equal(fixture.group.value, '4');
  key(chips[3], 'Home');
  assert.equal(fixture.group.value, '1');
  // Keyboard selection lands instantly: the official component only travels on a pointer click.
  assert.equal(fixture.animations.created.length, 0);
  key(chips[0], 'ArrowUp');
  assert.equal(fixture.group.value, '4');
  assert.equal(chips[3].tabIndex, 0);
});

test('a disabled chip is never selected, even as the only neighbour', async () => {
  const fixture = await jellyFixture({ disabled: ['2'] });
  key(fixture.chips[0], 'ArrowRight');
  assert.equal(fixture.group.value, '3', 'the group steps over the disabled chip');
  place(fixture.chips[1]);
  assert.equal(fixture.group.value, '3', 'clicking a disabled chip does nothing');
  assert.equal(fixture.changes.length, 1);
});

test('reduced motion places the chips without any travel', async () => {
  const fixture = await jellyFixture({ reduced: true });
  place(fixture.chips[1]);
  assert.equal(fixture.group.value, '2');
  assert.equal(fixture.animations.created.length, 0);
  assert.match(transformOf(fixture.chips[0]), /translateX\(-9px\)/);
});

test('unmounting clears the transforms and stops the observers', async () => {
  const fixture = await jellyFixture();
  const { group, chips, window } = fixture;
  let observed = 0;
  window.ResizeObserver = class { observe() { observed++; } disconnect() { observed--; } };
  place(chips[3]);
  window.meTubeJellyRadio.unmount(window.document.body);
  assert.equal(chips.map(transformOf).join('|'), '|||', 'no transform survives');
  assert.equal(observed, 0);
  place(chips[0]);
  assert.equal(group.value, '4', 'the group is inert after unmount');
});

async function pulseFixture({ reduced = false, count = 12, liked = false, label = '投币' } = {}) {
  const window = makeWindow();
  window.matchMedia = query => ({ matches: query.includes('reduced-motion') && reduced, addEventListener() {}, removeEventListener() {} });
  const frames = frameFixture(window);
  let clock = 0;
  window.performance = { now: () => clock };
  window.eval(pulseSource);
  const root = window.document.createElement('div');
  root.innerHTML = `<button type="button" class="pulse-heart" id="coin-button" aria-label="${label}" data-liked="${liked}">` +
    `<span class="pulse-heart__pill"><span class="pulse-heart__icon"></span><span class="ph-label">${label}</span>` +
    `<b class="pulse-heart__count" id="coin-count" aria-hidden="true">${count}</b></span></button>`;
  window.document.body.append(root);
  const host = root.querySelector('#coin-button');
  window.meTubePulseHeart.mount(root);
  return { window, root, host, frames, clock: () => clock, advance: ms => { clock += ms; }, pill: host.querySelector('.pulse-heart__pill'), icon: host.querySelector('.pulse-heart__icon'), count: host.querySelector('#coin-count') };
}

const step = (fixture, until = 80) => { for (let i = 0; i < until; i++) { fixture.advance(20); fixture.frames.run(); if (!fixture.frames.size) break; } };

test('the coin control contracts to a dot, flips colour and pulses back', async () => {
  const fixture = await pulseFixture();
  assert.equal(fixture.count.textContent.replace(/\s+/g, ''), '12', 'attach keeps the number the page rendered');
  fixture.window.meTubePulseHeart.pulse(fixture.host, { liked: true, count: 13 });
  fixture.advance(20);
  fixture.frames.run();
  assert.match(fixture.icon.style.transform, /scale\(0\.\d+\)/, 'the icon starts shrinking towards a dot');
  assert.ok(Number(/scale\(([\d.]+)\)/.exec(fixture.icon.style.transform)[1]) < 1);
  assert.match(fixture.pill.style.transform, /scale\(0\.9\d+\)/, 'the whole pill beats in on the same curve');
  assert.equal(fixture.host.getAttribute('data-running'), '');
  fixture.window.meTubePulseHeart.pulse(fixture.host, { liked: true, count: 13 });
  assert.equal(fixture.frames.size, 1, 'a second pulse while running does not start a second loop');
  step(fixture);
  assert.equal(fixture.host.getAttribute('data-liked'), 'true', 'the colour flip happens mid travel');
  assert.equal(fixture.icon.style.transform, '');
  assert.equal(fixture.pill.style.transform, '');
  assert.equal(fixture.host.hasAttribute('data-running'), false);
  assert.equal(fixture.frames.size, 0);
});

test('only the digit that changed rolls, and the swap is reversed when coins are withdrawn', async () => {
  const fixture = await pulseFixture({ count: 12, liked: true });
  fixture.window.meTubePulseHeart.pulse(fixture.host, { liked: true, count: 13 });
  step(fixture);
  assert.equal(fixture.host.getAttribute('data-liked'), 'true');
  assert.equal(fixture.host.hasAttribute('data-running'), false);
  const slots = fixture.count.querySelectorAll('.pulse-heart__slot');
  assert.equal(slots.length, 1, 'the unchanged "1" is not rebuilt');
  let strip = slots[0].querySelector('.pulse-heart__roll');
  let cells = [...strip.children].map(cell => cell.textContent);
  assert.deepEqual(cells, ['2', '3'], 'the column holds the old digit above the new one');
  assert.equal(strip.style.transform, 'translateY(-1em)', 'and scrolls up to reveal it');

  fixture.window.meTubePulseHeart.pulse(fixture.host, { liked: false, count: 12 });
  step(fixture);
  strip = fixture.count.querySelector('.pulse-heart__roll');
  assert.deepEqual([...strip.children].map(cell => cell.textContent), cells, 'the same column scrolls back down');
  assert.equal(strip.style.transform, 'translateY(0)');
  assert.equal(fixture.host.getAttribute('data-liked'), 'false');

  // The finished number is left as plain text so nothing decorative survives.
  const settled = new Promise(resolve => fixture.window.setTimeout(resolve, 420));
  await settled;
  assert.equal(fixture.count.querySelectorAll('.pulse-heart__slot').length, 0);
  assert.equal(fixture.count.textContent, '12');
});

test('a change of digit count swaps the whole number instead of one column', async () => {
  const fixture = await pulseFixture({ count: 9 });
  fixture.window.meTubePulseHeart.pulse(fixture.host, { liked: true, count: 10 });
  step(fixture);
  const slots = fixture.count.querySelectorAll('.pulse-heart__slot');
  assert.equal(slots.length, 1);
  assert.deepEqual([...slots[0].querySelectorAll('.pulse-heart__roll > span')].map(cell => cell.textContent), ['9', '10']);
});

test('reduced motion and detach leave the control exactly as the page rendered it', async () => {
  const reduced = await pulseFixture({ reduced: true });
  reduced.window.meTubePulseHeart.pulse(reduced.host, { liked: true, count: 13 });
  assert.equal(reduced.count.textContent, '13');
  assert.equal(reduced.host.getAttribute('data-liked'), 'true');
  assert.equal(reduced.frames.size, 0);
  assert.equal(reduced.icon.style.transform, '');
  assert.equal(reduced.count.querySelectorAll('.pulse-heart__slot').length, 0);

  const fixture = await pulseFixture();
  fixture.window.meTubePulseHeart.pulse(fixture.host, { liked: true, count: 13 });
  fixture.advance(20);
  fixture.frames.run();
  assert.equal(fixture.frames.size, 1);
  fixture.window.meTubePulseHeart.unmount(fixture.window.document.body);
  assert.equal(fixture.frames.size, 0, 'detaching cancels the loop');
  assert.equal(fixture.icon.style.transform, '');
  assert.equal(fixture.host.hasAttribute('data-pressed'), false);
  assert.equal(fixture.count.textContent, '13');
});

test('the press state is a preview only and never claims the server agreed', async () => {
  const fixture = await pulseFixture();
  const { host } = fixture;
  host.dispatchEvent(new fixture.window.PointerEvent('pointerdown', { bubbles: true, button: 0 }));
  if (fixture.window.matchMedia('').matches === false) assert.equal(host.getAttribute('data-pressed'), '');
  host.dispatchEvent(new fixture.window.PointerEvent('pointerup', { bubbles: true }));
  assert.equal(host.hasAttribute('data-pressed'), false);
  assert.equal(host.getAttribute('data-liked'), 'false', 'no pulse, no state change');
  assert.equal(host.querySelector('#coin-count').textContent, '12');
});

test('the watch page hands its coin summary over to the pulse and its pickers to the jelly group', () => {
  assert.match(appSource, /<span class="pulse-heart__pill"><span class="pulse-heart__icon" aria-hidden="true">\$\{icon\('coin'\)\}<\/span>/);
  assert.match(appSource, /class="social-count pulse-heart__count ph-count" id="coin-count" aria-hidden="true"/);
  assert.match(appSource, /window\.meTubePulseHeart\.pulse\(summary,\{liked:!!mine,count:total\}\)/);
  assert.match(appSource, /const count=summary\.querySelector\('#coin-count'\);if\(count\)count\.textContent=total;/, 'without the module the number still updates');
  assert.match(appSource, /aria-checked="\$\{index===0\}" data-on="\$\{index===0\}" tabindex="\$\{index\?'-1':'0'\}"/);
  assert.doesNotMatch(jellySource, /setTimeout\(|setInterval\(/);
});
