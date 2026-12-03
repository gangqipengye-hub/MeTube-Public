// Contract and runtime tests for the pill nav hover (React Bits Pill Nav adaptation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, css, source, appSource] = await Promise.all([
  read('index.html'), read('css/pill-nav.css'), read('js/pill-nav.js'), read('js/app.js')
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

const MARKUP = `<nav class="discovery-filters"><div class="chips" data-chip-group="home">
  <a class="chip active" aria-current="page" href="#home">全部</a>
  <a class="chip" href="#c-7">音乐</a>
  <a class="chip" href="#c-8">旅行</a>
</div></nav>
<div class="admin-tabs"><a class="chip" href="#admin?tab=overview">系统统计</a></div>
<div class="chips" hidden><a class="chip" href="#hidden">折叠区</a></div>
<div class="chips"><a class="chip" href="#rich"><i aria-hidden="true"></i>带图标</a><a class="chip" href="#blank">  </a></div>`;

function fixture(options = {}) {
  const window = makeWindow();
  const media = mediaFixture(window, options);
  const frames = frameFixture(window);
  window.document.body.innerHTML = MARKUP;
  const pristine = {};
  for (const chip of window.document.querySelectorAll('a.chip')) pristine[chip.getAttribute('href')] = chip.innerHTML;
  window.eval(source);
  const module = window.meTubePillNav;
  const chips = [...window.document.querySelectorAll('a.chip')];
  const live = () => chips.filter(chip => chip.dataset.pnLive === '1');
  const face = chip => chip.querySelector('.pn-face');
  const alt = chip => chip.querySelector('.pn-face-alt');
  const name = chip => face(chip) ? face(chip).textContent : chip.textContent;
  return { window, module, media, frames, chips, live, face, alt, name, pristine };
}

test('both files are hooked in once and in a safe order', () => {
  assert.equal((indexHtml.match(/<link rel="stylesheet" href="static\/css\/pill-nav\.css\?v=pill1">/g) || []).length, 1);
  assert.equal((indexHtml.match(/<script src="static\/js\/pill-nav\.js\?v=pill1" defer>/g) || []).length, 1);
  assert.ok(indexHtml.indexOf('stagger-menu.css?v=stagger1') < indexHtml.indexOf('pill-nav.css?v=pill1'),
    'pill-nav.css lands after the other React Bits layers');
  assert.ok(indexHtml.indexOf('pill-nav.css?v=pill1') < indexHtml.indexOf('<script src="static/js/music.js'),
    'pill-nav.css is still inside the head stylesheet block');
  assert.ok(indexHtml.indexOf('curved-input.js?v=curve5') < indexHtml.indexOf('pill-nav.js?v=pill1'),
    'pill-nav.js sits with the other self-mounting modules');
  assert.ok(indexHtml.indexOf('pill-nav.js?v=pill1') < indexHtml.indexOf('app.js?v=interact35'),
    'pill-nav.js is loaded before the app so it can observe the first render');
});

test('the paint is keyed off the marker, so an undecorated chip is left alone', () => {
  const selectors = [...css.matchAll(/(^|[}\n])([^\n{}]+)\{/gm)].map(m => m[2].trim())
    .filter(line => line && !line.startsWith('@'));
  assert.ok(selectors.length >= 11, `expected the rules to be spelled out, saw ${selectors.length}`);
  for (const line of selectors) {
    assert.ok(line.includes('[data-pn-live]'), `every rule waits for the marker: ${line}`);
    if (!line.startsWith('a.chip')) {
      assert.match(line, /^(\.chips|\.admin-tabs) > a\.chip/, `scoped to the two chip groups: ${line}`);
    }
  }
  assert.ok(!/\.chip\.active|\.chip:hover\s*\{[^}]*background/.test(css), 'the theme keeps ownership of chip colour');
  assert.ok(!/notification-panel|scene-picker|video-menu|\.toast/.test(css), 'untouched neighbours');
});

