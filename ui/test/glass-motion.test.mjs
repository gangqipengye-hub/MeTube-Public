import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const webRoot = new URL('../../src/main/webapp/static/', import.meta.url);
const readStatic = file => readFile(new URL(file, webRoot), 'utf8');
const [indexHtml, glassMotionCss, glassMotionJs] = await Promise.all([
  readStatic('index.html'),
  readStatic('css/glass-motion.css'),
  readStatic('js/glass-motion.js')
]);

function createEnv({ reduced = false, coarse = false, glass = 'full', motion = 'auto' } = {}) {
  let reducedNow = reduced;
  let coarseNow = coarse;
  const mqListeners = new Map();

  const win = new Window({
    url: 'https://fixture.invalid/yingku/',
    settings: {
      enableJavaScriptEvaluation: true,
      suppressInsecureJavaScriptEnvironmentWarning: true,
      disableJavaScriptFileLoading: true,
      enableCSSFileLoading: false,
      enableImageFileLoading: false
    }
  });

  const docEl = win.document.documentElement;
  docEl.setAttribute('data-glass', glass);
  docEl.setAttribute('data-motion', motion);

  win.matchMedia = query => {
    const isReducedQuery = /\(prefers-reduced-motion:\s*reduce\)/.test(query);
    const isCoarseQuery = /coarse|hover:\s*none/.test(query);
    const mql = {
      media: query,
      get matches() {
        if (isReducedQuery) return reducedNow;
        if (isCoarseQuery) return coarseNow;
        return false;
      },
      addEventListener(_type, fn) {
        if (!mqListeners.has(query)) mqListeners.set(query, new Set());
        mqListeners.get(query).add(fn);
      },
      removeEventListener(_type, fn) {
        mqListeners.get(query)?.delete(fn);
      }
    };
    return mql;
  };

  let scrollYVal = 0;
  Object.defineProperty(win, 'scrollY', {
    configurable: true,
    get() { return scrollYVal; }
  });

  let rafSeq = 0;
  const rafQueue = new Map();
  let fakeNow = 100;
  win.requestAnimationFrame = fn => {
    const id = ++rafSeq;
    rafQueue.set(id, fn);
    return id;
  };
  win.cancelAnimationFrame = id => {
    rafQueue.delete(id);
  };

  const stepFrames = (count = 1, dtMs = 16) => {
    for (let i = 0; i < count; i += 1) {
      const batch = [...rafQueue.entries()];
      rafQueue.clear();
      if (!batch.length) break;
      fakeNow += dtMs;
      for (const [, fn] of batch) fn(fakeNow);
    }
  };

  const setReduced = next => {
    reducedNow = next;
    for (const [q, set] of mqListeners.entries()) {
      if (/prefers-reduced-motion/.test(q)) {
        for (const fn of set) fn({ matches: next, media: q });
      }
    }
  };

  const setScrollY = next => {
    scrollYVal = next;
    win.dispatchEvent(new win.Event('scroll'));
    stepFrames(2);
  };

  const evalModule = () => {
    win.eval(glassMotionJs);
  };

  return {
    win,
    document: win.document,
    docEl,
    rafQueue,
    stepFrames,
    setReduced,
    setScrollY,
    evalModule
  };
}

function mockBox(el, { left = 0, top = 0, width = 320, height = 160 } = {}) {
  el.getBoundingClientRect = () => ({
    left, top, width, height,
    right: left + width, bottom: top + height
  });
}

