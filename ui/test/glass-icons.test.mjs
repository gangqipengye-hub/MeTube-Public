// Contract and runtime tests for the glass icon tiles (React Bits Glass Icons adaptation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, css, source, appSource] = await Promise.all([
  read('index.html'), read('css/glass-icons.css'), read('js/glass-icons.js'), read('js/app.js')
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

function mediaFixture(window, { reduced = false, coarse = false } = {}) {
  const entries = [];
  window.matchMedia = query => {
    const entry = {
      query,
      matches: query.includes('reduced-motion') ? reduced : coarse,
      listeners: new Set()
    };
    entry.addEventListener = (type, listener) => { if (type === 'change') entry.listeners.add(listener); };
    entry.removeEventListener = (type, listener) => { if (type === 'change') entry.listeners.delete(listener); };
    entries.push(entry);
    return entry;
  };
  const toggle = (key, value) => {
    const entry = entries.find(item => item.query.includes(key));
    if (!entry) return;
    entry.matches = value;
    for (const listener of entry.listeners) listener({ matches: value });
  };
  return { entries, toggle };
}

function frameFixture(window) {
  const frames = new Map();
  let id = 0;
  window.requestAnimationFrame = callback => { frames.set(++id, callback); return id; };
  window.cancelAnimationFrame = which => frames.delete(which);
  return {
    get size() { return frames.size; },
    run(now = 1000) {
      const pending = [...frames.values()];
      frames.clear();
      for (const callback of pending) callback(now);
    }
  };
}

/* happy-dom has no layout engine, so the resting tile widths the real stylesheets give
 * these controls are modelled here. GLYPH + PER_CHAR + GAP are the collapsed icon box,
 * the label text and the hairline separator; a closed <dialog> is laid out as nothing. */
const GLYPH = 15;
const PER_CHAR = 12.4;
const GAP = 8;

function layoutFixture(window, options = {}) {
  const settings = { narrow: false, ...options };
  const resting = element => {
    if (element.matches('.dialog-header .icon-button')) {
      const host = element.closest('dialog');
      return host && !host.hasAttribute('open') ? 0 : 40;
    }
    if (element.matches('.player-toolbar .player-help-button')) return 27;
    if (element.matches('.player-toolbar .icon-button')) return 32;
    if (element.matches('.feature-pagination .round-control')) return settings.narrow ? 34 : 38;
    return 0;
  };
  const twin = element => (element.classList && element.classList.contains('gi-label') ? element : null);
  const labelBox = face => {
    if (!face) return 0;
    if (face.style.display === 'none') return 0;
    if (face.style.width === 'auto') return face.textContent.length * PER_CHAR + GAP;
    if (/[1-9]/.test(face.style.width)) return parseFloat(face.style.width);
    return 0;
  };
  Object.defineProperty(window.HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get() {
      const width = resting(this);
      if (!width) return 0;
      if (this.dataset.giLive !== '1') return width;
      const face = twin(this.querySelector('.gi-label'));
      if (!face) return width;
      return Math.max(width, GLYPH + labelBox(face));
    }
  });
  const measured = window.Element.prototype.getBoundingClientRect;
  window.Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const box = measured.call(this);
    const face = twin(this);
    if (face) return { ...box, width: labelBox(face), height: 20 };
    return { ...box, width: this.offsetWidth, height: 20 };
  };
  return settings;
}

