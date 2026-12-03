/* Integrated with the existing cloud audio element. Disabled until the account opts in. */
(function(root,factory){
    'use strict';
    const api=factory(root);
    if(typeof module==='object'&&module.exports)module.exports=api;
    if(root?.document)root.meTubeMusicHistory=api;
})(typeof window==='undefined'?null:window,function(win){
    'use strict';
    let active=null;
    function unmount(){active?.dispose();active=null;}
    function mount({root,player,request,current=()=>true,bridge}){
        unmount();
        const C=win?.meTubeMusicHistoryCore,host=root?.querySelector('[data-cloud-page]');
        if(!C||!host||!player||typeof request!=='function'||!current())return ()=>{};
        const doc=root.ownerDocument,path='/music-history';
        let disposed=false,opened=false,busy=false,loaded=false,settings=null,rows=[],query='',page=1;
        const controller=new AbortController();
        const live=()=>!disposed&&panel.isConnected&&current()&&!controller.signal.aborted;
        const call=(url,method='GET',body)=>request(url,{method,...(body===undefined?{}:{body:JSON.stringify(body)}),signal:controller.signal},live);
        const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
        const button=(text,fn,primary=false)=>{const n=el('button',text,'button compact'+(primary?' primary':''));n.type='button';n.addEventListener('click',fn);return n;};
        const panel=el('section',undefined,'panel metube-music-history');panel.setAttribute('aria-label','音乐最近播放');
        const heading=el('div',undefined,'mh-heading'),copy=el('div');copy.append(el('h2','最近播放与续播'),el('p','个人记录默认关闭。启用后仅保存本机音轨编号和续播位置，不统计真实聆听时长；续播会退出当前歌单。','muted'));
        const toggle=button('展开最近播放',()=>{opened=!opened;body.hidden=!opened;toggle.setAttribute('aria-expanded',String(opened));toggle.textContent=opened?'收起最近播放':'展开最近播放';if(opened&&!busy)void refresh();});toggle.setAttribute('aria-expanded','false');heading.append(copy,toggle);
        const body=el('div',undefined,'mh-body');body.hidden=true;const message=el('p','正在读取历史设置…','mh-status');message.setAttribute('role','status');message.setAttribute('aria-live','polite');
        const fields=el('fieldset',undefined,'mh-fields'),actions=el('div',undefined,'mh-actions');
        const preference=button('启用记录',()=>void changeSetting(),true),clear=button('清空最近播放',()=>void clearHistory()),reload=button('刷新',()=>void refresh());
        const status=el('span','历史设置未确认','muted');actions.append(preference,clear,reload,status);
        const searchLabel=el('label','筛选最近播放'),search=el('input');search.type='search';search.maxLength=120;searchLabel.append(search);
        const list=el('div',undefined,'mh-list'),pages=el('div',undefined,'mh-actions');fields.append(actions,searchLabel,list,pages);body.append(message,fields);panel.append(heading,body);host.append(panel);
        const report=text=>{if(live())message.textContent=text;};
        const recorder=C.createRecorder({transport:{start:payload=>call(path+'/start','POST',payload),checkpoint:(id,payload)=>call(path+'/'+id,'PUT',payload)},onError:()=>report('播放位置未确认保存；音乐仍可正常播放。请刷新历史设置。')});
        const info=()=>{const currentTrack=bridge.currentTrack();return {id:Number(currentTrack?.id),source:player.currentSrc||player.src||'',sample:C.fromAudio(player)};};
        const playing=()=>{if(!live()||player.paused)return;const i=info();recorder.playing(i.id,i.source,i.sample);};
        const sample=(force=false)=>{if(!live())return;const i=info();recorder.observe(i.id,i.source,i.sample,force);};
        const pause=()=>sample(true),timeupdate=()=>{if(!player.paused)sample();},seeked=()=>sample(true),ended=()=>{if(live()){const i=info();recorder.finish(i.id,i.source,i.sample);}},emptied=()=>recorder.detach();
        // Capture-phase ended records the old track before the existing cloud player advances its queue.
        const listeners=[['playing',playing,false],['timeupdate',timeupdate,false],['pause',pause,false],['seeked',seeked,false],['ended',ended,true],['emptied',emptied,false]];
        for(const [event,fn,capture] of listeners)player.addEventListener(event,fn,capture);
        function controls(){
            fields.disabled=busy;preference.disabled=!settings;clear.disabled=!settings;
            preference.textContent=settings?.enabled?'关闭播放记录':'启用播放记录';
            status.textContent=settings?settings.enabled?'已启用 · 最多保留最近 200 首':'已关闭 · 已有记录保留，可单独清空':'历史设置未确认';
        }
        function render(){
            list.replaceChildren();pages.replaceChildren();controls();
            if(!settings)return;
            const filtered=C.search(rows,query),total=Math.max(1,Math.ceil(filtered.length/20));page=Math.min(page,total);
            if(!filtered.length)list.append(el('p','没有匹配的播放记录。','muted'));
            for(const row of filtered.slice((page-1)*20,page*20)){
                const article=el('article',undefined,'mh-row'),description=el('div',undefined,'mh-copy');description.append(el('strong',row.track.title),el('span',`${row.track.artist||'未知歌手'} · ${row.lastPlayed}`,'muted'));
                const progress=el('progress');progress.max=Math.max(1,row.durationMs);progress.value=row.positionMs;progress.setAttribute('aria-label','上次播放位置');
                description.append(progress,el('span',`${C.time(row.positionMs)} / ${C.time(row.durationMs)}`));
                const resume=button(C.resume(row)>0?'继续播放':'从头播放',()=>{if(live())bridge.resume(row.track,C.resume(row));});article.append(description,resume);list.append(article);
            }
            const prev=button('上一页',()=>{page--;render();}),next=button('下一页',()=>{page++;render();});prev.disabled=page<=1;next.disabled=page>=total;pages.append(prev,el('span',`第 ${page} / ${total} 页 · ${filtered.length} 首`),next);
        }
        async function action(task,result,failure){
            if(!live()||busy)return;busy=true;controls();
            try{const data=await task();if(live())result(data);}
            catch{if(live())failure();}
            finally{if(live()){busy=false;controls();}}
        }
        function refresh(){
            report('正在读取最近播放…');return action(()=>call(path),data=>{
                const result=C.history(data),first=!loaded;loaded=true;settings=result.setting;rows=result.items;recorder.setSetting(settings);render();report('最近播放已读取。');
                if(first&&settings.enabled&&!player.paused)playing();
            },()=>{settings=null;recorder.suspend();render();report('音乐历史暂不可用，已停止记录；不影响播放。');});
        }
        function changeSetting(){
            if(!settings||busy)return;const expected=settings,target=!expected.enabled;
            if(target&&!win.confirm('启用当前账号的本地音乐最近播放记录？将保存音轨编号、播放位置与最近时间；可随时关闭或清空。'))return;
            recorder.suspend();report('正在保存记录设置…');
            return action(()=>call(path+'/setting','PUT',{revision:expected.revision,enabled:target}),data=>{
                const next=C.setting(data);if(next.enabled!==target||next.revision!==expected.revision+1)throw Error('setting');settings=next;recorder.setSetting(next);render();report(target?'已启用，下次开始或继续播放时记录。':'已关闭，已有记录保留。');
            },()=>{settings=null;render();report('设置结果未确认，暂时停止记录；请刷新。');});
        }
        function clearHistory(){
            if(!settings||busy||!win.confirm('清空当前账号的最近播放记录？不会删除歌单或音乐文件。'))return;
            const expected=settings;recorder.suspend();report('正在清空最近播放…');
            return action(()=>call(path+'/clear','POST',{revision:expected.revision}),data=>{
                const next=C.setting(data);if(next.enabled!==expected.enabled||next.revision!==expected.revision+1)throw Error('setting');settings=next;rows=[];page=1;recorder.setSetting(next);render();report('已清空。旧请求不能恢复已清除记录；下次播放时按当前设置记录。');
            },()=>{settings=null;render();report('清空结果未确认，暂时停止记录；请刷新。');});
        }
        search.addEventListener('input',()=>{query=search.value;page=1;render();});
        function dispose(){
            if(disposed)return;
            // A normal route exit can save the last sample before the old session is
            // invalidated. Logout/account changes fail live(); no late start or retry.
            try{if(live()){
                const i=info();
                recorder.flushFinal(i.id,i.source,i.sample,(id,payload)=>request(path+'/'+id,{
                    method:'PUT',body:JSON.stringify(payload),keepalive:true
                },()=>false));
            }}catch{/* Best effort; teardown must always complete. */}
            disposed=true;recorder.dispose();controller.abort();
            for(const [event,fn,capture] of listeners)player.removeEventListener(event,fn,capture);
            panel.remove();rows=[];settings=null;
        }
        active={dispose};render();void refresh();return dispose;
    }
    return Object.freeze({mount,unmount});
});
