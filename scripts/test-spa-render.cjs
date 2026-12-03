// Render the playlist views from the real app.js inside a tiny fake DOM.
// This catches template mistakes without needing a browser.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../src/main/webapp/static/js/app.js'), 'utf8');

function makeNode() {
  const node = {
    hidden: false, open: false, disabled: false, value: '', textContent: '', innerHTML: '',
    dataset: {}, style: {}, files: [], elements: {}, checked: false, paused: true, volume: 1,
    classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
    addEventListener() {}, removeEventListener() {}, append() {}, setAttribute() {}, getAttribute() { return null; },
    removeAttribute() {}, focus() {}, close() {}, showModal() {}, reset() {}, requestSubmit() {},
    closest() { return null; }, querySelector() { return makeNode(); }, querySelectorAll() { return []; },
    play() { return Promise.resolve(); }, pause() {},
  };
  return node;
}

const playlist = { id: 3, userId: 1, name: '周末 <重温>', description: '温柔 & 安静', videoCount: 2, coverVideoId: 1, createTime: [2026, 10, 1, 9, 0], updateTime: [2026, 10, 20, 12, 0] };
const items = [
  { id: 1, title: '第一集 <A>', username: 'admin', categoryName: '动漫', categoryId: 3, userId: 1, fileSize: 1234567, hasCover: false, progress: 12.5, playCount: 3, uploadTime: [2026, 10, 1, 10, 0], description: '' },
  { id: 2, title: '第二集 "B"', username: 'admin', categoryName: '动漫', categoryId: 3, userId: 1, fileSize: 7654321, hasCover: true, progress: 0, playCount: 1, uploadTime: [2026, 10, 2, 10, 0], description: '' },
];
const detail = { ...playlist, items };
const coCreated = { ...items[0], id: 3, title: '联合投稿 <C>', creatorNames: 'admin,小林', creatorIds: '1,2' };
const author = { id: 2, username: '小林', role: 'USER', followers: 12000, followingCount: 3, videoCount: 2, followerBoost: 2000, following: false, self: false, createTime: [2025, 1, 2, 3, 4] };
const requests = [];

let emptyMode = false;
let emptyVideoMode = false;
let homeMode = 0;
let authFixture = { user: null, csrf: 'csrf-token' };
function route(url) {
  if (url.endsWith('/auth/me')) return authFixture;
  if (url.includes('/api/search?')) return {groups:[{kind:'video',items:[{id:1,title:'<img> & film',subtitle:'作者'}],hasMore:true},{kind:'music',items:[{id:5,title:'song',subtitle:'artist'}],hasMore:false},{kind:'anime',items:[{id:8,title:'series',subtitle:'source'}],hasMore:false},{kind:'playlist',items:[{id:3,title:'list',subtitle:'mine'}],hasMore:false},{kind:'category',items:[{id:9,title:'category',subtitle:'local'}],hasMore:false}]};
  if (homeMode && url.endsWith('/api/stats')) return { videos: homeMode === 1 ? 2 : 0, categories: 1, bytes: 1024, favorites: homeMode === 1 ? 1 : 0 };
  if (homeMode && url.includes('/api/videos?size=12')) return { items: homeMode === 1 ? items : [], total: homeMode === 1 ? 2 : 0, page: 1, size: 12 };
  if (homeMode && url.includes('/api/videos?scope=history')) return { items: homeMode === 1 ? [{ ...items[0], progress: 10 }] : [], total: homeMode === 1 ? 1 : 0, page: 1, size: 8 };
  if (homeMode && url.includes('/api/videos?scope=favorites')) return { items: homeMode === 1 ? [items[1]] : [], total: homeMode === 1 ? 1 : 0, page: 1, size: 4 };
  if (url.endsWith('/api/playlists')) return emptyMode ? [] : [playlist];
  if (url.endsWith('/api/playlists/3')) return emptyMode ? { ...playlist, videoCount: 0, items: [] } : detail;
  if (url.endsWith('/api/videos/1')) return items[0];
  if (url.endsWith('/api/videos/2')) return items[1];
  if (url.endsWith('/api/videos/3')) return coCreated;
  if (url.endsWith('/api/users/1')) return { ...author, id: 1, username: 'admin', followers: 500, followerBoost: 0 };
  if (url.endsWith('/api/users/2')) return author;
  if (url.includes('/api/videos?categoryId=9&size=1')) return { items: [{ ...items[1], categoryId: 9, coverUrl: '/yingku/api/videos/2/cover' }] };
  if (url.includes('scope=user')) return { items: [items[0], coCreated], total: 2, page: 1, size: 12 };
  if (url.includes('scope=following')) return { items: [coCreated], total: 1, page: 1, size: 12 };
  if (emptyVideoMode && url.includes('/api/videos?') && (url.includes('keyword=') || url.includes('scope=favorites'))) {
    return { items: [], total: 0, page: 1, size: 12 };
  }
  if (!emptyVideoMode && url.includes('scope=favorites')) return { items: [items[0], items[1]], total: 2, page: 1, size: 12 };
  if (!emptyVideoMode && url.endsWith('/api/anime/series')) return [{ id: 8, title: 'Clannad <番外>', ruleName: 'DM84', lastEpisodeName: '第12集', cover: '' }];
  if (url.includes('/api/videos?size=8')) return { items: [items[1]], total: 1, page: 1, size: 8 };
  if (url.includes('/api/videos?size=12')) return { items: [items[0], items[1]], total: 2, page: 1, size: 12 };
  return {};
}

