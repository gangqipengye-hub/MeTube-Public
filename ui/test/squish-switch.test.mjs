// Contract and runtime tests for the admin account switch (React Bits Squish Switch adaptation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, css, source, appSource] = await Promise.all([
  read('index.html'), read('css/squish-switch.css'), read('js/squish-switch.js'), read('js/app.js')
]);

// The admin cell helpers are lifted out of app.js so the test renders what the table
// really renders, with the page's own escapeHtml.
const escapeDecl = appSource
  .slice(appSource.indexOf('const escapeHtml='), appSource.indexOf('\n', appSource.indexOf('const escapeHtml=')))
  .replace(/\r$/, '')
  .replace('const escapeHtml=', 'var escapeHtml=');
const helpers = appSource.slice(
  appSource.indexOf('function adminRoleCell(u){'),
  appSource.indexOf('function adminPanel(')
);

const TRACK = 62;
const THUMB = 18;
const INSET = 3;
// The distance --ss-travel promises, and the module measures out of the DOM.
const TRAVEL = TRACK - THUMB - INSET * 2;
const rect = (width) => ({
  left: 0, top: 0, right: width, bottom: 24, width, height: 24, x: 0, y: 0
});

function makeWindow({ reduced = false, session = 1, collapsed = false } = {}) {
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
  window.matchMedia = query => ({
    matches: query.includes('reduced-motion') ? reduced : false,
    addEventListener() {},
    removeEventListener() {}
  });
  window.Element.prototype.getBoundingClientRect = function () {
    const classes = this.className || '';
    if (classes.includes('squish-switch__thumb')) return rect(collapsed ? TRACK : THUMB);
    return rect(TRACK);
  };
  const animations = [];
  window.Element.prototype.animate = function (keyframes, options) {
    const entry = { element: this, keyframes, options, cancelled: false };
    entry.cancel = () => { entry.cancelled = true; };
    // One Element.prototype is shared by every fixture window, so a relax timer an
    // earlier test left pending would otherwise log into this test's animation list.
    if (this.ownerDocument && this.ownerDocument.defaultView === window) animations.push(entry);
    return entry;
  };
  // The spring-back drops the preview through the real Web Animations lookup, so the
  // stub has to answer it the way a browser would.
  window.Element.prototype.getAnimations = function () {
    return animations.filter(entry => entry.element === this);
  };
  window.eval(`${escapeDecl}\nvar state = { user: { id: ${session} } };\n${helpers}`);
  window.document.body.innerHTML = '<table><tbody id="rows"></tbody></table>';
  return { window, rows: window.document.getElementById('rows'), animations };
}

function fixture(user, options = {}) {
  const { window, rows, animations } = makeWindow(options);
  // app.js escapes the row's own search attribute too; the test mirrors that or the
  // payload below escapes into the row instead of staying inside the control.
  rows.innerHTML = `<tr data-row data-search="${window.escapeHtml(user.username.toLowerCase())}"><td data-label="状态">${window.adminStatusCell(user)}</td></tr>`;
  window.eval(source);
  const root = rows.querySelector('.squish-switch');
  const thumb = root ? root.querySelector('.squish-switch__thumb') : null;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  return {
    window, root, thumb, animations, sleep,
    on: () => root.hasAttribute('data-on'),
    checked: () => root.getAttribute('aria-checked'),
    text: () => rows.querySelector('.admin-status-label').textContent,
    cell: () => rows.querySelector('td').innerHTML
  };
}

const ON = { id: 4, username: 'lihuan', role: 'USER', enabled: true };
const OFF = { id: 6, username: 'wangfang', role: 'USER', enabled: false };

test('the switch is hooked in once and ahead of the app', () => {
  assert.equal((indexHtml.match(/<link rel="stylesheet" href="static\/css\/squish-switch\.css\?v=squish1">/g) || []).length, 1);
  assert.equal((indexHtml.match(/<script src="static\/js\/squish-switch\.js\?v=squish1" defer>/g) || []).length, 1);
  assert.ok(indexHtml.indexOf('rubber-segment.css?v=segment1') < indexHtml.indexOf('squish-switch.css?v=squish1'));
  assert.ok(indexHtml.indexOf('squish-switch.css?v=squish1') < indexHtml.indexOf('<script src="static/js/music.js'));
  assert.ok(indexHtml.indexOf('squish-switch.js?v=squish1') < indexHtml.indexOf('app.js?v=interact35'));
});

