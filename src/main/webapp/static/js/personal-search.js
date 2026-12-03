/* Separate, explicitly opened search for private database records. */
(function(win){
    'use strict';
    const C=win.meTubePersonalSearchCore,W=win.meTubeVideoWorkspaceCore;
    if(!C||!W)return;
    let active=null;
    const doc=win.document;
    const el=(tag,value,cls)=>{const n=doc.createElement(tag);if(value!==undefined)n.textContent=value;if(cls)n.className=cls;return n;};
    function button(value,action){const b=el('button',value,'button compact');b.type='button';b.addEventListener('click',action);return b;}
    function label(value,input){const l=el('label',undefined,'vw-field');input.setAttribute('aria-label',value);l.append(el('span',value),input);return l;}
    const names={note:'视频时间戳笔记',anime:'私人追番计划',collection:'私人音乐歌单'};
    function unmount(){const cleanup=active;active=null;cleanup?.();}
    function mount({root,request,current,initialQuery=''}){
        unmount();const host=root?.querySelector('.media-search');if(!host||typeof request!=='function'||typeof current!=='function')return;
        const panel=el('details',undefined,'panel vw-panel personal-search-panel');panel.dataset.personalSearch='';
        const title=el('summary','私人资料检索 · 笔记 / 追番 / 歌单');
        const body=el('div',undefined,'vw-body'),status=el('p','展开后可检索数据库中的私人记录。','vw-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
        const form=el('form',undefined,'vw-filter'),query=el('input');query.type='search';query.maxLength=120;query.value=String(initialQuery).slice(0,120);query.autocomplete='off';
        const type=el('select');for(const k of C.KINDS){const o=el('option',names[k]);o.value=k;type.append(o);}
        const submit=el('button','检索私人资料','button primary compact');submit.type='submit';
        const clear=button('清除关键词',()=>{query.value='';void start('new');});
        form.append(label('私人检索词',query),label('检索类型',type),submit,clear);
        const prev=button('上一页',()=>void start('back')),next=button('下一页',()=>void start('next')),nav=el('div',undefined,'vw-actions');nav.append(prev,next);
        const results=el('div',undefined,'vw-results');
        body.append(el('p','只检索当前账号保存的数据库资料，不访问外部片源，也不检索检查点中的原始私人备份。关键词通过请求体传递。','vw-muted'),form,status,nav,results);
        panel.append(title,body);const placement=host.querySelector('.media-search-form');if(placement)placement.after(panel);else host.prepend(panel);
        let dead=false,epoch=0,controller=null,loaded=false,history=[null],page=null,criteria=null;
        const live=()=>!dead&&current()&&panel.isConnected;
        function sync(){const busy=!!controller;submit.disabled=clear.disabled=type.disabled=query.disabled=busy;prev.disabled=busy||history.length<2;next.disabled=busy||!page?.next;}
        function render(){
            results.replaceChildren();if(!page?.items.length){results.append(el('p','没有匹配的私人记录。','vw-muted'));return;}
            for(const h of page.items){
                const row=el('article',undefined,'vw-row'),copy=el('div',undefined,'vw-row-copy'),link=el('a',h.title);link.href=C.href(page.kind,h);
                copy.append(link,el('strong',h.subtitle));
                if(h.start!==null)copy.append(el('small',W.formatTime(h.start)+(h.end===null?'':' — '+W.formatTime(h.end))+' · 打开后可手动定位'));
                if(h.rating!==null)copy.append(el('small',`评分 ${h.rating}/5`));
                if(h.excerpt)copy.append(el('p',h.excerpt));row.append(copy);results.append(row);
            }
        }
        async function start(mode){
            if(!live()||controller)return;
            let input;
            try{
                const base=mode==='new'?{kind:type.value,query:query.value}:criteria;
                const after=mode==='next'?page.next:mode==='back'?history.at(-2):null;
                input=C.input(base.kind,base.query,after);
            }catch(error){status.textContent=error.message;return;}
            const token=++epoch,ctrl=new AbortController();controller=ctrl;sync();body.setAttribute('aria-busy','true');
            const valid=()=>live()&&token===epoch&&!ctrl.signal.aborted;
            status.textContent='正在读取私人资料…';
            try{
                const raw=await request('/personal-search',{method:'POST',body:JSON.stringify(input),signal:ctrl.signal},valid);
                if(!valid())return;
                const checked=C.page(raw,input);
                if(mode==='new'){criteria={kind:input.kind,query:input.query};history=[null];}
                else if(mode==='next')history.push(input.after);else history.pop();
                page=checked;render();status.textContent=`${names[checked.kind]} · 本页 ${checked.items.length} 项 · ${checked.next?'还有更多结果':'已到末页'}`;
            }catch(error){if(valid())status.textContent='私人检索失败，原结果保留。请确认迁移后重试。';}
            finally{if(controller===ctrl){controller=null;body.removeAttribute('aria-busy');sync();}}
        }
        form.addEventListener('submit',e=>{e.preventDefault();void start('new');});
        type.addEventListener('change',()=>void start('new'));
        const toggle=()=>{if(panel.open&&!loaded&&live()){loaded=true;void start('new');}};panel.addEventListener('toggle',toggle);
        sync();active=()=>{dead=true;epoch++;controller?.abort();controller=null;panel.removeEventListener('toggle',toggle);panel.remove();};
    }
    win.meTubePersonalSearch={mount,unmount};
})(window);