const MARKUP = `<div class="home-experience"><div class="feature-pagination" aria-label="主题切换">
  <span id="feature-count">01 / 08</span>
  <button class="round-control" data-action="feature-pause" aria-label="暂停自动轮播" aria-pressed="false"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6v12M15 6v12"/></svg></button>
  <button class="round-control" data-action="feature-prev" aria-label="上一个主题"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></button>
  <button class="round-control" data-action="feature-next" aria-label="下一个主题"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>
</div></div>
<div class="player-toolbar" aria-label="播放设置"><div class="player-toolbar-group">
  <button class="button" data-player-action="next" title="下一个视频 (Shift+N)"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>下一个</button>
</div><div class="player-toolbar-group">
  <label class="speed-option"><span>倍速</span><select id="playback-rate" aria-label="播放速度"><option value="1">正常</option></select></label>
  <button class="icon-button" data-player-action="theater" aria-label="切换影院模式" aria-pressed="false" title="影院模式 (T)"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v12H4z"/></svg></button>
  <button class="icon-button" data-player-action="fullscreen" aria-label="全屏播放" title="全屏 (F)"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 15v5h-5"/></svg></button>
  <button class="player-help-button" data-player-action="help" aria-label="查看播放器快捷键" title="播放器快捷键">?</button>
</div></div>
<dialog id="player-help" aria-labelledby="player-help-title"><div class="dialog-header"><h2 id="player-help-title">播放器快捷键</h2><button class="icon-button" data-player-action="close-help" aria-label="关闭"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div></dialog>
<div class="player-toolbar" hidden><div class="player-toolbar-group"><button class="icon-button" data-player-action="ghost" aria-label="折叠区按钮"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4z"/></svg></button></div></div>
<div class="artwork-stage"><button class="round-control artwork-next" data-action="artwork-next" aria-label="下一张图片"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button></div>
<div class="feature-pagination"><button class="round-control" data-action="anonymous"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6v12"/></svg></button></div>`;

const TARGETS = ['theater', 'fullscreen', 'help', 'feature-pause', 'feature-prev', 'feature-next'];

function fixture(options = {}) {
  const window = makeWindow();
  const media = mediaFixture(window, options);
  const frames = frameFixture(window);
  const layout = layoutFixture(window, options);
  window.document.body.innerHTML = MARKUP;
  const pool = () => [...window.document.querySelectorAll(
    '.player-toolbar .icon-button, .player-toolbar .player-help-button, .dialog-header .icon-button, .feature-pagination .round-control')];
  const pristine = {};
  for (const chip of pool()) pristine[chip.dataset.action || chip.dataset.playerAction] = chip.innerHTML;
  window.eval(source);
  const module = window.meTubeGlassIcons;
  const live = () => pool().filter(chip => chip.dataset.giLive === '1');
  const face = chip => chip.querySelector('.gi-label');
  const nameOf = chip => chip.getAttribute('aria-label');
  const keys = list => list.map(chip => chip.dataset.action || chip.dataset.playerAction).sort();
  return { window, module, media, frames, layout, pool, live, face, nameOf, keys, pristine };
}

const labelPx = text => Math.ceil(text.length * PER_CHAR + GAP) + 'px';

/* The tests read the stylesheet as text, so the prose comments come off first. */
const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map(match => ({
    list: match[1].split(',').map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean),
    body: match[2]
  }));

test('both files are hooked in once and in a safe order', () => {
  assert.equal((indexHtml.match(/<link rel="stylesheet" href="static\/css\/glass-icons\.css\?v=gi2">/g) || []).length, 1);
  assert.equal((indexHtml.match(/<script src="static\/js\/glass-icons\.js\?v=gi2" defer>/g) || []).length, 1);
  assert.ok(indexHtml.indexOf('pill-nav.css?v=pill1') < indexHtml.indexOf('glass-icons.css?v=gi2'),
    'glass-icons.css lands after the other React Bits layers');
  assert.ok(indexHtml.indexOf('glass-icons.css?v=gi2') < indexHtml.indexOf('<script src="static/js/music.js'),
    'glass-icons.css is still inside the head stylesheet block');
  // home-cinematic.css pins the spotlight control to 38px at the same specificity, so
  // the only thing that can settle a tie is loading later.
  assert.ok(indexHtml.indexOf('home-cinematic.css?v=home6') < indexHtml.indexOf('glass-icons.css?v=gi2'),
    'glass-icons.css outranks the cinematic home rules by order');
  assert.ok(indexHtml.indexOf('pill-nav.js?v=pill1') < indexHtml.indexOf('glass-icons.js?v=gi2'),
    'glass-icons.js sits with the other self-mounting modules');
  assert.ok(indexHtml.indexOf('glass-icons.js?v=gi2') < indexHtml.indexOf('app.js?v=interact35'),
    'glass-icons.js is loaded before the app so it can observe the first render');
});

