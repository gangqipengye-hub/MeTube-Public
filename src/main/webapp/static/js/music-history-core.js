/* Private opt-in resume markers. Never sends media URLs, titles, account IDs or listen counts. */
(function(root,factory){
    'use strict';
    const api=factory();
    if(typeof module==='object'&&module.exports)module.exports=api;
    if(root?.document)root.meTubeMusicHistoryCore=api;
})(typeof window==='undefined'?null:window,function(){
    'use strict';
    const MAX_MS=7*24*60*60*1000,MAX_RECENTS=200,INTERVAL=15000,MAX_PENDING=32;
    function fail(code){const error=Error(code);error.code=code;throw error;}
    function integer(value,min,max=Number.MAX_SAFE_INTEGER){if(!Number.isSafeInteger(value)||value<min||value>max)fail('NUMBER');return value;}
    const id=value=>integer(value,1),rev=value=>integer(value,0,Number.MAX_SAFE_INTEGER-1);
    function setting(value){if(!value||typeof value.enabled!=='boolean')fail('SETTING');return {enabled:value.enabled,revision:rev(value.revision)};}
    function text(value,max){if(typeof value!=='string'||value.length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value))fail('TEXT');return value;}
    function token(value){if(typeof value!=='string'||!(/^[a-f0-9]{32}$/.test(value)))fail('TOKEN');return value;}
    function newToken(cryptoImpl=globalThis.crypto){
        if(typeof cryptoImpl?.getRandomValues!=='function')fail('TOKEN');
        return [...cryptoImpl.getRandomValues(new Uint8Array(16))].map(x=>x.toString(16).padStart(2,'0')).join('');
    }
    function position(positionMs,durationMs){
        integer(positionMs,0,MAX_MS);integer(durationMs,0,MAX_MS);if(positionMs>durationMs)fail('POSITION');return {positionMs,durationMs};
    }
    function fromAudio(audio){
        if(!Number.isFinite(audio?.duration)||audio.duration<=0)return position(0,0);
        const durationMs=Math.round(audio.duration*1000);
        if(durationMs>MAX_MS)return null;
        if(!Number.isFinite(audio.currentTime)||audio.currentTime<0)return null;
        return position(Math.min(durationMs,Math.round(audio.currentTime*1000)),durationMs);
    }
    function track(value){
        if(!value||typeof value!=='object')fail('TRACK');
        return {id:id(value.id),title:text(value.title,120),artist:text(value.artist,80),username:text(value.username,255),fileSize:integer(value.fileSize,0,Number.MAX_SAFE_INTEGER)};
    }
    function recent(value){
        if(!value||typeof value!=='object')fail('RECENT');
        const lastPlayed=text(value.lastPlayed,64);
        if(!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?$/.test(lastPlayed))fail('RECENT');
        return {track:track(value.track),...position(value.positionMs,value.durationMs),lastPlayed};
    }
    function history(value){
        if(!value||!Array.isArray(value.items)||value.items.length>MAX_RECENTS)fail('HISTORY');
        const items=value.items.map(recent);if(new Set(items.map(x=>x.track.id)).size!==items.length)fail('HISTORY');
        return {setting:setting(value.setting),items};
    }
    function resume(value){const data=recent(value);return data.durationMs-data.positionMs<1500?0:data.positionMs;}
    function time(ms){const secs=Math.max(0,Math.floor(integer(ms,0,MAX_MS)/1000));return `${Math.floor(secs/60)}:${String(secs%60).padStart(2,'0')}`;}
    function search(items,query){const q=String(query).slice(0,120).normalize('NFKC').trim().toLowerCase();return items.filter(row=>`${row.track.title} ${row.track.artist} ${row.track.username}`.normalize('NFKC').toLowerCase().includes(q));}
    function same(a,b){return !!a&&!!b&&a.positionMs===b.positionMs&&a.durationMs===b.durationMs;}

    /** Serializes requests within one mount, coalesces samples, invalidates queued writes on settings changes. */
    function createRecorder({transport,clock=()=>performance.now(),makeToken=()=>newToken(),onError=()=>{},interval=INTERVAL}){
        if(typeof transport?.start!=='function'||typeof transport?.checkpoint!=='function')fail('TRANSPORT');
        let value={enabled:false,revision:0},epoch=0,disposed=false,active=null,lastFinished=null,serial=Promise.resolve(),pending=0,suspended=false;
        const live=session=>!disposed&&!suspended&&!session.finalized&&session.epoch===epoch&&value.enabled&&session.revision===value.revision;
        const error=()=>{if(!disposed)onError();};
        function invalidate(){epoch++;active=null;lastFinished=null;}
        function setSetting(next){
            const valid=setting(next);if(valid.enabled!==value.enabled||valid.revision!==value.revision||suspended)invalidate();
            value=valid;suspended=false;
        }
        function suspend(){suspended=true;invalidate();}
        function enqueue(session,job){
            if(pending>=MAX_PENDING){session.failed=true;error();return false;}
            pending++;
            serial=serial.catch(()=>{}).then(async()=>{
                if(live(session)&&!session.failed)await job();
            }).catch(()=>{session.failed=true;if(live(session))error();}).finally(()=>{pending--;});
            return true;
        }
        function drain(session){
            if(!live(session)||session.failed||session.busy||!session.started||!session.queued)return;
            const sample=session.queued;session.queued=null;
            if(same(sample,session.last))return;
            session.busy=true;session.inFlight=sample;const sequence=++session.sequence;
            if(!enqueue(session,async()=>{
                try{
                    const result=await transport.checkpoint(session.trackId,{revision:session.revision,token:session.token,sequence,...sample});
                    if(!live(session))return;
                    if(result?.accepted!==true){session.failed=true;error();return;}
                    session.last=sample;
                }catch{session.failed=true;if(live(session))error();}
                finally{session.busy=false;session.inFlight=null;drain(session);}
            }))session.busy=false;
        }
        function playing(trackId,source,sample){
            if(disposed||suspended||!value.enabled||!sample||typeof source!=='string'||!source)return;
            let clean;try{id(trackId);clean=position(sample.positionMs,sample.durationMs);}catch{return;}
            if(active&&active.trackId===trackId&&active.source===source){observe(trackId,source,clean,true);return;}
            let key;try{key=token(makeToken());}catch{error();return;}
            const session={trackId,source,epoch,revision:value.revision,token:key,sequence:0,started:false,busy:true,failed:false,queued:null,last:clean,lastScheduled:clock()};
            active=session;lastFinished=null;
            if(!enqueue(session,async()=>{
                try{
                    const result=await transport.start({revision:session.revision,trackId,token:key,...clean});
                    if(!live(session))return;
                    if(result?.accepted!==true){session.failed=true;error();return;}
                    session.started=true;
                }catch{session.failed=true;if(live(session))error();}
                finally{session.busy=false;drain(session);}
            }))session.busy=false;
        }
        function observe(trackId,source,sample,force=false){
            const session=active;
            if(!session||!live(session)||session.failed||session.trackId!==trackId||session.source!==source||!sample)return;
            let clean;try{clean=position(sample.positionMs,sample.durationMs);}catch{return;}
            const now=clock();if(!force&&now-session.lastScheduled<interval)return;
            if(same(clean,session.queued||session.inFlight||session.last))return;
            // At most one queued sample per session. A later pause/seek replaces earlier progress.
            session.lastScheduled=now;session.queued=clean;drain(session);
        }
        function finish(trackId,source,sample){
            observe(trackId,source,sample,true);
            if(active?.trackId===trackId&&active.source===source){lastFinished=active;active=null;}
        }
        function detach(){active=null;lastFinished=null;}
        /** Best-effort route-exit write. Dispatch synchronously, only for a server-accepted
         * start, with a newer sequence than every earlier checkpoint. Never start a new
         * session or schedule a delayed send after account/route invalidation. */
        function flushFinal(trackId,source,sample,send){
            const session=active||lastFinished;
            if(!session||!live(session)||session.failed||!session.started||session.trackId!==trackId||session.source!==source||typeof send!=='function'||!sample)return false;
            let clean;try{clean=position(sample.positionMs,sample.durationMs);}catch{return false;}
            if(!session.inFlight&&!session.queued&&same(clean,session.last))return false;
            if(session.sequence>=Number.MAX_SAFE_INTEGER)return false;
            session.finalized=true;session.queued=null;
            const payload={revision:session.revision,token:session.token,sequence:++session.sequence,...clean};
            try{void Promise.resolve(send(session.trackId,payload)).catch(()=>{});return true;}catch{return false;}
        }
        function dispose(){disposed=true;invalidate();}
        async function idle(){// Exposed for deterministic regression tests, not used by the playback path.
            for(let i=0;i<MAX_PENDING+2;i++){const current=serial;await current;if(current===serial)return;}fail('PENDING');
        }
        return Object.freeze({setSetting,suspend,playing,observe,finish,detach,flushFinal,dispose,idle,enabled:()=>value.enabled&&!suspended&&!disposed});
    }
    return Object.freeze({MAX_MS,MAX_RECENTS,INTERVAL,setting,token,newToken,position,fromAudio,track,recent,history,resume,time,search,createRecorder});
});
