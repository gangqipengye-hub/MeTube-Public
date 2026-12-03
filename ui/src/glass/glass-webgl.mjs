/**
 * Independent WebGL2 rounded-rectangle glass refraction renderer.
 * Manages GPU resources strictly, de-duplicates static texture uploads,
 * and handles context loss/restoration with clean ownership cleanup.
 */

import { clamp, sanitizeFinite } from './glass-geometry.mjs';
import { computeGlassOpticalParams } from './glass-optics.mjs';

const VERTEX_SHADER_SOURCE = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPosition;
out vec2 vUv;
void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SOURCE = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uBackdrop;
uniform vec2 uResolution;
uniform vec2 uUvOffset;
uniform vec2 uUvScale;
uniform float uRadius;
uniform float uRimWidth;
uniform float uRefractionPx;
uniform float uBlurPx;
uniform float uSaturation;
uniform float uTintAlpha;
uniform float uTintLuma;
uniform float uSheenOpacity;
uniform vec3 uChromaticPx;

float sdRoundedBox(vec2 p, vec2 halfSize, float radius) {
  vec2 q = abs(p) - max(halfSize - radius, vec2(0.0));
  return length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - radius;
}

vec2 inwardNormalRoundedBox(vec2 p, vec2 halfSize, float radius) {
  vec2 inner = max(halfSize - radius, vec2(0.0));
  vec2 q = abs(p) - inner;
  vec2 signs = vec2(p.x < 0.0 ? -1.0 : 1.0, p.y < 0.0 ? -1.0 : 1.0);
  vec2 outward;
  if (q.x > 0.0 && q.y > 0.0) {
    outward = signs * normalize(q);
  } else if (q.x >= q.y) {
    outward = vec2(signs.x, 0.0);
  } else {
    outward = vec2(0.0, signs.y);
  }
  return -outward;
}

vec3 sampleBlurred(vec2 uv, vec2 blurStep) {
  if (dot(blurStep, blurStep) <= 1e-10) {
    return texture(uBackdrop, clamp(uv, vec2(0.0), vec2(1.0))).rgb;
  }
  vec3 acc = texture(uBackdrop, clamp(uv, vec2(0.0), vec2(1.0))).rgb * 0.36;
  acc += texture(uBackdrop, clamp(uv + vec2(blurStep.x, 0.0), vec2(0.0), vec2(1.0))).rgb * 0.16;
  acc += texture(uBackdrop, clamp(uv - vec2(blurStep.x, 0.0), vec2(0.0), vec2(1.0))).rgb * 0.16;
  acc += texture(uBackdrop, clamp(uv + vec2(0.0, blurStep.y), vec2(0.0), vec2(1.0))).rgb * 0.16;
  acc += texture(uBackdrop, clamp(uv - vec2(0.0, blurStep.y), vec2(0.0), vec2(1.0))).rgb * 0.16;
  return acc;
}

vec3 adjustSaturation(vec3 rgb, float sat) {
  float luma = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
  return clamp(mix(vec3(luma), rgb, sat), vec3(0.0), vec3(1.0));
}

