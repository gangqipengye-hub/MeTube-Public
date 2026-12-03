// Contract tests for topbar popovers: dismissal keys and the phone-width topbar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, appCss, shellCss, appSource] = await Promise.all([
  read('index.html'), read('css/app.css'), read('css/shell.css'), read('js/app.js')
]);

test('escape closes an open popover and returns focus to its trigger', () => {
  assert.ok(appSource.includes("const popover=document.querySelector('.popover:not([hidden])');if(popover){closePopovers();(popover.id==='account-menu'?$('#user-button'):$('.notification-trigger'))?.focus();e.preventDefault();return;}"));
  assert.ok(appSource.includes("if(document.body.classList.contains('sidebar-open')){document.body.classList.remove('sidebar-open');$('#sidebar-toggle')?.focus();e.preventDefault();return;}"));
  assert.match(indexHtml, /app\.js\?v=[^"]*motion2-esc1/);
});

test('closing a popover resets aria-expanded on every trigger', () => {
  assert.ok(appSource.includes("$('.notification-trigger')?.setAttribute('aria-expanded',String(except==='notification-panel'));"));
  assert.ok(appSource.includes("$('#user-button')?.setAttribute('aria-expanded',String(except==='account-menu'));"));
  assert.ok(appSource.includes("$('#scene-picker-toggle')?.setAttribute('aria-expanded',String(except==='scene-picker'));"));
});

test('the notification trigger keeps the popover contract', () => {
  assert.match(indexHtml, /class="icon-button topbar-icon notification-trigger" data-action="toggle-notifications"[^>]*aria-controls="notification-panel"/);
});

test('the notification panel stays a desktop surface', () => {
  // The bell is hidden on phones, so the 330px panel anchored 76px from the
  // right never meets a viewport narrower than its own footprint.
  assert.ok(shellCss.includes('.topbar-divider{display:none}.notification-trigger{display:none}'));
  assert.ok(appCss.includes('.notification-panel{top:62px;right:76px}'));
});