test('the paint is keyed off the marker and stays in the three control groups', () => {
  assert.ok(rules.length >= 9, `expected the rules to be spelled out, saw ${rules.length}`);
  const scoped = /^(\.player-toolbar \.(icon-button|player-help-button)\b|\.dialog-header \.icon-button\b|\.feature-pagination \.round-control\b)/;
  for (const rule of rules) {
    for (const line of rule.list) {
      assert.ok(line.includes('[data-gi-live]'), `every rule waits for the marker: ${line}`);
      assert.match(line, scoped, `scoped to the three groups: ${line}`);
    }
  }
  assert.ok(!/@media/.test(rules.map(rule => rule.list.join(',')).join(',')), 'no at-rule leaked into a selector');
  assert.ok(!/\.chips|\.account-menu|notification-panel|scene-picker|video-menu|\.toast|sidebar|\.chip\b/.test(css),
    'the chip bars and panels are not this module');
  assert.ok(!/content:\s*attr\(/.test(css), 'the twin is a real node, not a generated string');
});

test('a collapsed control keeps its own tile and the twin takes no input', () => {
  const head = css.slice(0, css.indexOf('\n}', css.indexOf('white-space: nowrap')));
  assert.match(head, /width: auto;/, 'the tile is free to grow only while marked');
  assert.match(head, /min-width: var\(--gi-tile, 32px\);/, 'and never narrower than the measured tile');
  assert.match(head, /flex: 0 0 auto;/, 'a growing tile must not be squeezed by its toolbar row');
  assert.match(head, /overflow: hidden;/);
  assert.match(head, /border-radius: 999px;/);
  assert.match(head, /white-space: nowrap;/);
  assert.doesNotMatch(head, /height:/, 'the control keeps the height its own stylesheet chose');
  const twin = [...css.matchAll(/\.gi-label \{([^}]*)\}/g)].map(m => m[1]).find(body => /width: 0/.test(body));
  assert.ok(twin, 'the twin starts shut');
  for (const property of ['width: 0', 'opacity: 0', 'overflow: hidden', 'pointer-events: none', 'transform: translateX(-5px)']) {
    assert.ok(twin.includes(property), `twin rests with ${property}`);
  }
  assert.match(twin, /transition: width \.42s var\(--gi-ease\)/, 'the label width is the only thing that moves the tile');
  const separator = [...css.matchAll(/\.gi-label::before \{([^}]*)\}/g)].map(m => m[1]).find(body => /content: ""/.test(body));
  assert.ok(separator, 'a hairline separates glyph from label');
  assert.match(separator, /width: 1px;[\s\S]*margin-inline: 0 7px;/, 'it lives inside the twin, so a shut twin costs nothing');
  assert.match(css, /:hover \.gi-label,[\s\S]*?width: var\(--gi-label, 0px\);/, 'hover opens the twin to the measured width');
});

