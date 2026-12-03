const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

// Public anime page hooks, with an in-memory DOM, fake timers and synthetic API responses.
// Run separately with `node scripts/verify-anime-regressions.cjs`.
const source = fs.readFileSync(path.join(__dirname, '../src/main/webapp/static/js/anime.js'), 'utf8');
const series = { id: 7, title: 'Sample series' };
const current = { id: 11, episodeName: 'Episode 1', roadName: 'Line A', progress: 0 };
const next = { id: 12, episodeName: 'Episode 2', roadName: 'Line A', progress: 0 };
const otherLine = { id: 21, episodeName: 'Episode 1', roadName: 'Line B', progress: 0 };
const playbackPage = 'https://player.example.test/watch/11';

class Element extends EventTarget {
    hidden = false;
    innerHTML = '';
    textContent = '';
    href = '';
    classList = { remove() {} };
}

class Video extends Element {
    currentTime = 0;
    duration = 120;
    paused = true;

    play() {
        this.paused = false;
        this.dispatchEvent(new Event('play'));
        return Promise.resolve();
    }

    pause() {
        if (this.paused) return;
        this.paused = true;
        this.dispatchEvent(new Event('pause'));
    }

    removeAttribute(name) {
        if (name === 'src') this.src = '';
    }

    load() {}
}

function deferred() {
    let resolve;
    const promise = new Promise(complete => { resolve = complete; });
    return { promise, resolve };
}

const settle = () => new Promise(resolve => setImmediate(resolve));

