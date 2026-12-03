/* React Bits "HalftoneReveal" adaptation: the room's stills arrive as a dot-screen print and
 * develop into the photograph. One canvas lays a halftone plate over one picture; a wave
 * (and any stroke of the pointer) develops it back into the photo; when the last cell corner
 * has closed the plate dissolves and the <img> underneath — which was never touched, never
 * resized and never re-styled — is all that is left. Idempotent, self-mounting, fully
 * reversible, and no frames run while nothing is developing.
 */
(() => {
  'use strict';
  const global = window;
  if (global.meTubeHalftone) return;
  const VERSION = '1.0.0';
  /* Every one of these is a picture frame the site already paints: a `position: relative`,
   * `overflow: hidden` box whose only filling child is an <img> with object-fit. */
  const SELECTOR = '.screening-hero-frame, .screening-poster-media, .screening-frame';
  const CLASS = 'hr-canvas';
  /* A fourth live context is where Chrome starts evicting somebody else's, and three is
   * already more pictures than a reader can watch develop at once. */
  const MAX_LIVE = 3;
  const MASK_SCALE = 0.5;
  /* "Developed" is not the same as "the mask is full": reach(1) * 1.08 is 0.778 while a dot
   * lattice measures 0.707 to its cell corner, so at mask = 1 every cell still leaves an
   * un-inked corner. The settle ramp pushes uOpen past that, which is what keeps the dissolve
   * monotone toward the photograph. The printed plate keeps its own grain and never matches
   * the picture texel for texel; the overshoot is what stops the last frame from brightening. */
  const OPEN = 1.28;
  const MAX_DPR = 2;
  const MODES = { mono: 0, duotone: 1, color: 2 };
  const SHAPES = { dot: 0, ellipse: 1, square: 2, diamond: 3, line: 4, cross: 5 };
  const reduced = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const coarse = global.matchMedia ? global.matchMedia('(hover: none), (pointer: coarse)') : null;
  let mounted = false;
  let frame = 0;
  let sweep = 0;
  let last = 0;
  let watcher = null;
  let mutations = null;
  let gl2 = null;
  let finished = 0;
  const queue = [];
  const plates = new Map();
  /* Rebuilt on every mount: a WeakSet cannot be emptied, and a set that survived an unmount
   * would leave the next mount looking at frames it had already stopped watching. */
  let watched = new WeakSet();
  const done = new WeakSet();

  const blocked = () => !global.document.body
    || (reduced && reduced.matches) || (coarse && coarse.matches);
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const round = value => Math.round(value * 100) / 100;
  const num = (style, name, fallback) => {
    const raw = parseFloat(style.getPropertyValue(name));
    return Number.isFinite(raw) && raw >= 0 ? raw : fallback;
  };
  const word = (style, name, fallback) => {
    const raw = (style.getPropertyValue(name) || '').trim();
    return raw || fallback;
  };

  /* Colours are written in the stylesheet, so they arrive as whatever an author chose to type.
   * A probe canvas could resolve any of it, but the values here are the site's own hex and rgb,
   * and a parser that reports what it could not read is worth more than a silent black. */
  const NAMED = {
    transparent: [0, 0, 0, 0],
    black: [0, 0, 0, 1],
    white: [1, 1, 1, 1]
  };
  function colour(value) {
    const raw = String(value || '').trim().toLowerCase();
    if (NAMED[raw]) return NAMED[raw].slice(0, 3);
    const hex = /^#([\da-f]{3,8})$/.exec(raw);
    if (hex) {
      const digits = hex[1];
      const short = digits.length === 3 || digits.length === 4;
      const step = short ? 1 : 2;
      const part = index => parseInt(digits.substr(short ? index : index * 2, step), 16)
        / (short ? 15 : 255);
      return [part(0), part(1), part(2)];
    }
    const fn = /^rgba?\(([^)]+)\)$/.exec(raw);
    if (fn) {
      const parts = fn[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat);
      if (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite)) {
        /* rgb(50%) is legal CSS; a channel written as a percentage is not worth a branch when
         * every colour the sheet uses is a byte or a hex. */
        return [parts[0], parts[1], parts[2]].map(v => clamp(v / 255, 0, 1));
      }
    }
    return [0, 0, 0];
  }

  /* The look belongs to the stylesheet, exactly as it does for every other module here; the
   * script only reads it back and clamps it into something a shader can be handed. */
  function look(host) {
    const style = global.getComputedStyle(host);
    return {
      cell: clamp(num(style, '--hr-cell', 5), 2, 80),
      angle: clamp(num(style, '--hr-angle', 45), 0, 180) * Math.PI / 180,
      shape: SHAPES[word(style, '--hr-shape', 'dot')] ?? 0,
      mode: MODES[word(style, '--hr-mode', 'duotone')] ?? 1,
      radius: clamp(num(style, '--hr-radius', 120), 1, 900),
      soft: clamp(num(style, '--hr-soft', 0.6), 0, 1),
      linger: clamp(num(style, '--hr-linger', 1.2), 0.05, 8),
      intro: clamp(num(style, '--hr-intro', 900), 1, 8000),
      develop: clamp(num(style, '--hr-develop', 2600), 1, 30000),
      delay: clamp(num(style, '--hr-delay', 120), 0, 8000),
      settle: clamp(num(style, '--hr-settle', 420), 1, 4000),
      rough: clamp(num(style, '--hr-rough', 0.16), 0, 1),
      shift: clamp(num(style, '--hr-shift', 0.18), 0, 1),
      ink: colour(word(style, '--hr-ink', '#f6e3cf')),
      accent: colour(word(style, '--hr-accent', '#4bb9a1')),
      paper: colour(word(style, '--hr-paper', '#16101b'))
    };
  }

  /* The forms this stylesheet can produce: two values, one per axis; one value with the other
   * axis centred; or a keyword alone, or a keyword pinned to one axis with an offset after it.
   * A four-part keyword position (`left 10px top 20%`) is not written anywhere here and is not
   * quietly half-parsed when it appears. */
  function splitPosition(raw) {
    const tokens = String(raw || '').trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) return [['50%'], ['50%']];
    if (tokens.length === 1) return [[tokens[0]], ['center']];
    const isValue = part => /^[-+]?\d*\.?\d+(%|px|em|rem|pt)?$/.test(part);
    if (!isValue(tokens[0]) && isValue(tokens[1]) && /^(left|right|top|bottom|center)$/i.test(tokens[0])) {
      const run = [tokens[0], tokens[1]];
      return /^(top|bottom)$/i.test(tokens[0]) ? [['center'], run] : [run, ['center']];
    }
    return [[tokens[0]], [tokens[1]]];
  }
  /* One axis of that position, resolved to an offset inside the free space — which is negative
   * while the picture is bigger than its frame, and that is exactly how cover crops: 20% of a
   * negative free space pushes the visible slice up towards the top of the photograph. */
  function placeAxis(tokens, extent, inner) {
    const free = extent - inner;
    let edge = -1;
    let length = null;
    for (let i = 0; i < tokens.length; i += 1) {
      const raw = String(tokens[i] || '').trim().toLowerCase();
      if (!raw) continue;
      if (raw === 'left' || raw === 'top') edge = 0;
      else if (raw === 'center') edge = 1;
      else if (raw === 'right' || raw === 'bottom') edge = 2;
      else if (/^[-+]?\d*\.?\d+%$/.test(raw)) length = (parseFloat(raw) / 100) * free;
      else if (/^[-+]?\d*\.?\d+(px|em|rem|pt)?$/.test(raw)) {
        length = parseFloat(raw) * (/(em|rem|pt)$/.test(raw) ? 16 : 1);
      }
    }
    if (edge < 0 && length === null) return free / 2;
    if (edge < 0) return length;
    if (length === null) return edge === 1 ? free / 2 : (edge === 2 ? free : 0);
    return edge === 2 ? free - Math.abs(length) : edge === 1 ? free / 2 + length : length;
  }

  /* CSS object-fit and object-position, done the way the browser does it. Everything the plate
   * paints is anchored to this rect, so the photograph it hands back at the end lands on the
   * box the <img> already occupies. */
  function fitRect(box, natural, fit, position) {
    const pair = splitPosition(position);
    if (!natural[0] || !natural[1] || !box[0] || !box[1]) {
      return [0, 0, box[0] || 0, box[1] || 0];
    }
    let w = box[0];
    let h = box[1];
    if (fit === 'contain' || fit === 'scale-down') {
      const s = Math.min(box[0] / natural[0], box[1] / natural[1]);
      w = natural[0] * s;
      h = natural[1] * s;
      if (fit === 'scale-down' && s > 1) { w = natural[0]; h = natural[1]; }
    } else if (fit !== 'fill') {
      const s = Math.max(box[0] / natural[0], box[1] / natural[1]);
      w = natural[0] * s;
      h = natural[1] * s;
      if (fit === 'none') { w = natural[0]; h = natural[1]; }
    }
    return [placeAxis([pair[0]], box[0], w), placeAxis([pair[1]], box[1], h), w, h];
  }

  const VERTEX = `#version 300 es
in vec2 aPosition;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

  const MASK = `#version 300 es
