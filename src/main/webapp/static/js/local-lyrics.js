/* User-selected local lyrics only; no external lyric service or persistent media data. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root&&root.document)root.meTubeLyrics=api;
})(typeof window==='undefined'?null:window,function(){
 'use strict';
 const MAX_BYTES=256*1024,MAX_LINES=10000;
 function parse(source){
  if(typeof source!=='string'||source.length>MAX_BYTES)throw new Error('歌词文件过大。');
  let offset=0;const entries=[];
  for(const line of source.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').split('\n')){
   if(!line.trim())continue;
   const tag=/^\s*\[offset:([+-]?\d+)\]\s*$/i.exec(line);
   if(tag){offset=Number(tag[1]);if(!Number.isSafeInteger(offset)||Math.abs(offset)>600000)throw new Error('LRC offset 超出支持范围。');continue;}
   let rest=line.trim();const times=[];
   while(true){
    const m=/^\[(\d{1,4}):([0-5]\d)(?:\.(\d{1,3}))?\]/.exec(rest);
    if(!m)break;
    times.push((Number(m[1])*60+Number(m[2]))*1000+Number((m[3]||'').padEnd(3,'0')));
    rest=rest.slice(m[0].length);
    if(times.length+entries.length>MAX_LINES)throw new Error('歌词最多支持 10000 条时间戳。');
   }
   if(!times.length)continue;
   const value=rest.trim();if(!value)continue;
   for(const ms of times)entries.push({ms,text:value});
  }
  if(!entries.length)throw new Error('没有有效的 LRC 时间戳歌词。');
  // A positive LRC offset advances the lyric clock; negative delays it.
  const sorted=entries.map(e=>({ms:Math.max(0,e.ms-offset),text:e.text})).sort((a,b)=>a.ms-b.ms);
  const result=[];
  for(const e of sorted){
   const previous=result[result.length-1];
   if(previous?.ms===e.ms){if(previous.text!==e.text)previous.text+='\n'+e.text;}
   else result.push(e);
  }
  return result;
 }
 function activeIndex(entries,seconds,delay=0){
  if(!Number.isFinite(seconds)||!Number.isFinite(delay))return -1;
  const time=(seconds-delay)*1000;
  let lo=0,hi=entries.length;
  while(lo<hi){const mid=(lo+hi)>>>1;if(entries[mid].ms<=time)lo=mid+1;else hi=mid;}
  return lo-1;
 }
 function decode(buffer){
  const b=new Uint8Array(buffer);
  if(!b.length||b.length>MAX_BYTES)throw new Error('歌词最大 256 KB。');
  // A declared BOM is authoritative: malformed UTF-8/UTF-16 must not be reinterpreted.
  const bom=b[0]===0xff&&b[1]===0xfe?'utf-16le':b[0]===0xfe&&b[1]===0xff?'utf-16be':b[0]===0xef&&b[1]===0xbb&&b[2]===0xbf?'utf-8':null;
  const failure=()=>new Error('歌词编码无效，请使用 UTF-8、带 BOM 的 UTF-16 或 GB18030/GBK。');
  try{return new TextDecoder(bom||'utf-8',{fatal:true}).decode(b);}catch{if(bom)throw failure();}
  try{return new TextDecoder('gb18030',{fatal:true}).decode(b);}catch{throw failure();}
 }
 function markup(){return '<details class="cloud-lyrics" data-local-lyrics><summary>同步歌词 · LRC</summary><div class="cloud-lyrics-actions"><label>本地 LRC<input type="file" accept=".lrc" data-lyrics-file disabled></label><label>延后 / 提前（秒）<input type="number" data-lyrics-delay min="-60" max="60" step="0.25" value="0" disabled></label><button type="button" class="button compact" data-lyrics-toggle aria-pressed="true" disabled>隐藏歌词</button><button type="button" class="button compact" data-lyrics-clear disabled>清除文件</button></div><p class="cloud-lyrics-status" data-lyrics-status role="status">先选择一首音轨，再导入本地歌词。</p><div class="cloud-lyrics-lines" aria-label="同步歌词"><p data-lyrics-prev></p><p data-lyrics-current></p><p data-lyrics-next></p></div></details>';}
 function bind(audio,scope,prefsForTrack=null){
  const panel=scope?.querySelector('[data-local-lyrics]');if(!audio||!panel)return null;
  const get=name=>panel.querySelector('[data-lyrics-'+name+']');
  const file=get('file'),delayInput=get('delay'),clear=get('clear'),toggle=get('toggle'),status=get('status'),prev=get('prev'),current=get('current'),next=get('next');
  let trackId=null,entries=[],delay=0,enabled=true,prefs=null,last=-2,version=0,disposed=false;
  const persist=()=>prefs?.write({offset:delay,enabled});
  function render(force=false){
   const i=enabled?activeIndex(entries,audio.currentTime,delay):-1;
   if(!force&&i===last)return;last=i;
   prev.textContent=enabled?entries[i-1]?.text||'':'';current.textContent=enabled?entries[i]?.text||'':'';next.textContent=enabled?entries[i+1]?.text||'':'';
  }
  function controls(){file.disabled=trackId==null;delayInput.disabled=clear.disabled=toggle.disabled=!entries.length;delayInput.value=String(delay);toggle.setAttribute('aria-pressed',String(enabled));toggle.textContent=enabled?'隐藏歌词':'显示歌词';}
  function reset(message){version++;entries=[];last=-2;file.value='';status.textContent=message;controls();render(true);}
  function setTrack(id){if(id===trackId)return;trackId=id;prefs=id==null?null:prefsForTrack?.(id);const saved=prefs?.read()||{offset:0,enabled:true};delay=saved.offset;enabled=saved.enabled;reset(id==null?'先选择一首音轨，再导入本地歌词。':'选择或拖入与当前音轨匹配的 LRC 文件 · 偏移 '+delay+' 秒。');}
  async function load(selected){
   const token=++version;
   if(!selected||trackId==null)return;
   try{
    if(!/\.lrc$/i.test(selected.name)||!selected.size||selected.size>MAX_BYTES)throw new Error('请选择不超过 256 KB 的 LRC 文件。');
    const parsed=parse(decode(await selected.arrayBuffer()));
    if(disposed||token!==version)return;
    entries=parsed;panel.open=true;controls();render(true);status.textContent=selected.name+' · '+entries.length+' 行已载入 · 偏移 '+delay+' 秒'+(enabled?'。':'（已隐藏）。');
   }catch(error){if(!disposed&&token===version)status.textContent=(error.message||'歌词读取失败')+(entries.length?'；原歌词保持不变。':'');}
  }
  function adjust(){const value=delayInput.value.trim()===''?NaN:Number(delayInput.value);
   if(!Number.isFinite(value)||Math.abs(value)>60){status.textContent='歌词偏移须在 -60 至 60 秒之间。';controls();return;}
   delay=value;persist();controls();render(true);status.textContent='歌词偏移 '+(delay>0?'+':'')+delay+' 秒（正值延后）。';
  }
  const onClear=()=>reset('歌词文件已清除；偏移和显示设置保留。');
  const sync=()=>render();
  const select=()=>{const selected=file.files?.[0];file.value='';void load(selected);};
  const flip=()=>{if(!entries.length)return;enabled=!enabled;persist();controls();render(true);status.textContent=enabled?'已显示歌词。':'已隐藏歌词。';};
  const drag=e=>{if(Array.from(e.dataTransfer?.types||[]).includes('Files')||e.dataTransfer?.files?.length)e.preventDefault();};
  const drop=e=>{const files=e.dataTransfer?.files;if(!files?.length)return;e.preventDefault();if(trackId==null||files.length!==1){status.textContent='先选音轨，再拖入一个 LRC 文件。';return;}void load(files[0]);};
  file.addEventListener('change',select);delayInput.addEventListener('change',adjust);clear.addEventListener('click',onClear);toggle.addEventListener('click',flip);panel.addEventListener('dragover',drag);panel.addEventListener('drop',drop);
  for(const event of ['timeupdate','seeked','loadedmetadata'])audio.addEventListener(event,sync);
  controls();render(true);
  return {setTrack,dispose(){if(disposed)return;disposed=true;version++;file.removeEventListener('change',select);delayInput.removeEventListener('change',adjust);clear.removeEventListener('click',onClear);toggle.removeEventListener('click',flip);panel.removeEventListener('dragover',drag);panel.removeEventListener('drop',drop);for(const event of ['timeupdate','seeked','loadedmetadata'])audio.removeEventListener(event,sync);entries=[];render(true);}};
 }
 return {parse,activeIndex,decode,markup,bind};
});