test('app.js put the switch in the status column without touching the row contract', () => {
  assert.ok(helpers.length > 400, 'both admin cell helpers are still one block');
  assert.match(appSource, /<td data-label="状态">\$\{adminStatusCell\(u\)\}<\/td>/);
  assert.doesNotMatch(appSource, /<td data-label="状态"><span class="admin-chip/);
  assert.match(appSource, /data-action="user-toggle" data-id="\$\{u\.id\}" data-role="\$\{u\.role\}" data-enabled="\$\{u\.enabled\}"/,
    'the menu item still hands over the values the action reads back');
  assert.match(appSource, /const enabled=action==='user-toggle'\?button\.dataset\.enabled!=='true':button\.dataset\.enabled==='true';/,
    'the action inverts the state the row was rendered with');
  assert.match(appSource, /if\(action==='user-toggle'\|\|action==='user-role'\)\{[^\n]+await confirmedMutation\(button,[^\n]+api\(`\/admin\/users\/\$\{id\}`,json\('PUT',\{role,enabled\}\),current\)/,
    'the click still routes into the confirmation the page already had');
  assert.match(appSource, /if\(!await confirmAction\(title,message,button\)\|\|!current\(\)\)return;/, 'the shared mutation still requires confirmation and current scope');
});

test('the template renders a real switch whose accessible state is the server truth', () => {
  const page = fixture(ON);
  assert.equal(page.root.getAttribute('role'), 'switch');
  assert.equal(page.checked(), 'true');
  assert.equal(page.on(), true);
  assert.equal(page.root.getAttribute('aria-label'), 'lihuan 的账号状态');
  assert.equal(page.root.dataset.action, 'user-toggle');
  assert.equal(page.root.dataset.enabled, 'true');
  assert.equal(page.root.dataset.role, 'USER');
  assert.equal(page.text(), '正常', 'the words beside the switch are not part of the preview');

  const off = fixture(OFF);
  assert.equal(off.checked(), 'false');
  assert.equal(off.on(), false, 'an off row simply carries no data-on marker');
  assert.equal(off.text(), '已停用');
});

test('the account doing the viewing keeps the read-only chip', () => {
  const page = fixture({ id: 1, username: 'admin', role: 'ADMIN', enabled: true }, { session: 1 });
  assert.equal(page.root, null, 'no control at all for yourself');
  assert.match(page.cell(), /admin-chip is-on/);
  assert.doesNotMatch(page.cell(), /data-action/, 'and nothing a click could turn into an update');
});

test('a username cannot break out of the label', () => {
  const payload = { id: 9, username: '"><img src=x onerror=alert(1)>', role: 'USER', enabled: true };
  const page = fixture(payload);
  assert.equal(page.root.getAttribute('aria-label'), '"><img src=x onerror=alert(1)> 的账号状态',
    'the payload stays one attribute value, quotes and all');
  assert.equal(page.window.document.querySelectorAll('img').length, 0, 'it never became an element');
  assert.equal(page.window.document.querySelectorAll('.squish-switch__thumb').length, 1, 'and the switch still has exactly one thumb');
});

test('flipping off previews the squash against the far wall and springs back', async () => {
  const page = fixture(ON);
  page.root.click();
  assert.equal(page.root.dataset.peek, 'off');
  assert.equal(page.checked(), 'true', 'the accessible state never claims an update that has not happened');
  assert.equal(page.thumb.style.transformOrigin, 'right center', 'the thumb leaves the wall it is pressed against');
  const frames = page.animations[0].keyframes;
  assert.equal(frames.length, 4, 'travel, stretch, squash, settle');
  assert.equal(frames[0].transform, `translate3d(${TRAVEL}px, 0, 0) scale(1, 1)`);
  assert.equal(frames[1].offset, 0.45);
  assert.equal(frames[2].offset, 0.8);
  assert.equal(frames[3].transform, 'translate3d(0px, 0, 0) scale(1, 1)');
  assert.equal(page.animations[0].options.duration, 460);
  assert.equal(page.animations[0].options.fill, 'forwards');
  await page.sleep(1000);
  assert.equal(page.root.dataset.peek, undefined, 'nothing was confirmed, so the thumb springs back');
  assert.equal(page.animations.length, 2, 'the spring-back is animated too');
  assert.equal(page.animations[0].cancelled, true, 'the preview is dropped, not left under the new run');
  assert.equal(page.thumb.style.transformOrigin, 'left center');
});

test('flipping on travels the other way', () => {
  const page = fixture(OFF);
  page.root.click();
  assert.equal(page.root.dataset.peek, 'on');
  assert.equal(page.checked(), 'false');
  assert.equal(page.text(), '已停用');
  assert.equal(page.thumb.style.transformOrigin, 'left center');
  const frames = page.animations[0].keyframes;
  assert.equal(frames[0].transform, 'translate3d(0px, 0, 0) scale(1, 1)');
  assert.equal(frames[2].transform, `translate3d(${TRAVEL}px, 0, 0) scaleX(.82) scaleY(1.14)`,
    'the thumb squashes where it hits the far wall');
});

test('a row that agrees with the preview keeps it, a replaced row is left alone', async () => {
  const page = fixture(OFF);
  page.root.click();
  page.root.setAttribute('data-on', '');
  await page.sleep(1000);
  assert.equal(page.root.dataset.peek, 'on', 'the preview became the truth, so it stays put');
  assert.equal(page.animations.length, 1);

  const stale = fixture(ON);
  stale.root.click();
  stale.root.closest('tr').remove();
  await stale.sleep(1000);
  assert.equal(stale.animations.length, 1, 'the detached switch is not worth animating, the fresh row renders correctly');
  assert.equal(stale.root.dataset.peek, 'off');
});

test('a disabled switch and the label beside it swallow the click', () => {
  const page = fixture(ON);
  page.root.setAttribute('aria-disabled', 'true');
  page.root.click();
  assert.equal(page.animations.length, 0);
  assert.equal(page.root.dataset.peek, undefined);

  const other = fixture(ON);
  other.window.document.querySelector('.admin-status-label').click();
  assert.equal(other.animations.length, 0, 'only the button itself is the control');
});

test('the thumb only animates when the CSS gave it somewhere to go', () => {
  const page = fixture(ON, { collapsed: true });
  page.root.click();
  assert.equal(page.animations.length, 0, 'a zero travel is not worth a stretch');
  assert.equal(page.root.dataset.peek, 'off', 'the peek marker still drives the CSS-only state');
  const reduced = fixture(ON, { reduced: true });
  reduced.root.click();
  assert.equal(reduced.animations.length, 0);
  assert.equal(reduced.root.dataset.peek, 'off', 'and the stylesheet takes over the move');
});

test('the public entry point agrees with the click and the module registers once', () => {
  const page = fixture(OFF);
  page.window.eval(source);
  assert.equal(typeof page.window.meTubeSquishSwitch.peek, 'function');
  page.window.meTubeSquishSwitch.peek(page.root, true);
  assert.equal(page.animations.length, 1, 'the re-evaluated module added no second listener');
  assert.equal(page.root.dataset.peek, 'on');
});

test('the stylesheet keeps the thumb inside the track and the hit area past it', () => {
  assert.match(css, /--ss-w: 62px;\s*--ss-h: 24px;\s*--ss-inset: 3px;\s*--ss-thumb: 18px;/);
  assert.match(css, /--ss-travel: calc\(var\(--ss-w\) - var\(--ss-thumb\) - var\(--ss-inset\) \* 2\);/);
  assert.match(css, /\.squish-switch::after \{\s*content: "";\s*position: absolute;\s*inset: -8px;\s*\}/,
    'the tap target reaches past the 24px track');
  assert.match(css, /\.squish-switch\[data-on\]:not\(\[data-peek\]\) \.squish-switch__thumb,\s*\.squish-switch\[data-peek="on"\] \.squish-switch__thumb \{\s*transform: translateX\(var\(--ss-travel\)\);/,
    'a settled row and a preview share one rule');
  assert.match(css, /\.squish-switch\[data-peek="off"\] \.squish-switch__thumb \{\s*transform: translateX\(0\);/,
    'a preview of off wins over the data-on it is still carrying');
  assert.match(css, /--ss-track-on: linear-gradient\(180deg, rgba\(46, 200, 218, \.55\)/,
    'the on track stays in the calm blue-green field');
  assert.match(css, /\.squish-switch:focus-visible \{\s*outline: 2px solid #2ec8da;/);
  assert.match(css, /\.squish-switch\[aria-disabled="true"\] \{\s*opacity: \.5;\s*pointer-events: none;\s*\}/);
  assert.match(css, /\.admin-status-label \{/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.squish-switch__track,\s*\.squish-switch__thumb \{\s*transition: none;/);
});

test('the module owns the official squish shape', () => {
  assert.match(source, /https:\/\/www\.reactbits\.dev\/micro\/squish-switch/);
  assert.match(source, /if \(window\.meTubeSquishSwitch\) return;/);
  assert.match(source, /const EASE = 'cubic-bezier\(0\.23, 1, 0\.32, 1\)';\s*const FLIP_MS = 460, RELAX_MS = 900;/);
  assert.match(source, /scaleX\(1\.16\) scaleY\(\.9\)/);
  assert.match(source, /scaleX\(\.82\) scaleY\(1\.14\)/);
  assert.match(source, /const truth = el\.hasAttribute\('data-on'\);/);
  assert.match(source, /if \(!el\.isConnected \|\| el\.hasAttribute\('data-on'\) === next\) return;/,
    'the spring-back is skipped once the row agrees with the preview');
  assert.doesNotMatch(source, /fetch\(|api\(/, 'the module never talks to the server itself');
});
