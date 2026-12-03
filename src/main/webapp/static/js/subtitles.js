/* Local SRT/WebVTT captions: native TextTrack/VTTCue, no network, no HTML injection. */
(function(root,factory){
 const api=factory(root);
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root&&root.document)root.meTubeSubtitles=api;
})(typeof window==='undefined'?null:window,function(root){
 'use strict';
 const MAX_BYTES=2*1024*1024,MAX_CUES=10000,MAX_OFFSET=600;
 function timestamp(value,vtt){
  const m=(vtt?/^(?:(\d{2,6}):)?([0-5]\d):([0-5]\d)\.(\d{3})$/:/^(\d{2,6}):([0-5]\d):([0-5]\d),(\d{3})$/).exec(value);
  if(!m)throw new Error('字幕时间格式不正确：'+value);
  return ((Number(m[1]||0)*60+Number(m[2]))*60+Number(m[3]))*1000+Number(m[4]);
 }
 function parse(source,filename){
  const vtt=/\.vtt$/i.test(filename),srt=/\.srt$/i.test(filename);
  if(!vtt&&!srt)throw new Error('仅支持 SRT 和 WebVTT 文件。');
  if(typeof source!=='string'||source.length>MAX_BYTES)throw new Error('字幕文件过大。');
  let text=source.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
  if(vtt){
   const lines=text.split('\n');
   if(!/^WEBVTT(?:[ \t].*)?$/.test(lines[0]))throw new Error('缺少 WEBVTT 文件头。');
   const blank=lines.findIndex((line,i)=>i>0&&!line.trim());
   if(blank<0)throw new Error('WEBVTT 文件缺少字幕内容。');
   text=lines.slice(blank+1).join('\n').trim();
  }
  const cues=[];
  for(const block of text.split(/\n[ \t]*\n+/)){
   if(!block.trim())continue;
   const lines=block.split('\n');
   if(vtt&&/^(NOTE(?:[ \t]|$)|STYLE[ \t]*$|REGION[ \t]*$)/.test(lines[0]))continue;
   if(!lines[0].includes('-->')){
    if(!vtt&&!/^\d+$/.test(lines[0].trim()))throw new Error('SRT 字幕序号无效。');
    lines.shift();
   }
   const times=/^(\S+)[ \t]+-->[ \t]+(\S+)(?:[ \t]+.*)?$/.exec((lines.shift()||'').trim());
   if(!times)throw new Error('字幕时间行无效。');
   const start=timestamp(times[1],vtt),end=timestamp(times[2],vtt),content=lines.join('\n').trim();
   if(end<=start||!content)throw new Error('字幕结束时间或文本无效。');
   if(cues.length>=MAX_CUES)throw new Error('字幕最多支持 10000 条。');
   // Plain text cues only. Native cue markup is escaped; VTT style/position settings are intentionally not imported.
   cues.push({start,end,text:content});
  }
  if(!cues.length)throw new Error('没有可显示的字幕。');
  return cues.sort((a,b)=>a.start-b.start||a.end-b.end);
 }
 function shift(cues,seconds){
  if(!Number.isFinite(seconds)||Math.abs(seconds)>MAX_OFFSET)throw new Error('时间偏移须在 -600 至 600 秒之间。');
  const delta=Math.round(seconds*1000);
  return cues.flatMap(c=>c.end+delta<=0?[]:[{start:Math.max(0,c.start+delta),end:c.end+delta,text:c.text}]);
 }
 function decode(buffer){
  const b=new Uint8Array(buffer);
  if(b.byteLength>MAX_BYTES)throw new Error('字幕最大 2 MB。');
  // A declared BOM is authoritative: malformed UTF-8/UTF-16 must not be reinterpreted.
  const bom=b[0]===0xff&&b[1]===0xfe?'utf-16le':b[0]===0xfe&&b[1]===0xff?'utf-16be':b[0]===0xef&&b[1]===0xbb&&b[2]===0xbf?'utf-8':null;
  const failure=()=>new Error('字幕编码无效，请使用 UTF-8、带 BOM 的 UTF-16 或 GB18030/GBK。');
  try{return new TextDecoder(bom||'utf-8',{fatal:true}).decode(b);}catch{if(bom)throw failure();}
  try{return new TextDecoder('gb18030',{fatal:true}).decode(b);}catch{throw failure();}
 }
 const escapeCue=text=>text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
 function markup(){return '<details class="watch-description" data-subtitle-controls><summary><strong>本地字幕 · SRT / WebVTT</strong><small>展开设置</small></summary><div class="player-toolbar-group"><label>字幕文件 <input type="file" data-subtitle-file accept=".srt,.vtt"></label><label>时间偏移（秒） <input type="number" data-subtitle-offset value="0" min="-600" max="600" step="0.25" disabled></label><button type="button" class="button compact" data-subtitle-reset disabled>归零</button><button type="button" class="button compact" data-subtitle-toggle aria-pressed="true" disabled>隐藏字幕 (C)</button><button type="button" class="button compact" data-subtitle-clear disabled>清除文件</button></div><p class="tiny muted" data-subtitle-status role="status" aria-live="polite">选择或拖入本地字幕文件。正值延后，负值提前；仅记忆偏移和开关，不保存字幕文本。</p></details>';}
 const tracks=new WeakMap();
 function bind(player,scope,win=root,prefs=null){
  const box=scope?.querySelector('[data-subtitle-controls]');
  if(!box||!player)return()=>{};
  const file=box.querySelector('[data-subtitle-file]'),offset=box.querySelector('[data-subtitle-offset]'),reset=box.querySelector('[data-subtitle-reset]'),clear=box.querySelector('[data-subtitle-clear]'),toggle=box.querySelector('[data-subtitle-toggle]'),status=box.querySelector('[data-subtitle-status]');
  if(!file||!offset||!reset||!clear||!toggle||!status)return()=>{};
  if(typeof player.addTextTrack!=='function'||typeof win?.VTTCue!=='function'){file.disabled=true;status.textContent='当前浏览器不支持本地字幕轨道。';return()=>{};}
  const saved=prefs?.read()||{offset:0,enabled:true};
  let cues=[],seconds=saved.offset,enabled=saved.enabled,version=0,disposed=false,activeName='';
  const persist=()=>prefs?.write({offset:seconds,enabled});
  let track=tracks.get(player);
  const controls=()=>{offset.disabled=reset.disabled=clear.disabled=toggle.disabled=!cues.length;offset.value=String(seconds);toggle.setAttribute('aria-pressed',String(enabled));toggle.textContent=enabled?'隐藏字幕 (C)':'显示字幕 (C)';};
  function replace(next,delay){
   const native=shift(next,delay).map(c=>new win.VTTCue(c.start/1000,c.end/1000,escapeCue(c.text)));
   if(!track){track=player.addTextTrack('subtitles','MeTube 本地字幕');tracks.set(player,track);}
   const previousMode=track.mode;track.mode='hidden';
   const previous=Array.from(track.cues||[]);
   try{
    for(const cue of previous)track.removeCue(cue);
    for(const cue of native)track.addCue(cue);
    track.mode=next.length&&enabled?'showing':'disabled';
   }catch(error){
    for(const cue of Array.from(track.cues||[]))track.removeCue(cue);
    for(const cue of previous)track.addCue(cue);
    track.mode=previousMode;throw error;
   }
  }
  async function load(selected){
   const token=++version;
   if(!selected)return;
   try{
    if(!selected.size||selected.size>MAX_BYTES)throw new Error('请选择不超过 2 MB 的非空字幕文件。');
    const parsed=parse(decode(await selected.arrayBuffer()),selected.name);
    if(disposed||token!==version)return;
    replace(parsed,seconds);cues=parsed;activeName=selected.name;box.open=true;controls();
    status.textContent=activeName+' · '+cues.length+' 条字幕已载入 · 偏移 '+seconds+' 秒'+(enabled?'。':'（已隐藏）。');
   }catch(error){if(!disposed&&token===version)status.textContent=(error.message||'字幕读取失败')+(cues.length?'；原字幕保持不变。':'');}
  }
  function adjust(value){
   if(!cues.length)return;
   try{replace(cues,value);seconds=value;persist();status.textContent=activeName+' · 时间偏移 '+(seconds>0?'+':'')+seconds+' 秒。';}
   catch(error){status.textContent=error.message||'时间偏移失败。';}
   controls();
  }
  const change=()=>adjust(offset.value.trim()===''?NaN:Number(offset.value));
  const zero=()=>adjust(0);
  function remove(){version++;if(track)replace([],0);cues=[];activeName='';controls();status.textContent='字幕文件已清除；偏移和显示设置保留。';}
  function flip(){if(!cues.length)return;enabled=!enabled;if(track)track.mode=enabled?'showing':'disabled';persist();controls();status.textContent=enabled?'已显示本地字幕。':'已隐藏本地字幕。';}
  const select=()=>{const selected=file.files?.[0];file.value='';void load(selected);};
  const drag=e=>{if(Array.from(e.dataTransfer?.types||[]).includes('Files')||e.dataTransfer?.files?.length)e.preventDefault();};
  const drop=e=>{const files=e.dataTransfer?.files;if(!files?.length)return;e.preventDefault();if(files.length!==1){status.textContent='每次只支持一个字幕文件。';return;}void load(files[0]);};
  const key=e=>{if(e.defaultPrevented||e.isComposing||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||e.key?.toLowerCase()!=='c'||!cues.length||e.target?.isContentEditable||e.target?.closest?.('input,textarea,select,button,a,summary,[contenteditable],dialog')||win.document?.querySelector('dialog[open]'))return;e.preventDefault();flip();};
  file.addEventListener('change',select);offset.addEventListener('change',change);reset.addEventListener('click',zero);clear.addEventListener('click',remove);toggle.addEventListener('click',flip);
  box.addEventListener('dragover',drag);box.addEventListener('drop',drop);win.document?.addEventListener('keydown',key);
  if(prefs)status.textContent='选择或拖入字幕文件 · 已记忆偏移 '+seconds+' 秒，'+(enabled?'默认显示':'默认隐藏')+'。';
  controls();
  return()=>{disposed=true;version++;file.removeEventListener('change',select);offset.removeEventListener('change',change);reset.removeEventListener('click',zero);clear.removeEventListener('click',remove);toggle.removeEventListener('click',flip);box.removeEventListener('dragover',drag);box.removeEventListener('drop',drop);win.document?.removeEventListener('keydown',key);if(track)try{replace([],0);}catch{track.mode='disabled';}cues=[];};
 }
 return {parse,shift,decode,markup,bind};
});