precision highp float;
uniform sampler2D uPrevious;
uniform vec2 uTexture;
uniform vec2 uView;
uniform vec2 uFrom;
uniform vec2 uTo;
uniform float uRadius;
uniform float uSoftness;
uniform float uStrength;
uniform float uFade;
uniform float uWave;
uniform vec2 uOrigin;
out vec4 outColor;

float segment(vec2 p, vec2 a, vec2 b) {
  vec2 ab = b - a;
  float h = clamp(dot(p - a, ab) / max(dot(ab, ab), 0.0001), 0.0, 1.0);
  return length(p - a - ab * h);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uTexture;
  vec2 p = vec2(uv.x, 1.0 - uv.y) * uView;
  float trail = max(texture(uPrevious, uv).r - uFade, 0.0);
  float band = max(uRadius * uSoftness, 1.0);
  float brush = clamp((uRadius - segment(p, uFrom, uTo)) / band, 0.0, 1.0);
  brush = brush * brush * (3.0 - 2.0 * brush);
  /* The development wave is a disk that keeps growing until it is wider than the frame plus
   * its own soft edge, so the plate is provably finished on the last frame rather than
   * hopefully. It shares one texture with the brush: a stroke that got somewhere first is not
   * wiped out when the wave arrives, and a wave that got there first costs a stroke nothing. */
  float soft = max(uWave * 0.35, 1.0);
  float wave = clamp((uWave - distance(p, uOrigin)) / soft, 0.0, 1.0);
  outColor = vec4(max(trail, max(brush * uStrength, wave)), 0.0, 0.0, 1.0);
}`;

  const VIEW = `#version 300 es
precision highp float;
uniform sampler2D uImage;
uniform sampler2D uMask;
uniform vec2 uResolution;
uniform vec2 uView;
uniform float uDpr;
uniform vec4 uFrame;
uniform float uTexels;
uniform float uSharp;
uniform float uMode;
uniform float uShape;
uniform float uCell;
uniform float uAngle;
uniform vec3 uInk;
uniform vec3 uAccent;
uniform vec3 uPaper;
uniform float uRough;
uniform float uShift;
uniform float uIntro;
uniform float uOpen;
out vec4 outColor;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
const vec3 CYAN = vec3(0.0, 0.64, 0.93);
const vec3 MAGENTA = vec3(0.92, 0.07, 0.56);
const vec3 YELLOW = vec3(1.0, 0.91, 0.0);
const vec3 KEY = vec3(0.11, 0.1, 0.12);
const vec3 RED = vec3(1.0, 0.16, 0.12);
const vec3 GREEN = vec3(0.12, 1.0, 0.3);
const vec3 BLUE = vec3(0.16, 0.32, 1.0);

