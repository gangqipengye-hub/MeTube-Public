/* Audius public read-only adapter. Never fetch or store audio bytes here. */
(function (root) {
 'use strict';
 const BASE = 'https://api.audius.co/v1';
 const LIMIT = 20;
 const ID = /^[A-Za-z0-9]{1,64}$/;
 const error = (message, code) => Object.assign(new Error(message), {code});
 function httpsUrl(value) {
  try {
   const u = new URL(value);
   const host = u.hostname.replace(/\.$/,'');
   if (u.protocol !== 'https:' || u.username || u.password || u.port || !host.includes('.') || /^(?:\d+\.|\[)/.test(host) || /\.(?:local|localhost|internal|test|invalid|lan|home|corp)$/.test(host)) return '';
   return u.href;
  } catch { return ''; }
 }
 function sourceUrl(value) {
  if (typeof value !== 'string' || !value) return '';
  try {
   const u = new URL(value, 'https://audius.co');
   return u.origin === 'https://audius.co' && !u.username && !u.password && u.pathname.split('/').filter(Boolean).length >= 2 ? u.href : '';
  } catch { return ''; }
 }
 const nonempty = v => v != null && (typeof v !== 'object' || Object.keys(v).length > 0);
 function normalize(raw) {
  if (!raw || !ID.test(String(raw.id || '')) || typeof raw.title !== 'string' || !raw.title.trim() || typeof raw.user?.name !== 'string' || !raw.user.name.trim()) return null;
  const duration = typeof raw.duration === 'number' ? raw.duration : NaN, link = sourceUrl(raw.permalink);
  let reason = '';
  if (raw.is_delete || raw.is_available === false) reason = '曲目已下架或不可用';
  else if (raw.is_unlisted || raw.is_private || raw.is_scheduled_release) reason = '非公开发行';
  else if (raw.is_stream_gated || nonempty(raw.stream_conditions) || nonempty(raw.access_authorities) || nonempty(raw.allowed_api_keys)) reason = '作者或地区访问限制';
  else if (raw.is_streamable !== true || raw.access?.stream === false || raw.stream === false) reason = '未获公开在线播放许可';
  else if (!link || !Number.isFinite(duration) || duration <= 0) reason = '缺少完整曲目信息';
  const artwork = httpsUrl(raw.artwork?.['480x480']) || httpsUrl(raw.artwork?.['150x150']) || httpsUrl(raw.artwork?.['1000x1000']);
  const artworkMirrors = artwork && Array.isArray(raw.artwork?.mirrors) ? raw.artwork.mirrors.map(m => {
   const base = httpsUrl(m);
   if (!base) return '';
   try { const p = new URL(artwork), u = new URL(base); return u.origin + p.pathname + p.search; } catch { return ''; }
  }).filter((u, i, list) => u && u !== artwork && list.indexOf(u) === i) : [];
  const license = typeof raw.license === 'string' ? raw.license.trim() : '';
  return {provider:'Audius', trackId:String(raw.id), title:raw.title, artist:raw.user.name, duration:Number.isFinite(duration) && duration > 0 ? duration : 0, sourceUrl:link, artwork, artworkMirrors, license, reason};
 }
 function statusError(status) {
  if (status === 429) return error('请求过于频繁，请稍后手动重试。','rate');
  if ([401,403,451].includes(status)) return error('此曲目或接口受到访问限制。','restricted');
  if ([404,410].includes(status)) return error('曲目或流地址已失效。','missing');
  return error('Audius 服务响应异常 (' + status + ')，请重试。','upstream');
 }
 function createClient({fetcher = globalThis.fetch, timeout = 10000} = {}) {
  async function request(path, params, signal) {
   const url = new URL(BASE + path);
   for (const [k,v] of Object.entries(params || {})) url.searchParams.set(k,String(v));
   url.searchParams.set('app_name','MeTube');
   const ctrl = new AbortController();
   const cancel = () => ctrl.abort();
   if (signal?.aborted) throw error('请求已取消。','cancelled');
   signal?.addEventListener('abort',cancel,{once:true});
   let expired = false;
   const aborted = new Promise((_,reject) => ctrl.signal.addEventListener('abort',() => reject(error('请求已取消。','cancelled')),{once:true}));
   const timer = setTimeout(() => {expired = true; ctrl.abort();},timeout);
   try {
    const response = await Promise.race([fetcher(url.href,{signal:ctrl.signal,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',headers:{Accept:'application/json'}}),aborted]);
    if (ctrl.signal.aborted) throw error('请求已取消。','cancelled');
    if (!response.ok) throw statusError(response.status);
    let json;
    try {json = await Promise.race([response.json(),aborted]);}
    catch(e){if(ctrl.signal.aborted)throw e;throw error('Audius 返回了无效 JSON。','format');}
    if (ctrl.signal.aborted) throw error('请求已取消。','cancelled');
    if (!json || !Object.hasOwn(json,'data')) throw error('Audius 返回了无效数据。','format');
    return json.data;
   } catch(e) {
    if (expired) throw error('连接 Audius 超时，请重试。','timeout');
    if (ctrl.signal.aborted) throw error('请求已取消。','cancelled');
    if (e.code) throw e;
    throw error('无法连接 Audius，网络、跨域或上游响应异常。','network');
   } finally {clearTimeout(timer); signal?.removeEventListener('abort',cancel);}
  }
  async function search(query, offset = 0, signal) {
   const q = String(query || '').trim();
   if (!q) return {tracks:[], nextOffset:0, more:false};
   if (q.length > 120 || !Number.isSafeInteger(offset) || offset < 0) throw error('搜索参数无效。','input');
   const raw = await request('/tracks/search',{query:q,offset,limit:LIMIT + 2},signal);
   if (!Array.isArray(raw)) throw error('搜索响应格式异常。','format');
   const pageRaw = raw.slice(0, LIMIT);
   const tracks = pageRaw.map(normalize).filter(Boolean);
   if (pageRaw.length && !tracks.length) throw error('搜索返回了无法识别的曲目信息。','format');
   return {tracks,nextOffset:offset + pageRaw.length,more:raw.length >= LIMIT};
  }
  async function resolve(trackId, signal) {
   if (typeof trackId !== 'string' || !ID.test(trackId)) throw error('曲目编号无效。','input');
   const path = '/tracks/' + trackId;
   const track = normalize(await request(path,{},signal));
   if (!track || track.trackId !== trackId || track.reason) throw error(track?.reason || '曲目信息不可用。','restricted');
   // The official endpoint checks access. No preview, signatures, alternate hosts or bypass flags.
   const url = httpsUrl(await request(path + '/stream',{no_redirect:true,preview:false},signal));
   if (!url) throw error('官方流接口未返回有效的 HTTPS 地址。','format');
   return {track,url};
  }
  return {search,resolve};
 }
 function latest() {
  let active;
  const cancel = () => {active?.abort(); active = null;};
  return {cancel,begin() {cancel(); const own = new AbortController(); active = own; return {signal:own.signal,current:() => active === own && !own.signal.aborted};}};
 }
 function durationMatches(actual, expected) {
  return Number.isFinite(actual) && actual > 0 && Number.isFinite(expected) && expected > 0 && Math.abs(actual-expected) <= Math.min(3,Math.max(.25,expected*.02));
 }
 const api = {createClient,normalize,latest,durationMatches,LIMIT};
 if (typeof module === 'object' && module.exports) module.exports = api;
 else root.meTubeAudius = api;
})(globalThis);
