// Contract and runtime tests confirming the Watch Anime module is decoupled from Kazumi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { Window } from 'happy-dom';

const rootDir = new URL('../../src/main/', import.meta.url);
const readStatic = file => readFile(new URL('webapp/static/' + file, rootDir), 'utf8');
const [indexHtml, animeJs, animeCss] = await Promise.all([
  readStatic('index.html'), readStatic('js/anime.js'), readStatic('css/anime.css')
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

function setupAnimeHost(win, { apiImpl }) {
  const toasts = [];
  win.document.body.innerHTML = '<main id="main"></main>';
  win.base = '/yingku';
  win.icon = n => `<i data-icon="${n}"></i>`;
  win.$ = (sel, root = win.document) => root.querySelector(sel);
  win.pageHead = (t, s, extra = '') => `<div class="page-head"><h1>${t}</h1><p>${s}</p>${extra}</div>`;
  win.toast = (msg, err = false) => toasts.push({ msg, err });
  win.json = (method, body) => ({ method, body: JSON.stringify(body) });
  win.api = apiImpl;
  win.render = () => {};
  win.eval(animeJs);
  return { main: win.document.getElementById('main'), toasts };
}

test('all Watch Anime source files contain zero Kazumi or Predidit references and keep cache pins', async () => {
  assert.doesNotMatch(animeJs, /kazumi|Predidit/i);
  assert.doesNotMatch(animeCss, /kazumi|Predidit/i);
  assert.doesNotMatch(indexHtml, /kazumi|Predidit/i);

  const animeJavaDir = new URL('java/cn/yingku/anime/', rootDir);
  const javaFiles = await readdir(animeJavaDir);
  for (const name of javaFiles) {
    const content = await readFile(new URL(name, animeJavaDir), 'utf8');
    assert.doesNotMatch(content, /kazumi|Predidit/i, `${name} must not reference Kazumi`);
  }
  const entityRule = await readFile(new URL('java/cn/yingku/entity/AnimeRule.java', rootDir), 'utf8');
  assert.doesNotMatch(entityRule, /kazumi|Predidit/i);

  assert.ok(indexHtml.includes('static/css/anime.css?v=anime5'));
  assert.ok(indexHtml.includes('static/js/anime.js?v=anime11'));
  assert.match(indexHtml, /app\.js\?v=[^"]*-anime11/);
});

test('hub excludes disabled sources, keeps rule UI out of hub, and guides when all disabled', async () => {
  const win = makeWindow();
  const sampleRules = [
    { id: 1, name: '启用源A', searchMode: 'auto', chapterMode: 'auto', enabled: true, baseUrl: 'https://a.example/' },
    { id: 2, name: '停用源B', searchMode: 'maccms', chapterMode: 'maccms', enabled: false, baseUrl: 'https://b.example/' }
  ];
  const { main } = setupAnimeHost(win, {
    apiImpl: async url => {
      if (url === '/anime/rules') return sampleRules;
      if (url === '/anime/series') return [];
      return { items: [], sources: [] };
    }
  });

  const html = await win.meTubeAnime.render('anime');
  main.innerHTML = html;
  const opts = [...main.querySelectorAll('select[name="ruleId"] option')].map(o => o.textContent);
  assert.deepEqual(opts, ['全部已启用片源（聚合）', '启用源A']);
  assert.equal(html.includes('停用源B'), false);
  assert.equal(/rule-import|rule-json|rule-update/.test(html), false, 'hub remains free of settings controls');
  assert.match(main.querySelector('.anime-note').textContent, /恢复内置片源/);

  // With 2+ enabled sources, hub shows aggregated active count
  sampleRules[1].enabled = true;
  main.innerHTML = await win.meTubeAnime.render('anime');
  assert.match(main.querySelector('.anime-note').textContent, /已启用 2 个片源并发聚合/);

  // When all sources disabled, hub disables search and guides user to #settings
  sampleRules[0].enabled = false;
  sampleRules[1].enabled = false;
  main.innerHTML = await win.meTubeAnime.render('anime');
  assert.equal(main.querySelector('select[name="ruleId"]').disabled, true);
  assert.match(main.querySelector('.anime-note').textContent, /已全部停用/);

  win.close();
});

test('settings renders toggles, visual dialog tabs, inline health test, restore defaults, and native export', async () => {
  const win = makeWindow();
  const apiCalls = [];
  const rules = [
    { id: 10, name: 'VOD站', version: '1.0', searchMode: 'maccms', chapterMode: 'maccms', baseUrl: 'https://vod.example/api.php', searchUrl: 'https://vod.example/api.php', enabled: true },
    { id: 11, name: '自适应站', version: '1.0', searchMode: 'auto', chapterMode: 'auto', baseUrl: 'https://auto.example/', searchUrl: 'https://auto.example/s?wd=@keyword', enabled: false }
  ];

  const { main, toasts } = setupAnimeHost(win, {
    apiImpl: async (url, init) => {
      apiCalls.push({ url, init });
      if (url === '/anime/rules') return rules;
      if (url === '/anime/series') return [];
      if (url === '/anime/rules/10/test') {
        return { ok: true, name: 'VOD站', elapsedMs: 120, discover: { ok: true, count: 12 }, search: { ok: true, count: 3 } };
      }
      if (url === '/anime/rules/11/enabled') return { ...rules[1], enabled: true };
      if (url === '/anime/rules/restore-defaults') return { restored: ['AGE'], skipped: [], rules };
      return {};
    }
  });

  main.innerHTML = await win.meTubeAnime.render('settings');
  win.meTubeAnime.bind('settings');

  // Mode chips reflect independent labels
  const modes = [...main.querySelectorAll('.anime-rule-mode')].map(el => el.textContent);
  assert.deepEqual(modes, ['VOD API', '自适应']);
  assert.equal(main.querySelector('[data-rule-id="11"]').classList.contains('is-disabled'), true);

  // Health check updates badge inline
  main.querySelector('[data-anime="rule-test"][data-id="10"]').click();
  await new Promise(r => setTimeout(r, 10));
  const healthBadge = main.querySelector('[data-health-id="10"]');
  assert.equal(healthBadge.classList.contains('ok'), true);
  assert.match(healthBadge.textContent, /可用 · 发现12 \/ 搜索3/);

  // Toggle updates row state cleanly
  const toggle11 = main.querySelector('[data-anime="rule-toggle"][data-id="11"]');
  toggle11.checked = true;
  toggle11.dispatchEvent(new win.Event('change', { bubbles: true }));
  await new Promise(r => setTimeout(r, 10));
  assert.equal(main.querySelector('[data-rule-id="11"]').classList.contains('is-disabled'), false);

  // Restore defaults invokes endpoint
  main.querySelector('[data-anime="rule-restore"]').click();
  await new Promise(r => setTimeout(r, 10));
  assert.ok(apiCalls.some(c => c.url === '/anime/rules/restore-defaults'));

  // Edit opens visual dialog prefilled and syncs clean metube-anime-source/v1 JSON
  main.querySelector('[data-anime="rule-update"][data-id="10"]').click();
  const dialog = main.querySelector('#anime-rule-dialog');
  assert.equal(dialog.querySelector('[data-field="name"]').value, 'VOD站');
  assert.equal(dialog.querySelector('[data-field="mode"]').value, 'maccms');
  main.querySelector('[data-anime="tab-json"]').click();
  const exported = JSON.parse(dialog.querySelector('[data-anime="rule-json"]').value);
  assert.equal(exported.schema, 'metube-anime-source/v1');
  assert.equal(exported.mode, 'maccms');

  assert.ok(toasts.length >= 2);
  win.meTubeAnime.unmount();
  win.close();
});

test('detail episode explorer supports instant filter, road switching, and ascending/descending sort', async () => {
  const win = makeWindow();
  const detailPayload = {
    series: { id: 42, title: '凡人修仙传', ruleName: '测试源', sourceUrl: 'https://example.invalid/42', lastEpisodeId: 102 },
    episodes: [
      { id: 101, episodeName: '第01集', roadName: '主线', progress: 0, duration: 0 },
      { id: 102, episodeName: '第02集', roadName: '主线', progress: 60, duration: 1200 },
      { id: 103, episodeName: '第120集', roadName: '主线', progress: 0, duration: 0 },
      { id: 201, episodeName: '第01集', roadName: '备用', progress: 0, duration: 0 }
    ]
  };
  const { main } = setupAnimeHost(win, {
    apiImpl: async url => (url === '/anime/series/42' ? detailPayload : {})
  });
  win.location.hash = '#animeDetail/42';
  main.innerHTML = await win.meTubeAnime.render('animeDetail', 42, new win.URLSearchParams());
  win.meTubeAnime.bind('animeDetail', 42, new win.URLSearchParams());

  const grid = main.querySelector('#anime-episode-grid');
  const visibleIds = () => [...grid.querySelectorAll('.anime-episode')].filter(b => !b.hidden).map(b => b.dataset.id);
  assert.deepEqual(visibleIds(), ['101', '102', '103']);
  assert.equal(main.querySelector('[data-anime="ep-count"]').textContent, '共 3 集');

  // Toggle descending sort
  const sortBtn = main.querySelector('[data-anime="ep-sort"]');
  sortBtn.click();
  assert.equal(sortBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(main.querySelector('[data-anime="ep-sort-text"]').textContent, '倒序');
  assert.deepEqual(visibleIds(), ['103', '102', '101']);

  // Instant filter by keyword
  const filterInput = main.querySelector('[data-anime="ep-filter"]');
  filterInput.value = '120';
  filterInput.dispatchEvent(new win.Event('input', { bubbles: true }));
  assert.deepEqual(visibleIds(), ['103']);
  assert.equal(main.querySelector('[data-anime="ep-count"]').textContent, '1 / 3 集');
  assert.equal(main.querySelector('[data-anime="ep-empty"]').hidden, true);

  // Non-matching query displays empty hint cleanly
  filterInput.value = '不存在的标题';
  filterInput.dispatchEvent(new win.Event('input', { bubbles: true }));
  assert.deepEqual(visibleIds(), []);
  assert.equal(main.querySelector('[data-anime="ep-empty"]').hidden, false);

  win.meTubeAnime.unmount();
  win.close();
});

test('anime cinema player renders controls, ambient glow lifecycle, shortcuts and safe snapshot', async () => {
  const win = makeWindow();
  let ambientDisposed = false;
  let glowDisposed = false;
  win.timeText = t => `${Math.floor(t)}s`;
  win.meTubeAmbient = { bind: () => () => { ambientDisposed = true; } };
  win.meTubePlayerTools = { bindGeminiGlow: () => () => { glowDisposed = true; } };

  const episodes = [
    { id: 101, episodeName: '第01集', roadName: '主线', progress: 0 },
    { id: 102, episodeName: '第02集', roadName: '主线', progress: 30 },
    { id: 103, episodeName: '第03集', roadName: '主线', progress: 0 },
    { id: 201, episodeName: '备用第一集', roadName: '备用', progress: 120, duration: 120 }
  ];
  const { main, toasts } = setupAnimeHost(win, {
    apiImpl: async url => {
      if (url === '/anime/series/42') return { series: { id: 42, title: 'CLANNAD', cover: '' }, episodes };
      if (url.startsWith('/anime/episodes/102/resolve')) {
        return { streamUrl: '/yingku/api/anime/stream/tok102', kind: 'mp4', pageUrl: 'https://example.invalid/102' };
      }
      return {};
    }
  });

  win.location.hash = '#animePlay/102?series=42';
  const params = new win.URLSearchParams('series=42');
  main.innerHTML = await win.meTubeAnime.render('animePlay', 102, params);
  win.meTubeAnime.bind('animePlay', 102, params);
  await new Promise(r => setTimeout(r, 10));

  const prevBtn = main.querySelector('[data-anime="prev-ep"]');
  const nextBtn = main.querySelector('[data-anime="next-ep"]');
  const loopBtn = main.querySelector('[data-anime="loop"]');
  const autoBtn = main.querySelector('[data-anime="autonext-toggle"]');
  const snapBtn = main.querySelector('[data-anime="snapshot"]');
  const shortcutsPop = main.querySelector('[data-anime="shortcuts-pop"]');
  const osd = main.querySelector('[data-anime="osd"]');
  const video = main.querySelector('#anime-player');

  assert.equal(prevBtn.disabled, false);
  assert.equal(nextBtn.disabled, false);
  assert.equal(autoBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(shortcutsPop.hidden, true);
  const side=main.querySelector('.anime-side-list');
  const shown=()=>[...side.querySelectorAll('.anime-side-episode')].filter(e=>!e.hidden).map(e=>e.dataset.id);
  assert.deepEqual(shown(),['101','102','103']);
  main.querySelector('[data-anime="road"][data-road="备用"]').click();
  assert.deepEqual(shown(),['201']);assert.match(side.querySelector('[data-id="201"]').textContent,/已看完/);
  assert.equal(win.location.hash,'#animePlay/102?series=42');
  main.querySelector('[data-anime="road"][data-road="主线"]').click();
  assert.deepEqual(shown(),['101','102','103']);

  // Keyboard 'r' toggles loop and updates OSD
  win.document.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true }));
  assert.equal(loopBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(video.loop, true);
  assert.equal(osd.hidden, false);
  assert.match(main.querySelector('[data-anime="osd-text"]').textContent, /单集循环已开启/);

  // Typing inside filter input must NOT toggle shortcuts popover or loop
  const sideFilter = main.querySelector('[data-anime="ep-filter"]');
  sideFilter.dispatchEvent(new win.KeyboardEvent('keydown', { key: '?', bubbles: true, cancelable: true }));
  assert.equal(shortcutsPop.hidden, true);

  // Pressing '?' outside inputs opens shortcuts popover
  win.document.dispatchEvent(new win.KeyboardEvent('keydown', { key: '?', bubbles: true, cancelable: true }));
  assert.equal(shortcutsPop.hidden, false);

  // Pressing snapshot before metadata ready shows graceful warning toast
  snapBtn.click();
  await new Promise(r => setTimeout(r, 10));
  assert.ok(toasts.some(t => t.err && /尚未就绪/.test(t.msg)));

  // Pressing ']' jumps to next episode in same road
  win.document.dispatchEvent(new win.KeyboardEvent('keydown', { key: ']', bubbles: true, cancelable: true }));
  assert.equal(win.location.hash, '#animePlay/103?series=42');

  win.meTubeAnime.unmount();
  assert.equal(ambientDisposed, true);
  assert.equal(glowDisposed, true);
  win.close();
});

test('rule dialog blocks dismissal during save and discards probe/save callbacks after close or route change',async t=>{
 const win=makeWindow();t.after(()=>win.happyDOM.close());
 const rule={id:10,name:'Local fixture',version:'1.0',searchMode:'auto',chapterMode:'auto',baseUrl:'https://example.invalid/',enabled:true};
 const jobs=[];
 const {main,toasts}=setupAnimeHost(win,{apiImpl:(url,init)=>{
  if(url==='/anime/rules')return Promise.resolve([rule]);
  if(url==='/anime/series')return Promise.resolve([]);
  return new Promise(resolve=>jobs.push({url,init,resolve}));
 }});
 const settle=()=>new Promise(resolve=>setTimeout(resolve,10));
 main.innerHTML=await win.meTubeAnime.render('settings');win.meTubeAnime.bind('settings');
 const trigger=main.querySelector('[data-anime="rule-update"]'),d=main.querySelector('#anime-rule-dialog');
 const close=d.querySelector('[data-anime="rule-close"]'),probe=d.querySelector('[data-anime="rule-test-draft"]'),save=d.querySelector('[data-anime="rule-save"]');
 trigger.focus();trigger.click();assert.equal(d.open,true);
 assert.equal(win.document.activeElement,d.querySelector('[data-field="name"]'));
 probe.click();assert.equal(jobs.length,1);
 close.click();await settle();assert.equal(d.open,false);assert.equal(jobs[0].init.signal.aborted,true);
 trigger.click();jobs[0].resolve({ok:true,keyword:'stale',elapsedMs:1,discover:{ok:true,count:1},search:{ok:true,count:1}});await settle();
 assert.equal(d.querySelector('[data-anime="test-result"]').hidden,true);
 save.click();save.click();assert.equal(jobs.length,2);assert.equal(close.disabled,true);
 const esc=new win.Event('cancel',{cancelable:true});d.dispatchEvent(esc);assert.equal(esc.defaultPrevented,true);
 const before=toasts.length;let renders=0;win.render=()=>{renders++;};
 win.meTubeAnime.unmount();assert.equal(d.open,false);
 jobs[1].resolve({});await settle();assert.equal(toasts.length,before);assert.equal(renders,0);
});