function fixture({ episodes = [current, next], kind = 'mp4', onRequest, danmaku=null } = {}) {
    episodes=episodes.map(e=>({...e}));
    const player = new Video();
    const root = new Element();
    const searchForm = new Element();
    searchForm.ruleId = { value: '0' };
    searchForm.keyword = { value: '' };
    root.querySelector = selector => selector === '[data-anime="search-form"]' ? searchForm : null;
    root.querySelectorAll = () => [];

    const results = new Element();
    const status = new Element();
    const error = new Element();
    const errorText = new Element();
    const openPage = new Element();
    const elements = new Map([
        ['#main', root],
        ['#anime-player', player],
        ['#main [data-anime="results"]', results],
        ['#main [data-anime="status"]', status],
        ['#main [data-anime="status-text"]', new Element()],
        ['#main [data-anime="error"]', error],
        ['#main [data-anime="error-text"]', errorText],
        ['#main [data-anime="open-page"]', openPage],
        ['#main [data-anime="next-card"]', Object.assign(new Element(),{hidden:true})],
        ['#main [data-anime="next-title"]', new Element()],
        ['#main [data-anime="next-count"]', new Element()],
    ]);
    const drawn=[];
    if(danmaku){
      const layer=new Element();layer.clientWidth=500;layer.appendChild=span=>{drawn.push(span);};
      elements.set('#main [data-anime="danmaku-layer"]',layer);
    }
    const location = { hash: '' };
    const requests = [];
    const intervals = new Map();
    const timeouts = new Map();
    const hlsInstances = [];
    let timerId = 0;

    class FakeHls {
        static Events = { MANIFEST_PARSED: 'manifestParsed', ERROR: 'error' };
        static ErrorTypes = { NETWORK_ERROR: 'networkError', MEDIA_ERROR: 'mediaError' };
        static isSupported() { return true; }

        handlers = new Map();
        retries = 0;

        constructor() { hlsInstances.push(this); }
        on(event, handler) { this.handlers.set(event, handler); }
        emit(event, value) { this.handlers.get(event)?.(event, value); }
        loadSource() {}
        attachMedia() {}
        startLoad() { this.retries++; }
        recoverMediaError() { this.retries++; }
        destroy() { this.handlers.clear(); }
    }

    const document = new Element();
    document.body = new Element();
    document.createElement=()=>({textContent:'',offsetWidth:30,removed:false,remove(){this.removed=true;},animate(){return {cancel(){this.oncancel?.();}};}});
    const sandbox = {
        window: { Hls: FakeHls }, Hls: FakeHls, document, location, URLSearchParams,
        state:{user:{id:1},csrf:'fixture-a'},
        localStorage:{getItem:key=>key==='metube-anime-dm:11'&&danmaku?JSON.stringify(danmaku):null,setItem(){}},
        $: selector => elements.get(selector) ?? null,
        base: '/yingku', icon: () => '', toast: () => {}, timeText: String,
        json: (method, payload) => ({ method, body: JSON.stringify(payload) }),
        api: async (url, options) => {
            requests.push({ url, options });
            const response = onRequest?.(url, options);
            if (response !== undefined) return response;
            if (url === '/anime/series/7'||url==='/anime/episodes/11/context') return { series:{...series}, episodes:episodes.map(e=>({...e})) };
            if (url === '/anime/episodes/11/resolve') {
                return { pageUrl: playbackPage, streamUrl: '/yingku/api/anime/stream/example', kind };
            }
            if (url === '/anime/progress') return {};
            throw new Error(`Unexpected API request: ${url}`);
        },
        setInterval: callback => intervals.set(++timerId, callback) && timerId,
        clearInterval: id => intervals.delete(id),
        setTimeout: callback => timeouts.set(++timerId, callback) && timerId,
        clearTimeout: id => timeouts.delete(id),
    };
    vm.runInNewContext(source, sandbox, { filename: 'anime.js' });
    const anime = sandbox.window.meTubeAnime;

    function flushTimers(timers) {
        for (const [id, callback] of [...timers]) {
            if (timers.has(id)) callback();
        }
    }

    return {
        anime,location, results, player, error, errorText, openPage, hlsInstances, FakeHls, requests, document,drawn,
        switchAccount(){sandbox.state.user={id:2};sandbox.state.csrf='fixture-b';},
        nextCard:elements.get('#main [data-anime="next-card"]'),nextCount:elements.get('#main [data-anime="next-count"]'),
        click(action){const event=new Event('click');Object.defineProperty(event,'target',{value:{closest:()=>({dataset:{anime:action}})}});root.dispatchEvent(event);},
        bindHub() {
            location.hash = '#anime';
            anime.bind('anime', null, new URLSearchParams());
        },
        async bindPlayer(query='series=7') {
            location.hash = '#animePlay/11'+(query?'?'+query:'');
            const params = new URLSearchParams(query);
            player.currentTime=0;
            await anime.render('animePlay', 11, params);
            anime.bind('animePlay', 11, params);
            await settle();
            if (kind === 'mp4') player.dispatchEvent(new Event('loadedmetadata'));
        },
        search(keyword) {
            searchForm.keyword.value = keyword;
            searchForm.dispatchEvent(new Event('submit', { cancelable: true }));
        },
        openResult(index) {
            const event = new Event('click');
            Object.defineProperty(event, 'target', {
                value: { closest: () => ({ dataset: { anime: 'open-series', index: String(index) } }) },
            });
            root.dispatchEvent(event);
        },
        leavePlayer() {
            location.hash = '#library';
            anime.unmount();
        },
        finishEpisode() {
            player.currentTime = player.duration;
            player.paused = true;
            player.dispatchEvent(new Event('ended'));
        },
        saveTick() { flushTimers(intervals); },
        flushTimeouts() {
            for (const [id, callback] of [...timeouts]) {
                if (timeouts.delete(id)) callback();
            }
        },
        progressWrites() {
            return requests.filter(({ url }) => url === '/anime/progress').map(({ options }) => JSON.parse(options.body));
        },
    };
}

const searchResult = title => ({ ruleId: 1, title, sourceUrl: 'https://catalog.example.test/series/7' });

test('regular playback saves a progress checkpoint', async () => {
    const f = fixture();
    await f.bindPlayer();
    assert.equal(f.player.paused, false);
    f.player.currentTime = 23;
    f.saveTick();
    assert.deepEqual(f.progressWrites().at(-1), { episodeId: 11, position: 23, duration: 120 });
});