test('hover and keyboard focus drive the identical paint', () => {
  const pairs = rules.filter(rule => rule.list.some(line => line.includes(':hover')));
  assert.equal(pairs.length, 3, 'the tile paint, the twin opening and the glyph scale are all hover driven');
  for (const rule of pairs) {
    const hovers = rule.list.filter(line => line.includes(':hover'));
    const focused = rule.list.filter(line => line.includes(':focus-visible'));
    assert.equal(focused.length, hovers.length, `every hover needs a keyboard twin: ${rule.list.join(', ')}`);
    assert.deepEqual(hovers.map(line => line.replace(':hover', '')).sort(),
      focused.map(line => line.replace(':focus-visible', '')).sort(),
      `the same control answers pointer and key: ${rule.list.join(', ')}`);
    assert.equal(hovers.length, 4, 'one per control group');
    if (/background|border-color|box-shadow/.test(rule.body)) {
      for (const line of hovers) assert.ok(line.includes(':not(:disabled)'), `a disabled tile stays plain: ${line}`);
    }
  }
  assert.match(css, /\.ui-icon \{\s*transform: scale\(1\.07\);/, 'the glyph settles a hair larger');
});

test('mounting adds a silent twin and leaves the control saying the same thing', () => {
  const page = fixture();
  assert.equal(page.module.version, '1.0.0');
  assert.equal(page.module.isMounted(), true);
  assert.deepEqual(page.keys(page.live()), [...TARGETS].sort(),
    'icon-only controls in the toolbar, the spotlight row and the help header decorate');
  assert.equal(page.pool().filter(chip => chip.dataset.action === 'anonymous').every(chip => !chip.dataset.giLive), true,
    'a control with no aria-label has nothing to show');
  assert.equal(page.pool().filter(chip => chip.dataset.playerAction === 'ghost').every(chip => !chip.dataset.giLive), true,
    'a collapsed toolbar is skipped');
  assert.equal(page.pool().filter(chip => chip.dataset.action === 'artwork-next').every(chip => !chip.dataset.giLive), true,
    'the lightbox arrows overlay the artwork and stay untouched');
  assert.equal(page.pool().filter(chip => chip.classList.contains('button')).length, 0,
    'the word-bearing 下一个 button is not even in the selector');
  for (const chip of page.live()) {
    const key = chip.dataset.action || chip.dataset.playerAction;
    const twin = page.face(chip);
    assert.equal(twin.getAttribute('aria-hidden'), 'true', 'the twin is out of the accessible name');
    assert.equal(twin.textContent, page.nameOf(chip), 'it repeats exactly the label the app set');
    assert.equal(chip.querySelectorAll('.gi-label').length, 1, 'exactly one twin per control');
    assert.equal(chip.innerHTML.replace(twin.outerHTML, ''), page.pristine[key], 'nothing else changed');
  }
  const wordy = page.window.document.querySelector('[data-player-action="next"]');
  assert.ok(wordy.textContent.includes('下一个') && wordy.dataset.giLive === undefined,
    'a control that already shows its words is left alone');
});

test('the resting tile is measured before the marker widens the control', () => {
  const page = fixture();
  const tiles = {};
  for (const chip of page.live()) tiles[chip.dataset.action || chip.dataset.playerAction] = chip.style.getPropertyValue('--gi-tile');
  assert.deepEqual(tiles, {
    theater: '32px', fullscreen: '32px', help: '27px',
    'feature-pause': '38px', 'feature-prev': '38px', 'feature-next': '38px'
  }, 'each group keeps the width its own stylesheet gave it, not a shared fallback');
  const labels = {};
  for (const chip of page.live()) labels[chip.dataset.action || chip.dataset.playerAction] = chip.style.getPropertyValue('--gi-label');
  assert.deepEqual(labels, {
    theater: labelPx('切换影院模式'), fullscreen: labelPx('全屏播放'), help: labelPx('查看播放器快捷键'),
    'feature-pause': labelPx('暂停自动轮播'), 'feature-prev': labelPx('上一个主题'), 'feature-next': labelPx('下一个主题')
  }, 'the twin is measured with its separator so nothing is clipped open');
  assert.ok(Number(labels.help.replace('px', '')) > Number(tiles.help.replace('px', '')),
    'the help label really needs the room the tile does not have');
});

test('a resize re-measures the collapsed tile instead of locking in the grown one', () => {
  const page = fixture();
  const pause = page.live().find(chip => chip.dataset.action === 'feature-pause');
  assert.equal(pause.style.getPropertyValue('--gi-tile'), '38px');
  page.layout.narrow = true;
  page.module.remeasure();
  page.frames.run();
  assert.equal(pause.style.getPropertyValue('--gi-tile'), '34px',
    'the small-screen spotlight tile is picked up, not carried forward');
  assert.equal(pause.style.getPropertyValue('--gi-label'), labelPx('暂停自动轮播'));
  assert.equal(page.frames.size, 0, 'the coalescing frame is drained');
});

test('scanning again changes nothing and a re-render is picked up', async () => {
  const page = fixture();
  const before = page.live().map(chip => chip.innerHTML);
  page.module.refresh();
  page.frames.run();
  assert.deepEqual(page.live().map(chip => chip.innerHTML), before, 'idempotent');
  assert.equal(page.frames.size, 0, 'the coalescing frame is drained');
  const group = page.window.document.querySelectorAll('.player-toolbar > .player-toolbar-group')[1];
  const dropped = group.querySelector('[data-player-action=theater]');
  group.removeChild(dropped);
  group.insertAdjacentHTML('beforeend',
    '<button class="icon-button" data-player-action="loop" aria-label="循环播放"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16"/></svg></button>');
  await page.window.happyDOM.waitUntilComplete();
  page.frames.run();
  const now = page.keys(page.live());
  assert.deepEqual(now, ['feature-next', 'feature-pause', 'feature-prev', 'fullscreen', 'help', 'loop'],
    `the fresh control joins and the dropped one leaves: ${now}`);
  assert.equal(dropped.querySelector('.gi-label'), null, 'a detached control is handed back, not chased');
  assert.equal(dropped.dataset.giLive, undefined);
  assert.equal(page.window.document.querySelectorAll('.gi-label').length, now.length, 'one twin per live control');
  page.module.unmount();
  assert.equal(page.window.document.querySelectorAll('.gi-label').length, 0);
  assert.equal(dropped.getAttribute('style'), null, 'the pruned node never kept a property');
});

test('the twin stays the same node, so the chip is not rebuilt under the pointer', async () => {
  /* The twin says the label out loud, so if its words counted as the control's own text
   * every scan would strip it and the next scan would add it back. In a browser that
   * loop runs once per frame and restarts the tile transition before it can be seen. */
  const page = fixture();
  const bar = page.window.document.querySelector('.feature-pagination');
  const records = [];
  const watcher = new page.window.MutationObserver(list => records.push(...list));
  watcher.observe(bar, { childList: true, subtree: true, attributes: true });
  const twins = page.live().map(chip => page.face(chip));
  const styled = page.live().map(chip => chip.getAttribute('style'));
  for (const round of [1, 2, 3]) {
    page.module.refresh();
    page.frames.run();
    await page.window.happyDOM.waitUntilComplete();
  }
  watcher.disconnect();
  assert.deepEqual(page.live().map(chip => chip.getAttribute('style')), styled, 'no re-measure churn');
  assert.deepEqual(page.live().map(chip => page.face(chip)), twins, 'the twin span survives a scan');
  assert.deepEqual(page.live().map(chip => page.face(chip).textContent),
    ['暂停自动轮播', '上一个主题', '下一个主题', '切换影院模式', '全屏播放', '查看播放器快捷键']);
  const noisy = records.filter(record => record.type === 'attributes'
    ? /gi-live|style/.test(record.attributeName) : true);
  assert.deepEqual(noisy.map(record => `${record.type}:${record.attributeName || ''}`), [],
    `a resting row writes nothing: ${noisy.length} mutations`);
});

test('the spotlight pause swap rebuilds its own twin', () => {
  const page = fixture();
  const pause = page.live().find(chip => chip.dataset.action === 'feature-pause');
  const before = pause.style.getPropertyValue('--gi-label');
  // app.js rewrites this button innerHTML and aria-label on every carousel tick.
  pause.setAttribute('aria-label', '继续自动轮播');
  pause.innerHTML = '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l12 7-12 7z"/></svg>';
  page.module.refresh();
  page.frames.run();
  assert.equal(pause.dataset.giLive, '1', 'the control is still marked live');
  assert.equal(page.face(pause).textContent, '继续自动轮播', 'the twin followed the new name');
  assert.equal(page.face(pause).getAttribute('aria-hidden'), 'true', 'and is still silent');
  assert.equal(pause.children.length, 2, 'the svg and the twin, no duplicates');
  assert.notEqual(pause.style.getPropertyValue('--gi-label'), '', 'the new label is measured');
  assert.equal(pause.style.getPropertyValue('--gi-label'), before, 'same length, so the same width');
  assert.equal(pause.style.getPropertyValue('--gi-tile'), '38px', 'the tile never drifted');
});

test('the help dialog decorates only while the native dialog is open', () => {
  const page = fixture();
  const dialog = page.window.document.getElementById('player-help');
  const close = dialog.querySelector('[data-player-action=close-help]');
  assert.equal(close.dataset.giLive, undefined, 'a closed dialog is display:none, so there is nothing to measure');
  assert.equal(close.innerHTML, page.pristine['close-help']);
  dialog.setAttribute('open', '');
  page.module.refresh();
  page.frames.run();
  assert.equal(close.dataset.giLive, '1', 'the open attribute brings it in');
  assert.equal(close.style.getPropertyValue('--gi-tile'), '40px', 'the dialog header keeps the 40px icon button');
  assert.equal(close.style.getPropertyValue('--gi-label'), labelPx('关闭'));
  assert.equal(page.keys(page.live()).includes('close-help'), true);
  dialog.removeAttribute('open');
  page.module.refresh();
  page.frames.run();
  assert.equal(close.dataset.giLive, undefined, 'closing hands the markup back');
  assert.equal(close.innerHTML, page.pristine['close-help']);
  assert.equal(close.getAttribute('style'), null, 'and takes both custom properties with it');
});

test('unmounting hands the markup back exactly as it was found', () => {
  const page = fixture();
  page.window.document.getElementById('player-help').setAttribute('open', '');
  page.module.refresh();
  page.frames.run();
  page.module.unmount();
  assert.equal(page.module.isMounted(), false);
  for (const chip of page.pool()) {
    const key = chip.dataset.action || chip.dataset.playerAction;
    assert.equal(chip.innerHTML, page.pristine[key], `restored ${key}`);
    assert.ok(!chip.dataset.giLive, 'marker removed');
    assert.equal(chip.getAttribute('style'), null, 'no properties left behind');
  }
  assert.equal(page.window.document.querySelectorAll('.gi-label').length, 0);
  assert.equal(page.live().length, 0);
  page.module.remeasure();
  page.module.refresh();
  page.frames.run();
  assert.equal(page.live().length, 0, 'a mount that was torn down stays down');
  assert.equal(page.frames.size, 0);
});

test('blocked media keeps the DOM pristine and still reacts to changes', () => {
  for (const options of [{ reduced: true }, { coarse: true }]) {
    const page = fixture(options);
    assert.equal(page.module.isMounted(), false, `${JSON.stringify(options)} stays unmounted`);
    assert.equal(page.live().length, 0, 'no twins are added');
    for (const chip of page.pool()) {
      assert.equal(chip.innerHTML, page.pristine[chip.dataset.action || chip.dataset.playerAction], 'control text is untouched');
      assert.equal(chip.getAttribute('style'), null, 'and no properties are written');
    }
    page.media.toggle('reduced-motion', false);
    page.media.toggle('hover: none', false);
    assert.equal(page.module.isMounted(), true, 'a desktop session that starts later still decorates');
    assert.equal(page.keys(page.live()).length, TARGETS.length);
    page.media.toggle('pointer: coarse', true);
    assert.equal(page.module.isMounted(), false, 'and flipping to touch undoes it');
    assert.equal(page.live().length, 0);
    for (const chip of page.pool()) assert.equal(chip.getAttribute('style'), null);
  }
});

test('the stylesheet folds back to the plain control for touch and reduced motion', () => {
  const queries = css.match(/@media [^{]+\{/g).join(' ');
  assert.match(queries, /\(hover: none\)/);
  assert.match(queries, /\(pointer: coarse\)/);
  assert.match(queries, /\(prefers-reduced-motion: reduce\)/);
  const hidden = rules.filter(rule => /display: none;/.test(rule.body));
  assert.equal(hidden.length, 1, 'exactly one thing is hidden in the fallback');
  assert.equal(hidden[0].list.length, 4, 'one per control group');
  for (const line of hidden[0].list) assert.match(line, /\.gi-label$/, `only the twin goes away: ${line}`);
  const rested = rules.filter(rule => /transition: none;/.test(rule.body));
  assert.equal(rested.length, 1, 'one rest-all rule');
  assert.equal(rested[0].list.length, 8, 'the tiles and the glyphs both rest');
  assert.equal(rested[0].list.filter(line => line.endsWith('.ui-icon')).length, 4, 'four groups of glyphs');
  assert.ok(!/width: 0/.test(css.slice(css.lastIndexOf('@media'))), 'hiding beats collapsing, so nothing reserves room');
});

test('every control template the app renders is icon-only and decorates in its own row', () => {
  const hole = '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4z"/></svg>';
  const templates = [...appSource.matchAll(/<button class="(icon-button|player-help-button|round-control)([^"]*)"[^\n]*?<\/button>/g)]
    .map(match => ({
      kind: match[1],
      extra: match[2],
      markup: match[0].replace(/\$\{icon\([^)]*\)\}/g, hole)
    }));
  assert.equal(templates.length, 10, `found ${templates.length} icon control templates`);
  for (const item of templates) {
    const named = item.markup.match(/aria-label="([^"]+)"/);
    assert.ok(named && named[1].length > 1, `${item.kind} ships a name worth showing`);
    const inner = item.markup.slice(item.markup.indexOf('>') + 1, item.markup.lastIndexOf('<'));
    assert.ok(inner.replace(/<[^>]*>/g, '').trim().length <= 1, `${item.kind} shows only a glyph`);
  }
  const artwork = templates.filter(item => /artwork/.test(item.extra) || /artwork-dialog/.test(item.markup));
  assert.equal(artwork.length, 3, 'the lightbox arrows and their close live outside these rows');
  const window = makeWindow();
  layoutFixture(window);
  const put = list => list.map(item => item.markup).join('');
  window.document.body.innerHTML = `<div class="player-toolbar" aria-label="播放设置"><div class="player-toolbar-group">${
    put(templates.filter(item => item.kind !== 'round-control'))}</div></div>`
    + `<div class="feature-pagination" aria-label="主题切换">${
      put(templates.filter(item => item.kind === 'round-control' && /feature-/.test(item.markup)))}</div>`
    + `<div class="artwork-stage">${put(artwork)}</div>`;
  window.eval(source);
  const marked = [...window.document.querySelectorAll('[data-gi-live]')];
  assert.deepEqual(marked.map(chip => chip.getAttribute('aria-label')).sort(),
    ['关闭', '切换影院模式', '查看播放器快捷键', '全屏播放', '下一个主题', '上一个主题', '暂停自动轮播'].sort(),
    'the seven controls in those rows decorate and the lightbox trio does not');
  for (const chip of marked) {
    const twin = chip.querySelector('.gi-label');
    assert.equal(twin.textContent, chip.getAttribute('aria-label'), 'the twin repeats the real name');
    assert.equal(twin.getAttribute('aria-hidden'), 'true', 'without doubling it');
  }
  assert.equal(window.document.querySelectorAll('.artwork-stage [data-gi-live]').length, 0);
});