const sandbox = {
  console,
  setTimeout, clearTimeout, setInterval, clearInterval,
  URLSearchParams, URL, FormData, AbortController,
  localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  location: { pathname: '/yingku/', hash: '', href: '' },
  matchMedia: () => ({ matches: false }),
  XMLHttpRequest: class { open() {} send() {} setRequestHeader() {} addEventListener() {} },
  window: { meTubeMusic: { enter() {}, leave() {}, setAccount() {} }, addEventListener() {}, removeEventListener() {}, meTubePlayerTools: { bind() { return () => {}; } } },
  document: { title: '', body: makeNode(), documentElement: makeNode(), addEventListener() {}, querySelector: () => makeNode(), querySelectorAll: () => [], createElement: () => makeNode(), getElementById: () => makeNode() },
  fetch: async (url, options = {}) => { requests.push({ url, options }); return { ok: true, status: 200, json: async () => route(url) }; },
};
sandbox.globalThis = sandbox;
sandbox.window.document = sandbox.document;
sandbox.window.location = sandbox.location;
vm.createContext(sandbox);
vm.runInContext(source + '\n;globalThis.__spa={home,playlistsPage,playlistPage,playlistRow,watch,statsView,categoryPreviewItems,categoryGallery,categories,savePlaylistOrder,library,radarPanel,empty,cards,depthGallery,artworkCard,artworkOrbit,skeletonPage,musicPage,userPage,creatorByline,countText,routeParts,state,refreshSession,showInitialAuth,setAuthMode,searchPage,createWatchHistorySession};', sandbox);

const fail = [];
const check = (label, ok, detail = '') => { if (!ok) fail.push(label + (detail ? ` (${detail})` : '')); };

