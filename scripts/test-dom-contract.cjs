// Static contract check: every element id referenced by app.js exists in
// index.html, every data-close target resolves, and nav routes are routable.
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'src/main/webapp/static/index.html'), 'utf8');
const js = fs.readFileSync(path.join(root, 'src/main/webapp/static/js/app.js'), 'utf8');

const fail = [];
const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
// These are rendered by app.js itself (home hero, artwork dialog, player,
// profile form), so they are not expected in the static shell.
const dynamicIds = new Set(['feature-content', 'feature-count', 'artwork-dialog', 'artwork-image', 'artwork-title', 'artwork-description', 'artwork-count', 'artwork-download', 'player', 'resume-note', 'password-form', 'password-error']);
const referenced = new Set([...js.matchAll(/\$\('#([\w-]+)'\)/g)].map((m) => m[1]));
const missing = [...referenced].filter((id) => !ids.has(id) && !dynamicIds.has(id));
if (missing.length) fail.push(`ids referenced by app.js but missing in index.html: ${missing.join(', ')}`);

const closes = [...html.matchAll(/data-close="([^"]+)"/g)].map((m) => m[1]);
const missingCloses = [...new Set(closes)].filter((id) => !ids.has(id));
if (missingCloses.length) fail.push(`data-close targets missing: ${missingCloses.join(', ')}`);

const navRoutes = [...html.matchAll(/data-nav="([^"]+)"/g)].map((m) => m[1]);
const titlesMatch = js.match(/const titles=\{([^}]+)\}/);
const titles = titlesMatch ? Object.fromEntries([...titlesMatch[1].matchAll(/(\w+):/g)].map((m) => [m[1], true])) : {};
const unknownRoutes = navRoutes.filter((route) => !titles[route]);
if (unknownRoutes.length) fail.push(`nav routes without a title/route entry: ${unknownRoutes.join(', ')}`);
for (const required of ['playlists', 'playlist']) if (!titles[required]) fail.push(`titles is missing ${required}`);