test('index.html registers GlassMotion CSS and JS in contract order and CSS guards glass tiers', () => {
  const acCssIdx = indexHtml.indexOf('static/css/animated-content.css?v=ac1');
  const gmCssIdx = indexHtml.indexOf('static/css/glass-motion.css?v=gm2');
  assert.ok(acCssIdx > 0 && gmCssIdx > acCssIdx, 'glass-motion.css must load after animated-content.css');

  const lgJsIdx = indexHtml.indexOf('static/js/liquid-glass.js?v=liquid6');
  const gmJsIdx = indexHtml.indexOf('static/js/glass-motion.js?v=gm2');
  assert.ok(lgJsIdx > 0 && gmJsIdx > lgJsIdx, 'glass-motion.js must load after liquid-glass.js');
  assert.match(indexHtml, /app\.js\?v=[^"]*-anime11-gm2/);

  assert.match(glassMotionCss, /html\[data-glass="off"\]\s+\.gm-lens/);
  assert.match(glassMotionCss, /html\[data-glass="off"\]\s+\.topbar[\s\S]*backdrop-filter:\s*none\s*!important/);
  assert.match(glassMotionCss, /html\[data-glass="soft"\]\s+\.gm-caustic/);
  assert.match(glassMotionCss, /html\[data-motion="reduced"\]\s+\.gm-caustic/);
  assert.match(glassMotionCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(glassMotionCss, /body\.theme-dark\s+\.gm-lens::before/);
  assert.match(glassMotionCss, /var\(--gm-gx/);
  assert.match(glassMotionCss, /body:not\(\.theme-dark\)\s+\.metube-entry\s+\.entry-headline\s+>\s+\.gm-lens::before/);
});

test('mounts lenses on entry/SPA targets, honors static positioning only, and skips scrolling/specular/bento/spotlight hosts', () => {
  const env = createEnv();
  const { document, evalModule, win } = env;

  document.body.innerHTML = `
    <div id="auth-page" class="metube-entry">
      <div class="entry-headline" style="position: absolute;"></div>
      <div class="entry-panel" style="position: absolute;"></div>
    </div>
    <header class="topbar" style="position: sticky;">
      <form class="search"><input id="q"></form>
    </header>
    <div class="anime-panel"></div>
    <section class="profile-hero"><div class="profile-stats" data-spotlight><a href="#uploads"></a></div></section>
    <div class="stats bento" data-magic-bento><div class="stat"></div></div>
    <div class="scene-dock" style="position: fixed;"></div>
    <div class="popover"></div>
    <div class="visual-panel" style="position: fixed;"></div>
    <dialog open></dialog>
    <aside class="anime-play-side"></aside>
    <div class="spotlight-bottom"><span class="home-glass-slot"></span></div>
    <button data-specular>Login</button>
    <span class="anime-panel anime-skeleton"></span>
  `;

  evalModule();

  const headline = document.querySelector('.entry-headline');
  const animePanel = document.querySelector('.anime-panel:not(.anime-skeleton)');
  const profileHero = document.querySelector('.profile-hero');
  const topbar = document.querySelector('.topbar');
  const search = document.querySelector('.search');
  const dock = document.querySelector('.scene-dock');

  assert.equal(win.meTubeGlassMotion.version, '1.1.0');
  assert.ok(headline.querySelector(':scope > .gm-lens > .gm-caustic'), 'hero receives lens and caustic sweep');
  assert.equal(headline.getAttribute('data-gm-ambient'), 'true');
  assert.equal(headline.classList.contains('gm-rel'), false, 'absolute hero keeps position');

  assert.ok(animePanel.querySelector(':scope > .gm-lens'), 'anime-panel receives lens');
  assert.equal(animePanel.querySelector('.gm-caustic'), null, 'standard panel does not mount ambient sweep');
  assert.equal(animePanel.classList.contains('gm-rel'), true, 'static anime-panel gets gm-rel');

  assert.ok(profileHero.querySelector(':scope > .gm-lens > .gm-caustic'), 'profile-hero receives ambient glass');
  assert.ok(search.querySelector(':scope > .gm-lens'), 'topbar search pill receives glass lens');
  assert.ok(topbar.querySelector(':scope > .gm-lens'));
  assert.equal(topbar.classList.contains('gm-rel'), false, 'sticky topbar keeps position');
  assert.equal(dock.classList.contains('gm-rel'), false, 'fixed dock keeps position');

  // Scrolling, dialog, specular, Bento, Spotlight and React GlassSurface slot never get child .gm-lens
  assert.equal(document.querySelector('.entry-panel .gm-lens'), null);
  assert.equal(document.querySelector('.popover .gm-lens'), null);
  assert.equal(document.querySelector('.visual-panel .gm-lens'), null);
  assert.equal(document.querySelector('dialog .gm-lens'), null);
  assert.equal(document.querySelector('.anime-play-side .gm-lens'), null);
  assert.equal(document.querySelector('.home-glass-slot .gm-lens'), null);
  assert.equal(document.querySelector('[data-specular] .gm-lens'), null);
  assert.equal(document.querySelector('.anime-skeleton .gm-lens'), null);
  assert.equal(document.querySelector('.stats.bento .gm-lens'), null);
  assert.equal(document.querySelector('.profile-stats .gm-lens'), null);

  assert.ok(document.querySelector('.entry-panel').classList.contains('gm-var-host'));
  assert.ok(document.querySelector('.popover').classList.contains('gm-var-host'));

  win.meTubeGlassMotion.unmount();
  win.close();
});

test('pointermove spring animates rim/glare + global refraction field and stops rAF cleanly after pointerleave settle', () => {
  const env = createEnv();
  const { document, docEl, win, evalModule, stepFrames } = env;

  document.body.innerHTML = `<div class="anime-panel"><p>内容</p></div>`;
  const panel = document.querySelector('.anime-panel');
  mockBox(panel, { left: 100, top: 100, width: 200, height: 100 });

  evalModule();

  panel.dispatchEvent(new win.PointerEvent('pointermove', {
    bubbles: true, clientX: 250, clientY: 120, pointerType: 'mouse'
  }));
  panel.dispatchEvent(new win.PointerEvent('pointermove', {
    bubbles: true, clientX: 280, clientY: 130, pointerType: 'mouse'
  }));

  assert.equal(win.meTubeGlassMotion.getState().rafRunning, true);
  stepFrames(6, 16);

  const px = parseFloat(panel.style.getPropertyValue('--gm-px'));
  const active = parseFloat(panel.style.getPropertyValue('--gm-active'));
  const angle = panel.style.getPropertyValue('--gm-angle');
  assert.ok(px > 75 && px <= 100, `expected --gm-px near 90%, got ${px}`);
  assert.ok(active > 0.4, `expected --gm-active > 0.4, got ${active}`);
  assert.match(angle, /-?\d+(\.\d+)?deg/);
  assert.ok(docEl.style.getPropertyValue('--gm-gx'), 'global refraction x coordinate updates');
  assert.match(docEl.style.getPropertyValue('--gm-gangle'), /-?\d+(\.\d+)?deg/);

  // Converge while hovering stationary -> rAF reaches idle-zero!
  stepFrames(60, 32);
  assert.equal(win.meTubeGlassMotion.getState().rafRunning, false, 'stationary hover settles to idle-zero rAF');

  // Leaving wakes spring back to 0 and clears inline variables on settle
  document.dispatchEvent(new win.PointerEvent('pointerleave', { bubbles: false, pointerType: 'mouse' }));
  assert.equal(win.meTubeGlassMotion.getState().rafRunning, true);
  stepFrames(60, 32);

  assert.equal(win.meTubeGlassMotion.getState().rafRunning, false);
  assert.equal(panel.style.getPropertyValue('--gm-active'), '');
  assert.equal(docEl.style.getPropertyValue('--gm-gx'), '');
  assert.equal(panel.hasAttribute('data-gm-active'), false);

  win.meTubeGlassMotion.unmount();
  win.close();
});

test('pointerdown spawns and cleans up liquid caustic ripple; scroll updates depth', () => {
  const env = createEnv();
  const { document, docEl, win, evalModule, setScrollY } = env;

  document.body.innerHTML = `<div class="metube-entry"><button type="button" class="entry-cta">立即进入</button></div>`;
  const cta = document.querySelector('.entry-cta');
  mockBox(cta, { left: 20, top: 40, width: 160, height: 48 });

  evalModule();

  cta.dispatchEvent(new win.PointerEvent('pointerdown', {
    bubbles: true, button: 0, clientX: 60, clientY: 56, pointerType: 'mouse'
  }));

  const ripple = cta.querySelector('.gm-lens > .gm-ripple');
  assert.ok(ripple, 'pointerdown spawns .gm-ripple inside .gm-lens');
  assert.equal(parseFloat(ripple.style.left), 40);
  assert.equal(parseFloat(ripple.style.top), 16);

  ripple.dispatchEvent(new win.Event('animationend'));
  assert.equal(cta.querySelector('.gm-ripple'), null, 'ripple is removed after animationend');

  setScrollY(90);
  assert.equal(docEl.style.getPropertyValue('--gm-scroll'), '0.500');
  assert.equal(docEl.classList.contains('gm-scrolled'), true);

  setScrollY(0);
  assert.equal(docEl.style.getPropertyValue('--gm-scroll'), '0.000');
  assert.equal(docEl.classList.contains('gm-scrolled'), false);

  win.meTubeGlassMotion.unmount();
  win.close();
});

test('data-glass=off, data-motion=reduced, and unmount cleanly strip state and restore when re-enabled', () => {
  const env = createEnv({ glass: 'full' });
  const { document, docEl, win, evalModule, stepFrames, setReduced, setScrollY } = env;

  document.body.innerHTML = `
    <div id="auth-page" class="metube-entry">
      <div class="entry-headline"></div>
    </div>
    <div class="anime-panel"></div>
  `;
  const panel = document.querySelector('.anime-panel');
  mockBox(panel, { left: 0, top: 0, width: 300, height: 200 });

  evalModule();
  setScrollY(120);
  panel.dispatchEvent(new win.PointerEvent('pointermove', {
    bubbles: true, clientX: 150, clientY: 100, pointerType: 'mouse'
  }));
  stepFrames(4, 16);
  assert.ok(panel.style.getPropertyValue('--gm-active'));

  // Toggle data-glass="off" -> immediately clears active vars & scroll state
  docEl.setAttribute('data-glass', 'off');
  // Flush microtasks for MutationObserver
  return Promise.resolve().then(() => {
    assert.equal(win.meTubeGlassMotion.getState().glassMode, 'off');
    assert.equal(win.meTubeGlassMotion.getState().rafRunning, false);
    assert.equal(panel.style.getPropertyValue('--gm-active'), '');
    assert.equal(docEl.classList.contains('gm-scrolled'), false);

    // Toggle back to "full" and verify dynamic reduced-motion recovery
    docEl.setAttribute('data-glass', 'full');
    return Promise.resolve();
  }).then(() => {
    assert.equal(win.meTubeGlassMotion.getState().glassMode, 'full');
    assert.equal(docEl.classList.contains('gm-tier-pulse'), true, 'restoring full triggers brief glass tier pulse');
    assert.equal(docEl.classList.contains('gm-scrolled'), true);

    setReduced(true);
    assert.equal(win.meTubeGlassMotion.getState().reduced, true);
    assert.equal(docEl.classList.contains('gm-tier-pulse'), false, 'reduced motion cancels active pulse');
    assert.equal(docEl.classList.contains('gm-scrolled'), false);

    setReduced(false);
    assert.equal(win.meTubeGlassMotion.getState().reduced, false);

    // Clean unmount strips all injected lenses and classes
    win.meTubeGlassMotion.unmount();
    assert.equal(document.querySelector('.gm-lens'), null);
    assert.equal(panel.classList.contains('gm-rel'), false);
    assert.equal(win.meTubeGlassMotion.getState().mounted, false);
    win.close();
  });
});


test('high frequency pointer bursts read one geometry per rendered frame, not per event', () => {
  const {win, document, evalModule, stepFrames} = createEnv();
  document.body.innerHTML = '<div class="anime-panel"></div>';
  const panel = document.querySelector('.anime-panel');
  let reads = 0;
  panel.getBoundingClientRect = () => {
    reads++;
    return {left:0,top:0,width:200,height:100,right:200,bottom:100};
  };
  evalModule();
  for (let frame=0;frame<8;frame++) {
    for (let i=0;i<20;i++) panel.dispatchEvent(new win.PointerEvent('pointermove', {
      bubbles:true,clientX:60+frame*10+i,clientY:40,pointerType:'mouse'
    }));
    assert.equal(reads,frame,'no synchronous layout read inside the pointer handler');
    stepFrames(1,1000/120);
    assert.equal(reads,frame+1);
  }
  stepFrames(200,1000/120);
  assert.equal(win.meTubeGlassMotion.getState().rafRunning,false);
  assert.ok(parseFloat(panel.style.getPropertyValue('--gm-px'))>70);
  panel.dispatchEvent(new win.PointerEvent('pointermove',{bubbles:true,clientX:10,clientY:10,pointerType:'mouse'}));
  Object.defineProperty(document,'hidden',{configurable:true,value:true});
  document.dispatchEvent(new win.Event('visibilitychange'));
  stepFrames(5,1000/120);
  assert.equal(reads,8,'hide cancels queued pointer work');
  assert.equal(win.meTubeGlassMotion.getState().rafRunning,false);
  assert.equal(panel.style.getPropertyValue('--gm-active'),'');
  win.meTubeGlassMotion.unmount();
  win.close();
});

test('text-only playback updates do not rescan the DOM, but new element hosts still mount', async () => {
  const {win,document,evalModule,stepFrames,rafQueue}=createEnv();
  document.body.innerHTML='<div class="anime-panel"><span class="clock">00:00</span></div>';
  evalModule();
  await Promise.resolve();
  stepFrames(3);
  const clock=document.querySelector('.clock');
  for(let i=0;i<100;i++)clock.textContent=String(i);
  await Promise.resolve();
  assert.equal(rafQueue.size,0,'text-only changes must not schedule a refresh');
  const panel=document.createElement('div');
  panel.className='anime-panel';
  document.body.append(panel);
  await Promise.resolve();
  stepFrames(3);
  assert.ok(panel.querySelector('.gm-lens'),'structural changes still mount a new lens');
  win.meTubeGlassMotion.unmount();
  win.close();
});
