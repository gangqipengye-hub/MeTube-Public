/* ============================================================
   MeTube OVERDRIVE · 霓虹过载增强层（原生 JS）
   视觉来源：React Bits 官方组件（https://reactbits.dev）
   - Aurora（极光）：忠实移植官方 WebGL shader，作为全站背景
   - Hero 3D 视差：首页精选区跟随鼠标的景深位移
   尊重 prefers-reduced-motion；纯叠加，不改动既有交互。
   ============================================================ */
(() => {
 'use strict';
 if (typeof window === 'undefined' || typeof document === 'undefined') return;
 const reduced = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

 /* ============================================================
    1) AURORA · 官方 WebGL 极光（移植自 Aurora-JS-CSS）
    ============================================================ */
 const MAX_STOPS = 5, MAX_LAYERS = 3, INTRO_SECONDS = 2.4;
 const VERTEX = `#version 300 es
in vec2 aPosition;
void main(){ gl_Position = vec4(aPosition,0.0,1.0); }`;

 const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uResolution;
uniform float uTime;
uniform vec3 uStops[5];
uniform int uStopCount;
uniform float uAmplitude;
uniform float uBlend;
uniform float uHeight;
uniform float uScale;
uniform float uGlow;
uniform float uBrightness;
uniform int uLayers;
uniform float uFlip;
uniform vec3 uPointer;
uniform float uReveal;
uniform float uOpacity;
uniform float uLightMode;
out vec4 outColor;

vec3 permute(vec3 x){ return mod(((x*34.0)+1.0)*x,289.0); }
float snoise(vec2 v){
  const vec4 C=vec4(0.211324865405187,0.366025403784439,-0.577350269189626,0.024390243902439);
  vec2 i=floor(v+dot(v,C.yy));
  vec2 x0=v-i+dot(i,C.xx);
  vec2 i1=(x0.x>x0.y)?vec2(1.0,0.0):vec2(0.0,1.0);
  vec4 x12=x0.xyxy+C.xxzz; x12.xy-=i1; i=mod(i,289.0);
  vec3 p=permute(permute(i.y+vec3(0.0,i1.y,1.0))+i.x+vec3(0.0,i1.x,1.0));
  vec3 m=max(0.5-vec3(dot(x0,x0),dot(x12.xy,x12.xy),dot(x12.zw,x12.zw)),0.0);
  m=m*m; m=m*m;
  vec3 x=2.0*fract(p*C.www)-1.0;
  vec3 h=abs(x)-0.5;
  vec3 ox=floor(x+0.5);
  vec3 a0=x-ox;
  m*=1.79284291400159-0.85373472095314*(a0*a0+h*h);
  vec3 g;
  g.x=a0.x*x0.x+h.x*x0.y;
  g.yz=a0.yz*x12.xz+h.yz*x12.yw;
  return 130.0*dot(m,g);
}
float smootherstep(float edge0,float edge1,float x){
  float t=clamp((x-edge0)/(edge1-edge0),0.0,1.0);
  return t*t*t*(t*(t*6.0-15.0)+10.0);
}
vec3 oklabToLinear(vec3 c){
  float l=c.x+0.3963377774*c.y+0.2158037573*c.z;
  float m=c.x-0.1055613458*c.y-0.0638541728*c.z;
  float s=c.x-0.0894841775*c.y-1.2914855480*c.z;
  l=l*l*l; m=m*m*m; s=s*s*s;
  return vec3(
    4.0767416621*l-3.3077115913*m+0.2309699292*s,
    -1.2684380046*l+2.6097574011*m-0.3413193965*s,
    -0.0041960863*l-0.7034186147*m+1.7076147010*s);
}
vec3 toSrgb(vec3 c){
  c=clamp(c,0.0,1.0);
  return mix(c*12.92,1.055*pow(c,vec3(1.0/2.4))-0.055,step(0.0031308,c));
}
vec3 ramp(float t){
  float x=clamp(t,0.0,1.0)*float(uStopCount-1);
  int i=int(min(floor(x),float(uStopCount-2)));
  float f=x-float(i);
  f=f*f*(3.0-2.0*f);
  vec3 lch=mix(uStops[i],uStops[i+1],f);
  lch.x=mix(lch.x,min(lch.x,0.7),uLightMode);
  return toSrgb(oklabToLinear(vec3(lch.x,lch.y*cos(lch.z),lch.y*sin(lch.z))));
}
float hash(vec2 p){
  p=fract(p*vec2(123.34,456.21));
  p+=dot(p,p+45.32);
  return fract(p.x*p.y);
}
void main(){
  vec2 frag=gl_FragCoord.xy;
  float y=1.0-frag.y/uResolution.y;
  y=mix(y,1.0-y,uFlip);
  float u=frag.x/uResolution.x;
  float X=(frag.x-uResolution.x*0.5)/uResolution.y;
  float t=uTime;
  float reach=uPointer.z*exp(-pow((X-uPointer.x)/0.38,2.0));
  vec3 glow=vec3(0.0);
  float cover=0.0;
  for(int k=0;k<3;k++){
    if(k>=uLayers) break;
    float layer=float(k);
    float seed=layer*13.7;
    float pace=t*(1.0-layer*0.18);
    float warp=snoise(vec2(X*0.45*uScale+pace*0.02+seed,pace*0.05+seed));
    float wave=snoise(vec2(X*0.75*uScale+warp*0.35-pace*0.03+seed,pace*0.07-seed))*0.72
      +snoise(vec2(X*1.6*uScale+warp*0.5+pace*0.04-seed,pace*0.1+seed*0.5))*0.28;
    float hem=uHeight+layer*0.07+wave*0.15*uAmplitude;
    hem+=reach*0.08*(layer<0.5?1.0:0.4);
    hem=mix(-0.25,hem,uReveal);
    float soft=(0.04+uBlend*0.16)*(1.0+layer*0.9);
    float rise=hem-y;
    float low=-soft-uGlow*0.14;
    float high=0.26+soft*0.6;
    float body=pow(smootherstep(low,high,rise),1.5+uGlow*0.6);
    float lobes=0.86+0.14*snoise(vec2(X*0.9*uScale-pace*0.025+seed,y*0.3+pace*0.04));
    float alpha=body*lobes*(layer<0.5?1.0:0.32/layer);
    alpha=clamp(alpha*(1.0+reach*0.25*smootherstep(0.9,0.0,abs(y-hem))),0.0,1.0);
    vec3 tint=ramp(u+0.05*sin(pace*0.08+layer*2.3)+layer*0.1+max(rise,0.0)*0.05);
    glow=1.0-(1.0-glow)*(1.0-tint*alpha);
    cover=1.0-(1.0-cover)*(1.0-alpha);
  }
  float fade=smootherstep(0.0,0.7,uReveal)*uOpacity;
  float strength=clamp(uBrightness,0.0,2.0);
  glow*=fade*min(strength,1.0);
  cover*=fade*min(strength,1.0);
  glow=1.0-pow(1.0-glow,vec3(max(strength,1.0)));
  float dither=(hash(frag)-0.5)/255.0;
  if(uLightMode>0.5){
    vec3 tint=cover>0.0001?glow/cover:vec3(0.0);
    cover*=smootherstep(0.0,0.25,cover);
    float alpha=cover*0.7;
    outColor=vec4(tint*alpha+dither,clamp(alpha+dither,0.0,1.0));
    return;
  }
  outColor=vec4(glow+dither,clamp(cover+dither,0.0,1.0));
}`;

 const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
 const toOklch = rgb => {
  const [r, g, b] = rgb.map(c => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  const L = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const M = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const S = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const lab = [
   0.2104542553 * L + 0.793617785 * M - 0.0040720468 * S,
   1.9779984951 * L - 2.428592205 * M + 0.4505937099 * S,
   0.0259040371 * L + 0.7827717662 * M - 0.808675766 * S
  ];
  return [lab[0], Math.hypot(lab[1], lab[2]), Math.atan2(lab[2], lab[1])];
 };
 const unwrapHues = stops => {
  const known = stops.findIndex(s => s[1] > 0.02);
  const anchor = known === -1 ? 0 : stops[known][2];
  let previous = anchor;
  return stops.map(s => {
   let hue = s[1] > 0.02 ? s[2] : previous;
   while (hue - previous > Math.PI) hue -= Math.PI * 2;
   while (hue - previous < -Math.PI) hue += Math.PI * 2;
   previous = hue;
   return [s[0], s[1], hue];
  });
 };

 function createAurora(stops, opts) {
  const container = document.createElement('div');
  container.className = 'od-nebula';
  container.setAttribute('aria-hidden', 'true');
  const canvas = document.createElement('canvas');
  canvas.style.width = '100%'; canvas.style.height = '100%';
  container.appendChild(canvas);
  document.body.appendChild(container);
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
  if (!gl) { container.remove(); return null; }

  const compile = (type, src) => {
   const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh);
   if (gl.getShaderParameter(sh, gl.COMPILE_STATUS)) return sh;
   gl.deleteShader(sh); return null;
  };
  const vs = compile(gl.VERTEX_SHADER, VERTEX), fs = compile(gl.FRAGMENT_SHADER, FRAGMENT);
  if(!vs||!fs){if(vs)gl.deleteShader(vs);if(fs)gl.deleteShader(fs);container.remove();gl.getExtension('WEBGL_lose_context')?.loseContext();return null;}
  const program = gl.createProgram();
  gl.attachShader(program, vs); gl.attachShader(program, fs);
  gl.bindAttribLocation(program, 0, 'aPosition'); gl.linkProgram(program);
  gl.deleteShader(vs);gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { gl.deleteProgram(program);gl.getExtension('WEBGL_lose_context')?.loseContext();container.remove(); return null; }
  const u = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
   const info = gl.getActiveUniform(program, i);
   if (info) u[info.name.replace('[0]', '')] = gl.getUniformLocation(program, info.name);
  }
  const buffer = gl.createBuffer(), vao = gl.createVertexArray();
  gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const cache = new Map();
  const parse = value => {
   if (cache.has(value)) return cache.get(value);
   let rgb = [1, 1, 1];
   if (probe) {
    probe.clearRect(0, 0, 1, 1); probe.fillStyle = '#fff'; probe.fillStyle = value; probe.fillRect(0, 0, 1, 1);
    const d = probe.getImageData(0, 0, 1, 1).data;
    rgb = [d[0] / 255, d[1] / 255, d[2] / 255];
   }
   cache.set(value, rgb); return rgb;
  };
  const palette = new Float32Array(MAX_STOPS * 3);
  const st = {
   clock: 0, px: 0, py: 0.5, reach: 0,
   reveal: opts.intro && !reduced?.matches ? 0 : 1
  };
  let W = 1, H = 1, raf = 0, last = 0, windowBlurred = false, disposed=false,lost=false;
  const settings = {
   stops: stops.slice(0, MAX_STOPS),
   amplitude: opts.amplitude ?? 1, blend: opts.blend ?? 0.5,
   height: clamp(opts.height ?? 0.5, 0, 1), scale: opts.scale ?? 1,
   glow: opts.glow ?? 0.6, brightness: opts.brightness ?? 1,
   layers: clamp(Math.round(opts.layers ?? 3), 1, MAX_LAYERS),
   flip: opts.direction === 'bottom' ? 1 : 0,
   opacity: clamp(opts.opacity ?? 0.85, 0, 1)
  };
  unwrapHues(settings.stops.map(v => toOklch(parse(v)))).forEach((s, i) => palette.set(s, i * 3));
  const render = () => {
   if(disposed||lost||document.hidden||windowBlurred)return;
   gl.viewport(0, 0, canvas.width, canvas.height);
   gl.useProgram(program); gl.bindVertexArray(vao);
   gl.uniform2f(u.uResolution, canvas.width, canvas.height);
   gl.uniform1f(u.uTime, st.clock);
   gl.uniform3fv(u.uStops, palette);
   gl.uniform1i(u.uStopCount, settings.stops.length);
   gl.uniform1f(u.uAmplitude, settings.amplitude);
   gl.uniform1f(u.uBlend, settings.blend);
   gl.uniform1f(u.uHeight, settings.height);
   gl.uniform1f(u.uScale, settings.scale);
   gl.uniform1f(u.uGlow, settings.glow);
   gl.uniform1f(u.uBrightness, settings.brightness);
   gl.uniform1i(u.uLayers, settings.layers);
   gl.uniform1f(u.uFlip, settings.flip);
   gl.uniform3f(u.uPointer, st.px, st.py, st.reach);
   gl.uniform1f(u.uReveal, 1 - Math.pow(1 - st.reveal, 3));
   gl.uniform1f(u.uOpacity, settings.opacity);
   gl.uniform1f(u.uLightMode, 0);
   gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const resize = () => {
   W = window.innerWidth || 1; H = window.innerHeight || 1;
   const dpr = Math.min(1.75, window.devicePixelRatio || 1);
   const width=Math.max(1,Math.round(W*dpr)),height=Math.max(1,Math.round(H*dpr));
   if(canvas.width!==width)canvas.width=width;if(canvas.height!==height)canvas.height=height;
   render();
  };
  const pointer = { x: 0, y: 0, inside: false };
  const canAnimate = () => !disposed && !lost && !document.hidden && !windowBlurred && !(reduced && reduced.matches);
  const frame = now => {
   raf = 0;
   if (!canAnimate()) return;
   if (last && now - last > 0 && now - last < 7.5) { raf = requestAnimationFrame(frame); return; }
   const dt = last ? clamp((now - last) / 1000, 0.0005, 0.05) : 1 / 120;
   last = now;
   const speed = opts.speed ?? 1;
   st.clock += dt * speed;
   const engaged = pointer.inside;
   const follow = 1 - Math.exp(-dt / 0.6);
   if (engaged) {
    const tx = (pointer.x - W / 2) / H;
    const ty = settings.flip ? 1 - pointer.y / H : pointer.y / H;
    st.px += (tx - st.px) * follow;
    st.py += (ty - st.py) * follow;
   }
   st.reach += ((engaged ? 1 : 0) - st.reach) * (1 - Math.exp(-dt / (engaged ? 0.9 : 1.4)));
   if (st.reveal < 1) st.reveal = Math.min(1, st.reveal + dt / INTRO_SECONDS);
   render();
   raf = requestAnimationFrame(frame);
  };
  const wake = () => { if (!raf && canAnimate()) { last = 0; raf = requestAnimationFrame(frame); } };
  const suspend=()=>{cancelAnimationFrame(raf);raf=0;last=0;pointer.inside=false;};
  const onBlur = () => { windowBlurred = true; suspend(); };
  const onFocus = () => { windowBlurred = false; wake(); };
  const onMove = e => {
   pointer.x = e.clientX; pointer.y = e.clientY; pointer.inside = true; wake();
  };
  const onLeave = () => { pointer.inside = false; };
  const onVis = () => { suspend();wake(); };
  const onMotion=()=>{suspend();if(reduced?.matches){st.reveal=1;render();}else wake();};
  const onLost=()=>{lost=true;suspend();};
  resize();
  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerdown', onMove, { passive: true });
  document.documentElement.addEventListener('pointerleave', onLeave);
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('pageshow', onVis);
  window.addEventListener('blur', onBlur);
  window.addEventListener('focus', onFocus);
  reduced?.addEventListener?.('change',onMotion);canvas.addEventListener('webglcontextlost',onLost);
  wake();
  return {
   destroy() {
    if(disposed)return;disposed=true;suspend();
    window.removeEventListener('resize', resize);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerdown', onMove);
    document.documentElement.removeEventListener('pointerleave', onLeave);
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('pageshow', onVis);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('focus', onFocus);
    reduced?.removeEventListener?.('change',onMotion);canvas.removeEventListener('webglcontextlost',onLost);
    if(!gl.isContextLost()){gl.deleteVertexArray(vao);gl.deleteBuffer(buffer);gl.deleteProgram(program);gl.getExtension('WEBGL_lose_context')?.loseContext();}
    container.remove();
   }
  };
 }

 /* ============================================================
    2) HERO 3D 视差（首页精选区，事件委托适配动态渲染）
    ============================================================ */
 function initHeroParallax() {
  if (!matchMedia('(hover:hover) and (pointer:fine)').matches) return;
  let target=null,pending=null,cur={x:0,y:0},tgt={x:0,y:0},raf=0,blurred=false,last=0;
  const clear=()=>{
   if(raf)cancelAnimationFrame(raf);raf=0;last=0;pending=null;
   if(target){target.querySelector('.spotlight-image')?.style.removeProperty('transform');target.querySelector('.spotlight-copy')?.style.removeProperty('transform');}
   target=null;cur.x=cur.y=tgt.x=tgt.y=0;
  };
  const available=()=>!document.hidden&&!blurred&&!reduced?.matches;
  const loop=now=>{
   raf=0;if(!available()){clear();return;}
   if(last&&now-last>0&&now-last<7.5){raf=requestAnimationFrame(loop);return;}
   const dt=last?Math.min(50,now-last):1000/120;last=now;
   if(pending){
    const sample=pending;pending=null;
    if(target!==sample.sp){clear();target=sample.sp;last=now;}
    if(target?.isConnected){const rect=target.getBoundingClientRect();
     if(rect.width&&rect.height){tgt.x=clamp(((sample.x-rect.left)/rect.width-.5)*2,-1,1);tgt.y=clamp(((sample.y-rect.top)/rect.height-.5)*2,-1,1);}
    }
   }
   if(!target?.isConnected){clear();return;}
   const alpha=1-Math.pow(.88,dt/(1000/60));
   cur.x+=(tgt.x-cur.x)*alpha;cur.y+=(tgt.y-cur.y)*alpha;
   const img=target.querySelector('.spotlight-image'),copy=target.querySelector('.spotlight-copy');
   if(img)img.style.transform=`translate3d(${cur.x*18}px,${cur.y*14}px,0) scale(1.06)`;
   if(copy)copy.style.transform=`translate3d(${cur.x*-10}px,${cur.y*-8}px,0)`;
   if(Math.abs(tgt.x-cur.x)>.001||Math.abs(tgt.y-cur.y)>.001)raf=requestAnimationFrame(loop);
   else last=0;
  };
  const wake=()=>{if(!raf&&available())raf=requestAnimationFrame(loop);};
  document.addEventListener('pointermove',e=>{
   if(!available())return;
   const sp=e.target.closest?.('.spotlight');
   if(!sp){clear();return;}
   pending={sp,x:e.clientX,y:e.clientY};wake();
  },{passive:true});
  document.addEventListener('pointerleave',clear);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clear();});
  window.addEventListener('blur',()=>{blurred=true;clear();});
  window.addEventListener('focus',()=>{blurred=false;});
  window.addEventListener('pagehide',clear);
  reduced?.addEventListener?.('change',()=>{if(reduced.matches)clear();});
 }

 function boot() {
  // 页面已有 .light-field 或 #shell 时无需额外分配隐藏的 WebGL2 极光上下文
  if (!document.querySelector('.light-field') && !document.getElementById('shell')) {
   createAurora(
    ['#ff2d55', '#ff6b35', '#b14bff', '#22e0ff', '#ff2d55'],
    { direction: 'top', height: 0.62, amplitude: 1.15, layers: 3, glow: 0.55, brightness: 0.85, opacity: 0.8, speed: 1, intro: true }
   );
  }
  initHeroParallax();
 }
 if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
 else boot();
})();
