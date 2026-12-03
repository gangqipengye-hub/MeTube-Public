/**
 * Independent WebGL2 analytical volumetric light field renderer.
 * Manages shader/program/VAO ownership strictly, supports full context loss and
 * lifecycle-validated recovery, and keeps draw paths free of timers or rAF loops.
 */

import { clamp, sanitizeFinite } from './ray-budget.mjs';
import { computeSourceAndAim } from './ray-optics.mjs';

const VERTEX_SHADER_SOURCE = `#version 300 es
precision highp float;
const vec2 CORNERS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2(3.0, -1.0),
  vec2(-1.0, 3.0)
);
void main() {
  gl_Position = vec4(CORNERS[gl_VertexID], 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SOURCE = `#version 300 es
precision highp float;

uniform vec2 uResolution;
uniform float uScale;
uniform float uTime;
uniform vec2 uSource;
uniform vec2 uAim;
uniform float uReach;
uniform vec3 uColor;
uniform float uSpread;
uniform float uLength;
uniform float uFade;
uniform float uSaturation;
uniform float uPulsating;
uniform float uNoise;
uniform float uDistortion;
uniform float uDensity;
uniform float uSharpness;
uniform float uGlow;
uniform float uHaze;
uniform float uAtmosphere;
uniform float uIntensity;
uniform vec2 uIntro;
uniform float uLight;
uniform float uOpacity;

out vec4 fragColor;

float hash21(vec2 p) {
  vec2 q = fract(p * vec2(234.34, 435.345));
  q += dot(q, q + 34.23);
  return fract(q.x * q.y);
}

vec3 adjustSat(vec3 rgb, float sat) {
  float lum = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
  return clamp(mix(vec3(lum), rgb, sat), 0.0, 1.0);
}