test('the fill is a circle anchored at the chip bottom edge and never takes input', () => {
  const block = css.match(/::before \{([^}]*)\}/)[1];
  const props = Object.fromEntries(block.split(';').map(line => line.trim())
    .filter(Boolean).map(decl => decl.split(/:\s*/)));
  assert.equal(props.content, '""', 'a real pseudo element');
  assert.equal(props.position, 'absolute');
  assert.equal(props.top, '100%', 'the disc starts below the label, so it reads as rising');
  assert.equal(props.left, '50%');
  assert.equal(props.translate, '-50% -50%', 'its centre sits on the bottom edge');
  assert.equal(props['aspect-ratio'], '1', 'a true circle, not a stretched ellipse');
  assert.equal(props['border-radius'], '50%');
  assert.equal(props['z-index'], '-1', 'behind the label but above the chip background');
  assert.equal(props['pointer-events'], 'none');
  assert.equal(props.transform, 'scale(0)', 'collapsed until the pointer arrives');
  assert.match(block, /transition: transform/, 'only the transform animates');
  assert.match(css, /:hover::before[\s\S]*transform: scale\(1\)/, 'hover expands it');
  const fill = Number(css.match(/--pn-fill: (\d+)%/)[1]) / 100;
  // Widest coverage needed: the top corners of the tallest supported chip.
  const worst = Math.hypot(21.5, 34);
  assert.ok(fill * 43 / 2 > worst, `the disc must reach the corners of the narrowest chip (${worst.toFixed(1)}px)`);
});

