// Contract and runtime tests for the admin role segment (React Bits Rubber Segment adaptation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, css, source, appSource] = await Promise.all([
  read('index.html'), read('css/rubber-segment.css'), read('js/rubber-segment.js'), read('js/app.js')
]);

// The two admin cell helpers are lifted out of app.js so the test renders what the
// table really renders, with the page's own escapeHtml.
const escapeStart = appSource.indexOf('const escapeHtml=');
const escapeDecl = appSource
  .slice(escapeStart, appSource.indexOf('\n', escapeStart))
  .replace(/\r$/, '')
  .replace('const escapeHtml=', 'var escapeHtml=');
const helperStart = appSource.indexOf('function adminRoleCell(u){');
const helpers = appSource.slice(helperStart, appSource.indexOf('function adminPanel('));

const ROOT_WIDTH = 62;
const INSET = 3;
const ITEM = (ROOT_WIDTH - INSET * 2) / 2;
const rect = (left, width) => ({
  left, top: 0, right: left + width, bottom: 24, width, height: 24, x: left, y: 0
});

function makeWindow({ reduced = false, session = 1 } = {}) {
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
    if (classes.includes('rubber-segment__item')) {
      const items = [...this.parentElement.querySelectorAll('.rubber-segment__item')];
      return rect(INSET + items.indexOf(this) * ITEM, ITEM);
    }
    return rect(0, ROOT_WIDTH);
  };
  const animations = [];
  window.Element.prototype.animate = function (keyframes, options) {
    const control = { cancelled: false, element: this, keyframes, options };
    control.cancel = () => { control.cancelled = true; };
    // One Element.prototype is shared by every fixture window, so a relax timer an
    // earlier test left pending would otherwise log into this test's animation list.
    if (this.ownerDocument && this.ownerDocument.defaultView === window) animations.push(control);
    return control;
  };
  window.eval(`${escapeDecl}\nvar state = { user: { id: ${session} } };\n${helpers}`);
  window.document.body.innerHTML = '<table><tbody id="rows"></tbody></table>';
  const rows = window.document.getElementById('rows');
  return { window, rows, animations };
}

function fixture(user, options = {}) {
  const { window, rows, animations } = makeWindow(options);
  rows.innerHTML = `<tr data-row data-search="${user.username.toLowerCase()}" data-role="${user.role}" data-enabled="${user.enabled}"><td data-label="角色">${window.adminRoleCell(user)}</td></tr>`;
  window.eval(source);
  const root = rows.querySelector('.rubber-segment');
  const items = () => [...root.querySelectorAll('.rubber-segment__item')];
  const pill = root ? root.querySelector('.rubber-segment__pill') : null;
  const lit = () => items().map(item => item.dataset.lit === 'true');
  const focused = () => items().indexOf(window.document.activeElement);
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  return {
    window, root, items, lit, focused, pill, animations, sleep,
    cell: () => rows.querySelector('td').innerHTML,
    truth: () => Number(root.dataset.active)
  };
}

const USER = { id: 4, username: 'lihuan', role: 'USER', enabled: true };
const ADMIN = { id: 5, username: 'zhang', role: 'ADMIN', enabled: true };

test('the segment is hooked in once and ahead of the app', () => {
  assert.equal((indexHtml.match(/<link rel="stylesheet" href="static\/css\/rubber-segment\.css\?v=segment1">/g) || []).length, 1);
  assert.equal((indexHtml.match(/<script src="static\/js\/rubber-segment\.js\?v=segment1" defer>/g) || []).length, 1);
  assert.ok(indexHtml.indexOf('stepper.css?v=stepper3') < indexHtml.indexOf('rubber-segment.css?v=segment1'));
  assert.ok(indexHtml.indexOf('rubber-segment.css?v=segment1') < indexHtml.indexOf('<script src="static/js/music.js'));
  assert.ok(indexHtml.indexOf('rubber-segment.js?v=segment1') < indexHtml.indexOf('app.js?v=interact35'));
});

