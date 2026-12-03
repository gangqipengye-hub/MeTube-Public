/* Specular Button: a glass CTA whose rounded rim catches a highlight that
   glides toward the pointer. Native port of React Bits' SpecularButton, using
   WebGL2 only for the light overlay so the button keeps its own DOM semantics.
   Buttons opt in with data-specular; the canvas is decorative and never
   receives pointer events. No WebGL2, reduced motion or a coarse pointer with
   no hover leaves the plain button untouched. */
(() => {
  'use strict';

  const PAD = 12;
  const TAU = Math.PI * 2;

  const VERTEX = `#version 300 es
in vec2 aPosition;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

  const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uCenter;
uniform vec2 uHalf;
uniform float uRadius;
uniform float uPx;
uniform float uSpot;
uniform vec2 uEntry;
uniform vec3 uLineColor;
uniform vec3 uBaseColor;
uniform float uIntensity;
uniform vec2 uWindow;
uniform float uThickness;
uniform float uGlow;
out vec4 outColor;

float roundedBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float loopPosition(vec2 p, vec2 b, float r) {
  vec2 inner = b - r;
  float arc = 1.5707963 * r;
  float quarter = inner.x + inner.y + arc;
  vec2 a = abs(p);
  vec2 q = a - inner;
  float s = q.x > 0.0 && q.y > 0.0
    ? inner.y + atan(q.y, q.x) * r
    : (q.x > q.y ? min(a.y, inner.y) : inner.y + arc + inner.x - min(a.x, inner.x));
  if (p.x < 0.0) s = p.y >= 0.0 ? 2.0 * quarter - s : 2.0 * quarter + s;
  else if (p.y < 0.0) s = 4.0 * quarter - s;
  return s / max(4.0 * quarter, 0.0001);
}

float lobe(float position, float center) {
  float gap = abs(fract(position - center + 0.5) - 0.5);
  return 1.0 - smoothstep(uWindow.x, uWindow.x + uWindow.y, gap);
}

void main() {
  vec2 p = gl_FragCoord.xy - uCenter;
  float d = roundedBox(p, uHalf, uRadius);
  float position = loopPosition(p, uHalf, uRadius);
  float key = lobe(position, uSpot);
  float back = lobe(position, uSpot + 0.5);
  float streak = key + back * 0.45;
  float width = max(uThickness * uPx * mix(1.0, max(key, back), 0.6), 0.35);
  float band = smoothstep(-width - 0.6, -width + 0.6, d) * (1.0 - smoothstep(-0.6, 0.6, d));
  float hair = smoothstep(-uPx - 0.6, -uPx + 0.6, d) * (1.0 - smoothstep(-0.6, 0.6, d));
  float inside = 1.0 - smoothstep(-0.6, 0.6, d);
  vec2 pool = (p - uEntry) / (uHalf.y * vec2(1.6, 1.1));
  float glow = streak * 0.2 * exp(-abs(d + width * 0.5) / (5.0 * uPx)) + inside * 0.08 * exp(-dot(pool, pool));
  float light = clamp((band * streak + glow * uGlow) * uIntensity, 0.0, 1.0);
  vec4 base = vec4(uBaseColor, 1.0) * hair * 0.6;
  outColor = vec4(uLineColor, 1.0) * light + base * (1.0 - light);
}`;

  const UNIFORMS = [
    'uCenter', 'uHalf', 'uRadius', 'uPx', 'uSpot', 'uEntry',
    'uLineColor', 'uBaseColor', 'uIntensity', 'uWindow', 'uThickness', 'uGlow'
  ];

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const wrap = value => value - Math.floor(value);

  const loopPosition = (x, y, halfX, halfY, r) => {
    const innerX = halfX - r;
    const innerY = halfY - r;
    const arc = (Math.PI / 2) * r;
    const quarter = innerX + innerY + arc;
    const ax = Math.abs(x);
    const ay = Math.abs(y);
    const qx = ax - innerX;
    const qy = ay - innerY;
    let s;
    if (qx > 0 && qy > 0) s = innerY + Math.atan2(qy, qx) * r;
    else if (qx > qy) s = Math.min(ay, innerY);
    else s = innerY + arc + innerX - Math.min(ax, innerX);
    if (x < 0) s = y >= 0 ? 2 * quarter - s : 2 * quarter + s;
    else if (y < 0) s = 4 * quarter - s;
    return wrap(s / Math.max(4 * quarter, 0.0001));
  };

  const rimPoint = (position, halfX, halfY, r) => {
    const innerX = halfX - r;
    const innerY = halfY - r;
    const arc = (Math.PI / 2) * r;
    const quarter = innerX + innerY + arc;
    let s = wrap(position) * 4 * quarter;
    let signX = 1;
    let signY = 1;
    if (s > 3 * quarter) {
      s = 4 * quarter - s;
      signY = -1;
    } else if (s > 2 * quarter) {
      s -= 2 * quarter;
      signX = -1;
      signY = -1;
    } else if (s > quarter) {
      s = 2 * quarter - s;
      signX = -1;
    }
    let x = innerX - (s - innerY - arc);
    let y = halfY;
    if (s <= innerY) {
      x = halfX;
      y = s;
    } else if (s <= innerY + arc) {
      const angle = (s - innerY) / Math.max(r, 0.0001);
      x = innerX + Math.cos(angle) * r;
      y = innerY + Math.sin(angle) * r;
    }
    return [x * signX, y * signY];
  };

  const compile = (gl, type, source) => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
    gl.deleteShader(shader);
    return null;
  };

  const link = gl => {
    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
    const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
    const program = gl.createProgram();
    if (!vertex || !fragment || !program) return null;
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.bindAttribLocation(program, 0, 'aPosition');
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
    gl.deleteProgram(program);
    return null;
  };

  const toRgb = value => {
    const text = String(value || '').trim();
    const hex = text.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (hex) {
      const digits = hex[1].length === 3 ? hex[1].replace(/./g, '$&$&') : hex[1];
      return [0, 2, 4].map(index => parseInt(digits.slice(index, index + 2), 16) / 255);
    }
    const rgb = text.match(/^rgba?\(([^)]+)\)$/i);
    if (rgb) {
      const parts = rgb[1].split(',').slice(0, 3).map(part => clamp(parseFloat(part) / 255, 0, 1));
      if (parts.length === 3 && parts.every(Number.isFinite)) return parts;
    }
    return [1, 1, 1];
  };

  const mounted = new WeakMap();
  const unsupported = new WeakSet();
  const all = new Set();
  const nativeMatchMedia = typeof window.matchMedia === 'function' ? window.matchMedia.bind(window) : null;
  const finePointer = (() => {
    try { return !nativeMatchMedia || nativeMatchMedia('(hover:hover) and (pointer:fine)').matches; } catch (error) { return true; }
  })();

  const motionReduced = () => {
    try {
      if (window.meTubeMotion) return window.meTubeMotion.effective === 'reduced';
      return !!(nativeMatchMedia && nativeMatchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (error) {
      return false;
    }
  };

  const number = (button, key, fallback) => {
    const value = parseFloat(button.dataset[key]);
    return Number.isFinite(value) ? value : fallback;
  };

  function settingsOf(button) {
    let radius = 18;
    try {
      const value = parseFloat(getComputedStyle(button).borderTopLeftRadius);
      if (Number.isFinite(value)) radius = value;
    } catch (error) {}
    return {
      radius,
      lineColor: toRgb(button.dataset.specularLine || '#fff1e2'),
      baseColor: toRgb(button.dataset.specularBase || '#4a2530'),
      intensity: Math.max(0, number(button, 'specularIntensity', 1)),
      idleIntensity: clamp(number(button, 'specularIdle', 0.35), 0, 1),
      shineSize: Math.max(0, number(button, 'specularSize', 10)),
      shineFade: Math.max(0, number(button, 'specularFade', 34)),
      thickness: Math.max(0, number(button, 'specularThickness', 1.2)),
      glow: Math.max(0, number(button, 'specularGlow', 1)),
      speed: number(button, 'specularSpeed', 0.35),
      proximity: Math.max(1, number(button, 'specularProximity', 220)),
      followMouse: finePointer
    };
  }

  function enhance(button) {
    if (unsupported.has(button)) return null;
    const canvas = document.createElement('canvas');
    canvas.className = 'specular-rim-light';
    canvas.setAttribute('aria-hidden', 'true');
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false
    });
    if (!gl) {
      unsupported.add(button);
      return null;
    }
    const program = link(gl);
    if (!program) {
      unsupported.add(button);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return null;
    }
    const uniforms = {};
    for (const name of UNIFORMS) uniforms[name] = gl.getUniformLocation(program, name);
    const buffer = gl.createBuffer();
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    const settings = settingsOf(button);
    const view = { width: 1, height: 1, ratio: 1 };
    const pointer = { x: 0, y: 0, known: false };
    const state = { spot: 0, level: 0, press: 0, ready: false };
    let raf = 0;
    let last = 0;
    let visible = true;

    const cornerRadius = () => Math.min(settings.radius, view.width / 2, view.height / 2);

    const restSpot = () => {
      const r = cornerRadius();
      const inset = r * (1 - Math.SQRT1_2);
      return loopPosition(inset - view.width / 2, view.height / 2 - inset, view.width / 2, view.height / 2, r);
    };

    const aim = () => {
      if (!settings.followMouse || button.disabled || button.getAttribute('aria-disabled') === 'true' || !pointer.known) return null;
      const rect = button.getBoundingClientRect();
      const scale = rect.width / view.width || 1;
      const halfX = view.width / 2;
      const halfY = view.height / 2;
      const x = (pointer.x - rect.left - rect.width / 2) / scale;
      const y = (rect.top + rect.height / 2 - pointer.y) / scale;
      const distance = Math.hypot(Math.max(Math.abs(x) - halfX, 0), Math.max(Math.abs(y) - halfY, 0));
      const t = clamp(1 - distance / settings.proximity, 0, 1);
      const near = t * t * (3 - 2 * t);
      const nearest = loopPosition(x, y, halfX, halfY, cornerRadius());
      if (distance > 0) return { spot: nearest, near };
      const depth = clamp(Math.min(halfX - Math.abs(x), halfY - Math.abs(y)) / (halfY * 0.8), 0, 1);
      const sway = restSpot() - (x / halfX) * 0.06 - (y / halfY) * 0.02;
      const offset = sway - nearest - Math.round(sway - nearest);
      return { spot: wrap(nearest + offset * depth * depth * (3 - 2 * depth)), near };
    };

    const draw = () => {
      const { width, height } = view;
      const scaleX = canvas.width / (width + PAD * 2);
      const scaleY = canvas.height / (height + PAD * 2);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(program);
      gl.uniform2f(uniforms.uCenter, (PAD + width / 2) * scaleX, (PAD + height / 2) * scaleY);
      gl.uniform2f(uniforms.uHalf, (width / 2) * scaleX, (height / 2) * scaleY);
      gl.uniform1f(uniforms.uRadius, cornerRadius() * scaleX);
      gl.uniform1f(uniforms.uPx, view.ratio);
      const r = cornerRadius();
      const [rimX, rimY] = rimPoint(state.spot, width / 2, height / 2, r);
      const pull = 1 - Math.min(0.35 * (height / 2), Math.hypot(rimX, rimY)) / Math.max(Math.hypot(rimX, rimY), 0.0001);
      gl.uniform1f(uniforms.uSpot, state.spot);
      gl.uniform2f(uniforms.uEntry, rimX * pull * scaleX, rimY * pull * scaleY);
      gl.uniform3fv(uniforms.uLineColor, settings.lineColor);
      gl.uniform3fv(uniforms.uBaseColor, settings.baseColor);
      gl.uniform1f(uniforms.uIntensity, settings.intensity * (state.level + state.press * 0.8));
      gl.uniform2f(uniforms.uWindow, settings.shineSize / 360 + state.press * 0.06, settings.shineFade / 360 + 0.0001);
      gl.uniform1f(uniforms.uThickness, settings.thickness);
      gl.uniform1f(uniforms.uGlow, settings.glow);
      gl.bindVertexArray(vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
    };

    const frame = now => {
      raf = 0;
      if (!visible) return;
      if (last && now - last > 0 && now - last < 7.5) { raf = requestAnimationFrame(frame); return; }
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 120;
      last = now;
      const target = aim();
      if (!state.ready) {
        state.spot = restSpot();
        state.level = settings.idleIntensity;
        state.ready = true;
      }
      const diff = (target ? target.spot : restSpot()) - state.spot;
      const turn = diff - Math.round(diff);
      state.spot = wrap(state.spot + turn * (1 - Math.exp(-dt * 8)));
      const level = settings.idleIntensity + (1 - settings.idleIntensity) * (target ? target.near : 0);
      state.level += (level - state.level) * (1 - Math.exp(-dt * 7));
      state.press *= Math.exp(-dt * 5);
      draw();
      if (Math.abs(turn) > 0.0002 || Math.abs(level - state.level) > 0.001 || state.press > 0.002) raf = requestAnimationFrame(frame);
      else last = 0;
    };

    const wake = () => {
      if (!raf && visible) raf = requestAnimationFrame(frame);
    };

    const measure = entry => {
      const box = entry?.borderBoxSize?.[0];
      const rect = button.getBoundingClientRect();
      view.width = Math.max(1, box ? box.inlineSize : (rect.width || button.offsetWidth || 1));
      view.height = Math.max(1, box ? box.blockSize : (rect.height || button.offsetHeight || 1));
      view.ratio = Math.min(window.devicePixelRatio || 1, 3);
      canvas.width = Math.max(1, Math.round((view.width + PAD * 2) * view.ratio));
      canvas.height = Math.max(1, Math.round((view.height + PAD * 2) * view.ratio));
      if (state.ready) draw();
      wake();
    };

    const onPointerMove = event => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.known = true;
      wake();
    };

    const onPointerDown = event => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.known = true;
      if (!button.disabled && button.getAttribute('aria-disabled') !== 'true') state.press = 1;
      wake();
    };

    const onPointerEnd = event => {
      if (event.pointerType === 'mouse') return;
      pointer.known = false;
      wake();
    };

    const onPointerLeave = () => {
      pointer.known = false;
      wake();
    };

    let resizeObserver = null;
    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver(entries => measure(entries[entries.length - 1]));
      resizeObserver.observe(button);
    } else {
      window.addEventListener('resize', measure);
    }
    let intersection = null;
    if (typeof IntersectionObserver === 'function') {
      intersection = new IntersectionObserver(entries => {
        visible = entries.some(entry => entry.isIntersecting);
        if (visible) {
          last = 0;
          wake();
        }
      });
      intersection.observe(button);
    }
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerEnd, { passive: true });
    window.addEventListener('pointercancel', onPointerEnd, { passive: true });
    document.documentElement.addEventListener('pointerleave', onPointerLeave);
    button.addEventListener('pointerdown', onPointerDown);

    button.append(canvas);
    button.classList.add('has-specular-rim');
    let keepAlive = null;
    if (typeof MutationObserver === 'function') {
      // Several CTAs swap their label with textContent ("登录中…"); that clears
      // injected children, so the canvas has to survive the rewrite.
      keepAlive = new MutationObserver(() => {
        if (!canvas.isConnected) button.append(canvas);
      });
      keepAlive.observe(button, { childList: true });
    }
    measure();
    wake();

    return () => {
      keepAlive?.disconnect();
      cancelAnimationFrame(raf);
      resizeObserver?.disconnect();
      intersection?.disconnect();
      if (!resizeObserver) window.removeEventListener('resize', measure);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);
      document.documentElement.removeEventListener('pointerleave', onPointerLeave);
      button.removeEventListener('pointerdown', onPointerDown);
      gl.deleteBuffer(buffer);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      canvas.remove();
      button.classList.remove('has-specular-rim');
    };
  }

  const targetsIn = root => {
    const list = [];
    if (root?.matches?.('[data-specular]')) list.push(root);
    if (root?.querySelectorAll) list.push(...root.querySelectorAll('[data-specular]'));
    return list;
  };

  function mount(root) {
    if (motionReduced()) return;
    for (const button of targetsIn(root || document)) {
      if (mounted.has(button)) continue;
      const cleanup = enhance(button);
      if (cleanup) {
        mounted.set(button, cleanup);
        all.add(button);
      }
    }
  }

  function unmount(root) {
    const targets = root ? targetsIn(root) : [...all];
    for (const button of targets) {
      const cleanup = mounted.get(button);
      if (!cleanup) continue;
      cleanup();
      mounted.delete(button);
      all.delete(button);
    }
  }

  window.meTubeSpecular = {
    mount,
    unmount,
    get count() { return all.size; }
  };
})();
