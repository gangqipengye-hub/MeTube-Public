"use strict";

// Decode locally in the browser. The resulting JPEG uses the existing cover API.
window.meTubeCover = {
 capture(source, { signal, time } = {}) {
  return new Promise((resolve, reject) => {
   const video = document.createElement('video');
   const objectUrl = source instanceof Blob ? URL.createObjectURL(source) : null;
   let settled = false, drawing = false;
   const finish = (error, file) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
    video.onloadedmetadata = video.onloadeddata = video.onseeked = video.onerror = null;
    video.removeAttribute('src');
    video.load();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    error ? reject(error) : resolve(file);
   };
   const abort = () => finish(new DOMException('封面生成已取消', 'AbortError'));
   const timer = setTimeout(() => finish(new Error('截帧超时，可以手动上传封面')), 15000);
   const draw = () => {
    if (settled || drawing || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
    drawing = true;
    try {
     const canvas = document.createElement('canvas');
     canvas.width = 1280;
     canvas.height = 720;
     const scale = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
     const width = video.videoWidth * scale, height = video.videoHeight * scale;
     canvas.getContext('2d').drawImage(video, (1280 - width) / 2, (720 - height) / 2, width, height);
     canvas.toBlob(blob => {
      if (!blob) finish(new Error('无法生成封面，可以手动上传图片'));
      else finish(null, new File([blob], 'video-frame.jpg', { type: 'image/jpeg' }));
     }, 'image/jpeg', .86);
    } catch { finish(new Error('当前视频无法截帧，可以手动上传封面')); }
   };
   video.muted = true;
   video.playsInline = true;
   video.preload = 'auto';
   video.onerror = () => finish(new Error('浏览器无法解码此视频，将使用默认封面'));
   video.onloadedmetadata = () => {
    if (!Number.isFinite(video.duration) || video.duration <= 0) {
     finish(new Error('无法读取视频时长，可以手动上传封面'));
     return;
    }
    const target = Math.min(Math.max(0, time ?? Math.min(3, video.duration * .1)), Math.max(0, video.duration - .05));
    if (target === 0) { video.onloadeddata = draw; draw(); }
    else { video.onseeked = draw; video.currentTime = target; }
   };
   signal?.addEventListener('abort', abort, { once: true });
   if (signal?.aborted) { abort(); return; }
   video.src = objectUrl || source;
  });
 }
};