mat2 rotate(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

vec4 photo(vec2 p, float lod, float margin) {
  vec2 uv = (p - uFrame.xy) / uFrame.zw;
  vec4 c = textureLod(uImage, clamp(uv, 0.0, 1.0), lod);
  vec2 slack = margin * uCell / uFrame.zw;
  vec2 inside = step(-slack, uv) * step(uv, 1.0 + slack);
  return vec4(c.rgb, c.a * inside.x * inside.y);
}

vec3 tone(vec3 c) {
  return pow(max(c, 0.0), vec3(1.5));
}

float press(float t, float alpha) {
  return (0.05 + clamp(t, 0.0, 1.0) * 0.89) * alpha;
}

float plate(float t, float alpha) {
  return (0.02 + clamp(t, 0.0, 1.0) * 0.92) * alpha;
}

vec3 decode(vec3 c) {
  return pow(max(c, 0.0), vec3(2.2));
}

vec4 separate(vec3 color) {
  vec3 target = clamp(tone(clamp(color, 0.0, 1.0)) / max(tone(uPaper), vec3(0.02)), 0.0, 1.0);
  vec3 absorbC = 1.0 - decode(CYAN);
  vec3 absorbM = 1.0 - decode(MAGENTA);
  vec3 absorbY = 1.0 - decode(YELLOW);
  float bright = pow(max(max(target.r, target.g), target.b), 0.4545);
  float key = pow(clamp(1.0 - bright / 0.62, 0.0, 1.0), 1.4) * 0.95;
  vec3 rest = clamp(target / max(1.0 - key * (1.0 - decode(KEY)), vec3(0.03)), 0.0, 1.0);
  vec3 a = 1.0 - rest;
  for (int i = 0; i < 3; i++) {
    vec3 tc = 1.0 - a.x * absorbC;
    vec3 tm = 1.0 - a.y * absorbM;
    vec3 ty = 1.0 - a.z * absorbY;
    mat3 slope = mat3(-absorbC * tm * ty, -absorbM * tc * ty, -absorbY * tc * tm);
    if (abs(determinant(slope)) < 1e-6) break;
    a = clamp(a - inverse(slope) * (tc * tm * ty - rest), 0.0, 1.0);
  }
  return vec4(a, key);
}

vec3 emit(vec3 color) {
  vec3 target = max(tone(clamp(color, 0.0, 1.0)) - tone(uPaper), 0.0);
  mat3 lights = mat3(decode(RED), decode(GREEN), decode(BLUE));
  return clamp(inverse(lights) * target, 0.0, 1.0);
}

float metric(vec2 f) {
  if (uShape < 0.5) return length(f);
  if (uShape < 1.5) return length(f * vec2(0.8, 1.15));
  if (uShape < 2.5) return max(abs(f.x), abs(f.y));
  if (uShape < 3.5) return abs(f.x) + abs(f.y);
  if (uShape < 4.5) return abs(f.y);
  return min(abs(f.x), abs(f.y));
}

float reach(float t) {
  t = clamp(t, 0.0, 1.0);
  if (uShape < 0.5) return t < 0.785 ? sqrt(t / 3.14159) : mix(0.5, 0.72, (t - 0.785) / 0.215);
  if (uShape < 1.5) return t < 0.7 ? sqrt(t * 0.92 / 3.14159) : mix(0.4497, 0.72, (t - 0.7) / 0.3);
  if (uShape < 2.5) return 0.5 * sqrt(t) + 0.02 * t;
  if (uShape < 3.5) return t < 0.5 ? sqrt(t * 0.5) : 1.0 - sqrt((1.0 - t) * 0.5);
  if (uShape < 4.5) return 0.52 * t;
  return (1.0 - sqrt(1.0 - t)) * 0.5 + 0.02 * t;
}

vec2 center(vec2 p, float angle) {
  vec2 q = rotate(angle) * p / uCell;
  vec2 c = floor(q) + 0.5;
  if (uShape > 3.5 && uShape < 4.5) c.x = q.x;
  return rotate(-angle) * c * uCell;
}

float dots(vec2 p, float angle, float t, float seed, float grow) {
  vec2 q = rotate(angle) * p / uCell;
  float d = metric(fract(q) - 0.5);
  d += (noise(p * 0.42 + seed * 17.0) - 0.5) * uRough * 0.18;
  float r = reach(t) * grow;
  float w = max(fwidth(d), 0.0001) * 0.75;
  return smoothstep(r + w, r - w, d) * clamp(r / (w * 2.0), 0.0, 1.0);
}

float coverage(vec4 image) {
  float shade = dot(tone(clamp(image.rgb, 0.0, 1.0)), LUMA);
  float paper = dot(tone(uPaper), LUMA);
  float span = dot(tone(uInk), LUMA) - paper;
  float t = abs(span) < 0.02 ? 1.0 - shade : (shade - paper) / span;
  return press(t, image.a);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uResolution.y - gl_FragCoord.y) / uDpr;
  /* Two different footprints, two different mip levels: a cell is tens of texture texels
   * wide, one screen pixel is a few. The plate samples the first, the revealed photograph
   * samples the second — and never level 0, which on a picture wider than its frame is
   * point-sampling a photograph and reads as crawl over the face you were waiting for. */
  float lod = log2(max(uCell * uTexels, 1.0));
  float base = uAngle;
  vec2 drift = vec2(uShift, uShift * -0.6);

  vec2 field = p / max(uView.x, uView.y) - uView / max(uView.x, uView.y) * 0.5;
  float delay = length(field) * 1.15 + hash(floor(p / uCell)) * 0.06;
  float grow = smoothstep(0.0, 1.0, clamp((uIntro * 1.7 - delay) / 0.45, 0.0, 1.0));

  vec3 print = uPaper;
  if (uMode < 0.5) {
    float k = dots(p, base, coverage(photo(center(p, base), lod, 0.5)), 0.0, grow);
    print = mix(uPaper, uInk, k);
  } else if (uMode < 1.5) {
    float second = base + 0.5236;
    float tA = coverage(photo(center(p, base), lod, 0.5));
    float tB = coverage(photo(center(p + drift, second) - drift, lod, 0.5));
    float kA = dots(p, base, pow(tA, 1.9), 0.0, grow);
    float kB = dots(p + drift, second, clamp(tB * 1.3, 0.0, 1.0) * 0.8, 1.0, grow);
    if (dot(uPaper, LUMA) > 0.5) {
      print = uPaper * mix(vec3(1.0), uAccent, kB) * mix(vec3(1.0), uInk, kA);
    } else {
      print = min(uPaper + uAccent * kB + uInk * kA, vec3(1.0));
    }
  } else if (dot(uPaper, LUMA) > 0.5) {
    float ac = base - 0.5236;
    float am = base + 0.5236;
    float ay = base - 0.7854;
    vec4 sc = photo(center(p + drift, ac) - drift, lod, 0.5);
    vec4 sm = photo(center(p - drift, am) + drift, lod, 0.5);
    vec4 sy = photo(center(p + drift.yx, ay) - drift.yx, lod, 0.5);
    vec4 sk = photo(center(p, base), lod, 0.5);
    float kc = sc.a > 0.0 ? dots(p + drift, ac, plate(separate(sc.rgb).x, sc.a), 1.0, grow) : 0.0;
    float km = sm.a > 0.0 ? dots(p - drift, am, plate(separate(sm.rgb).y, sm.a), 2.0, grow) : 0.0;
    float ky = sy.a > 0.0 ? dots(p + drift.yx, ay, plate(separate(sy.rgb).z, sy.a), 3.0, grow) : 0.0;
    float kk = sk.a > 0.0 ? dots(p, base, plate(separate(sk.rgb).w, sk.a), 4.0, grow) : 0.0;
    print = uPaper;
    print *= mix(vec3(1.0), CYAN, kc);
    print *= mix(vec3(1.0), MAGENTA, km);
    print *= mix(vec3(1.0), YELLOW, ky);
    print *= mix(vec3(1.0), KEY, kk);
  } else {
    float ar = base - 0.5236;
    float ag = base + 0.5236;
    vec4 sr = photo(center(p + drift, ar) - drift, lod, 0.5);
    vec4 sg = photo(center(p - drift, ag) + drift, lod, 0.5);
    vec4 sb = photo(center(p, base), lod, 0.5);
    float kr = dots(p + drift, ar, plate(emit(sr.rgb).x, sr.a), 1.0, grow);
    float kg = dots(p - drift, ag, plate(emit(sg.rgb).y, sg.a), 2.0, grow);
    float kb = dots(p, base, plate(emit(sb.rgb).z, sb.a), 3.0, grow);
    print = min(uPaper + RED * kr + GREEN * kg + BLUE * kb, vec3(1.0));
  }

  vec2 maskUv = vec2(p.x / uView.x, 1.0 - p.y / uView.y);
  float shown = texture(uMask, maskUv).r;
  shown = shown * shown * (3.0 - 2.0 * shown);
  vec2 q = rotate(base) * p / uCell;
  float d = metric(fract(q) - 0.5);
  float r = reach(1.0) * 1.08 * shown * uOpen;
  float w = max(fwidth(d), 0.0001) * 0.75;
  float k = smoothstep(r + w, r - w, d) * clamp(r / (w * 2.0), 0.0, 1.0);
  vec4 sharp = photo(p, uSharp, 0.0);
  vec3 real = mix(uPaper, sharp.rgb, sharp.a);
  outColor = vec4(mix(print, real, k), 1.0);
}`;

  const compile = (gl, type, source) => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
    gl.deleteShader(shader);
    return null;
  };

  /* A program is only asked for once both shaders are in hand: a driver that refused the
   * fragment source should not be left holding a program object nobody can link or delete. */
  const link = (gl, fragmentSource) => {
    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
    const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
    if (!vertex || !fragment) {
      if (vertex) gl.deleteShader(vertex);
      if (fragment) gl.deleteShader(fragment);
      return null;
    }
    const program = gl.createProgram();
    if (!program) return null;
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

  const locate = (gl, program, names) => {
    const out = {};
    for (let i = 0; i < names.length; i += 1) out[names[i]] = gl.getUniformLocation(program, names[i]);
    return out;
  };

  /* One probe, once: asking every plate for a context is how a page ends up evicting the
   * effects that were already running. */
  function supported() {
    if (gl2 !== null) return gl2;
    const canvas = global.document.createElement('canvas');
    canvas.width = 2;
    canvas.height = 2;
    let probe = null;
    try {
      probe = canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: true });
    } catch (error) {
      probe = null;
    }
    gl2 = !!probe;
    /* The probe is not a plate, so its context goes straight back: a browser only lets a page
     * hold a handful, and an effect that spent one on a question has one less to draw with. */
    const lose = probe && probe.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return gl2;
  }

  const usable = host => !!host && !host.closest('[hidden]') && !host.closest('[inert]')
    && host.getAttribute('aria-hidden') !== 'true';

  /* The picture has to be the thing the frame is about: one <img>, and it has to be laid out in
   * the whole box. A card whose image is a chip in a corner is not a still, and a host with more
   * than one image is a layout the plate would be guessing at. */
  function surface(host) {
    const found = host.querySelectorAll('img');
    if (found.length !== 1) return null;
    const img = found[0];
    const box = sizeOf(host);
    if (!(box[0] > 40 && box[1] > 40)) return null;
    /* Layout rather than paint: the room scales its images on hover and rotates the hero frame,
     * and neither changes the box the picture was laid out in — which is the box the plate has
     * to be able to hand back. An image that is a chip in a corner fails this and is left alone. */
    if (img.offsetParent !== host || img.offsetLeft || img.offsetTop) return null;
    if (Math.abs(img.offsetWidth - box[0]) > 3 || Math.abs(img.offsetHeight - box[1]) > 3) return null;
    return img;
  }

  /* The box the plate has to cover is the host's padding box — that is what `inset: 0` means for
   * an absolutely positioned child, and it is the box the room's own `width: 100%` image is laid
   * out in. Computed `width` is the content box whatever box-sizing says, so the padding is what
   * has to be added back; the border is not part of it and never was. */
  function sizeOf(host) {
    const style = global.getComputedStyle(host);
    const edge = name => {
      const raw = parseFloat(style.getPropertyValue(name));
      return Number.isFinite(raw) && raw >= 0 ? raw : 0;
    };
    const width = parseFloat(style.width);
    const height = parseFloat(style.height);
    if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 1) {
      return [width + edge('padding-left') + edge('padding-right'),
        height + edge('padding-top') + edge('padding-bottom')];
    }
    return [host.clientWidth || 0, host.clientHeight || 0];
  }

  function plate(host) {
    const doc = global.document;
    const canvas = doc.createElement('canvas');
    canvas.className = CLASS;
    canvas.setAttribute('aria-hidden', 'true');
    host.appendChild(canvas);
    let gl = null;
    try {
      gl = canvas.getContext('webgl2', {
        alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false
      });
    } catch (error) {
      gl = null;
    }
    if (!gl) {
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
      return null;
    }
    const maskProgram = link(gl, MASK);
    const viewProgram = link(gl, VIEW);
    if (!maskProgram || !viewProgram) {
      if (maskProgram) gl.deleteProgram(maskProgram);
      if (viewProgram) gl.deleteProgram(viewProgram);
      /* A driver that refused the programs still gave the page a context for them, and that is
       * one the next picture is short of. */
      const dropped = gl.getExtension('WEBGL_lose_context');
      if (dropped) dropped.loseContext();
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
      return null;
    }
    const session = {
      host,
      canvas,
      gl,
      maskProgram,
      viewProgram,
      maskUniforms: locate(gl, maskProgram, ['uPrevious', 'uTexture', 'uView', 'uFrom', 'uTo',
        'uRadius', 'uSoftness', 'uStrength', 'uFade', 'uWave', 'uOrigin']),
      viewUniforms: locate(gl, viewProgram, ['uImage', 'uMask', 'uResolution', 'uView', 'uDpr',
        'uFrame', 'uTexels', 'uSharp', 'uMode', 'uShape', 'uCell', 'uAngle', 'uInk', 'uAccent',
        'uPaper', 'uRough', 'uShift', 'uIntro', 'uOpen']),
      vao: gl.createVertexArray(),
      buffer: gl.createBuffer(),
      image: gl.createTexture(),
      masks: [],
      floatMask: !!gl.getExtension('EXT_color_buffer_float'),
      settings: look(host),
      box: [0, 0],
      dpr: 1,
      rect: [0, 0, 0, 0],
      texels: 1,
      sharp: 0,
      reach: 1
    };
    gl.bindVertexArray(session.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, session.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D, session.image);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return session;
  }

  function createMask(session, width, height) {
    const gl = session.gl;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    if (session.floatMask) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { texture, framebuffer, width, height };
  }

  function destroyMask(session, target) {
    session.gl.deleteFramebuffer(target.framebuffer);
    session.gl.deleteTexture(target.texture);
  }

  function measure(session) {
    const host = session.host;
    const img = session.img;
    if (!img) return false;
    /* object-fit and object-position are properties of the image, not of the frame around it. */
    const style = global.getComputedStyle(img);
    const box = sizeOf(host);
    const dpr = Math.min(global.devicePixelRatio || 1, MAX_DPR);
    const changed = session.box[0] !== box[0] || session.box[1] !== box[1] || session.dpr !== dpr;
    session.box = box;
    session.dpr = dpr;
    const placed = fitRect([img.offsetWidth || box[0], img.offsetHeight || box[1]],
      [img.naturalWidth, img.naturalHeight],
      (style.objectFit || 'fill').trim(), (style.objectPosition || '50% 50%').trim());
    /* The frame is where the picture is painted inside the plate's own coordinate space, which
     * starts at the host's padding edge — the image's offset is the only thing between them. */
    session.rect = [placed[0] + img.offsetLeft, placed[1] + img.offsetTop, placed[2], placed[3]];
    const width = Math.max(1, Math.round(box[0] * dpr));
    const height = Math.max(1, Math.round(box[1] * dpr));
    session.canvas.width = width;
    session.canvas.height = height;
    const mw = Math.max(2, Math.round(box[0] * MASK_SCALE));
    const mh = Math.max(2, Math.round(box[1] * MASK_SCALE));
    if (changed || !session.masks.length || session.masks[0].width !== mw || session.masks[0].height !== mh) {
      session.masks.forEach(target => destroyMask(session, target));
      session.masks = [createMask(session, mw, mh), createMask(session, mw, mh)];
    }
    /* Two ratios, because the plate and the reveal cover different footprints: a cell spans
     * cell * natural / frame-wide texels however the picture is scaled, while one screen pixel
     * spans natural / (frame-wide * device pixels). */
    const drawn = session.rect[2] || 1;
    session.texels = (img.naturalWidth || 1) / drawn;
    session.sharp = Math.max(Math.log2(Math.max(session.texels / dpr, 1)), 0);
    /* The wave is finished when even the far corner, plus its own soft edge, is inside the
     * disk: distance <= diagonal, soft = 0.35 * reach, so reach >= diagonal / 0.65. */
    session.reach = Math.hypot(box[0], box[1]) / 0.65;
    if (!session.pointer.placed) {
      session.pointer.x = box[0] / 2;
      session.pointer.y = box[1] / 2;
    }
    return changed;
  }

  function upload(session) {
    const gl = session.gl;
    const img = session.img;
    if (!img || !img.naturalWidth) return false;
    gl.bindTexture(gl.TEXTURE_2D, session.image);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    } catch (error) {
      /* A picture this page is not allowed to read (a cross-origin cover without CORS) says
       * so here rather than poisoning every later call. */
      return false;
    }
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    measure(session);
    session.ready = true;
    return true;
  }

  function drawMask(session, dt) {
    const gl = session.gl;
    const s = session.settings;
    const target = session.masks[1];
    const previous = session.masks[0];
    const minimum = session.floatMask ? 0 : 1.5 / 255;
    const wave = session.phase === 'settling'
      ? session.reach * 1.05
      : session.reach * progress(session) * 1.05;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.viewport(0, 0, target.width, target.height);
    gl.useProgram(session.maskProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, previous.texture);
    gl.uniform1i(session.maskUniforms.uPrevious, 0);
    gl.uniform2f(session.maskUniforms.uTexture, target.width, target.height);
    gl.uniform2f(session.maskUniforms.uView, session.box[0], session.box[1]);
    gl.uniform2f(session.maskUniforms.uFrom, session.brush.px, session.brush.py);
    gl.uniform2f(session.maskUniforms.uTo, session.brush.x, session.brush.y);
    gl.uniform1f(session.maskUniforms.uRadius, s.radius * (0.45 + 0.55 * session.presence));
    gl.uniform1f(session.maskUniforms.uSoftness, s.soft);
    gl.uniform1f(session.maskUniforms.uStrength, session.presence);
    gl.uniform1f(session.maskUniforms.uFade, Math.max(s.linger > 0 ? dt / 1000 / s.linger : 1, minimum));
    gl.uniform1f(session.maskUniforms.uWave, wave);
    gl.uniform2f(session.maskUniforms.uOrigin, session.box[0] / 2, session.box[1] / 2);
    gl.bindVertexArray(session.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    session.masks.reverse();
  }

  function drawView(session) {
    const gl = session.gl;
    const s = session.settings;
    const rect = session.rect;
    gl.viewport(0, 0, session.canvas.width, session.canvas.height);
    gl.useProgram(session.viewProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, session.image);
    gl.uniform1i(session.viewUniforms.uImage, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, session.masks[0].texture);
    gl.uniform1i(session.viewUniforms.uMask, 1);
    gl.uniform2f(session.viewUniforms.uResolution, session.canvas.width, session.canvas.height);
    gl.uniform2f(session.viewUniforms.uView, session.box[0], session.box[1]);
    gl.uniform1f(session.viewUniforms.uDpr, session.canvas.width / (session.box[0] || 1));
    gl.uniform4f(session.viewUniforms.uFrame, rect[0], rect[1], rect[2], rect[3]);
    gl.uniform1f(session.viewUniforms.uTexels, session.texels);
    gl.uniform1f(session.viewUniforms.uSharp, session.sharp);
    gl.uniform1f(session.viewUniforms.uMode, s.mode);
    gl.uniform1f(session.viewUniforms.uShape, s.shape);
    gl.uniform1f(session.viewUniforms.uCell, s.cell);
    gl.uniform1f(session.viewUniforms.uAngle, s.angle);
    gl.uniform3fv(session.viewUniforms.uInk, s.ink);
    gl.uniform3fv(session.viewUniforms.uAccent, s.accent);
    gl.uniform3fv(session.viewUniforms.uPaper, s.paper);
    gl.uniform1f(session.viewUniforms.uRough, s.rough);
    gl.uniform1f(session.viewUniforms.uShift, s.shift * s.cell * 0.35);
    gl.uniform1f(session.viewUniforms.uIntro, 1 - (1 - intro(session)) * (1 - intro(session)));
    gl.uniform1f(session.viewUniforms.uOpen, session.open);
    gl.bindVertexArray(session.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    session.draws += 1;
  }

  /* Dots grow in while the wave starts, then the wave carries the picture the rest of the way.
   * The two overlap on purpose: a plate that finishes growing and only then starts developing
   * reads as two machines, not as one photograph coming up. */
  function intro(session) {
    const s = session.settings;
    return clamp(session.elapsed / s.intro, 0, 1);
  }

  function progress(session) {
    const s = session.settings;
    return clamp((session.elapsed - s.delay - s.intro * 0.55) / s.develop, 0, 1);
  }

  function step(session, dt) {
    const s = session.settings;
    const pointer = session.pointer;
    session.elapsed += dt;
    session.presence += ((pointer.inside ? 1 : 0) - session.presence)
      * (1 - Math.exp(-dt / 1000 / 0.16));
    if (pointer.fresh) {
      session.brush.x = session.brush.px = pointer.x;
      session.brush.y = session.brush.py = pointer.y;
      pointer.fresh = false;
    } else {
      const follow = 1 - Math.exp(-dt / 1000 / 0.035);
      session.brush.x += (pointer.x - session.brush.x) * follow;
      session.brush.y += (pointer.y - session.brush.y) * follow;
    }
    drawMask(session, dt);
    session.brush.px = session.brush.x;
    session.brush.py = session.brush.y;
    if (session.phase === 'settling') {
      session.timer += dt;
      const q = clamp(session.timer / s.settle, 0, 1);
      /* The lattice closes as the plate dissolves, so the hand-over is a crossfade between two
       * copies of the same photograph rather than a grid disappearing off it. */
      session.open = 1 + (OPEN - 1) * q;
      session.opacity = 1 - q;
      session.canvas.style.opacity = String(round(session.opacity));
      if (q >= 1) {
        release(session);
        return;
      }
    } else if (intro(session) >= 1 && progress(session) >= 1) {
      settle(session);
      return;
    }
    if (session.phase === 'plating' && session.opacity < 1) {
      session.opacity = clamp(session.opacity + dt / 1000 / 0.18, 0, 1);
      session.canvas.style.opacity = String(round(session.opacity));
      if (session.opacity >= 1) {
        session.phase = 'developing';
        session.host.setAttribute('data-hr-live', 'developing');
      }
    }
    drawView(session);
  }

  function settle(session) {
    if (session.phase === 'settling') return;
    session.phase = 'settling';
    session.timer = 0;
    session.host.removeAttribute('data-hr-live');
    session.host.setAttribute('data-hr-settling', '');
  }

  function release(session) {
    plates.delete(session.host);
    done.add(session.host);
    stop(session, true);
  }

  /* `developed` is the difference between a picture that finished and a frame that went away:
   * only the first is remembered, so the second can be plated again if it comes back. */
  function stop(session, developed) {
    if (session.stopped) return;
    session.stopped = true;
    if (developed) finished += 1;
    session.host.removeAttribute('data-hr-armed');
    session.host.removeAttribute('data-hr-live');
    session.host.removeAttribute('data-hr-settling');
    session.img.removeEventListener('load', session.onImageLoad);
    session.img.removeEventListener('error', session.onImageError);
    if (watcher && session.host.isConnected) watcher.unobserve(session.host);
    if (!session.gl) return;
    const gl = session.gl;
    session.canvas.parentNode.removeChild(session.canvas);
    session.masks.forEach(target => destroyMask(session, target));
    session.masks = [];
    gl.deleteTexture(session.image);
    gl.deleteBuffer(session.buffer);
    gl.deleteVertexArray(session.vao);
    gl.deleteProgram(session.maskProgram);
    gl.deleteProgram(session.viewProgram);
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
  }

  /* A plate that is simply thrown away — the room navigated, the reader switched the media
   * preference, the frame was taken out of the page mid-develop. Nothing is left on screen and
   * nothing is remembered as finished, because the picture was never developed. */
  function discard(session) {
    const index = queue.indexOf(session);
    if (index >= 0) queue.splice(index, 1);
    plates.delete(session.host);
    watched.delete(session.host);
    stop(session, false);
  }

  function live() {
    let out = 0;
    plates.forEach(session => { if (session.phase !== 'queued') out += 1; });
    return out;
  }

  /* Only three plates are ever laid down at once, and a queued candidate holds nothing but a
   * reference — no canvas, no context — so a room with a dozen pictures still owns three GPU
   * surfaces. A candidate whose picture has not decoded keeps its place in the queue rather than
   * blocking the ones behind it. */
  function pump() {
    if (!mounted) return;
    for (let i = 0; i < queue.length; i += 1) {
      if (live() >= MAX_LIVE) return;
      const session = queue[i];
      if (!session.host.isConnected || !usable(session.host)) {
        queue.splice(i, 1);
        discard(session);
        i -= 1;
        continue;
      }
      if (!session.armed) continue;
      queue.splice(i, 1);
      if (!begin(session)) {
        /* A plate that cannot be built at all — no context, a program the driver refused, a
         * picture this page is not allowed to read — is never asked a second time. */
        done.add(session.host);
        discard(session);
        continue;
      }
      session.phase = 'plating';
      session.elapsed = 0;
      session.host.setAttribute('data-hr-live', 'plating');
      wake();
    }
  }

  function adopt(host) {
    const img = surface(host);
    if (!img) return null;
    /* Marked before the stylesheet is read back, because the mark is what the stylesheet keys
     * its tunables on: a plate built from defaults would print a different picture than the one
     * the sheet describes, and the difference would only show up after a resize. */
    host.setAttribute('data-hr-armed', '');
    const session = {
      host,
      img,
      phase: 'queued',
      armed: Boolean(img.complete && img.naturalWidth),
      settings: look(host),
      canvas: null,
      gl: null,
      box: [0, 0],
      dpr: 1,
      rect: [0, 0, 0, 0],
      masks: [],
      draws: 0,
      elapsed: 0,
      timer: 0,
      opacity: 0,
      open: 1,
      presence: 0,
      reach: 1,
      texels: 1,
      sharp: 0,
      pointer: { x: 0, y: 0, inside: false, placed: false, fresh: true },
      brush: { x: 0, y: 0, px: 0, py: 0 },
      stopped: false,
      ready: false
    };
    session.onImageLoad = () => {
      if (session.stopped) return;
      session.armed = true;
      pump();
    };
    session.onImageError = () => {
      if (session.stopped) return;
      discard(session);
      done.add(host);
    };
    if (!session.armed) {
      img.addEventListener('load', session.onImageLoad);
      img.addEventListener('error', session.onImageError);
    }
    return session;
  }

  /* The plate is built only once a slot is free and the picture it prints is really there: a
   * canvas over an image that has not decoded yet would be a grey rectangle with a promise on it. */
  function begin(session) {
    const img = session.img;
    if (!img.complete || !img.naturalWidth) return false;
    const created = plate(session.host);
    if (!created) return false;
    Object.keys(created).forEach(key => { session[key] = created[key]; });
    return upload(session);
  }

  function request(host) {
    if (!mounted || done.has(host) || plates.has(host) || !usable(host)) return;
    const session = adopt(host);
    if (!session) {
      done.add(host);
      if (watcher) watcher.unobserve(host);
      return;
    }
    plates.set(host, session);
    queue.push(session);
    pump();
  }

  function onIntersect(entries) {
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      const host = entry.target;
      if (entry.isIntersecting) request(host);
      else {
        const session = plates.get(host);
        if (!session) continue;
        /* Out of sight before it was ever laid down: it was never seen, so it never happened.
         * Out of sight while developing: finish it, quietly, rather than hold a context for a
         * picture nobody is looking at. */
        if (session.phase === 'queued') discard(session);
        else if (session.phase !== 'settling') settle(session);
      }
    }
    pump();
  }

  function observe(scope) {
    if (!mounted || !watcher || !scope || !scope.querySelectorAll) return 0;
    const found = scope.querySelectorAll(SELECTOR);
    let added = 0;
    for (let i = 0; i < found.length; i += 1) {
      const host = found[i];
      if (watched.has(host) || done.has(host) || !usable(host)) continue;
      watched.add(host);
      watcher.observe(host);
      added += 1;
    }
    return added;
  }

  function sweepDom() {
    sweep = 0;
    if (!mounted) return;
    const gone = [];
    plates.forEach((session, host) => {
      if (!host.isConnected || !host.matches(SELECTOR) || !usable(host)) gone.push(session);
    });
    for (let i = 0; i < gone.length; i += 1) discard(gone[i]);
    /* The SPA re-renders replace the elements the observer was watching, so the sweep is what
     * re-registers them; the observer alone would go deaf after the first navigation. */
    observe(global.document);
  }

  function schedule() {
    if (!mounted || sweep) return;
    sweep = global.requestAnimationFrame(sweepDom);
  }

  function tick(time) {
    frame = 0;
    if (!mounted) { last = 0; return; }
    /* A hidden tab has no frames to spend and a developing plate must not jump by the whole
     * duration it was away, so the loop simply stops and visibilitychange starts it again. */
    if (global.document.hidden) { last = 0; return; }
    const dt = last ? clamp(time - last, 0, 50) : 16.7;
    last = time;
    const list = [];
    plates.forEach(session => { if (session.phase !== 'queued') list.push(session); });
    for (let i = 0; i < list.length; i += 1) {
      if (list[i].stopped) continue;
      step(list[i], dt);
    }
    /* A released slot is filled on the next frame rather than on the next event: waiting for
     * an intersection or a load would leave a picture that just came down un-plated for as
     * long as nobody moved. */
    pump();
    if (plates.size) wake();
    else last = 0;
  }

  function wake() {
    if (!frame && mounted) frame = global.requestAnimationFrame(tick);
  }

  function onVisibility() {
    if (global.document.hidden) return;
    last = 0;
    wake();
  }

  function onMove(event) {
    if (!mounted) return;
    plates.forEach(session => {
      if (session.phase === 'queued' || session.stopped) return;
      const rect = session.host.getBoundingClientRect();
      const inside = event.clientX >= rect.left && event.clientX <= rect.right
        && event.clientY >= rect.top && event.clientY <= rect.bottom;
      if (inside) {
        session.pointer.x = event.clientX - rect.left;
        session.pointer.y = event.clientY - rect.top;
        session.pointer.placed = true;
        if (!session.pointer.inside) {
          session.pointer.inside = true;
          session.pointer.fresh = true;
        }
      } else if (session.pointer.inside) {
        session.pointer.inside = false;
      }
    });
  }

  function onResize() {
    if (!mounted) return;
    plates.forEach(session => {
      if (session.stopped || !session.settings) return;
      session.settings = look(session.host);
      if (session.ready) measure(session);
    });
    wake();
  }

  function mount(root) {
    if (blocked() || !supported()) return false;
    if (!mounted) {
      mounted = true;
      watched = new WeakSet();
      const doc = global.document;
      if (global.IntersectionObserver) {
        watcher = new global.IntersectionObserver(onIntersect, { threshold: 0.34 });
      }
      global.addEventListener('pointermove', onMove, { passive: true });
      global.addEventListener('resize', onResize, { passive: true });
      doc.addEventListener('visibilitychange', onVisibility);
      if (!mutations && global.MutationObserver) {
        mutations = new global.MutationObserver(schedule);
        mutations.observe(doc.body, { childList: true, subtree: true });
      }
    }
    observe(root && root.querySelectorAll ? root : global.document);
    /* Without an observer there is nothing to wait for, so every candidate is asked for once,
     * in document order, and the queue does the rest. */
    if (!watcher) {
      const all = global.document.querySelectorAll(SELECTOR);
      for (let i = 0; i < all.length; i += 1) request(all[i]);
    }
    pump();
    return true;
  }

  function unmount() {
    const all = [];
    plates.forEach(session => all.push(session));
    for (let i = 0; i < all.length; i += 1) discard(all[i]);
    plates.clear();
    queue.length = 0;
    mounted = false;
    if (frame) { global.cancelAnimationFrame(frame); frame = 0; }
    if (sweep) { global.cancelAnimationFrame(sweep); sweep = 0; }
    if (watcher) { watcher.disconnect(); watcher = null; }
    if (mutations) { mutations.disconnect(); mutations = null; }
    const doc = global.document;
    global.removeEventListener('pointermove', onMove, { passive: true });
    global.removeEventListener('resize', onResize, { passive: true });
    doc.removeEventListener('visibilitychange', onVisibility);
    last = 0;
  }

  /* The read-back is one pass over the texels, so the grid the harness asks for is capped well
   * below the mask's own size — a 32x32 question costs the same as a 2x2 one. */
  const cells = value => {
    const wanted = Math.floor(Number(value));
    return Number.isFinite(wanted) ? clamp(wanted, 1, 32) : 1;
  };

  /* What the GPU really has in its mask, read back once on request: the harness uses it to
   * check "developed" instead of trusting the clock that says so. cols and rows additionally
   * say where the ink is, which is the question a page that moves under the pointer cannot
   * answer from pixels. */
  function coverage(host, cols, rows) {
    const session = plates.get(host);
    if (!session || !session.gl || !session.masks.length) return null;
    const gl = session.gl;
    const target = session.masks[0];
    const pixels = target.width * target.height;
    /* The mask is half-float wherever the driver allows it, so the read-back type follows the
     * attachment instead of being guessed at. */
    const data = session.floatMask ? new Float32Array(pixels * 4) : new Uint8Array(pixels * 4);
    const ceiling = session.floatMask ? 1 : 255;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.readPixels(0, 0, target.width, target.height, gl.RGBA,
      session.floatMask ? gl.FLOAT : gl.UNSIGNED_BYTE, data);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const gx = cells(cols);
    const gy = cells(rows);
    const ink = new Float64Array(gx * gy);
    const counts = new Float64Array(gx * gy);
    let sum = 0;
    let min = ceiling;
    for (let i = 0; i < data.length; i += 4) {
      sum += data[i];
      if (data[i] < min) min = data[i];
      const texel = i / 4;
      /* readPixels hands the bottom row of the attachment first; the harness counts grid rows
       * from the top of the frame, so the vertical index is flipped rather than documented. */
      const row = gy - 1 - Math.floor(Math.floor(texel / target.width) / target.height * gy);
      const col = Math.floor(texel % target.width / target.width * gx);
      ink[row * gx + col] += data[i];
      counts[row * gx + col] += 1;
    }
    return {
      mean: round(sum / pixels / ceiling * 10000) / 10000,
      min: round(min / ceiling),
      width: target.width,
      height: target.height,
      float: session.floatMask,
      grid: Array.prototype.map.call(ink, (value, index) =>
        (counts[index] ? round(value / counts[index] / ceiling * 10000) / 10000 : 0)),
      gridShape: [gx, gy]
    };
  }

  function state() {
    const list = [];
    plates.forEach(session => list.push({
      id: session.host.id || null,
      frame: (session.host.className || '').split(/\s+/)[0] || session.host.tagName.toLowerCase(),
      phase: session.phase,
      queued: session.phase === 'queued',
      ready: session.ready,
      progress: round(progress(session)),
      intro: round(intro(session)),
      open: round(session.open),
      opacity: round(session.opacity),
      presence: round(session.presence),
      draws: session.draws,
      box: session.box.map(round),
      dpr: session.dpr,
      rect: session.rect.map(round),
      texels: round(session.texels),
      sharp: round(session.sharp),
      reach: round(session.reach),
      wave: round(session.reach * 1.05),
      cell: session.settings ? session.settings.cell : null,
      mode: session.settings ? session.settings.mode : null,
      shape: session.settings ? session.settings.shape : null,
      develop: session.settings ? session.settings.develop : null,
      settle: session.settings ? session.settings.settle : null
    }));
    return {
      mounted,
      webgl2: gl2,
      frame: !!frame,
      plates: list.length,
      running: list.filter(item => item.phase !== 'queued').length,
      queued: list.filter(item => item.phase === 'queued').length,
      finished,
      maxLive: MAX_LIVE,
      detail: list
    };
  }

  function onMedia() {
    if (blocked()) unmount();
    else mount(global.document.getElementById('main') || global.document);
  }

  function boot() {
    if (!mount(global.document.getElementById('main') || global.document)) return;
    if (reduced && reduced.addEventListener) reduced.addEventListener('change', onMedia);
    if (coarse && coarse.addEventListener) coarse.addEventListener('change', onMedia);
  }

  global.meTubeHalftone = {
    mount,
    unmount,
    refresh: schedule,
    resize: onResize,
    version: VERSION,
    isMounted: () => mounted,
    size: () => plates.size,
    coverage,
    /* For the acceptance harness: put one frame under a plate now, and take one to its end now,
     * without waiting on the clock or on a pointer. Both answer with the phase they reached. */
    start: host => {
      if (host && !plates.has(host) && !done.has(host)) request(host);
      const session = plates.get(host);
      if (session) pump();
      return session ? session.phase : null;
    },
    finish: host => {
      const session = plates.get(host);
      if (!session || !session.gl) return null;
      session.elapsed = session.settings.delay + session.settings.intro * 0.55 + session.settings.develop;
      settle(session);
      wake();
      return session.phase;
    },
    state
  };
  if (global.document.readyState === 'loading') {
    global.document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