test('leaving before the first checkpoint saves the time reached', async () => {
    const f = fixture();
    await f.bindPlayer();
    f.player.currentTime = 2;
    f.leavePlayer();
    await settle();
    assert.ok(f.progressWrites().some(write => write.episodeId === 11 && write.position === 2),
        'the two-second position should be saved when playback is left');
});

test('leaving after the episode ends cancels pending next-episode navigation', async () => {
    const f = fixture();
    await f.bindPlayer();
    f.finishEpisode();
    f.leavePlayer();
    f.flushTimeouts();
    assert.equal(f.location.hash, '#library');
});

test('the last episode on one line does not autoplay the first on another', async () => {
    const f = fixture({ episodes: [current, otherLine] });
    await f.bindPlayer();
    f.finishEpisode();
    f.flushTimeouts();
    assert.equal(f.location.hash, '#animePlay/11?series=7');
});

test('a late search response cannot replace the results for a newer keyword', async () => {
    const earlier = deferred();
    const later = deferred();
    const f = fixture({ onRequest: url => ({
        '/anime/search-all?keyword=older': earlier.promise,
        '/anime/search-all?keyword=newer': later.promise,
    })[url] });
    f.bindHub();
    f.search('older');
    f.search('newer');
    later.resolve([searchResult('New result')]);
    await settle();
    assert.match(f.results.innerHTML, /New result/);
    earlier.resolve([searchResult('Old result')]);
    await settle();
    assert.match(f.results.innerHTML, /New result/);
    assert.doesNotMatch(f.results.innerHTML, /Old result/);
});

test('opening a search result cannot navigate back after the user leaves', async () => {
    const detail = deferred();
    const f = fixture({ onRequest: url => ({
        '/anime/search-all?keyword=sample': [searchResult('Sample result')],
        '/anime/series': detail.promise,
    })[url] });
    f.bindHub();
    f.search('sample');
    await settle();
    f.openResult(0);
    assert.ok(f.requests.some(({ url }) => url === '/anime/series'));
    f.leavePlayer();
    detail.resolve({ series });
    await settle();
    assert.equal(f.location.hash, '#library');
});

for (const [label, type] of [['network', 'NETWORK_ERROR'], ['decode', 'MEDIA_ERROR']]) {
    test(`repeated fatal HLS ${label} errors stop retrying and display fallback`, async () => {
        const f = fixture({ kind: 'hls' });
        await f.bindPlayer();
        const hls = f.hlsInstances[0];
        assert.ok(hls);
        for (let i = 0; i < 12; i++) {
            hls.emit(f.FakeHls.Events.ERROR, { fatal: true, type: f.FakeHls.ErrorTypes[type] });
            f.flushTimeouts();
        }
        assert.equal(f.error.hidden, false, 'the user should see an actionable playback error');
        assert.ok(f.errorText.textContent.length > 0);
        assert.equal(f.openPage.href, playbackPage);
        assert.ok(hls.retries < 12, 'recovery should have a retry limit');
    });
}