test('the label rolls out and the ink twin rolls in by the same distance', () => {
  const roll = css.match(/--pn-roll: ([\d.]+)em/);
  assert.ok(roll, 'the roll distance is font-relative, so both chip sizes clear the box');
  assert.ok(Number(roll[1]) >= 2, `${roll[1]}em must carry a full label plus half the chip`);
  assert.match(css, /\.pn-face \{\s*transition: transform/, 'the base face rides on a transition');
  assert.match(css, /\.pn-face-alt \{[\s\S]*transform: translateY\(var\(--pn-roll\)\)/, 'the twin waits below');
  assert.match(css, /:hover \.pn-face,\r?\n[^\n]*focus-visible \.pn-face \{\s*transform: translateY\(calc\(var\(--pn-roll\) \* -1\)\)/,
    'hover rolls the base face up');
  assert.match(css, /:hover \.pn-face-alt,[\s\S]*transform: translateY\(0\)/, 'and the twin home');
  const altBlock = [...css.matchAll(/\.pn-face-alt \{([^}]*)\}/g)].map(m => m[1]).find(body => /position: absolute/.test(body));
  assert.ok(altBlock, 'the twin is laid over the chip');
  assert.match(altBlock, /inset: 0/);
  assert.match(altBlock, /pointer-events: none/, 'the duplicate label must not steal the click');
  assert.match(altBlock, /justify-content: center/);
});

test('the effect never owns visibility and never blocks the link', () => {
  const main = css.slice(0, css.indexOf('@media'));
  assert.ok(!/visibility/.test(main), 'no visibility juggling');
  assert.ok(!/display: none/.test(main), 'nothing is hidden while the pointer is away');
  assert.ok(!/pointer-events: auto/.test(css), 'input keeps flowing to the <a>');
  assert.ok(!/user-select/.test(css), 'the label stays selectable');
  const overflow = [...main.matchAll(/overflow: ([^;]+);/g)].map(m => m[1]);
  assert.ok(overflow.length && overflow.every(value => value === 'hidden'),
    'clipping happens on the chip itself, nowhere else');
  const animated = [...main.matchAll(/transition: ([^;]+);/g)].map(m => m[1]);
  assert.ok(animated.length >= 3 && animated.every(decl => /^transform\b/.test(decl.trim())),
    'transform-only transitions, no layout thrash');
});

test('touch, coarse pointers and reduced motion leave the plain chip', () => {
  const queries = css.match(/@media [^{]+\{/g).join(' ');
  assert.match(queries, /\(hover: none\)/);
  assert.match(queries, /\(pointer: coarse\)/);
  assert.match(queries, /\(prefers-reduced-motion: reduce\)/);
  const block = css.slice(css.lastIndexOf('@media'));
  assert.match(block, /::before \{ content: none; \}/, 'no disc at all');
  assert.match(block, /\.pn-face-alt \{ display: none; \}/, 'no second label stacked on the first');
  assert.equal((block.match(/transition: none/g) || []).length, 1, 'faces rest where they are');
  assert.match(block, /\.pn-face,\r?\n[^}]*\.pn-face-alt \{ transition: none; \}/);
});

test('mounting wraps the label without changing what the link says', () => {
  const page = fixture();
  assert.equal(page.module.version, '1.0.0');
  assert.equal(page.module.isMounted(), true);
  const labels = page.live().map(chip => chip.getAttribute('href'));
  assert.deepEqual(labels, ['#home', '#c-7', '#c-8', '#admin?tab=overview'],
    'text-only chips in both groups are wrapped; hidden bars, icon chips and blanks are not');
  for (const chip of page.live()) {
    const original = page.pristine[chip.getAttribute('href')];
    assert.equal(chip.children.length, 2, 'one face plus one aria-hidden twin');
    assert.equal(page.alt(chip).getAttribute('aria-hidden'), 'true', 'the twin is out of the name');
    assert.equal(page.name(chip), original.trim(), 'the link still reads exactly the same');
    assert.equal(chip.getAttribute('aria-current'), page.name(chip) === '全部' ? 'page' : null,
      'the marker survives the rewrap');
    assert.ok(chip.hash.length, 'the href the router needs is untouched');
  }
  assert.equal(page.chips.filter(chip => !chip.dataset.pnLive && chip.getAttribute('href') === '#blank').length, 1);
});

test('scanning again changes nothing and a re-render is picked up', async () => {
  const page = fixture();
  const before = page.live().map(chip => chip.innerHTML);
  page.module.refresh();
  page.frames.run();
  assert.deepEqual(page.live().map(chip => chip.innerHTML), before, 'idempotent');
  assert.equal(page.frames.size, 0, 'the coalescing frame is drained');
  const bar = page.window.document.querySelector('.discovery-filters .chips');
  const stale = [...bar.querySelectorAll('a.chip[data-pn-live]')];
  bar.innerHTML = '<a class="chip" href="#c-1">新分类</a><a class="chip" href="#c-2">另一个</a>';
  await page.window.happyDOM.waitUntilComplete();
  page.frames.run();
  const liveNow = [...page.window.document.querySelectorAll('a.chip[data-pn-live]')];
  assert.deepEqual(liveNow.map(chip => page.name(chip)), ['新分类', '另一个', '系统统计'],
    'the fresh chips are wrapped and the removed bar is not');
  assert.equal(stale.every(chip => !chip.isConnected), true, 'the old nodes really left the page');
  page.module.unmount();
  const admin = page.window.document.querySelector('.admin-tabs a.chip');
  assert.equal(admin.innerHTML, '系统统计', 'the chip that survived the re-render is handed back clean');
  // The dropped bar is out of the document, so the registry pruned it instead of chasing it.
  assert.equal(stale.filter(chip => chip.children.length === 2).length, stale.length,
    'detached chips keep their wrappers but are no longer tracked');
  assert.equal(page.window.document.querySelectorAll('.pn-face, .pn-face-alt').length, 0,
    'unmount clears every wrapper that is still on the page');
  assert.equal(stale.filter(chip => chip.querySelector('.pn-face-alt')).length, stale.length,
    'the dropped nodes keep their wrappers but are no longer tracked, so unmount leaves them alone');
});

test('unmounting hands the markup back exactly as it was found', () => {
  const page = fixture();
  page.module.unmount();
  assert.equal(page.module.isMounted(), false);
  for (const chip of page.chips) {
    assert.equal(chip.innerHTML, page.pristine[chip.getAttribute('href')], `restored ${chip.getAttribute('href')}`);
    assert.ok(!chip.dataset.pnLive, 'marker removed');
  }
  assert.equal(page.live().length, 0);
  page.module.refresh();
  page.frames.run();
  assert.equal(page.live().length, 0, 'a mount that was torn down stays down');
  assert.equal(page.frames.size, 0);
});

test('chips that leave with an old render are dropped from the registry, not chased', () => {
  const page = fixture();
  const bar = page.window.document.querySelector('.discovery-filters .chips');
  const gone = bar.querySelector('a.chip[href="#c-7"]');
  bar.removeChild(gone);
  page.module.refresh();
  page.frames.run();
  page.module.unmount();
  assert.equal(gone.children.length, 2, 'the detached node keeps its wrapper but is no longer tracked');
  assert.equal(gone.querySelector('.pn-face-alt').getAttribute('aria-hidden'), 'true');
  const stillMarked = page.chips.filter(chip => chip.dataset.pnLive === '1');
  assert.deepEqual(stillMarked, [gone], 'every chip still on the page was handed back');
  for (const chip of page.chips) {
    if (chip === gone) continue;
    assert.equal(chip.innerHTML, page.pristine[chip.getAttribute('href')], 'restored');
  }
});

test('blocked media keeps the DOM pristine and still reacts to changes', () => {
  for (const options of [{ reduced: true }, { coarse: true }]) {
    const page = fixture(options);
    assert.equal(page.module.isMounted(), false, `${JSON.stringify(options)} stays unmounted`);
    assert.equal(page.live().length, 0, 'no wrappers are added');
    for (const chip of page.chips) {
      assert.equal(chip.innerHTML, page.pristine[chip.getAttribute('href')], 'chip text is untouched');
      assert.equal(chip.children.length, chip.getAttribute('href') === '#rich' ? 1 : 0);
    }
    page.media.toggle('reduced-motion', false);
    page.media.toggle('hover: none', false);
    assert.equal(page.module.isMounted(), true, 'a desktop session that starts later still decorates');
    assert.equal(page.live().length, 4);
    page.media.toggle('pointer: coarse', true);
    assert.equal(page.module.isMounted(), false, 'and flipping to touch undoes it');
    assert.equal(page.live().length, 0);
    for (const chip of page.chips) assert.equal(chip.innerHTML, page.pristine[chip.getAttribute('href')]);
  }
});

test('every chip template in the app is a text-only link the module can wrap', () => {
  const templates = [
    ...appSource.matchAll(/<a class="chip [^"]*"[^>]*>([^<]*)<\/a>/g),
    ...appSource.matchAll(/<a class="chip" href="[^"]*">([^<]*)<\/a>/g)
  ].map(match => match[1]);
  assert.ok(templates.length >= 7, `found ${templates.length} chip templates`);
  for (const label of templates) {
    assert.ok(label.trim().length, 'no empty labels');
    assert.ok(!/</.test(label), 'no markup nested inside a chip');
  }
  const groups = [...appSource.matchAll(/<div class="(chips|admin-tabs)[^"]*"[^>]*>/g)].map(m => m[1]);
  assert.ok(groups.includes('chips') && groups.includes('admin-tabs'), 'both group classes really exist');
  const window = makeWindow();
  window.document.body.innerHTML = `<div class="chips">${templates.slice(0, 6).map((label, index) =>
    `<a class="chip" href="#c-${index}">${label}</a>`).join('')}</div>`;
  window.eval(source);
  assert.equal(window.document.querySelectorAll('a.chip[data-pn-live]').length, 6, 'real labels all decorate');
});