void main() {
  vec2 halfSize = max(uResolution * 0.5, vec2(1.0));
  float radius = clamp(uRadius, 0.0, min(halfSize.x, halfSize.y));
  vec2 p = (vUv - 0.5) * uResolution;
  float sd = sdRoundedBox(p, halfSize, radius);
  float mask = 1.0 - smoothstep(-1.0, 1.0, sd);
  if (mask <= 0.001) {
    fragColor = vec4(0.0);
    return;
  }

  float t = clamp(-sd / max(uRimWidth, 1.0), 0.0, 1.0);
  float edgeWeight = 1.0 - (3.0 * t * t - 2.0 * t * t * t);
  vec2 nIn = inwardNormalRoundedBox(p, halfSize, radius);

  vec2 uvBase = uUvOffset + vUv * uUvScale;
  vec2 pxToUv = uUvScale / max(uResolution, vec2(1.0));
  vec2 refractShift = nIn * (edgeWeight * uRefractionPx) * pxToUv;
  vec2 blurStep = uBlurPx * pxToUv;

  vec3 color;
  if (dot(uChromaticPx, uChromaticPx) > 1e-4) {
    float rC = sampleBlurred(uvBase + refractShift + nIn * (edgeWeight * uChromaticPx.r) * pxToUv, blurStep).r;
    float gC = sampleBlurred(uvBase + refractShift + nIn * (edgeWeight * uChromaticPx.g) * pxToUv, blurStep).g;
    float bC = sampleBlurred(uvBase + refractShift + nIn * (edgeWeight * uChromaticPx.b) * pxToUv, blurStep).b;
    color = vec3(rC, gC, bC);
  } else {
    color = sampleBlurred(uvBase + refractShift, blurStep);
  }

  color = adjustSaturation(color, uSaturation);
  vec3 tintColor = vec3(uTintLuma);
  color = mix(color, tintColor, clamp(uTintAlpha * 0.45, 0.0, 0.75));
  float topEdge = clamp(1.0 - abs(vUv.y - 0.92) * 3.0, 0.0, 1.0);
  color += vec3(0.95, 0.98, 1.0) * (edgeWeight * uSheenOpacity * (0.45 + 0.55 * topEdge));
  fragColor = vec4(clamp(color, 0.0, 1.0) * mask, mask);
}
`;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('WebGL shader allocation failed');
  try {
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const info = gl.getShaderInfoLog?.(shader) || 'compile error';
      throw new Error(`WebGL shader compile failed: ${info}`);
    }
    return shader;
  } catch (err) {
    gl.deleteShader(shader);
    throw err;
  }
}

function linkProgram(gl, vsSource, fsSource) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSource);
  let fs = null;
  let program = null;
  try {
    fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSource);
    program = gl.createProgram();
    if (!program) throw new Error('WebGL program allocation failed');
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const info = gl.getProgramInfoLog?.(program) || 'link error';
      gl.deleteProgram(program);
      program = null;
      throw new Error(`WebGL program link failed: ${info}`);
    }
    return program;
  } finally {
    if (program && fs) gl.detachShader?.(program, fs);
    if (program && vs) gl.detachShader?.(program, vs);
    if (fs) gl.deleteShader(fs);
    gl.deleteShader(vs);
  }
}

const UNIFORM_NAMES = [
  'uBackdrop',
  'uResolution',
  'uUvOffset',
  'uUvScale',
  'uRadius',
  'uRimWidth',
  'uRefractionPx',
  'uBlurPx',
  'uSaturation',
  'uTintAlpha',
  'uTintLuma',
  'uSheenOpacity',
  'uChromaticPx'
];

export function createGlassWebGLRenderer(canvas, { onStatusChange } = {}) {
  if (!canvas || typeof canvas.getContext !== 'function') {
    onStatusChange?.('failed', 'missing-canvas');
    return null;
  }

  let gl = null;
  try {
    gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: true,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      powerPreference: 'low-power'
    });
  } catch {
    gl = null;
  }

  if (!gl) {
    onStatusChange?.('failed', 'webgl2-unavailable');
    return null;
  }

  let disposed = false;
  let contextLost = Boolean(gl.isContextLost?.());
  let state = contextLost ? 'lost' : 'pending';
  let program = null;
  let vao = null;
  let vbo = null;
  let texture = null;
  let uniforms = {};
  let hasTexture = false;
  let uploadedKey = '';
  let activeGeneration = 0;
  let uploadCount = 0;
  let drawCount = 0;
  let reinitCount = 0;
  let pixelWidth = 0;
  let pixelHeight = 0;

  const setStatus = (nextState, reason = '') => {
    if (state === nextState && !reason) return;
    state = nextState;
    onStatusChange?.(nextState, reason);
  };

  const destroyGpuResources = () => {
    const canDelete = Boolean(gl && !gl.isContextLost?.());
    if (canDelete) {
      if (texture) gl.deleteTexture(texture);
      if (vbo) gl.deleteBuffer(vbo);
      if (vao) gl.deleteVertexArray(vao);
      if (program) gl.deleteProgram(program);
    }
    texture = null;
    vbo = null;
    vao = null;
    program = null;
    uniforms = {};
    hasTexture = false;
    uploadedKey = '';
  };

  const initGpuResources = () => {
    if (disposed) return false;
    destroyGpuResources();
    try {
      program = linkProgram(gl, VERTEX_SHADER_SOURCE, FRAGMENT_SHADER_SOURCE);
      vao = gl.createVertexArray();
      vbo = gl.createBuffer();
      texture = gl.createTexture();
      if (!vao || !vbo || !texture) {
        throw new Error('WebGL resource allocation failed');
      }

      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
        gl.STATIC_DRAW
      );
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);

      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.bindTexture(gl.TEXTURE_2D, null);

      uniforms = {};
      for (const name of UNIFORM_NAMES) {
        uniforms[name] = gl.getUniformLocation(program, name);
      }
      reinitCount += 1;
      return true;
    } catch (err) {
      destroyGpuResources();
      setStatus('failed', err?.message || 'init-failed');
      return false;
    }
  };

  const handleContextLost = event => {
    event?.preventDefault?.();
    contextLost = true;
    hasTexture = false;
    uploadedKey = '';
    setStatus('lost', 'webglcontextlost');
  };

  const handleContextRestored = () => {
    if (disposed) return;
    contextLost = false;
    if (initGpuResources()) {
      setStatus('pending', 'webglcontextrestored');
    }
  };

  canvas.addEventListener?.('webglcontextlost', handleContextLost, false);
  canvas.addEventListener?.('webglcontextrestored', handleContextRestored, false);

  if (!contextLost && !initGpuResources()) {
    canvas.removeEventListener?.('webglcontextlost', handleContextLost, false);
    canvas.removeEventListener?.('webglcontextrestored', handleContextRestored, false);
    return null;
  }

  const uploadSource = (imageEl, generation = activeGeneration) => {
    if (disposed || contextLost || !program || !texture) return false;
    if (gl.isContextLost?.()) {
      contextLost = true;
      setStatus('lost', 'context-lost-before-upload');
      return false;
    }
    if (generation < activeGeneration) return false;
    activeGeneration = Math.max(activeGeneration, generation);

    const nw = sanitizeFinite(imageEl?.naturalWidth ?? imageEl?.width, 0);
    const nh = sanitizeFinite(imageEl?.naturalHeight ?? imageEl?.height, 0);
    const complete = imageEl && (imageEl.complete !== false) && nw > 0 && nh > 0;
    if (!complete) {
      hasTexture = false;
      return false;
    }

    const srcKey = `${imageEl.currentSrc || imageEl.src || 'element'}:${nw}x${nh}:${generation}`;
    if (hasTexture && uploadedKey === srcKey) {
      return true;
    }

    try {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, imageEl);
      gl.bindTexture(gl.TEXTURE_2D, null);
      hasTexture = true;
      uploadedKey = srcKey;
      uploadCount += 1;
      return true;
    } catch (err) {
      gl.bindTexture?.(gl.TEXTURE_2D, null);
      hasTexture = false;
      uploadedKey = '';
      setStatus('failed', err?.message || 'texture-upload-failed');
      return false;
    }
  };

  const render = ({
    width,
    height,
    pixelWidth: nextPxW,
    pixelHeight: nextPxH,
    uvOffset = { x: 0, y: 0 },
    uvScale = { x: 1, y: 1 },
    optical = {}
  } = {}) => {
    if (disposed) return false;
    if (contextLost || gl.isContextLost?.()) {
      contextLost = true;
      setStatus('lost', 'context-lost-during-render');
      return false;
    }
    if (!program || !vao || !hasTexture) return false;

    const pw = Math.max(1, Math.floor(sanitizeFinite(nextPxW, 1)));
    const ph = Math.max(1, Math.floor(sanitizeFinite(nextPxH, 1)));
    if (canvas.width !== pw) canvas.width = pw;
    if (canvas.height !== ph) canvas.height = ph;
    pixelWidth = pw;
    pixelHeight = ph;

    const cssW = Math.max(1, sanitizeFinite(width, pw));
    const cssH = Math.max(1, sanitizeFinite(height, ph));
    const opts = computeGlassOpticalParams(optical, cssW, cssH);

    gl.viewport(0, 0, pw, ph);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program);
    gl.bindVertexArray(vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);

    gl.uniform1i(uniforms.uBackdrop, 0);
    gl.uniform2f(uniforms.uResolution, cssW, cssH);
    gl.uniform2f(uniforms.uUvOffset, sanitizeFinite(uvOffset.x, 0), sanitizeFinite(uvOffset.y, 0));
    gl.uniform2f(uniforms.uUvScale, sanitizeFinite(uvScale.x, 1), sanitizeFinite(uvScale.y, 1));
    gl.uniform1f(uniforms.uRadius, opts.edgeRadiusPx);
    gl.uniform1f(uniforms.uRimWidth, opts.rimWidthPx);
    gl.uniform1f(
      uniforms.uRefractionPx,
      clamp(opts.distortionScale * 0.28 * (0.5 + opts.displace), -48, 48)
    );
    gl.uniform1f(uniforms.uBlurPx, clamp(opts.blur * 1.4, 0, 24));
    gl.uniform1f(uniforms.uSaturation, opts.saturation);
    gl.uniform1f(uniforms.uTintAlpha, clamp(opts.backgroundOpacity + opts.opacity * 0.45, 0, 1));
    gl.uniform1f(uniforms.uTintLuma, opts.tintLuminance);
    gl.uniform1f(uniforms.uSheenOpacity, opts.sheenOpacity);
    gl.uniform3f(
      uniforms.uChromaticPx,
      opts.redOffset * 0.35,
      opts.greenOffset * 0.35,
      opts.blueOffset * 0.35
    );

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
    drawCount += 1;
    setStatus('ready', '');
    return true;
  };

  const invalidateTexture = (nextGen = activeGeneration + 1) => {
    activeGeneration = nextGen;
    hasTexture = false;
    uploadedKey = '';
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    canvas.removeEventListener?.('webglcontextlost', handleContextLost, false);
    canvas.removeEventListener?.('webglcontextrestored', handleContextRestored, false);
    destroyGpuResources();
    state = 'disposed';
  };

  const getDiagnostics = () => ({
    state,
    uploadCount,
    drawCount,
    reinitCount,
    hasTexture,
    pixelWidth,
    pixelHeight,
    disposed,
    contextLost
  });

  return {
    uploadSource,
    render,
    invalidateTexture,
    dispose,
    getDiagnostics
  };
}