test('six-second next card is cancellable and manual continue uses the same road', async()=>{
 const f=fixture({episodes:[current,otherLine,next]});await f.bindPlayer();
 f.finishEpisode();assert.equal(f.nextCard.hidden,false);assert.equal(f.nextCount.textContent,'6 秒后播放');
 f.flushTimeouts();f.finishEpisode();assert.equal(f.nextCount.textContent,'5 秒后播放');
 f.click('cancel-next');assert.equal(f.nextCard.hidden,true);
 for(let i=0;i<8;i++)f.flushTimeouts();assert.equal(f.location.hash,'#animePlay/11?series=7');
 f.finishEpisode();f.click('play-next-now');assert.equal(f.location.hash,'#animePlay/12?series=7');
});
test('hidden document, replay, seek and disabled autoplay cancel a pending transition', async()=>{
 const f=fixture();await f.bindPlayer();f.finishEpisode();
 f.document.hidden=true;f.document.dispatchEvent(new Event('visibilitychange'));assert.equal(f.nextCard.hidden,true);
 f.document.hidden=false;f.finishEpisode();f.player.dispatchEvent(new Event('seeking'));assert.equal(f.nextCard.hidden,true);
 f.finishEpisode();f.player.dispatchEvent(new Event('play'));assert.equal(f.nextCard.hidden,true);
 f.finishEpisode();f.click('autonext-toggle');assert.equal(f.nextCard.hidden,true);
 for(let i=0;i<8;i++)f.flushTimeouts();assert.equal(f.location.hash,'#animePlay/11?series=7');
});
test('old metadata events cannot restart detached player or bind progress twice',async()=>{
 const f=fixture();await f.bindPlayer();f.player.currentTime=18;
 f.player.dispatchEvent(new Event('loadedmetadata'));f.saveTick();
 assert.equal(f.progressWrites().filter(x=>x.position===18).length,1);
 f.leavePlayer();const before=f.progressWrites().length;
 f.player.dispatchEvent(new Event('loadedmetadata'));f.player.currentTime=55;f.saveTick();
 assert.equal(f.player.paused,true);assert.equal(f.progressWrites().length,before);
});
test('repeated HLS manifest events initialize playback only once',async()=>{
 const f=fixture({kind:'hls'});await f.bindPlayer();
 const hls=f.hlsInstances[0];hls.emit(f.FakeHls.Events.MANIFEST_PARSED);
 f.player.currentTime=24;f.saveTick();hls.emit(f.FakeHls.Events.MANIFEST_PARSED);
 await settle();f.saveTick();assert.equal(f.progressWrites().filter(x=>x.position===24).length,1);
 f.leavePlayer();
});

test('paused checkpoints are quiet and a final newer position waits for the older request',async()=>{
 const pending=deferred();let n=0;
 const f=fixture({onRequest:url=>url==='/anime/progress'&&++n===1?pending.promise:undefined});
 await f.bindPlayer();f.player.currentTime=10;f.saveTick();
 f.player.currentTime=28;f.saveTick();f.player.pause();f.saveTick();
 assert.equal(f.progressWrites().length,1);
 pending.resolve({});await settle();
 assert.deepEqual(f.progressWrites().map(x=>x.position),[10,28]);
 f.saveTick();await settle();assert.equal(f.progressWrites().length,2);
 f.leavePlayer();await settle();assert.equal(f.progressWrites().length,2);
});
test('a same-episode retry resumes the latest checkpoint and ignores a stale zero',async()=>{
 const f=fixture({episodes:[{...current,progress:12,duration:120},next]});
 await f.bindPlayer();assert.equal(f.player.currentTime,12);
 f.player.currentTime=38;f.saveTick();await settle();
 f.click('retry');await settle();f.player.currentTime=0;f.player.dispatchEvent(new Event('loadedmetadata'));
 assert.equal(f.player.currentTime,38);
 f.leavePlayer();
});

test('late series response after a different render cannot replace the selected episode list',async()=>{
 const old=deferred();
 const f=fixture({onRequest:url=>url==='/anime/series/8'?old.promise:undefined});
 const stale=f.anime.render('animePlay',80,new URLSearchParams('series=8'));
 await f.bindPlayer();
 old.resolve({series:{id:8,title:'Old'},episodes:[{id:80,episodeName:'Old',roadName:'B'}]});
 assert.equal(await stale,'');
 f.finishEpisode();f.click('play-next-now');assert.equal(f.location.hash,'#animePlay/12?series=7');
 f.leavePlayer();
});

