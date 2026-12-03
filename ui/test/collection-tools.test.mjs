import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const cloudSource = await readFile(new URL('../../src/main/webapp/static/js/cloud-music.js', import.meta.url), 'utf8');
const playerSource = await readFile(new URL('../../src/main/webapp/static/js/player-tools.js', import.meta.url), 'utf8');

const settle = () => new Promise(resolve => setImmediate(resolve));

test('cloud-music supports play mode persistence and real-time track search filtering', async () => {
  const window = new Window({
    url: 'https://fixture.invalid/yingku/',
    settings: { enableJavaScriptEvaluation: true, suppressInsecureJavaScriptEnvironmentWarning: true, disableJavaScriptFileLoading: true, enableImageFileLoading: false }
  });
  const { document } = window;
  const store = new Map();
  Object.defineProperty(window, 'localStorage', {
    value: {
      getItem: k => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k)
    }
  });
  const sampleTracks = [
    { id: 1, title: '小さなてのひら', artist: 'riya', username: 'admin', fileSize: 2048000, mine: true },
    { id: 2, title: '時を刻む唄', artist: 'Lia', username: 'admin', fileSize: 3048000, mine: false },
    { id: 3, title: '夏影', artist: '麻枝准', username: 'xiaolin', fileSize: 1024000, mine: false }
  ];
  window.fetch = async url => {
    if (String(url).includes('/api/music')) {
      return { ok: true, status: 200, json: async () => sampleTracks };
    }
    return { ok: false, status: 404, json: async () => ({ message: 'not found' }) };
  };
  document.body.innerHTML = `<main id="main"><div class="cloud-music-page" data-cloud-page>
    <section class="cloud-hero" data-cloud-hero><canvas class="cloud-canvas" data-cloud-canvas></canvas><span data-cloud-count></span><span data-cloud-size></span></section>
    <aside class="cloud-player" data-cloud-player><h2 data-cloud-title></h2><p data-cloud-artist></p><span data-cloud-current>0:00</span><input class="cloud-seek" data-cloud-seek type="range" value="0" disabled><span data-cloud-duration>0:00</span><button data-cloud-prev></button><button data-cloud-toggle></button><button data-cloud-next></button><button data-cloud-mode="order"></button><label class="cloud-volume"><input data-cloud-volume type="range" value="80"></label></aside>
    <div class="cloud-library"><b data-cloud-total>0</b><input type="search" data-cloud-search><div data-cloud-tracks></div></div>
  </div></main>
  <dialog id="music-upload-dialog"><form id="music-upload-form"><input id="music-file" type="file"><strong id="music-file-label"></strong><input id="music-title"><input id="music-artist"><div id="music-upload-progress" hidden><progress id="music-upload-meter"></progress><small id="music-upload-status"></small></div><p id="music-upload-error"></p><button id="music-upload-submit"></button></form></dialog>`;

  try {
    window.eval(cloudSource);
    const main = document.getElementById('main');
    window.meTubeCloud.mount(main, { csrf: 't1', user: { id: 1 } });
    await settle();
    await settle();

    assert.equal(main.querySelectorAll('.cloud-track').length, 3);
    assert.equal(main.querySelector('[data-cloud-total]').textContent, '3');

    const modeBtn = main.querySelector('[data-cloud-mode]');
    modeBtn.click();
    assert.equal(modeBtn.dataset.cloudMode, 'single');
    assert.equal(store.get('metube-cloud-mode'), 'single');
    modeBtn.click();
    assert.equal(modeBtn.dataset.cloudMode, 'shuffle');
    assert.equal(store.get('metube-cloud-mode'), 'shuffle');

    const search = main.querySelector('[data-cloud-search]');
    search.value = 'Lia';
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.equal(main.querySelectorAll('.cloud-track').length, 1);
    assert.equal(main.querySelector('[data-cloud-total]').textContent, '1 / 3');
    assert.match(main.querySelector('.cloud-track').textContent, /時を刻む唄/);

    search.value = '不存在的曲目';
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.equal(main.querySelectorAll('.cloud-track').length, 0);
    main.querySelector('[data-cloud-clear-search]').click();
    assert.equal(search.value, '');
    assert.equal(main.querySelectorAll('.cloud-track').length, 3);

    window.meTubeCloud.unmount();
  } finally {
    await window.happyDOM.close();
  }
});

