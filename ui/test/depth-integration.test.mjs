// Offline DOM integration test: no local service, browser, or external media requests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const bundle = await readFile(new URL('../../src/main/webapp/static/js/depth-carousel.js', import.meta.url), 'utf8');
const settle = () => new Promise(resolve => setTimeout(resolve, 35));

function fixture(kind, count) {
  const cards = Array.from({ length: count }, (_, i) => kind === 'video'
    ? `<article class="video-card"><a class="cover" href="#watch/${i + 11}"><img src="/covers/${i}.jpg" alt="Video ${i}"><span class="cover-duration" data-duration="${i + 11}">12:30</span><progress class="cover-progress" value="25" max="100"></progress></a><div class="video-details"><div class="video-copy"><h3>Video ${i}</h3><details class="video-menu"><summary>More</summary><button data-action="favorite" data-id="${i + 11}">Favorite</button></details></div></div></article>`
    : `<button class="artwork-card" data-action="artwork" data-index="${i}"><span class="artwork-thumb"><img src="/art/${i}.jpg" alt="Image ${i}"></span><span class="artwork-card-copy"><strong>Image ${i}</strong><small>Original caption</small></span></button>`).join('');
  return `<div class="depth-browser" data-depth-kind="${kind}"><div class="depth-island"></div><div class="depth-source ${kind === 'video' ? 'video-grid' : 'artwork-grid'}">${cards}</div></div>`;
}