for (const [label, pattern] of [
  ['playlist page renderer', /async function playlistPage\(/],
  ['playlists page renderer', /async function playlistsPage\(/],
  ['playlist picker', /async function openPlaylistPicker\(/],
  ['playlist create action', /action==='playlist-create'/],
  ['playlist reorder action', /action==='playlist-move'/],
  ['playlist route dispatch', /route==='playlists'/],
  ['player keeps playlist context', /state\.playlistContext\?`\?playlist=/],
  ['card links carry playlist id', /function videoCard\(v,\{[^}]*playlistId=null/],
  ['card menu takes a history flag', /function videoMenu\(v,\{history=false\}=\{\}\)/],
  ['history cards render a removal entry', /function cards\([^)]*history=false[^)]*\)\{[\s\S]{0,200}videoCard\(v,\{showCoverRepair:upload,history\}\)/],
  ['removal entry is wired to the action', /data-action="remove-history"/],
  ['removal handler deletes that video only', /api\(`\/videos\/\$\{Number\(id\)\}\/history`,\{method:'DELETE'\}/],
  ['watch page keeps the shortcut dialog', /socialSection\(v\)\}\$\{playerHelpDialog\(\)\}/],
  ['danmaku bar is rendered', /function danmakuBar\(\)/],
  ['danmaku engine is attached to the player', /window\.meTubeDanmaku\?\.attach\(\{player/],
  ['comment panel is rendered', /function socialSection\(v\)/],
  ['comment panel is bound on playback', /const social=bindSocial\(v\)/],
  ['coin action posts coins', /action==='coin'/],
  ['coin state repaints the button', /function applyCoin\(video\)/],
  ['danmaku settings dialog is rendered', /id="danmaku-settings-dialog"/],
  ['danmaku style picker is a jelly radio group', /jellyGroup\('danmaku-mode','样式'/],
  ['jelly radio groups are mounted on the watch page', /window\.meTubeJellyRadio\?\.mount\(\$\('#main'\)\)/],
  ['coin control is a pulse heart', /pulse-heart \$\{coin\?'is-saved':''\}" id="coin-button"/],
  ['coin pulse runs after the server answers', /window\.meTubePulseHeart\.pulse\(summary,\{liked:!!mine,count:total\}\)/],
]) if (!pattern.test(js)) fail.push(`missing expected implementation: ${label}`);

const dialogs = ['playlist-dialog', 'playlist-picker'];
for (const id of dialogs) if (!ids.has(id)) fail.push(`dialog #${id} is missing from index.html`);
for (const required of ['follower-dialog', 'follower-form', 'follower-heading', 'follower-count', 'follower-hint', 'follower-error',
  'creator-selected', 'creator-select', 'creator-add', 'creator-hint', 'creator-ids'])
  if (!ids.has(required)) fail.push(`follow/co-creation markup #${required} is missing from index.html`);
if (!/name="creatorIds"/.test(html)) fail.push('the upload form no longer submits co-creators');

// Follow, custom follower counts and co-creation all share one service surface.
if (!titles.following || !titles.user) fail.push('titles is missing the following/user routes');
if (!navRoutes.includes('following')) fail.push('the sidebar has no following route');
for (const [label, pattern] of [
  ['following route dispatch', /'uploads','following'\]\.includes\(route\)/],
  ['creator page dispatch', /route==='user'\)html=await userPage\(id,params\)/],
  ['follow scope mapping', /following:'following'/],
  ['creator page renderer', /async function userPage\(id,params\)/],
  ['creator byline joins real creators', /function creatorByline\(v\)/],
  ['follow button markup', /data-action="follow"/],
  ['follow buttons stay in sync', /function syncFollow\(id,value,followers\)/],
  ['follow action hits the user route', /api\(`\/users\/\$\{uid\}\/follow`,\{method:value\?'POST':'DELETE'\}\)/],
  ['follower counts render with 万/亿 units', /const countText=n=>/],
  ['admin follower action', /action==='user-followers'/],
  ['admin follower endpoint scoped to dialog', /api\(`\/admin\/users\/\$\{id\}\/followers`,json\('PUT',\{count\}\),current\)/],
  ['creator picker renderer', /function renderCreatorPicker\(\)/],
  ['creator picker loads real users within session', /api\('\/users',\{\},current\);if\(!current\(\)\)return;state\.creatorUsers=users/],
  ['upload submits co-creator ids', /data\.set\('creatorIds',state\.coCreators/],
  ['co-creation is capped at four', /state\.coCreators\.length>=4/],
  ['follow route is part of the main bloom list', /'uploads','following','user','playlists'/]
]) if (!pattern.test(js)) fail.push(`missing expected implementation: ${label}`);
const followCss = fs.readFileSync(path.join(root, 'src/main/webapp/static/css/follow.css'), 'utf8');
for (const selector of ['.creator-link', '.creator-hero', '.follow-button', '.creator-chip'])
  if (!followCss.includes(selector)) fail.push(`follow.css is missing ${selector}`);
if (html.indexOf('follow.css?v=follow5') < 0) fail.push('follow.css is not linked');
if (html.indexOf('follow.css?v=follow5') > html.indexOf('<script src="static/js/music.js')) fail.push('follow.css loads after the first script');

// 流体云音乐 is a route of its own with its own upload dialog and player module.
if (!navRoutes.includes('music')) fail.push('the sidebar has no music route');
for (const [label, pattern] of [
  ['music page renderer', /function musicPage\(\)/],
  ['music route dispatch', /route==='music'\)html=await musicPage\(\)/],
  ['music player mount', /window\.meTubeCloud\?\.mount\(\$\('#main'\)/],
  ['music upload dialog', /id="music-upload-dialog"/],
  ['music upload form', /id="music-upload-form"/],
  ['music upload action', /action==='music-upload'\)\{window\.meTubeCloud\?\.openUpload/]
]) {
  if (label === 'music upload dialog' || label === 'music upload form') {
    if (!pattern.test(html)) fail.push(`missing expected implementation: ${label}`);
  } else if (!pattern.test(js)) fail.push(`missing expected implementation: ${label}`);
}
for (const asset of ['cloud-music.css?v=cloud6', 'cloud-music.js?v=cloud8']) {
  if (!html.includes(asset)) fail.push(`${asset} is not loaded`);
  if (html.indexOf(asset) < 0) continue;
  if (asset.endsWith('.css') && html.indexOf(asset) > html.indexOf('<script src="static/js/music.js')) fail.push(`${asset} loads after the first script`);
  if (asset.endsWith('.js') && html.indexOf(asset) > html.indexOf('app.js?v=interact35')) fail.push(`${asset} loads after the app`);
}

// Stepper, Rubber Segment and Squish Switch ship markup the app has to hand over to,
// so the asset tags, their load order and the hooks are checked together.
const assets = [
  ['stepper.css?v=stepper3', 'stepper.js?v=stepper3'],
  ['rubber-segment.css?v=segment1', 'rubber-segment.js?v=segment1'],
  ['squish-switch.css?v=squish1', 'squish-switch.js?v=squish1'],
  ['danmaku.css?v=danmaku5', 'danmaku.js?v=danmaku2-idle1'],
  ['jelly-radio.css?v=jelly1', 'jelly-radio.js?v=jelly1'],
  ['pulse-heart.css?v=pulse1', 'pulse-heart.js?v=pulse1']
];
for (const [sheet, script] of assets) {
  if (!html.includes(`<link rel="stylesheet" href="static/css/${sheet}">`)) fail.push(`${sheet} is not linked`);
  if (!html.includes(`<script src="static/js/${script}" defer></script>`)) fail.push(`${script} is not loaded`);
}
if (!html.includes('app.js?v=interact35')) fail.push('app.js is still served under a stale cache version');
for (const [, script] of assets) {
  if (html.indexOf(script) > html.indexOf('app.js?v=interact35')) fail.push(`${script} loads after the app`);
}
for (const [sheet] of assets) {
  if (html.indexOf(sheet) > html.indexOf('<script src="static/js/music.js')) fail.push(`${sheet} loads after the first script`);
}
// The coin/comment panel has no module of its own, so only its stylesheet is pinned.
if (!html.includes('<link rel="stylesheet" href="static/css/social.css?v=social3">')) fail.push('social.css is not linked');
if (html.indexOf('social.css?v=social3') > html.indexOf('<script src="static/js/music.js')) fail.push('social.css loads after the first script');

// The global form rule gives every control width:100%, which turned the 弹幕随屏幕缩放
// checkbox into a 59px bar; the reset and the filter wording only show up once rendered.
const shellCss = fs.readFileSync(path.join(root, 'src/main/webapp/static/css/app.css'), 'utf8');
const danmakuCss = fs.readFileSync(path.join(root, 'src/main/webapp/static/css/danmaku.css'), 'utf8');
if (!/input\[type=checkbox\][^}]*width:auto/.test(shellCss)) fail.push('app.css lost the intrinsic checkbox size');
if (!js.includes('按类型显示')) fail.push('the danmaku filter section no longer says chips are shown, not filtered out');
if (!/class="dm-note"/.test(js) || !/\.dm-note\{/.test(danmakuCss)) fail.push('the danmaku filter hint lost its markup or style');
// On phones the nowrap jelly-radio chip rows (style + color) spilled past the viewport and hid the last options.
const danmaku640 = danmakuCss.slice(danmakuCss.indexOf('@media(max-width:640px)'));
if (!/\.danmaku-bar \.danmaku-group\{[^}]*flex:1 1 100%/.test(danmaku640) || !/\.danmaku-bar \.jelly-radio\{flex-wrap:wrap/.test(danmaku640)) fail.push('the ≤640px danmaku chip rows lost their wrap and overflow the phone viewport');
// .watch-social also carries the clipped .panel corner; a right-aligned coin menu gets cropped there.
const socialCss = fs.readFileSync(path.join(root, 'src/main/webapp/static/css/social.css'), 'utf8');
if (!/\.coin-menu \.video-menu-content\{[^}]*left:0/.test(socialCss)) fail.push('coin menu no longer opens inside the watch panel');
// A portrait upload in the fixed 16:9 frame is a strip between black bars; the stage takes the clip's own ratio.
const interactionsCss = fs.readFileSync(path.join(root, 'src/main/webapp/static/css/video-interactions.css'), 'utf8');
if (!/videoWidth/.test(js) || !/dataset\.orientation=width<height\?'portrait'/.test(js)) fail.push('app.js no longer marks portrait players');
if (!/\.player-wrap\[data-orientation="portrait"\]\{[^}]*aspect-ratio:var\(--video-w,9\)\/var\(--video-h,16\)/.test(interactionsCss)) fail.push('video-interactions.css lost the portrait stage');
if (!/body\.theater-mode \.player-wrap\[data-orientation="portrait"\]\{/.test(interactionsCss)) fail.push('theater mode stretches portrait players again');
// A long filename title used to break mid-word ("optimi/zed") because the action buttons
// squeezed the copy column; the info row now wraps so the title keeps its own line. On a
// phone the title steps down to 20px so a 26-char filename fits one line instead of
// orphaning its last character, and balance tidies any title that still has to wrap.
if (!html.includes('video-interactions.css?v=yt9')) fail.push('video-interactions.css is served under a stale cache version');
if (!/\.watch-info\{flex-wrap:wrap\}/.test(interactionsCss) || !/\.watch-copy\{flex:1 1 320px\}/.test(interactionsCss) || !/\.watch-actions\{flex:0 0 auto;margin-left:auto/.test(interactionsCss)) fail.push('the watch info row no longer wraps, so long titles break mid-word again');
if (!/\.watch-copy h1\{overflow-wrap:anywhere;text-wrap:balance;font-size:22px\}/.test(interactionsCss)) fail.push('the watch title lost its balanced wrap');
if (!/@media\(max-width:660px\)\{\.watch-copy h1\{font-size:20px\}/.test(interactionsCss)) fail.push('the phone watch title no longer steps down, so long filenames orphan a character');
for (const [label, pattern] of [
  ['upload stepper handover', /window\.meTubeStepper\?\.open\(/],
  ['role segment markup', /data-rubber-segment/],
  ['account switch markup', /data-squish-switch/]
]) if (!pattern.test(js)) fail.push(`app.js has no ${label}`);

// Narrow-screen type once sank below the 11px floor (feature dots at ≤520, orbit caption at ≤560).
const typoCss = fs.readFileSync(path.join(root, 'src/main/webapp/static/css/typography.css'), 'utf8');
const orbitCss = fs.readFileSync(path.join(root, 'src/main/webapp/static/css/depth-carousel.css'), 'utf8');
const dots520 = typoCss.slice(typoCss.indexOf('@media(max-width:520px)'));
if (!/\.feature-dots button b\{font-size:11px\}/.test(dots520)) fail.push('the ≤520px feature digits lost their 11px floor');
const caption560 = orbitCss.slice(orbitCss.indexOf('@media(max-width:560px)'));
if (!/\.artwork-orbit-loading\{inset:4% 2%;font-size:11px\}/.test(caption560)) fail.push('the ≤560px orbit caption lost its 11px floor');

// Generated text is invisible to a DOM walk until its state renders, so the floor is checked in the
// stylesheet instead: no pseudo rule may size type below 11px. 正在播放 and SYS.FAULT both sat at
// 10px this way, and a dead 8px that only lost to typography.css would resurface if it stopped losing.
const cssDir = path.join(root, 'src/main/webapp/static/css');
for (const file of fs.readdirSync(cssDir).filter((n) => n.endsWith('.css'))) {
  const css = fs.readFileSync(path.join(cssDir, file), 'utf8');
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/::?(before|after)\s*$/.test(m[1].trim().split(/\s*,\s*/).pop())) continue;
    const px = parseFloat((m[2].match(/font(?:-size)?\s*:\s*[^;}]*?([\d.]+)px/) || [])[1] || 'NaN');
    if (px > 0 && px < 11) fail.push(`${file} sizes a pseudo element at ${px}px, below the 11px floor`);
  }
}

// The 正在播放 badge once lived in .cover::after, which cyber-ui.css switches off for every
// .video-card .cover::after — a real playback state with no visible indicator. It is markup now.
if (!/class="now-playing">正在播放</.test(js)) fail.push('the now-playing badge is no longer real markup');
const playlistCss = fs.readFileSync(path.join(root, 'src/main/webapp/static/css/playlists.css'), 'utf8');
if (!/\.compact-card\.is-current \.cover \.now-playing\{[^}]*font-size:11px/.test(playlistCss)) fail.push('the now-playing badge lost its style or its 11px floor');

if (fail.length) {
  console.error('DOM contract failed:');
  for (const item of fail) console.error(' - ' + item);
  process.exit(1);
}
console.log(`DOM contract passed: ${referenced.size} ids referenced, ${ids.size} present, ${navRoutes.length} nav routes, ${dialogs.length} playlist dialogs`);
