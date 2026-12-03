import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { Window } from 'happy-dom';

const uiDir = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

const bundled = await build({
  entryPoints: [`${uiDir}/src/lanyard.jsx`],
  loader: { '.css': 'empty' },
  bundle: true,
  write: false,
  format: 'iife',
  jsx: 'automatic'
});

const bundleCode = bundled.outputFiles.find(f => !f.path.endsWith('.css')).text;

function createMountEnv({ fontsDelayMs = 40 } = {}) {
  const win = new Window({
    url: 'https://fixture.invalid/',
    settings: {
      enableJavaScriptEvaluation: true,
      suppressInsecureJavaScriptEnvironmentWarning: true,
      disableJavaScriptFileLoading: true,
      enableCSSFileLoading: false,
      enableImageFileLoading: false
    }
  });

  let fontsResolve;
  const fontsPromise = new Promise(r => { fontsResolve = r; });
  Object.defineProperty(win.document, 'fonts', {
    configurable: true,
    value: { ready: fontsPromise }
  });

  // Mock 2D face canvas synthesis and disallow real WebGL unless mocked cleanly
  let failWebglInit = false;
  const canvas2dCtx = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: 'left', textBaseline: 'alphabetic',
    fillRect() {}, clearRect() {}, save() {}, restore() {}, translate() {}, rotate() {},
    beginPath() {}, moveTo() {}, lineTo() {}, arc() {}, arcTo() {}, closePath() {},
    stroke() {}, fill() {}, strokeRect() {}, fillText() {},
    measureText: t => ({ width: String(t).length * 8 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} })
  };

  win.HTMLCanvasElement.prototype.getContext = function (type) {
    if (type === '2d') return canvas2dCtx;
    if (failWebglInit) return null;
    if (type === 'webgl2' || type === 'webgl') {
      return {
        getExtension: () => ({ loseContext() {} })
      };
    }
    return null;
  };
  win.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/jpeg;base64,MOCK';

  win.eval(bundleCode);

  return {
    win,
    api: win.meTubeProfileLanyard,
    resolveFonts: () => fontsResolve(),
    setFailWebglInit: v => { failWebglInit = v; }
  };
}

test('L-R01 & P09: concurrent mounts coalesce during font wait, unmount during font wait cancels cleanly without stale root', async t => {
  const env = createMountEnv();
  t.after(async () => env.win.happyDOM.close());

  env.win.document.body.innerHTML = '<div id="host"></div>';
  const host = env.win.document.querySelector('#host');
  const payload = { id: 1, username: 'AliceSynthetic', role: 'USER', created: '2026-01-01', initial: 'A', stats: { uploads: 1 } };

  const p1 = env.api.mount(host, payload);
  const p2 = env.api.mount(host, payload);
  assert.equal(p1, p2, 'concurrent mount calls on same host coalesce to the exact same task promise (L-R01)');

  const diagDuringWait = env.api.getDiagnostics(host);
  assert.equal(diagDuringWait.mountState, 'pending');
  assert.equal(JSON.stringify(diagDuringWait).includes('AliceSynthetic'), false, 'diagnostics never leak username/PII');

  // Unmount BEFORE fonts finish (P09) -> must cancel without leaving any React root
  env.api.unmount(host);
  env.resolveFonts();
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1, false);
  assert.equal(r2, false);
  assert.equal(host.innerHTML, '');
  assert.equal(env.api.getDiagnostics(host).mountState, 'unmounted');
});