test('real bundled component preserves media selection, native actions and route cleanup', async t => {
  const errors = [];
  const window = new Window({ url: 'https://fixture.invalid/', settings: {
    enableJavaScriptEvaluation: true, suppressInsecureJavaScriptEnvironmentWarning: true,
    disableJavaScriptFileLoading: true, enableCSSFileLoading: false, enableImageFileLoading: false
  }, console: { ...console, error: (...args) => errors.push(args.join(' ')) } });
  const { document } = window;
  // Happy DOM has no layout engine. Geometry/visibility are deterministic test inputs.
  window.ResizeObserver = class {
    observe(target) { queueMicrotask(() => this.callback([{ target, contentRect: { width: 1024 } }])); }
    disconnect() {}
    constructor(callback) { this.callback = callback; }
  };
  window.IntersectionObserver = class {
    observe(target) { queueMicrotask(() => this.callback([{ target, isIntersecting: true }])); }
    disconnect() {}
    constructor(callback) { this.callback = callback; }
  };
  window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
  document.body.innerHTML = `<main>${fixture('video', 3)}${fixture('image', 15)}${fixture('video', 0)}</main>`;
  window.eval(bundle);
  const main = document.querySelector('main');
  const [videos, images, empty] = document.querySelectorAll('.depth-browser');
  const visible = host => [...host.querySelector('.depth-source').children].filter(card => !card.hidden);
  const click = el => { assert.ok(el, 'click target exists'); el.click(); };
  try {
    window.meTubeDepth.mount(main);
    await settle();
    await t.test('mounts only supplied media and uses the requested depth settings', () => {
      assert.equal(videos.querySelectorAll('.depth-carousel__card').length, 3);
      assert.equal(images.querySelectorAll('.depth-carousel__card').length, 15);
      assert.equal(empty.querySelector('.depth-carousel'), null);
      assert.equal(visible(videos)[0].querySelector('h3').textContent, 'Video 0');
      assert.equal(videos.querySelector('.depth-carousel').style.getPropertyValue('--dc-perspective'), '1400px');
      const back = videos.querySelectorAll('.depth-carousel__card')[1];
      assert.match(back.style.transform, /translateX\(90\.00px\) translateZ\(-220\.00px\) rotateY\(22\.000deg\)/);
      assert.match(back.style.filter, /brightness\(0\.800\) blur\(1\.50px\)/);
      assert.equal(videos.querySelector('.depth-carousel__card').style.width, '480px');
      assert.equal(videos.querySelector('.depth-carousel__card').style.height, '270px');
      assert.equal(videos.querySelector('.depth-carousel__card').dataset.hasProgress, 'true');
      assert.ok(![...document.querySelectorAll('img')].some(img => img.src.includes('picsum')));
    });
    await t.test('arrow selection keeps video link, details, count and native actions aligned', async () => {
      click(videos.querySelector('.depth-carousel__arrow--next'));
      await settle();
      const selected = visible(videos);
      assert.equal(selected.length, 1);
      assert.equal(selected[0].querySelector('h3').textContent, 'Video 1');
      assert.equal(selected[0].querySelector('.depth-open-video').getAttribute('href'), '#watch/12');
      assert.equal(videos.querySelector('.depth-count').textContent, '02 / 03');
      let action;
      const listener = event => { action = event.target.closest('[data-action]')?.dataset; };
      document.addEventListener('click', listener);
      click(selected[0].querySelector('[data-action="favorite"]'));
      assert.equal(action.id, '12');
      document.removeEventListener('click', listener);
      assert.equal(selected[0].querySelector('.depth-video-context [data-duration]').dataset.duration, '12');
    });
    await t.test('keyboard selection and loop use the actual media order', async () => {
      const root = videos.querySelector('.depth-carousel');
      root.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      await settle();
      assert.equal(visible(videos)[0].querySelector('h3').textContent, 'Video 2');
      root.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      await settle();
      assert.equal(visible(videos)[0].querySelector('h3').textContent, 'Video 0');
    });
    await t.test('grid view preserves every card; returning to stack resets both selection and metadata', async () => {
      click(videos.querySelector('.depth-carousel__arrow--next')); await settle();
      click(videos.querySelectorAll('.depth-view-toggle button')[1]); await settle();
      assert.equal(visible(videos).length, 3);
      assert.equal(videos.querySelector('.depth-carousel'), null);
      click(videos.querySelectorAll('.depth-view-toggle button')[0]); await settle();
      assert.equal(visible(videos)[0].querySelector('h3').textContent, 'Video 0');
      assert.equal(videos.querySelector('.depth-count').textContent, '01 / 03');
      assert.equal(videos.querySelector('.depth-carousel__card').getAttribute('aria-hidden'), 'false');
    });
    await t.test('image indicators select the original gallery index and preserve preview delegation', async () => {
      click(images.querySelectorAll('.depth-carousel__dot')[4]); await settle();
      assert.equal(visible(images)[0].dataset.index, '4');
      assert.equal(images.querySelector('.depth-count').textContent, '05 / 15');
      let chosen;
      const listener = event => { chosen = event.target.closest('[data-action="artwork"]')?.dataset.index; };
      document.addEventListener('click', listener);
      click(visible(images)[0].querySelector('.depth-open-image'));
      assert.equal(chosen, '4');
      document.removeEventListener('click', listener);
      click(images.querySelectorAll('.depth-view-toggle button')[1]); await settle();
      assert.equal(visible(images).length, 15);
    });
    await t.test('hydrated duration and progress reach the stacked cover', async () => {
      const original = videos.querySelector('.depth-source .cover-duration');
      original.textContent = '20:11';
      videos.querySelector('.depth-source .cover-progress').value = 40;
      await settle();
      const cover = videos.querySelector('.depth-carousel__card');
      assert.equal(cover.dataset.durationLabel, '20:11');
      assert.equal(cover.style.getPropertyValue('--depth-progress'), '40%');
    });
    await t.test('repeat mount is idempotent and route cleanup restores native cards', async () => {
      window.meTubeDepth.mount(main);
      assert.equal(videos.querySelectorAll('.metube-depth').length, 1);
      window.meTubeDepth.unmount(main);
      assert.equal(main.querySelector('.depth-carousel'), null);
      assert.equal(main.querySelector('.depth-video-context'), null);
      assert.equal(main.querySelector('.depth-open-image'), null);
      assert.equal(visible(videos).length, 3);
      assert.equal(visible(images).length, 15);
      window.meTubeDepth.mount(main); await settle();
      assert.equal(videos.querySelectorAll('.metube-depth').length, 1);
      assert.equal(errors.length, 0, errors.join('\n'));
    });
  } finally {
    window.meTubeDepth.unmount(main);
    await window.happyDOM.close();
  }
});