(async () => {
  const list = await sandbox.__spa.playlistsPage();
  check('list renders playlist link', list.includes('href="#playlist/3"'));
  check('list shows item count', list.includes('2 个视频'));
  check('list escapes the name', list.includes('周末 &lt;重温&gt;'));
  check('list escapes the description', list.includes('温柔 &amp; 安静'));
  check('list has a create button', list.includes('data-action="playlist-create"'));
  check('list uses the first video as cover', list.includes('/api/videos/1/cover'));

  const page = await sandbox.__spa.playlistPage(3);
  check('detail offers play all', page.includes('播放全部'));
  check('play all starts the playlist queue', page.includes('href="#watch/1?playlist=3"'));
  check('detail row links keep the queue', page.includes('href="#watch/2?playlist=3"'));
  check('detail escapes titles', page.includes('第一集 &lt;A&gt;') && page.includes('第二集 &quot;B&quot;'));
  check('first row cannot move up', /data-dir="-1"[^>]*disabled/.test(page));
  check('last row cannot move down', /data-dir="1"[^>]*disabled/.test(page));
  check('rows expose remove actions', page.includes('data-action="playlist-remove"'));
  check('detail has edit and delete', page.includes('data-action="playlist-edit"') && page.includes('data-action="playlist-delete"'));
  check('page headings opt into decrypted titles', page.includes('<span class="decrypt-text" data-decrypt>周末 &lt;重温&gt;</span>'));

  const row = sandbox.__spa.playlistRow(items[1], 1, 2, 3);
  check('row renders the second position', row.includes('>02<'));
  check('row links preserve the playlist', row.includes('#watch/2?playlist=3'));

  // Queue playback: watch page must follow the playlist order and stop at the end.
  sandbox.__spa.state.user = { id: 1, username: 'admin', role: 'ADMIN' };
  sandbox.location.hash = '#watch/1?playlist=3';
  const first = await sandbox.__spa.watch(1);
  check('watch shows the playlist context', first.includes('播放列表 · 周末 &lt;重温&gt;'));
  check('watch shows the queue position', first.includes('第 1 / 2 个'));
  check('watch links back to the playlist', first.includes('href="#playlist/3"') && first.includes('返回播放列表'));
  check('watch queues the next playlist item', sandbox.__spa.state.nextVideo && sandbox.__spa.state.nextVideo.id === 2);
  check('watch keeps the next button enabled before the end', !/data-player-action="next"[^>]*disabled/.test(first));
  check('current queue item is marked on the original card', first.includes('compact-card is-current') && first.includes('aria-current="true"'));
  check('watch title opts into decrypted text', first.includes('<span class="decrypt-text" data-decrypt>第一集 &lt;A&gt;</span>'));
  check('queue adds no wrapper around the card DOM', !first.includes('queue-entry'));

  sandbox.location.hash = '#watch/2?playlist=3';
  const last = await sandbox.__spa.watch(2);
  check('watch stops at the end of the queue', sandbox.__spa.state.nextVideo === null);
  check('watch disables next on the last item', /data-player-action="next"[^>]*disabled/.test(last));

  // Without a playlist parameter the page falls back to recommendations.
  sandbox.location.hash = '#watch/1';
  const plain = await sandbox.__spa.watch(1);
  check('watch without a playlist has no context chip', !plain.includes('返回播放列表'));
  check('watch without a playlist recommends another video', sandbox.__spa.state.nextVideo && sandbox.__spa.state.nextVideo.id === 2);

  // A delayed previous watch must not overwrite the active video's identity/queue.
  const savedFetch=sandbox.fetch;
  let finishOld,oldCurrent=true;
  sandbox.fetch=(url,options)=>url.endsWith('/api/videos/1')?new Promise(resolve=>{finishOld=()=>resolve({ok:true,status:200,json:async()=>items[0]});}):savedFetch(url,options);
  const previous=sandbox.__spa.watch(1,new URLSearchParams('playlist=3'),()=>oldCurrent);
  oldCurrent=false;
  await sandbox.__spa.watch(2,new URLSearchParams(),()=>true);
  finishOld();
  check('stale watch response cannot overwrite active video or queue',await previous===''&&sandbox.__spa.state.watching.id===2&&sandbox.__spa.state.playlistContext===null);
  sandbox.fetch=savedFetch;

  // A late history 401 from an earlier session is not an authentication failure in a new one.
  sandbox.__spa.state.csrf='old-token';
  const history=sandbox.__spa.createWatchHistorySession();
  let resolveHistory,historyCalls=0,historyToken;
  sandbox.fetch=(url,options)=>{historyCalls++;historyToken=options.headers['X-CSRF-Token'];return new Promise(resolve=>{resolveHistory=resolve;});};
  const oldHistory=history.send(2,3,true,false);
  sandbox.__spa.state.csrf='new-token';
  resolveHistory({ok:false,status:401});
  check('late history response from prior session is discarded',await oldHistory===null);
  check('queued prior-session write never uses the new token',await history.send(2,4,false,false)===null&&historyCalls===1&&historyToken==='old-token');
  sandbox.fetch=savedFetch;

  // Co-created videos credit every creator and offer the owner's follow control.
  sandbox.__spa.state.user = { id: 9, username: 'viewer', role: 'USER' };
  sandbox.location.hash = '#watch/3';
  const co = await sandbox.__spa.watch(3);
  check('co-created byline names both creators', co.includes('href="#user/1"') && co.includes('href="#user/2"') && co.includes('小林'));
  check('co-created watch says how many people made it', co.includes('2 人联合投稿'));
  check('watch offers a real follow button for the creator', co.includes('data-action="follow"') && co.includes('data-id="1"'));
  check('follow button carries the real follower count', co.includes('data-followers-for="1"') && co.includes('500'));

  const byline = sandbox.__spa.creatorByline(coCreated);
  check('byline separates co-creators with the multiplication sign', byline.includes('creator-x') && byline.includes('×'));
  check('byline falls back to the uploader', sandbox.__spa.creatorByline(items[0]).includes('href="#user/1"'));

  // The creator page merges the profile with videos the user owns or co-created.
  const user = await sandbox.__spa.userPage(2, new URLSearchParams());
  const userRequest = requests.filter(r => r.url.includes('authorId=2')).at(-1);
  check('creator page asks for the user scope', !!userRequest && userRequest.url.includes('scope=user'));
  check('creator page renders the creator hero', user.includes('creator-hero') && user.includes('小林'));
  check('creator page shows formatted followers', user.includes('1.2 万') && user.includes('data-followers-for="2"'));
  check('creator page offers follow', user.includes('data-action="follow"') && user.includes('data-id="2"'));
  check('creator page keeps pagination for a non-empty list', user.includes('class="pagination"'));
  author.self = true;
  const own = await sandbox.__spa.userPage(2, new URLSearchParams());
  check('own creator page hides the follow button', !own.includes('data-action="follow"') && own.includes('这是你自己的作者主页'));
  author.self = false;
  let invalidAuthor = false;
  const beforeInvalid = requests.length;
  try { await sandbox.__spa.userPage(0, new URLSearchParams()); } catch { invalidAuthor = true; }
  check('invalid creator ids are rejected without a request', invalidAuthor && requests.length === beforeInvalid);

  // 关注动态 is an ordinary library scope with its own copy.
  const following = await sandbox.__spa.library('following', new URLSearchParams());
  check('following feed asks the following scope', requests.at(-1).url.includes('scope=following'));
  check('following feed explains what appears there', following.includes('你关注的作者和联合投稿的新视频'));
  check('following feed keeps the library shape', following.includes('library-page') && following.includes('pagination'));
  check('non-empty feed still shows the real page count', following.includes('第 1 / 1 页'));

  // 流体云音乐 renders its own stage and upload entry.
  const music = sandbox.__spa.musicPage();
  check('music page mounts the cloud stage', music.includes('data-cloud-page') && music.includes('cloud-canvas'));
  check('music page opens a real upload dialog action', music.includes('data-action="music-upload"'));
  check('music page labels the local library', music.includes('流体云音乐'));

  check('count formatting keeps 万 and 亿 readable', sandbox.__spa.countText(12000) === '1.2 万' && sandbox.__spa.countText(100000000) === '1 亿' && sandbox.__spa.countText(999) === '999');

  const stats = sandbox.__spa.statsView({ users: 3, videos: 5, categories: 7, favorites: 2, bytes: 1048576, plays: 9 }, true);
  check('stats expose count-up targets for numeric metrics', stats.includes('data-count="3"') && stats.includes('data-count="5"') && stats.includes('data-count="9"'));
  check('formatted capacity stays a plain string', stats.includes('1.0 MB') && !stats.includes('data-count="1048576"'));
  check('admin storage exposes the 14-cell RAM strip', stats.includes('ram-bar') && stats.includes('本地磁盘'));

  emptyMode = true;
  const none = await sandbox.__spa.playlistsPage();
  check('empty playlist list explains how to start', none.includes('还没有播放列表') && none.includes('新建第一个播放列表'));
  const emptyDetail = await sandbox.__spa.playlistPage(3);
  check('empty playlist detail guides to the library', emptyDetail.includes('这个播放列表还是空的') && emptyDetail.includes('href="#library"'));
  check('empty playlist detail hides play all', !emptyDetail.includes('播放全部'));
  emptyMode = false;

  // Category galleries retain server counts and use real covers when available.
  sandbox.__spa.state.categories = [
    { id: 3, name: '动漫 <经典>', description: '温柔 & 安静', videoCount: 2 },
    { id: 9, name: '音乐', description: '', videoCount: 1 },
    { id: 4, name: '纪录片', description: '', videoCount: 0 },
    { id: 5, name: '暂无封面', description: '', videoCount: 3 },
  ];
  const galleryItems = await sandbox.__spa.categoryPreviewItems(items);
  check('known video supplies category artwork', galleryItems[0].illustration === false && galleryItems[0].videoCount === 2);
  check('missing category preview loads its own real cover', galleryItems[1].image === '/yingku/api/videos/2/cover' && galleryItems[1].illustration === false);
  check('empty category uses a labelled illustration without fake videos', galleryItems[2].illustration === true && galleryItems[2].videoCount === 0);
  check('preview failure preserves real category count', galleryItems[3].illustration === true && galleryItems[3].videoCount === 3);
  const categoryFallback = sandbox.__spa.categoryGallery(galleryItems);
  check('gallery fallback preserves native filter routes', categoryFallback.includes('href="#library?categoryId=3"'));
  check('gallery fallback escapes category text', categoryFallback.includes('动漫 &lt;经典&gt;') && categoryFallback.includes('温柔 &amp; 安静'));
  check('gallery fallback identifies illustration images', categoryFallback.includes('主题插画'));
  check('category route awaits an actual rendered gallery', (await sandbox.__spa.categories()).includes('category-grid'));

  const ordered = { ...playlist, items: [...items] };
  const playAll = { href: '#watch/1?playlist=3' };
  sandbox.__spa.state.playlist = ordered;
  await sandbox.__spa.savePlaylistOrder(ordered, [2, 1], { querySelector: () => playAll });
  const request = requests.at(-1);
  check('reorder uses the existing PUT endpoint', request.url.endsWith('/api/playlists/3/order') && request.options.method === 'PUT');
  check('reorder sends the complete numeric permutation', request.options.body === '{"ids":[2,1]}');
  check('reorder keeps CSRF protection', request.options.headers['X-CSRF-Token'] === sandbox.__spa.state.csrf);
  check('successful reorder updates the local queue', ordered.items.map(item => item.id).join(',') === '2,1');
  check('play all follows the reordered first video', playAll.href === '#watch/2?playlist=3');
  const countBeforeInvalid = requests.length;
  let rejected = false;
  try { await sandbox.__spa.savePlaylistOrder(ordered, [1, 1], { querySelector: () => playAll }); } catch { rejected = true; }
  check('invalid permutations are rejected without a request', rejected && requests.length === countBeforeInvalid);

  // Search empty states use a real radar visual with the escaped query and a
  // true zero count; other empty states keep the ordinary icon.
  emptyVideoMode = true;
  const keyword = '<img src=x onerror=alert(1)> & 空';
  const search = await sandbox.__spa.library('library', new URLSearchParams({ keyword }));
  check('empty search mounts the radar scope', search.includes('data-radar') && search.includes('radar-canvas') && search.includes('没有找到结果'));
  check('radar carries the escaped real query', search.includes('&lt;img src=x onerror=alert(1)&gt; &amp; 空') && !search.includes('<img src=x'));
  check('radar stays decorative', /class="radar-empty-visual"[^>]*aria-hidden="true"/.test(search));
  check('empty search reports the real zero total', search.includes('共 0 个视频'));
  check('empty search offers the discovery route, not an upload shortcut', search.includes('href="#library"') && !search.includes('data-action="upload"') && !search.includes('data-action="batch-import"'));
  const favorites = await sandbox.__spa.library('favorites', new URLSearchParams());
  check('non-search empty states keep the ordinary empty icon', favorites.includes('empty-icon') && !favorites.includes('data-radar'));
  // An empty list used to render a meaningless "第 1 / 1 页" pill under the empty state.
  check('empty search hides the pagination pill', !search.includes('class="pagination"'));
  check('empty favorites hides the pagination pill', !favorites.includes('class="pagination"'));
  emptyVideoMode = false;
  const normalLibrary = await sandbox.__spa.library('library', new URLSearchParams());
  check('unfiltered library offers batch import', normalLibrary.includes('data-action="batch-import"'));

  const unified=await sandbox.__spa.searchPage(new URLSearchParams({keyword:'<img> &',kind:'all'}));
  check('unified search escapes metadata',unified.includes('&lt;img&gt; &amp; film')&&!unified.includes('<img> & film'));
  check('unified results link to exact media routes',['#watch/1','#music?track=5','#animeDetail/8','#playlist/3','#library?categoryId=9'].every(href=>unified.includes('href="'+href+'"')));
  check('unified search offers type-specific pagination',unified.includes('kind=video')&&unified.includes('更多结果'));
  const blankSearch=await sandbox.__spa.searchPage(new URLSearchParams({keyword:'  '}));
  check('blank search never fabricates results',blankSearch.includes('输入关键词')&&!blankSearch.includes('media-search-hit'));
  const skeleton = sandbox.__spa.skeletonPage('watch');
  check('skeleton mounts the lattice loader', skeleton.includes('data-lattice-loader') && skeleton.includes('data-lattice-label="正在准备播放"') && skeleton.includes('role="status"'));
  check('skeleton keeps a readable loading fallback', skeleton.includes('lattice-fallback') && skeleton.includes('正在准备播放'));
  check('skeleton never fabricates a percentage', !skeleton.includes('%'));

  const art = { file: 'hero-sakura.jpg', title: '樱花 & <夏>', subtitle: '春日 "来信"', alt: '少女 <A>' };
  const artCard = sandbox.__spa.artworkCard(art, 2);
  check('artwork keeps one real preview action', (artCard.match(/data-action="artwork"/g) || []).length === 1 && artCard.includes('data-index="2"'));
  check('artwork escapes all copy', artCard.includes('樱花 &amp; &lt;夏&gt;') && artCard.includes('春日 &quot;来信&quot;') && artCard.includes('alt="少女 &lt;A&gt;"'));
  check('artwork adds only a decorative colour copy', (artCard.match(/<img /g) || []).length === 2 && /class="chroma-color"[^>]*alt=""[^>]*aria-hidden="true"/.test(artCard));
  check('both artwork images use the same real asset', (artCard.match(/hero-sakura\.jpg/g) || []).length === 2);
  const gallery = sandbox.__spa.depthGallery(artCard, 'image', 'artwork-grid', '画面收藏', true, 'data-chroma');
  check('gallery opts into Holo and Chroma on the source grid', gallery.includes('data-holo') && gallery.includes('data-chroma') && gallery.includes('data-depth-kind="image"'));
  check('gallery keeps its real accessible label', gallery.includes('data-depth-label="画面收藏"'));
  check('home wires Chroma only to the real artwork gallery', source.includes("depthGallery(artworks.map(artworkCard).join(''),'image','artwork-grid','画面收藏',true,'data-chroma')"));
  check('home hero does not add thumbnail trails over its artwork and title', !source.includes('class="spotlight" data-image-trail') && !source.includes("meTubeImageTrail?.mount(root,features.map(f=>imagePath(artworks[f.art].file)))"));
  check('real headings mount the decrypt layer', source.includes('meTubeDecrypt?.mount(root)'));
  const orbit = sandbox.__spa.artworkOrbit();
  check('artwork orbit anchors a labelled group', orbit.includes('data-orbit-gallery') && orbit.includes('role="group"') && orbit.includes('aria-label="30 张画面轨道"'));
  check('artwork orbit keeps its island and loading fallback', orbit.includes('class="orbit-island"') && orbit.includes('artwork-orbit-loading') && orbit.includes('正在准备画面轨道'));
  check('artwork orbit documents keyboard use', orbit.includes('aria-describedby="orbit-help"') && orbit.includes('id="orbit-help"') && orbit.includes('使用左右方向键浏览画面'));
  check('home puts the orbit ahead of the stack gallery', source.includes('${artworkOrbit()}${depthGallery('));
  check('orbit mounts with the render lifecycle', source.includes("window.meTubeOrbit?.mount($('#main'))"));
  check('orbit cleans up on route change and failure', (source.match(/window\.meTubeOrbit\?\.unmount\(\$\('#main'\)\)/g) || []).length >= 2);
  check('scroll reveal mounts after the scroll reset', source.includes("window.scrollTo(0,0);window.meTubeScrollReveal?.mount($('#main'))"));
  check('scroll reveal cleans up on route change and failure', (source.match(/window\.meTubeScrollReveal\?\.unmount\(\$\('#main'\)\)/g) || []).length >= 2);
  check('counter and rotating text join the shared interactions', source.includes('window.meTubeCountRoll') && source.includes('window.meTubeRotatingText?.mount(root)'));

  homeMode = 1;
  sandbox.__spa.state.user = { id: 1, username: 'admin', role: 'ADMIN' };
  sandbox.__spa.state.categories = [{ id: 3, name: '动漫', videoCount: 1 }];
  const home = await sandbox.__spa.home();
  check('cinematic hero comes before discovery filters and real videos', home.indexOf('class="spotlight"') < home.indexOf('class="discover-heading"') && home.indexOf('class="discover-heading"') < home.indexOf('最近入库'));
  check('home hero uses the enhanced CLANNAD group artwork', home.includes('entry/clannad-group.jpg') && home.includes('data-art="7"'));
  check('home retains working hero controls', ['feature-prev','feature-next','feature-select','feature-pause','artwork'].every(action => home.includes(`data-action="${action}"`)) && home.includes('href="#library"'));
  check('home hero mounts the full glass stage', ['glass-light','glass-cursor','glass-sheen','glass-edge','glass-stage-index'].every(name => home.includes(`class="${name}"`)) && home.includes('正在放映') && home.includes('MeTube · CLANNAD'));
  check('glass hero keeps the artwork preview action', home.includes('看大图') && home.includes('data-index="7"'));
  check('home eyebrow rotates the real browse modes', home.includes('data-rotate-words="按分类找片|按最新找片|按播放找片|按标题找片"') && home.includes('aria-label="按分类、最新、播放或标题找片"') && home.includes('<span class="rotate-word" aria-hidden="true">按分类找片</span>'));
  check('home renders the orbit island ahead of the stack gallery', home.indexOf('data-orbit-gallery') > 0 && home.indexOf('data-orbit-gallery') < home.indexOf('data-depth-kind="image"'));
  check('home renders real categories and recent videos', home.includes('动漫') && home.includes('第一集 &lt;A&gt;') && home.includes('第二集 &quot;B&quot;'));
  check('home retains actual viewing and favorite sections', home.includes('继续观看') && home.includes('我的收藏'));
  homeMode = 2;
  sandbox.__spa.state.categories = [];
  const emptyHome = await sandbox.__spa.home();
  check('empty home gives real upload entry without fake videos', emptyHome.includes('上传第一段视频') && !emptyHome.includes('继续观看') && !emptyHome.includes('我的收藏'));
  check('empty home offers optional local demo without fake media',emptyHome.includes('data-demo-media')&&emptyHome.includes('data-demo-generate')&&emptyHome.includes('data-demo-links')&&!home.includes('data-demo-media'));
  check('empty home exposes local onboarding and batch import', emptyHome.includes('library-start-title') && emptyHome.includes('data-action="batch-import"') && emptyHome.includes('href="#music"'));
  check('populated home retains import but not onboarding', home.includes('data-action="batch-import"') && !home.includes('library-start-title'));
  homeMode = 0;

  // Collection upgrades: category chips on favorites, inline filter, batch organize, anime strip, and queue playback.
  sandbox.__spa.state.categories = [{ id: 3, name: '动漫', videoCount: 2 }];
  const favPage = await sandbox.__spa.library('favorites', new URLSearchParams());
  check('favorites exposes category chips, sort label, inline filter and organize action', favPage.includes('data-chip-group="favorites"') && favPage.includes('最近收藏') && favPage.includes('data-collection-filter') && favPage.includes('data-action="organize-toggle"'));
  check('favorites exposes queue playback and anime quick strip', favPage.includes('href="#watch/1?queue=favorites"') && favPage.includes('我的追番') && favPage.includes('Clannad &lt;番外&gt;') && favPage.includes('href="#anime/series/8"'));
  sandbox.location.hash = '#anime/series/8';
  const animeSeriesRoute = sandbox.__spa.routeParts();
  check('anime series quick strip hash resolves to animeDetail', animeSeriesRoute.route === 'animeDetail' && animeSeriesRoute.id === '8');
  sandbox.location.hash = '#watch/1?queue=favorites&qsort=popular';
  const favWatch = await sandbox.__spa.watch(1);
  check('watch supports collection queue sidebar and next link', favWatch.includes('我的收藏队列') && favWatch.includes('返回我的收藏') && sandbox.__spa.state.nextVideo && sandbox.__spa.state.nextVideo.id === 2 && favWatch.includes('href="#watch/2?queue=favorites&amp;qsort=popular"'));
  check('playlist detail exposes batch source picker button', page.includes('data-action="playlist-browse-add"'));

  // Exercise the actual auth-session flow with stable drawer nodes.
  const originalQuery = sandbox.document.querySelector;
  const authNodes = new Map();
  const nodeFor = selector => {
    if (!authNodes.has(selector)) authNodes.set(selector, makeNode());
    return authNodes.get(selector);
  };
  nodeFor('#auth-form').elements = { username: makeNode(), password: makeNode() };
  sandbox.document.querySelector = nodeFor;
  let opened = 0;
  sandbox.window.meTubeEntryDialog = { reset() {}, open() { opened++; return true; } };
  authFixture = { user: null, csrf: 'setup-token', needsSetup: true };
  await sandbox.__spa.refreshSession();
  sandbox.__spa.showInitialAuth();
  check('first run opens registration instead of login', opened === 1 && sandbox.__spa.state.register);
  check('first run explains administrator enrollment', nodeFor('#auth-title').textContent.includes('首次设置') && nodeFor('#auth-subtitle').textContent.includes('管理员'));
  check('first run preserves the CSRF token', sandbox.__spa.state.csrf === 'setup-token');
  check('registration uses new-password autocomplete', nodeFor('#auth-form').elements.password.autocomplete === 'new-password');
  authFixture = { user: null, csrf: 'normal-token', needsSetup: false };
  await sandbox.__spa.refreshSession();
  sandbox.__spa.showInitialAuth();
  check('returning libraries do not auto-open the register drawer', opened === 1 && !sandbox.__spa.state.needsSetup);
  sandbox.__spa.setAuthMode(true);
  check('ordinary registration keeps its ordinary copy', !nodeFor('#auth-title').textContent.includes('首次设置'));
  authFixture = { user: null, csrf: 'legacy-token' };
  await sandbox.__spa.refreshSession();
  check('older API responses never incorrectly trigger setup', !sandbox.__spa.state.needsSetup);
  sandbox.document.querySelector = originalQuery;

  if (fail.length) {
    console.error('SPA render checks failed:');
    for (const item of fail) console.error(' - ' + item);
    process.exit(1);
  }
  console.log('SPA render checks passed: playlists, escaping, queue playback and real category covers/counts');
})();