test('player-tools supports single-video loop (R) and PNG snapshot (S)', async () => {
  const window = new Window({
    url: 'https://fixture.invalid/yingku/',
    settings: { enableJavaScriptEvaluation: true, suppressInsecureJavaScriptEnvironmentWarning: true, disableJavaScriptFileLoading: true, enableImageFileLoading: false }
  });
  const { document } = window;
  const store = new Map();
  Object.defineProperty(window, 'localStorage', {
    value: {
      getItem: k => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k)
    }
  });
  document.body.innerHTML = `<main id="main"><div class="watch-copy"><h1>CLANNAD 第01集</h1></div><video id="player"></video><div id="next-up" hidden><span id="next-up-countdown"></span></div><div class="player-toolbar"><button data-player-action="next"></button><input id="autoplay-next" type="checkbox" checked><select id="playback-rate"><option value="1">1</option></select><button data-player-action="loop" aria-pressed="false"></button><button data-player-action="snapshot"></button><button data-player-action="theater"></button></div><dialog id="player-help"></dialog></main>`;

  const notices = [];
  const nextCalls = [];
  const root = document.getElementById('main');
  const player = document.getElementById('player');
  Object.defineProperty(player, 'videoWidth', { get: () => 1280, configurable: true });
  Object.defineProperty(player, 'videoHeight', { get: () => 720, configurable: true });
  player.currentTime = 75;
  player.loop = false;

  const draws = [];
  let downloadName = '';
  const origCreateElement = document.createElement.bind(document);
  document.createElement = tag => {
    const el = origCreateElement(tag);
    if (String(tag).toLowerCase() === 'canvas') {
      el.getContext = () => ({ drawImage: (...args) => draws.push(args) });
      el.toBlob = cb => cb(new window.Blob(['png'], { type: 'image/png' }));
      el.toDataURL = () => 'data:image/png;base64,AA==';
    } else if (String(tag).toLowerCase() === 'a') {
      el.click = () => { downloadName = el.download; };
    }
    return el;
  };
  window.URL.createObjectURL = () => 'blob:snap';
  window.URL.revokeObjectURL = () => {};

  try {
    window.eval(playerSource);
    const cleanup = window.meTubePlayerTools.bind({
      player,
      root,
      userId: 9,
      nextVideo: { id: 88 },
      onNext: v => nextCalls.push(v.id),
      notify: (msg, err) => notices.push({ msg, err })
    });

    const loopBtn = root.querySelector('[data-player-action="loop"]');
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true }));
    assert.equal(player.loop, true);
    assert.equal(loopBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(store.get('metube-player:9:loop'), 'true');

    // When loop is enabled, ended event does NOT trigger autoplay countdown.
    player.dispatchEvent(new window.Event('ended'));
    assert.equal(document.getElementById('next-up').hidden, true);
    assert.deepEqual(nextCalls, []);

    // Snapshot key 's' draws video frame and saves PNG with title + timestamp.
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 's', bubbles: true, cancelable: true }));
    assert.equal(draws.length, 1);
    assert.equal(draws[0][1], 0);
    assert.equal(draws[0][3], 1280);
    assert.equal(draws[0][4], 720);
    assert.equal(downloadName, 'CLANNAD 第01集_01-15.png');
    assert.ok(notices.some(n => !n.err && n.msg.includes('已保存截图')));

    cleanup();
    assert.equal(player.loop, false);
  } finally {
    await window.happyDOM.close();
  }
});