test('danmaku skips old history after seeking, caps a burst and clears hidden animations',async()=>{
 const items=Array.from({length:40},(_,i)=>({t:i*.1,text:'old '+i})).concat(Array.from({length:20},(_,i)=>({t:60.1,text:'near '+i})));
 const f=fixture({danmaku:items});await f.bindPlayer();
 f.player.currentTime=60;f.player.dispatchEvent(new Event('seeking'));f.player.dispatchEvent(new Event('seeked'));
 f.player.currentTime=60.2;f.saveTick();assert.equal(f.drawn.length,6);
 assert(f.drawn.every(e=>e.textContent.startsWith('near ')));
 f.document.hidden=true;f.document.dispatchEvent(new Event('visibilitychange'));
 assert(f.drawn.every(e=>e.removed));f.saveTick();assert.equal(f.drawn.length,6);
 f.document.hidden=false;f.document.dispatchEvent(new Event('visibilitychange'));
 f.player.pause();f.saveTick();assert.equal(f.drawn.length,6);
 f.leavePlayer();
});

test('reopening the same episode while a checkpoint is pending resumes latest local position and serializes writes',async()=>{
 const slow=deferred();let n=0;
 const f=fixture({onRequest:url=>url==='/anime/progress'&&++n===1?slow.promise:undefined});
 await f.bindPlayer();f.player.currentTime=10;f.saveTick();
 f.player.currentTime=38;f.leavePlayer();
 await f.bindPlayer();assert.equal(f.player.currentTime,38);
 f.player.currentTime=56;f.saveTick();
 assert.deepEqual(f.progressWrites().map(x=>x.position),[10]);
 slow.resolve({});await settle();
 assert.deepEqual(f.progressWrites().map(x=>x.position),[10,56]);
 f.leavePlayer();await settle();assert.equal(f.progressWrites().length,2);
});
test('late queued checkpoints are not sent after account switch',async()=>{
 const slow=deferred();let n=0;
 const f=fixture({onRequest:url=>url==='/anime/progress'&&++n===1?slow.promise:undefined});
 await f.bindPlayer();f.player.currentTime=15;f.saveTick();
 f.player.currentTime=36;f.leavePlayer();f.switchAccount();
 await f.bindPlayer();assert.equal(f.player.currentTime,0);
 slow.resolve({});await settle();
 assert.deepEqual(f.progressWrites().map(x=>x.position),[15]);
 f.player.currentTime=8;f.saveTick();await settle();
 assert.deepEqual(f.progressWrites().map(x=>x.position),[15,8]);
 f.leavePlayer();
});
test('failed save does not spin and retries on a later checkpoint',async()=>{
 let n=0;
 const f=fixture({onRequest:url=>url==='/anime/progress'&&++n===1?Promise.reject(new Error('offline')):undefined});
 await f.bindPlayer();f.player.currentTime=22;f.saveTick();await settle();
 assert.equal(f.progressWrites().length,1);await settle();assert.equal(f.progressWrites().length,1);
 f.player.currentTime=27;f.saveTick();await settle();assert.deepEqual(f.progressWrites().map(x=>x.position),[22,27]);
 f.leavePlayer();
});

test('direct episode links load local catalog without relying on last-watched episode',async()=>{
 const f=fixture();await f.bindPlayer('');
 assert(f.requests.some(x=>x.url==='/anime/episodes/11/context'));
 assert(!f.requests.some(x=>x.url==='/anime/series'));
 f.finishEpisode();f.click('play-next-now');assert.equal(f.location.hash,'#animePlay/12?series=7');
 f.leavePlayer();
});
test('incorrect series hint cannot replace the actual episode catalog',async()=>{
 const f=fixture({onRequest:url=>url==='/anime/series/8'?{series:{id:8,title:'Wrong'},episodes:[{id:88,episodeName:'Wrong',roadName:'B'}]}:undefined});
 await f.bindPlayer('series=8');
 assert(f.requests.some(x=>x.url==='/anime/episodes/11/context'));
 f.finishEpisode();f.click('play-next-now');assert.equal(f.location.hash,'#animePlay/12?series=7');
 f.leavePlayer();
});