void main() {
  vec2 coord = vec2(gl_FragCoord.x, uResolution.y - gl_FragCoord.y) / max(uScale, 1e-4);
  vec2 delta = coord - uSource;
  float dist = length(delta);
  vec2 dir = delta / max(dist, 1e-4);

  float cosTheta = clamp(dot(dir, uAim), -1.0, 1.0);
  float theta = atan(dir.x * uAim.y - dir.y * uAim.x, cosTheta);
  float warpedTheta = theta + uDistortion * sin(uTime * 1.6 + dist * 0.015) * 0.14;
  float reach = max(uReach, 1.0);
  float depth = dist / reach;

  // Radial attenuation A(r)
  float lenFalloff = clamp(1.0 - dist / (reach * max(uLength, 0.05)), 0.0, 1.0);
  float fadeFalloff = clamp(1.0 - dist / (reach * max(uFade, 0.05)), 0.45, 1.0);
  float radial = lenFalloff * fadeFalloff * (0.4 + 0.6 * exp(-depth * 1.15));

  // Angular fan F(theta)
  float fan = pow(max(cosTheta, 0.0), 1.0 / max(uSpread, 0.05));

  // Ribbon interference B(theta, t) with derivative anti-aliasing
  float fA = warpedTheta * 19.5 * uDensity + uTime * 1.35;
  float fB = -warpedTheta * 11.2 * uDensity + uTime * 0.95;
  float fC = warpedTheta * 7.4 * uDensity - uTime * 0.65;
  float wave = clamp(0.56 + 0.22 * sin(fA) + 0.14 * cos(fB) + 0.08 * sin(fC), 0.04, 1.0);
  float edgeWidth = max(mix(0.45, 0.08, uSharpness), fwidth(warpedTheta) * 2.5);
  float sharpened = mix(wave, smoothstep(0.58 - edgeWidth, 0.58 + edgeWidth, wave), uSharpness);
  float pulseWave = uPulsating > 0.5 ? (0.85 + 0.15 * sin(uTime * 2.4 - depth * 4.5)) : 1.0;

  // Volumetric haze & emitter corona H(r, theta, t)
  float corona = exp(-depth * depth * 7.5) * 0.8 + exp(-depth * 2.8) * 0.24;
  float hazeGain = (uGlow * corona + uHaze * exp(-depth * 1.65) * 0.35 + uAtmosphere * 0.12 * exp(-depth * 0.9))
    * max(0.0, (cosTheta + 0.35) / 1.35);

  // Intro progressive beam sweep
  float introMask = uIntro.y * (1.0 - smoothstep(uIntro.x - 0.35, uIntro.x, depth));
  float rawEnergy = (uIntensity * radial * fan * sharpened * pulseWave + hazeGain) * introMask;
  if (rawEnergy <= 0.0012) {
    fragColor = vec4(0.0);
    return;
  }

  float dither = (hash21(gl_FragCoord.xy + fract(uTime) * 37.0) - 0.5) * (0.045 * uNoise + 0.006);
  float alpha = clamp(rawEnergy * uOpacity + dither, 0.0, 1.0);
  vec3 lit = adjustSat(uColor * (0.72 + 0.45 * clamp(rawEnergy, 0.0, 1.5)), uSaturation);
  if (uLight > 0.5) {
    lit = mix(lit, lit * 0.85, 0.3);
  }
  fragColor = vec4(lit * alpha, alpha);
}
`;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('WebGL light shader allocation failed');
  try {
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog?.(shader) || 'compile error';
      throw new Error(`WebGL light shader compile failed: ${log}`);
    }
    return shader;
  } catch (err) {
    gl.deleteShader(shader);
    throw err;
  }
}

function linkProgram(gl) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
  let fs = null;
  let program = null;
  try {
    fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE);
    program = gl.createProgram();
    if (!program) throw new Error('WebGL light program allocation failed');
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog?.(program) || 'link error';
      gl.deleteProgram(program);
      program = null;
      throw new Error(`WebGL light program link failed: ${log}`);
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
  'uResolution',
  'uScale',
  'uTime',
  'uSource',
  'uAim',
  'uReach',
  'uColor',
  'uSpread',
  'uLength',
  'uFade',
  'uSaturation',
  'uPulsating',
  'uNoise',
  'uDistortion',
  'uDensity',
  'uSharpness',
  'uGlow',
  'uHaze',
  'uAtmosphere',
  'uIntensity',
  'uIntro',
  'uLight',
  'uOpacity'
];

export function createRayWebGLRenderer(canvas, {
  onContextLost,
  onContextRestored,
  onInitFailed
} = {}) {
  if (!canvas || typeof canvas.getContext !== 'function') {
    onInitFailed?.('missing-canvas');
    return null;
  }

  let gl = null;
  try {
    gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance'
    });
  } catch {
    gl = null;
  }

  if (!gl) {
    onInitFailed?.('webgl2-unavailable');
    return null;
  }

  let disposed = false;
  let contextLost = Boolean(gl.isContextLost?.());
  let program = null;
  let vao = null;
  let uniforms = {};
  let reinitCount = 0;
  let renderCount = 0;

  const destroyGpuResources = () => {
    if (gl && !gl.isContextLost?.()) {
      if (vao) gl.deleteVertexArray(vao);
      if (program) gl.deleteProgram(program);
    }
    vao = null;
    program = null;
    uniforms = {};
  };

  const initGpuResources = () => {
    if (disposed) return false;
    destroyGpuResources();
    try {
      program = linkProgram(gl);
      vao = gl.createVertexArray();
      if (!vao) throw new Error('WebGL light VAO allocation failed');
      uniforms = {};
      for (const name of UNIFORM_NAMES) {
        uniforms[name] = gl.getUniformLocation(program, name);
      }
      reinitCount += 1;
      return true;
    } catch (err) {
      destroyGpuResources();
      onInitFailed?.(err?.message || 'init-failed');
      return false;
    }
  };

  const handleLost = event => {
    event?.preventDefault?.();
    contextLost = true;
    vao = null;
    program = null;
    uniforms = {};
    onContextLost?.();
  };

  const handleRestored = () => {
    if (disposed) return;
    contextLost = false;
    if (initGpuResources()) {
      onContextRestored?.();
    }
  };

  canvas.addEventListener?.('webglcontextlost', handleLost, false);
  canvas.addEventListener?.('webglcontextrestored', handleRestored, false);

  if (!contextLost && !initGpuResources()) {
    canvas.removeEventListener?.('webglcontextlost', handleLost, false);
    canvas.removeEventListener?.('webglcontextrestored', handleRestored, false);
    return null;
  }

  const renderFrame = ({
    cssWidth,
    cssHeight,
    pixelWidth,
    pixelHeight,
    time = 0,
    opening = 1,
    aimX = 0.5,
    aimY = 0.5,
    cfg
  } = {}) => {
    if (disposed) return false;
    if (contextLost || gl.isContextLost?.()) {
      contextLost = true;
      onContextLost?.();
      return false;
    }
    if (!program || !vao || !cfg) return false;

    const pw = Math.max(1, Math.floor(sanitizeFinite(pixelWidth, 1)));
    const ph = Math.max(1, Math.floor(sanitizeFinite(pixelHeight, 1)));
    if (canvas.width !== pw) canvas.width = pw;
    if (canvas.height !== ph) canvas.height = ph;

    const cw = Math.max(1, sanitizeFinite(cssWidth, pw));
    const ch = Math.max(1, sanitizeFinite(cssHeight, ph));
    const scale = pw / cw;

    const { sourceX, sourceY, dirX, dirY } = computeSourceAndAim({
      width: cw,
      height: ch,
      origin: cfg.origin,
      tiltRad: cfg.tiltRad,
      aimX,
      aimY,
      followMouse: cfg.followMouse,
      mouseInfluence: cfg.mouseInfluence
    });

    const p = clamp(opening, 0, 1);
    const eased = 1 - Math.pow(1 - p, 3);
    const sCurve = (t => {
      const k = clamp(t, 0, 1);
      return k * k * k * (k * (k * 6 - 15) + 10);
    })(p / 0.5);

    gl.viewport(0, 0, pw, ph);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program);
    gl.bindVertexArray(vao);

    const u = uniforms;
    gl.uniform2f(u.uResolution, pw, ph);
    gl.uniform1f(u.uScale, scale);
    gl.uniform1f(u.uTime, sanitizeFinite(time, 0));
    gl.uniform2f(u.uSource, sourceX, sourceY);
    gl.uniform2f(u.uAim, dirX, dirY);
    gl.uniform1f(u.uReach, Math.max(cw, ch));
    gl.uniform3f(u.uColor, cfg.color[0], cfg.color[1], cfg.color[2]);
    gl.uniform1f(u.uSpread, cfg.spread);
    gl.uniform1f(u.uLength, cfg.length);
    gl.uniform1f(u.uFade, cfg.fade);
    gl.uniform1f(u.uSaturation, cfg.saturation);
    gl.uniform1f(u.uPulsating, cfg.pulsating ? 1 : 0);
    gl.uniform1f(u.uNoise, cfg.noiseAmount);
    gl.uniform1f(u.uDistortion, cfg.distortion);
    gl.uniform1f(u.uDensity, cfg.density);
    gl.uniform1f(u.uSharpness, cfg.sharpness);
    gl.uniform1f(u.uGlow, cfg.glow);
    gl.uniform1f(u.uHaze, cfg.haze);
    gl.uniform1f(u.uAtmosphere, cfg.atmosphere);
    gl.uniform1f(u.uIntensity, cfg.intensity);
    gl.uniform2f(u.uIntro, eased * 2.6, sCurve);
    gl.uniform1f(u.uLight, cfg.lightMode ? 1 : 0);
    gl.uniform1f(u.uOpacity, cfg.opacity);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    renderCount += 1;
    return true;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    canvas.removeEventListener?.('webglcontextlost', handleLost, false);
    canvas.removeEventListener?.('webglcontextrestored', handleRestored, false);
    destroyGpuResources();
  };

  const getStats = () => ({
    disposed,
    contextLost,
    reinitCount,
    renderCount
  });

  return {
    renderFrame,
    dispose,
    getStats
  };
}
