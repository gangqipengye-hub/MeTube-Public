/* Original local demo media: no device access, upload, network, or persistence. */
(function(global){
 'use strict';
 const SECONDS=6,SAMPLE_RATE=22050;
 const cueText=['Original synthetic pattern','Subtitle timing and playback','Local demo complete'];
 const stamp=n=>'00:00:'+String(Math.floor(n)).padStart(2,'0')+'.'+String(Math.round(n%1*1000)).padStart(3,'0');
 function wavBytes(){
  const n=SECONDS*SAMPLE_RATE,buf=new ArrayBuffer(44+n*2),v=new DataView(buf);
  const str=(offset,value)=>{for(let i=0;i<value.length;i++)v.setUint8(offset+i,value.charCodeAt(i));};
  str(0,'RIFF');v.setUint32(4,36+n*2,true);str(8,'WAVE');str(12,'fmt ');
  v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);
  v.setUint32(24,SAMPLE_RATE,true);v.setUint32(28,SAMPLE_RATE*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);
  str(36,'data');v.setUint32(40,n*2,true);
  for(let i=0;i<n;i++){
   const t=i/SAMPLE_RATE,envelope=Math.min(1,t/.15,(SECONDS-t)/.25);
   v.setInt16(44+i*2,Math.round(3000*envelope*Math.sin(2*Math.PI*330*t)),true);
  }
  return buf;
 }
 function timedText(){
  const cues=cueText.map((label,i)=>[stamp(i*2+.1),stamp(i*2+1.8),label]);
  return {
   'metube-local-demo.srt':cues.map(([a,b,s],i)=>(i+1)+'\n'+a.replace('.',',')+' --> '+b.replace('.',',')+'\n'+s).join('\n\n')+'\n',
   'metube-local-demo.vtt':'WEBVTT\n\n'+cues.map(([a,b,s])=>a+' --> '+b+'\n'+s).join('\n\n')+'\n',
   'metube-local-demo.lrc':'[ti:Original generated tone]\n[00:00.10]Generated tone begins\n[00:02.10]Timed text checkpoint\n[00:04.10]Local demo complete\n'
  };
 }
 function staticFiles(){
  return [{name:'metube-local-demo.wav',blob:new Blob([wavBytes()],{type:'audio/wav'})},...Object.entries(timedText()).map(([name,value])=>({name,blob:new Blob([value],{type:name.endsWith('.vtt')?'text/vtt':'text/plain;charset=utf-8'})}))];
 }
 function draw(ctx,t){
  ctx.fillStyle='#142b39';ctx.fillRect(0,0,640,360);
  ctx.fillStyle='#75bba9';ctx.fillRect(0,0,640,7);
  for(let i=0;i<8;i++){ctx.fillStyle=i%2?'#203c4a':'#284757';ctx.fillRect(i*80,200,80,160);}
  ctx.fillStyle='#f3c06a';ctx.beginPath();ctx.arc(90+460*Math.min(1,t/SECONDS),178+30*Math.sin(t*Math.PI),36,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#f5f7f8';ctx.font='bold 24px sans-serif';ctx.fillText('MeTube / original local demo',24,42);
  ctx.font='16px sans-serif';ctx.fillText('Synthetic geometry - no external source',24,70);ctx.fillText(t.toFixed(1)+' s / '+SECONDS+' s',24,326);
  ctx.fillStyle='#75bba9';ctx.fillRect(24,338,592*Math.min(1,t/SECONDS),5);
 }
 function canRecord(){
  return typeof global.MediaRecorder==='function'&&typeof global.HTMLCanvasElement?.prototype?.captureStream==='function';
 }
 function recordVideo(signal){
  return new Promise((resolve,reject)=>{
   if(!canRecord()){reject(Error('当前浏览器不支持本地录像'));return;}
   if(signal.aborted||document.hidden){reject(Error('生成已取消'));return;}
   let canvas,stream,recorder,timer=0,watchdog=0,done=false,chunks=[];
   const release=()=>{
    clearInterval(timer);clearTimeout(watchdog);signal.removeEventListener('abort',abort);
    if(recorder){recorder.ondataavailable=recorder.onstop=recorder.onerror=null;if(recorder.state!=='inactive')try{recorder.stop();}catch{}}
    stream?.getTracks().forEach(track=>track.stop());if(canvas){canvas.width=0;canvas.height=0;}
   };
   const complete=(error,blob)=>{if(done)return;done=true;release();chunks=[];if(error)reject(error);else resolve(blob);};
   const abort=()=>complete(Error('生成已取消'));
   try{
    canvas=document.createElement('canvas');canvas.width=640;canvas.height=360;
    const ctx=canvas.getContext('2d');if(!ctx)throw Error('当前浏览器不支持绘图');
    draw(ctx,0);stream=canvas.captureStream(24);
    const format=['video/webm;codecs=vp8','video/webm;codecs=vp9','video/webm'].find(m=>global.MediaRecorder.isTypeSupported(m));
    if(!format)throw Error('当前浏览器不支持 WebM 编码');
    recorder=new global.MediaRecorder(stream,{mimeType:format,videoBitsPerSecond:800000});
    recorder.ondataavailable=e=>{if(e.data?.size)chunks.push(e.data);};
    recorder.onerror=()=>complete(Error('视频编码失败'));
    recorder.onstop=()=>{const blob=new Blob(chunks,{type:'video/webm'});if(!blob.size||blob.size>12*1024*1024)complete(Error('示例视频大小异常'));else complete(null,blob);};
    signal.addEventListener('abort',abort,{once:true});recorder.start();
    const start=performance.now();
    timer=setInterval(()=>{
     if(signal.aborted||document.hidden){abort();return;}
     const t=Math.min(SECONDS,(performance.now()-start)/1000);draw(ctx,t);
     if(t>=SECONDS){clearInterval(timer);timer=0;if(recorder.state==='recording')recorder.stop();}
    },1000/24);
    watchdog=setTimeout(()=>complete(Error('视频生成超时')),15000);
   }catch(error){complete(error);}
  });
 }
 let cleanup=null;
 function unmount(){cleanup?.();cleanup=null;}
 function mount(root){
  unmount();
  const panel=root?.querySelector('[data-demo-media]');if(!panel)return;
  const button=panel.querySelector('[data-demo-generate]'),cancel=panel.querySelector('[data-demo-cancel]'),status=panel.querySelector('[data-demo-status]'),links=panel.querySelector('[data-demo-links]');
  if(!button||!cancel||!status||!links)return;
  let disposed=false,controller=null,urls=[];
  const clearLinks=()=>{urls.forEach(url=>URL.revokeObjectURL(url));urls=[];links.replaceChildren();};
  const reset=()=>{button.disabled=false;cancel.hidden=true;};
  const stop=()=>{if(controller){controller.abort();controller=null;reset();status.textContent='已取消生成；没有向媒体库写入任何文件。';}};
  const generate=async()=>{
   if(disposed||controller)return;
   clearLinks();const job=new AbortController();controller=job;
   button.disabled=true;cancel.hidden=false;status.textContent='正在生成 6 秒原创素材，请保持页面可见…';
   let files,videoMessage='';
   try{
    files=staticFiles();
    if(canRecord()){
     try{const blob=await recordVideo(job.signal);files.unshift({name:'metube-local-demo.webm',blob});}
     catch(error){if(job.signal.aborted)return;videoMessage='本机视频编码不可用；音频和定时文本仍可下载。';}
    }else videoMessage='当前浏览器不支持 WebM 生成；音频和定时文本仍可下载。';
    if(disposed||controller!==job||job.signal.aborted)return;
    for(const file of files){
     const url=URL.createObjectURL(file.blob);urls.push(url);
     const link=document.createElement('a');link.className='button compact';link.href=url;link.download=file.name;link.textContent=file.name;links.append(link);
    }
    status.textContent=(videoMessage||'素材已生成。')+' 请逐个下载，并仅在独立测试媒体库中手动导入；未自动上传。';
   }catch(error){if(!disposed&&controller===job)status.textContent='生成失败，请重新尝试。';}
   finally{if(!disposed&&controller===job){controller=null;reset();}}
  };
  const visibility=()=>{if(document.hidden)stop();};
  button.addEventListener('click',generate);cancel.addEventListener('click',stop);
  document.addEventListener('visibilitychange',visibility);global.addEventListener('pagehide',stop);
  cleanup=()=>{if(disposed)return;disposed=true;controller?.abort();controller=null;clearLinks();reset();button.removeEventListener('click',generate);cancel.removeEventListener('click',stop);document.removeEventListener('visibilitychange',visibility);global.removeEventListener('pagehide',stop);};
 }
 global.meTubeDemoMedia={mount,unmount,wavBytes,timedText,recordVideo,staticFiles};
})(window);