test('app.js swapped the role chip for the segment without touching the row contract', () => {
  assert.ok(helpers.length > 200, 'the admin helpers are still one block');
  assert.match(appSource, /<td data-label="角色">\$\{adminRoleCell\(u\)\}<\/td>/);
  assert.doesNotMatch(appSource, /<td data-label="角色"><span class="admin-chip/);
  assert.match(appSource, /if\(action==='user-toggle'\|\|action==='user-role'\)\{[^\n]+await confirmedMutation\(button,[^\n]+api\(`\/admin\/users\/\$\{id\}`,json\('PUT',\{role,enabled\}\),current\)/,
    'the click still routes into the confirmation the page already had');
  assert.match(appSource, /if\(!await confirmAction\(title,message,button\)\|\|!current\(\)\)return;/, 'the shared mutation still requires confirmation and current scope');
  assert.match(appSource, /const role=action==='user-role'\?\(button\.dataset\.role==='ADMIN'\?'USER':'ADMIN'\):button\.dataset\.role;/,
    'the action toggles from the role the row was rendered with');
  assert.match(appSource, /await api\(`\/admin\/users\/\$\{id\}`,json\('PUT',\{role,enabled\}\),current\);if\(!current\(\)\)return;toast\('用户已更新'\);render\(\);/);
});

test('the template renders a radiogroup with one live option and one dead one', () => {
  const page = fixture(USER);
  assert.equal(page.root.getAttribute('role'), 'radiogroup');
  assert.equal(page.root.dataset.active, '0');
  assert.deepEqual(page.items().map(item => item.textContent), ['普通用户', '管理员']);
  assert.deepEqual(page.items().map(item => item.getAttribute('aria-checked')), ['true', 'false']);
  assert.deepEqual(page.items().map(item => item.getAttribute('tabindex')), ['0', '-1']);
  assert.deepEqual(page.lit(), [true, false]);
  assert.deepEqual(page.items().map(item => item.dataset.action), [undefined, 'user-role']);
  assert.equal(page.items()[1].dataset.id, '4');
  assert.equal(page.items()[1].dataset.role, 'USER', 'the row hands the current role over, the action toggles it');
  assert.equal(page.items()[1].dataset.enabled, 'true');
  assert.match(page.root.getAttribute('aria-label'), /lihuan 的角色/);
  assert.deepEqual(page.truth(), 0);

  const admin = fixture(ADMIN);
  assert.equal(admin.root.dataset.active, '1');
  assert.deepEqual(admin.lit(), [false, true]);
  assert.deepEqual(admin.items().map(item => item.dataset.action), ['user-role', undefined]);
});

test('the admin viewing their own row keeps the read-only chip', () => {
  const page = fixture({ id: 1, username: 'me', role: 'ADMIN', enabled: true }, { session: 1 });
  assert.equal(page.root, null, 'no control at all for yourself');
  assert.match(page.cell(), /admin-chip is-admin/, 'the chip the table had before');
});

test('a username cannot break out of the label', () => {
  const payload = { id: 9, username: '<img src=x onerror=alert(1)>', role: 'USER', enabled: true };
  const page = fixture(payload);
  assert.equal(page.root.getAttribute('aria-label'), '<img src=x onerror=alert(1)> 的角色',
    'the payload stays a single attribute value, quotes and all');
  assert.equal(page.root.getAttribute('src'), null, 'it never became an attribute of the segment');
  assert.equal(page.window.document.querySelectorAll('img').length, 0, 'it never became an element');
  assert.equal(page.items().length, 2, 'and the segment still renders two options');
});

test('picking the other role previews the travel and rests on the truth', async () => {
  const page = fixture(USER);
  page.items()[1].click();
  assert.equal(page.root.dataset.peek, '1', 'the peek marker drives the pill while the request is open');
  assert.deepEqual(page.lit(), [false, true], 'the label that was picked reads as lit');
  assert.equal(page.animations.length, 1, 'one travel animation on the pill');
  const frames = page.animations[0].keyframes;
  assert.equal(frames.length, 4, 'stretch, overshoot, settle');
  assert.equal(frames[0].left, '3px');
  assert.equal(frames[1].left, '3px', 'the leading edge only starts moving after the dilate');
  assert.equal(frames[3].left, `${INSET + ITEM}px`, 'the destination is the picked item');
  assert.equal(page.animations[0].options.duration, 520);
  assert.equal(page.pill.style.left, `${INSET + ITEM}px`, 'inline ends exactly where the stylesheet parks it');
  assert.equal(page.pill.style.width, `${ITEM}px`);
  await page.sleep(1000);
  assert.equal(page.root.dataset.peek, undefined, 'nothing was confirmed, so the pill relaxes back');
  assert.equal(page.pill.style.left, '');
  assert.deepEqual(page.lit(), [true, false]);
});

test('a re-rendered row is never relaxed, because the new row carries the truth', async () => {
  const page = fixture(USER);
  page.items()[1].click();
  const stale = page.root;
  stale.closest('tr').remove();
  await page.sleep(1000);
  assert.equal(stale.dataset.peek, '1', 'the detached segment is left alone, the fresh row renders correctly');
  assert.equal(stale.querySelector('.rubber-segment__pill').style.left, '31px');
});

test('choosing the role the user already has does nothing', () => {
  const page = fixture(USER);
  page.items()[0].click();
  assert.equal(page.root.dataset.peek, undefined);
  assert.equal(page.animations.length, 0);
  page.window.meTubeRubberSegment.select(page.root, 0);
  assert.equal(page.animations.length, 0, 'the public entry point agrees with the click path');
});

test('a disabled row swallows the click', () => {
  const page = fixture(USER);
  page.root.setAttribute('aria-disabled', 'true');
  page.items()[1].click();
  assert.equal(page.animations.length, 0);
  assert.equal(page.root.dataset.peek, undefined);
});

test('arrows move the roving tab stop and only change the role on a real option', () => {
  const page = fixture(USER);
  const event = (key, target) => {
    const code = new page.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    target.dispatchEvent(code);
    return code;
  };
  assert.equal(event('ArrowRight', page.items()[0]).defaultPrevented, false,
    'keys outside the group are not the module business');
  page.items()[0].focus();
  assert.equal(event('ArrowRight', page.items()[0]).defaultPrevented, true);
  assert.equal(page.focused(), 1);
  assert.equal(page.animations.length, 1, 'the move fired the one option that can change anything');
  assert.equal(event('ArrowRight', page.items()[1]).defaultPrevented, false, 'clamped at the end');
  assert.equal(event('ArrowLeft', page.items()[1]).defaultPrevented, true);
  assert.equal(page.focused(), 0);
  page.items()[0].click();
  assert.equal(event('End', page.items()[0]).defaultPrevented, true);
  assert.equal(page.animations.length, 2, 'focus landed on the live option and changed it');
  assert.equal(event('Home', page.items()[1]).defaultPrevented, true);
  assert.equal(event('Enter', page.items()[0]).defaultPrevented, false, 'other keys are left to the browser');
});

test('reduced motion puts the pill down without a travel', () => {
  const page = fixture(USER, { reduced: true });
  page.items()[1].click();
  assert.equal(page.animations.length, 0);
  assert.equal(page.root.dataset.peek, '1');
  assert.equal(page.pill.style.left, '31px');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
});

test('the stylesheet keeps the pill inside the track and out of the click path', () => {
  assert.match(css, /\.rubber-segment \{[\s\S]*display: inline-grid/);
  assert.match(css, /grid-auto-flow: column;\s*grid-auto-columns: minmax\(0, 1fr\)/, 'two equal columns');
  assert.match(css, /--rs-pill: linear-gradient\(180deg, #2ec8da, #0d5f6d\)/, 'the house blue-green');
  const pill = css.match(/\.rubber-segment__pill \{([^}]*)\}/)[1];
  assert.match(pill, /pointer-events: none/);
  assert.match(pill, /position: absolute/);
  assert.match(pill, /left: var\(--rs-inset\)/, 'the resting left is the inset the geometry uses');
  assert.match(pill, /width: calc\(50% - var\(--rs-inset\)\)/);
  assert.match(css, /\.rubber-segment\[data-active="1"\] \.rubber-segment__pill,[\s\S]*left: 50%;\s*width: calc\(50% - var\(--rs-inset\)\)/);
  assert.match(css, /\.rubber-segment__item \{[^}]*background: none/, 'the option never paints over the pill');
  assert.match(css, /\.rubber-segment__item\[data-lit="true"\] \{\s*color: var\(--rs-ink-active\)/);
  assert.doesNotMatch(css, /position: fixed|z-index/, 'it lives inside the table cell');
  assert.match(css, /touch-action: pan-y/, 'the row can still be scrolled');
});

test('the module owns the official rubber shape and settles to the server truth', () => {
  assert.match(source, /const EASE = 'cubic-bezier\(0\.23, 1, 0\.32, 1\)'/);
  assert.match(source, /TRAVEL_MS = 520, SQUASH = 3/);
  assert.match(source, /if \(reduced\(\)\) \{ apply\(pill, b\); return; \}/);
  assert.match(source, /root\.dataset\.active !== String\(truth\)/, 'a settled row is never fought over');
  assert.match(source, /if \(!root\.isConnected/, 'a replaced row is left alone');
  assert.doesNotMatch(source, /pointerdown|pointermove/, 'no drag: the cell stays a click target');
});