test('L-R02 & P10: account switch or unmount immediately cancels pending mount and prevents stale fallback', async t => {
  const env = createMountEnv();
  t.after(async () => env.win.happyDOM.close());

  env.win.document.body.innerHTML = '<div id="host"></div>';
  const host = env.win.document.querySelector('#host');
  const pA = { id: 1, username: 'AccountA', role: 'USER', created: '2026-01-01', initial: 'A', stats: {} };
  const pB = { id: 2, username: 'AccountB', role: 'ADMIN', created: '2026-01-02', initial: 'B', stats: { uploads: 4 } };

  let fallbacksA = 0;
  // Mount A while fonts are pending, then switch immediately to Account B before A resolves
  const mountA = env.api.mount(host, pA, { onFallback: () => { fallbacksA += 1; } });
  const diagA = env.api.getDiagnostics(host);
  assert.equal(diagA.mountState, 'pending');

  const mountB = env.api.mount(host, pB);
  const diagB = env.api.getDiagnostics(host);
  assert.equal(diagB.generation, diagA.generation + 1);

  env.resolveFonts();
  await new Promise(r => setTimeout(r, 30));

  assert.equal(await mountA, false, 'cancelled mountA must resolve false without throwing');
  assert.equal(fallbacksA, 0, 'cancelled mountA stale task never invokes fallback or wipes newer mountB host');

  env.api.unmount(host);
  await Promise.allSettled([mountB]);
});

test('C23: loader cancels in-flight async module mount cleanly if reduced-motion or narrow screen activates mid-load', async t => {
  const { readFile } = await import('node:fs/promises');
  const loaderSrc = await readFile(new URL('../../src/main/webapp/static/js/lanyard-loader.js', import.meta.url), 'utf8');
  const win = new Window({
    url: 'https://fixture.invalid/yingku/#profile',
    settings: { enableJavaScriptEvaluation: true, suppressInsecureJavaScriptEnvironmentWarning: true, disableJavaScriptFileLoading: true, enableCSSFileLoading: false, enableImageFileLoading: false }
  });
  t.after(async () => win.happyDOM.close());

  let reducedState = false;
  const motionCbs = new Set();
  win.matchMedia = q => ({
    query: q,
    get matches() { return /reduced-motion/.test(q) ? reducedState : true; },
    addEventListener(_t, cb) { motionCbs.add(cb); },
    removeEventListener(_t, cb) { motionCbs.delete(cb); }
  });
  Object.defineProperty(win, 'innerWidth', { configurable: true, value: 1440, writable: true });
  Object.defineProperty(win.navigator, 'hardwareConcurrency', { configurable: true, value: 8 });
  Object.defineProperty(win.navigator, 'connection', { configurable: true, value: { saveData: false } });
  Object.defineProperty(win.HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => ({ getExtension: () => ({ loseContext() {} }) })
  });

  const scripts = [];
  const append = win.document.head.append.bind(win.document.head);
  win.document.head.append = (...nodes) => {
    for (const n of nodes) {
      if (n.tagName === 'SCRIPT' && n.dataset.lanyardBundle) scripts.push(n);
      else append(n);
    }
  };
  win.document.body.innerHTML = `
    <main id="main"><section id="profile-lanyard">
      <div class="profile-lanyard-stage" id="profile-lanyard-stage">
        <div class="lanyard-static" data-lanyard-static></div>
        <div class="lanyard-webgl" id="profile-lanyard-webgl" hidden></div>
        <button class="lanyard-flip" data-lanyard-flip></button>
      </div>
      <p id="profile-lanyard-status"></p>
    </section></main>`;
  win.eval(loaderSrc);

  const stage = win.document.getElementById('profile-lanyard-stage');
  const host = win.document.getElementById('profile-lanyard-webgl');
  const main = win.document.getElementById('main');

  let resolveAsyncMount;
  win.meTubeProfileLanyard = {
    mount: () => new Promise(r => { resolveAsyncMount = r; }),
    unmount() {}
  };
  win.meTubeLanyard.mount(main, { id: 1, username: 'U', role: 'USER', stats: {} });
  scripts[0].dispatchEvent(new win.Event('load'));
  await new Promise(r => setTimeout(r, 15));
  assert.ok(stage.classList.contains('is-lanyard-loading'));

  // Toggle reduced-motion BEFORE resolveAsyncMount resolves -> stale true must NOT take over!
  reducedState = true;
  for (const cb of motionCbs) cb();
  resolveAsyncMount(true);
  await new Promise(r => setTimeout(r, 20));
  assert.equal(stage.classList.contains('is-webgl-ready'), false, 'C23: stale mount never re-enables WebGL after reduced-motion fallback');
  assert.equal(host.hidden, true);
  win.meTubeLanyard.unmount(main);
});
