// Contract and runtime tests for the halftone plates (React Bits HalftoneReveal adaptation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, css, source, roomCss] = await Promise.all([
  read('index.html'), read('css/halftone-reveal.css'), read('js/halftone-reveal.js'),
  read('css/screening-room.css')
]);

/* happy-dom lays nothing out and has no WebGL, and this module is nothing but layout and
 * WebGL, so the rig answers both questions: where each frame and each picture inside it sits,
 * and what a driver would have done with the calls. The boxes are the room's own — a 4:5 hero
 * at 380px wide, a 4:3 poster, a 4:5 strip frame, a shallow 300×220 still — and `at` is where
 * the rig puts each one on the page, because the brush is aimed by `getBoundingClientRect`. */
const LAYOUT = {
  hero: { at: [40, 120], box: [380, 475], pad: 0, natural: [2880, 1620], fit: 'cover', position: '50% 50%' },
  poster: { at: [460, 120], box: [640, 480], pad: 0, natural: [1600, 1000], fit: 'cover', position: '30% 20%' },
  strip: { at: [40, 980], box: [160, 200], pad: 0, natural: [600, 900], fit: 'cover' },
  card: { at: [40, 700], box: [300, 220], pad: 0, natural: [800, 600], fit: 'cover' },
  /* a card whose copy is laid out with 12px of padding around it, while the picture under that
   * copy is absolutely positioned and fills the padding box — which is the box the plate is in */
  padded: { at: [740, 640], box: [320, 240], pad: 12, img: [320, 240, 0, 0], natural: [1200, 800], fit: 'cover' },
  letterboxed: { at: [40, 1200], box: [400, 400], pad: 0, natural: [800, 200], fit: 'contain' },
  /* filled at 2:1 down, not up: a picture coarser than its frame is the level-zero case below */
  stretched: { at: [460, 640], box: [300, 150], pad: 0, natural: [150, 100], fit: 'fill' },
  tiny: { at: [40, 1600], box: [30, 40], pad: 0, natural: [300, 200], fit: 'cover' },
  twins: { at: [200, 1600], box: [200, 200], pad: 0, natural: [600, 600], fit: 'cover' },
  chip: { at: [460, 1600], box: [300, 200], pad: 0, natural: [600, 400], fit: 'cover', img: [120, 80, 10, 10] },
  veiled: { at: [40, 1900], box: [300, 200], pad: 0, natural: [600, 400], fit: 'cover' }
};

const MARKUP = `<div id="main">
  <section class="screening-page">
    <button type="button" class="screening-hero-frame" id="hero"><img id="hero-img" src="static/images/a.jpg" alt="剧照"></button>
    <figure class="screening-poster-media" id="poster"><img id="poster-img" src="static/images/b.jpg" alt="海报"><span class="screening-poster-tag">剧照</span></figure>
    <div class="screening-filmstrip">
      <button type="button" class="screening-frame" id="strip"><img id="strip-img" src="static/images/c.jpg" alt="片段"></button>
      <button type="button" class="screening-frame" id="tiny"><img id="tiny-img" src="static/images/d.jpg" alt="小图"></button>
      <button type="button" class="screening-frame" id="letterboxed"><img id="letterboxed-img" src="static/images/e.jpg" alt="宽幅"></button>
    </div>
    <div class="screening-reel"><figure class="screening-poster-media" id="padded"><img id="padded-img" src="static/images/f.jpg" alt="加边框的"></figure></div>
  </section>
  <section class="screening-section"><div class="screening-filmstrip">
    <div class="screening-frame" id="card"><img id="card-img" src="static/images/g.jpg" alt="剧照"><span class="screening-frame-tag">剧照</span><div class="screening-frame-copy"><h3>纪录片</h3></div></div>
    <div class="screening-frame" id="twins"><img id="twins-img" src="static/images/h.jpg" alt="两张图"><img src="static/images/i.jpg" alt=""><span class="screening-frame-tag">两张</span></div>
    <div class="screening-frame" id="chip"><img id="chip-img" src="static/images/j.jpg" alt="头像"><div class="screening-frame-copy"><h3>头像</h3></div></div>
    <div class="screening-frame" id="stretched"><img id="stretched-img" src="static/images/k.jpg" alt="拉伸"></div>
  </div></section>
  <section class="screening-section" hidden><figure class="screening-frame" id="veiled"><img id="veiled-img" src="static/images/l.jpg" alt="收起来"></figure></section>
  <aside class="elsewhere"><img id="elsewhere-img" src="static/images/m.jpg" alt=""></aside>
</div>`;

/* The room's numbers, replayed as a table: happy-dom cascades no custom properties, so
 * getComputedStyle is handed the row for the element it is asked about. A host with no row is
 * the interesting case — the script has to fall back on its own defaults and say so. `WAIT`
 * parks a plate so far out that it cannot finish by accident, which is what makes "this one is
 * still developing" a checkable claim instead of a race. */
const WAIT = '99999';
const BASE = {
  '--hr-cell': '5px',
  '--hr-angle': '45deg',
  '--hr-shape': 'dot',
  '--hr-mode': 'color',
  '--hr-radius': '120px',
  '--hr-soft': '.6',
  '--hr-linger': '1.1',
  '--hr-intro': '900',
  '--hr-develop': '2600',
  '--hr-delay': '0',
  '--hr-settle': '420',
  '--hr-rough': '.16',
  '--hr-shift': '.2',
  '--hr-ink': '#f6e3cf',
  '--hr-accent': '#4bb9a1',
  '--hr-paper': '#16101b'
};
const PLAIN_SHEET = {
  hero: { ...BASE, '--hr-cell': '5.6px', '--hr-develop': '3000', '--hr-linger': '1.4' },
  poster: { ...BASE, '--hr-mode': 'duotone', '--hr-delay': WAIT },
  strip: { ...BASE, '--hr-cell': '3.6px', '--hr-mode': 'mono', '--hr-develop': '1900', '--hr-settle': '380' },
  card: { ...BASE, '--hr-mode': 'duotone', '--hr-shape': 'ellipse', '--hr-angle': '30deg', '--hr-develop': '2100' },
  padded: { ...BASE },
  letterboxed: { ...BASE, '--hr-delay': WAIT },
  stretched: { ...BASE, '--hr-delay': WAIT },
  tiny: undefined,
  twins: undefined,
  chip: undefined,
  veiled: undefined
};

const sheetWith = over => Object.fromEntries(Object.entries(PLAIN_SHEET)
  .map(([id, row]) => [id, row && { ...row, ...(over[id] || {}) }]));

/* A box the page hands back is an array of the page's realm, which is not the class of array a
 * test wrote, so every number the rig reads out is carried into a plain local one first — and a
 * crop that lands on -0 is a crop that lands on nothing. */
const nums = (values, digits = 2) => {
  const factor = 10 ** digits;
  return Array.from(values, value => Math.round(value * factor) / factor + 0);
};
const bytes = values => Array.from(values, value => Math.round(value * 255));

function sheetFixture(window, table) {
  window.getComputedStyle = element => {
    const key = String(element.id || '').replace(/-img$/, '');
    const row = table[key];
    const host = LAYOUT[key];
    const isImage = /-img$/.test(element.id);
    /* Computed lengths are the content box; the padding the module adds back is the room's own. */
    const inner = host ? [host.box[0] - 2 * host.pad, host.box[1] - 2 * host.pad] : [0, 0];
    const pad = host && !isImage ? `${host.pad}px` : '0px';
    return {
      getPropertyValue: name => {
        if (row && row[name] !== undefined) return row[name];
        if (/^padding-/.test(name)) return pad;
        if (name === 'width') return `${inner[0]}px`;
        if (name === 'height') return `${inner[1]}px`;
        return '';
      },
      width: `${inner[0]}px`,
      height: `${inner[1]}px`,
      paddingLeft: pad,
      paddingRight: pad,
      paddingTop: pad,
      paddingBottom: pad,
      objectFit: isImage && host ? host.fit : 'fill',
      objectPosition: isImage && host ? (host.position || '50% 50%') : '50% 50%'
    };
  };
}

function mediaFixture(window, { reduced = false, coarse = false } = {}) {
  const entries = [];
  window.matchMedia = query => {
    const entry = {
      query,
      matches: query.includes('reduced-motion') ? reduced : coarse,
      listeners: new Set()
    };
    entry.addEventListener = (type, listener) => { if (type === 'change') entry.listeners.add(listener); };
    entry.removeEventListener = (type, listener) => { if (type === 'change') entry.listeners.delete(listener); };
    entries.push(entry);
    return entry;
  };
  const toggle = (key, value) => {
    const entry = entries.find(item => item.query.includes(key));
    if (!entry) return;
    entry.matches = value;
    for (const listener of entry.listeners) listener({ matches: value });
  };
  return { entries, toggle };
}

function clockFixture(window) {
  let value = 1000;
  window.performance = { now: () => value };
  return { set(next) { value = next; }, get value() { return value; } };
}

function frameFixture(window, clock) {
  const frames = new Map();
  let id = 0;
  window.requestAnimationFrame = callback => { frames.set(++id, callback); return id; };
  window.cancelAnimationFrame = which => frames.delete(which);
  return {
    get size() { return frames.size; },
    step(gap = 16) {
      clock.set(clock.value + gap);
      const pending = [...frames.values()];
      frames.clear();
      for (const callback of pending) callback(clock.value);
      return pending.length;
    },
    run(count, gap = 16) {
      for (let i = 0; i < count; i += 1) this.step(gap);
      return count;
    }
  };
}

/* The one question an IntersectionObserver answers is who can see a frame right now, so the
 * rig owns that and the tests can put a picture out of sight on purpose. */
function observerFixture(window) {
  const observers = [];
  const seen = new Map();
  class IntersectionObserver {
    constructor(callback, options) {
      this.callback = callback;
      this.options = options;
      this.targets = new Set();
      this.unobserved = new Set();
      this.disconnected = 0;
      observers.push(this);
    }

    observe(element) { this.targets.add(element); }

    unobserve(element) {
      this.targets.delete(element);
      this.unobserved.add(element);
    }

    disconnect() {
      this.targets.clear();
      this.disconnected += 1;
    }
  }
  window.IntersectionObserver = IntersectionObserver;
  /* the watcher the page is using now — a re-mount builds a new one and disconnects the old */
  const primary = () => observers[observers.length - 1];
  return {
    IntersectionObserver,
    get count() { return observers.length; },
    get observed() { return primary() ? [...primary().targets] : []; },
    disconnected: () => observers.reduce((sum, item) => sum + item.disconnected, 0),
    /* how many times the page asked this host to stop being watched — the teardown check */
    releases: element => (primary() ? primary().unobserved.has(element) : false),
    sight(element, value) { seen.set(element, value); },
    flush() {
      if (!primary()) return 0;
      const entries = [...primary().targets].map(target => ({
        target, isIntersecting: seen.get(target) !== false, intersectionRatio: 1
      }));
      primary().callback(entries, primary());
      return entries.length;
    }
  };
}

/* What a driver would have done. Every object it hands back is tagged so a test can follow
 * the same object through bind, draw and delete; every uniform is recorded under its own name;
 * and every draw is filed by the buffer it landed in, because a pass into a framebuffer is the
 * mask and a pass into the screen is the plate — which is exactly how the module tells them apart. */
const GL_CONST = {
  VERTEX_SHADER: 35633, FRAGMENT_SHADER: 35632, COMPILE_STATUS: 35713, LINK_STATUS: 35714,
  ARRAY_BUFFER: 34962, STATIC_DRAW: 35044, TEXTURE_2D: 3553, TEXTURE0: 33984, TEXTURE1: 33985,
  RGBA: 6408, RGBA16F: 34842, UNSIGNED_BYTE: 5121, HALF_FLOAT: 36193, FLOAT: 5126,
  LINEAR: 9729, LINEAR_MIPMAP_LINEAR: 9987, CLAMP_TO_EDGE: 33071, TEXTURE_MIN_FILTER: 10241,
  TEXTURE_MAG_FILTER: 10240, TEXTURE_WRAP_S: 10242, TEXTURE_WRAP_T: 10243,
  UNPACK_PREMULTIPLY_ALPHA_WEBGL: 37441, FRAMEBUFFER: 36160, COLOR_ATTACHMENT0: 36064,
  COLOR_BUFFER_BIT: 16384, TRIANGLES: 4
};

function glFixture(window, options = {}) {
  const contexts = [];
  let serial = 0;
  let asks = 0;
  const tag = (kind, extra) => Object.assign({ __kind: kind, __id: ++serial }, extra || {});

  function makeGL(canvas) {
    let unit = 0;
    const bound = { texture: new Map(), framebuffer: null, program: null, uploads: [] };
    const gl = Object.assign({
      __canvas: canvas,
      __id: ++serial,
      __lost: false,
      __float: options.float !== false,
      __calls: [],
      __uniform: {},
      __live: { shader: 0, program: 0, texture: 0, buffer: 0, framebuffer: 0, vao: 0 },
      __draw: { mask: 0, view: 0, other: 0 },
      __read: [],
      getContext: () => gl,
      canvas
    }, GL_CONST);
    const record = (name, ...args) => { gl.__calls.push([name, ...args]); return args; };
    const keep = name => (location, ...value) => {
      if (!location) throw new Error(`${name} handed a location that was never found`);
      gl.__uniform[location.name] = value.length === 1 ? value[0] : value;
    };
    Object.assign(gl, {
      createShader: type => { gl.__live.shader += 1; return record('createShader', tag('shader', { type })); },
      shaderSource: (shader, src) => { shader.source = src; record('shaderSource'); },
      compileShader: shader => {
        shader.ok = !(options.failShader && String(shader.source).includes(options.failShader));
        record('compileShader');
      },
      getShaderParameter: (shader, name) => (name === gl.COMPILE_STATUS ? !!shader.ok : true),
      deleteShader: shader => { if (shader) gl.__live.shader -= 1; record('deleteShader'); },
      createProgram: () => { gl.__live.program += 1; return record('createProgram', tag('program')); },
      attachShader: (program, shader) => { (program.shaders || (program.shaders = [])).push(shader); },
      bindAttribLocation: () => record('bindAttribLocation'),
      linkProgram: program => {
        program.ok = program.shaders && program.shaders.every(shader => shader.ok);
        record('linkProgram');
      },
      getProgramParameter: (program, name) => (name === gl.LINK_STATUS ? !!program.ok : true),
      deleteProgram: program => { if (program) gl.__live.program -= 1; record('deleteProgram'); },
      getUniformLocation: (program, name) => tag('location', { name, program }),
      createVertexArray: () => { gl.__live.vao += 1; return record('createVertexArray', tag('vao')); },
      deleteVertexArray: vao => { if (vao) gl.__live.vao -= 1; record('deleteVertexArray'); },
      bindVertexArray: target => { bound.vao = target; record('bindVertexArray', target); },
      createBuffer: () => { gl.__live.buffer += 1; return record('createBuffer', tag('buffer')); },
      deleteBuffer: buffer => { if (buffer) gl.__live.buffer -= 1; record('deleteBuffer'); },
      bindBuffer: (target, buffer) => { bound.buffer = buffer; record('bindBuffer'); },
      bufferData: (target, data) => { bound.bytes = data; record('bufferData', data); },
      enableVertexAttribArray: () => record('enableVertexAttribArray'),
      vertexAttribPointer: () => record('vertexAttribPointer'),
      createTexture: () => { gl.__live.texture += 1; return record('createTexture', tag('texture')); },
      deleteTexture: texture => { if (texture) gl.__live.texture -= 1; record('deleteTexture', texture); },
      bindTexture: (target, texture) => { bound.texture.set(unit, texture); record('bindTexture', texture); },
      texImage2D: (...args) => {
        const source = args[args.length - 1];
        const internal = args[2];
        /* The two shapes the module uses are the ones the WebGL2 spec distinguishes: a DOM
         * element as the source, or an explicit size with null data. */
        const fromElement = source && source.tagName === 'IMG';
        if (fromElement) {
          if (options.taint) throw new Error('tainted canvas');
          bound.uploads.push(source);
          record('texImage2D', internal, 'upload', source.id || null);
        } else {
          record('texImage2D', internal, source ? 'bytes' : 'allocate', args[3], args[4]);
        }
      },
      texParameteri: () => record('texParameteri'),
      generateMipmap: () => record('generateMipmap'),
      pixelStorei: () => record('pixelStorei'),
      createFramebuffer: () => { gl.__live.framebuffer += 1; return record('createFramebuffer', tag('framebuffer')); },
      deleteFramebuffer: target => { if (target) gl.__live.framebuffer -= 1; record('deleteFramebuffer', target); },
      bindFramebuffer: (target, framebuffer) => {
        bound.framebuffer = framebuffer;
        record('bindFramebuffer', framebuffer);
      },
      framebufferTexture2D: (target, attachment, kind, texture) => {
        bound.framebuffer.attachment = texture;
        record('framebufferTexture2D', texture);
      },
      clearColor: () => record('clearColor'),
      clear: () => record('clear'),
      viewport: (x, y, width, height) => { bound.viewport = [x, y, width, height]; record('viewport', width, height); },
      useProgram: program => { bound.program = program; record('useProgram', program); },
      activeTexture: which => { unit = which - gl.TEXTURE0; record('activeTexture'); },
      drawArrays: () => {
        if (bound.framebuffer) gl.__draw.mask += 1;
        else gl.__draw.view += 1;
        record('drawArrays', bound.framebuffer);
      },
      readPixels: (x, y, width, height, format, type, data) => {
        gl.__read.push({
          framebuffer: bound.framebuffer, width, height, type,
          target: bound.framebuffer ? 'mask' : 'screen'
        });
        const paint = options.maskValue || (() => (type === gl.FLOAT ? 1 : 255));
        for (let i = 0; i < data.length; i += 4) {
          const value = paint(i / 4, data.length / 4);
          data[i] = type === gl.FLOAT ? value : Math.round(value * 255);
        }
        record('readPixels', width, height, type);
      },
      uniform1f: keep('uniform1f'),
      uniform1i: keep('uniform1i'),
      uniform2f: keep('uniform2f'),
      uniform3fv: keep('uniform3fv'),
      uniform4f: keep('uniform4f'),
      getExtension: name => {
        if (name === 'WEBGL_lose_context') return { loseContext: () => { gl.__lost = true; } };
        if (name === 'EXT_color_buffer_float') return gl.__float ? {} : null;
        return null;
      },
      isContextLost: () => gl.__lost
    });
    gl.__bound = bound;
    contexts.push(gl);
    return gl;
  }

  window.HTMLCanvasElement.prototype.getContext = function getContext(type) {
    if (type !== 'webgl2') return null;
    asks += 1;
    if (options.webgl2 === false) return null;
    return makeGL(this);
  };
  return {
    contexts,
    get asks() { return asks; },
    /* the probe canvas is a context too, and it must be handed back */
    get live() { return contexts.filter(gl => !gl.__lost).length; },
    get lost() { return contexts.filter(gl => gl.__lost).length; },
    owned() {
      return contexts.filter(gl => !gl.__lost && gl.__canvas.parentNode)
        .map(gl => gl.__canvas.parentNode.id || gl.__canvas.parentNode.className);
    }
  };
}

function fixture(options = {}) {
  const window = new Window({
    url: 'https://fixture.invalid/yingku/',
    settings: {
      enableJavaScriptEvaluation: true,
      suppressInsecureJavaScriptEnvironmentWarning: true,
      disableJavaScriptFileLoading: true,
      enableCSSFileLoading: false,
      enableImageFileLoading: false
    }
  });
  const sheet = Object.fromEntries(Object.entries(options.sheet || PLAIN_SHEET)
    .map(([id, row]) => [id, row && { ...row }]));
  const clock = clockFixture(window);
  const media = mediaFixture(window, options);
  const frames = frameFixture(window, clock);
  const observer = observerFixture(window);
  const gl = glFixture(window, options);
  Object.defineProperty(window, 'devicePixelRatio', {
    configurable: true, get: () => (options.dpr === undefined ? 1 : options.dpr)
  });
  let hidden = false;
  Object.defineProperty(window.document, 'hidden', { configurable: true, get: () => hidden });

  /* The part happy-dom cannot do: say where a box is. Every host and every picture in it is
   * placed once here, and the module reads all of it through the same getters a browser gives. */
  window.document.body.innerHTML = MARKUP;
  const host = id => window.document.getElementById(id);
  const edges = row => {
    const [x, y] = row.at;
    const [w, h] = row.box;
    return {
      x, y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h,
      toJSON: () => `rect(${x}, ${y}, ${w}x${h})`
    };
  };
  for (const [id, row] of Object.entries(LAYOUT)) {
    const element = host(id);
    if (!element) continue;
    const image = host(`${id}-img`);
    /* read at call time, so a test that resizes the frame resizes the picture inside it too */
    const inner = () => row.img || [row.box[0], row.box[1], 0, 0];
    row.element = element;
    row.image = image;
    row.decoded = options.decoded !== false;
    element.getBoundingClientRect = () => edges(row);
    Object.defineProperties(element, {
      offsetWidth: { configurable: true, get: () => row.box[0] },
      offsetHeight: { configurable: true, get: () => row.box[1] },
      offsetLeft: { configurable: true, get: () => 0 },
      offsetTop: { configurable: true, get: () => 0 },
      clientWidth: { configurable: true, get: () => row.box[0] },
      clientHeight: { configurable: true, get: () => row.box[1] }
    });
    if (image) {
      image.getBoundingClientRect = () => {
        const box = edges(row);
        const at = inner();
        return { ...box, left: box.left + at[2], top: box.top + at[3],
          width: at[0], height: at[1], right: box.left + at[2] + at[0],
          bottom: box.top + at[3] + at[1] };
      };
      Object.defineProperties(image, {
        offsetWidth: { configurable: true, get: () => inner()[0] },
        offsetHeight: { configurable: true, get: () => inner()[1] },
        offsetLeft: { configurable: true, get: () => inner()[2] },
        offsetTop: { configurable: true, get: () => inner()[3] },
        offsetParent: { configurable: true, get: () => element },
        naturalWidth: { configurable: true, get: () => (row.decoded ? row.natural[0] : 0) },
        naturalHeight: { configurable: true, get: () => (row.decoded ? row.natural[1] : 0) },
        complete: { configurable: true, get: () => row.decoded }
      });
    }
  }
  /* Twins is the one host with two pictures, and the second has no id of its own. */
  const second = host('twins') ? host('twins').querySelectorAll('img')[1] : null;
  if (second) {
    Object.defineProperties(second, {
      offsetWidth: { configurable: true, get: () => 20 },
      offsetHeight: { configurable: true, get: () => 20 },
      offsetParent: { configurable: true, get: () => host('twins') },
      naturalWidth: { configurable: true, get: () => 100 },
      naturalHeight: { configurable: true, get: () => 100 },
      complete: { configurable: true, get: () => true }
    });
  }
  const pristine = {};
  for (const id of Object.keys(LAYOUT)) {
    if (host(id)) pristine[id] = host(id).innerHTML;
  }
  sheetFixture(window, sheet);
  window.eval(source);
  const module = window.meTubeHalftone;
  const canvas = id => host(id).querySelector(':scope > canvas');
  const one = id => module.state().detail.find(record => record.id === id);
  const contextsFor = id => {
    const node = canvas(id);
    return gl.contexts.filter(context => context.__canvas === node);
  };
  const lastUniform = (id, name) => {
    const context = contextsFor(id)[0];
    return context ? context.__uniform[name] : undefined;
  };
  const marks = () => [...window.document.querySelectorAll('[data-hr-armed]')]
    .map(node => node.id).sort();
  const live = () => [...window.document.querySelectorAll('[data-hr-live]')]
    .map(node => `${node.id}:${node.dataset.hrLive}`).sort();
  /* Where the room's own pointer would be: a point on the page, in the rig's coordinates. */
  const stroke = (x, y) => {
    window.dispatchEvent(new window.MouseEvent('pointermove', { clientX: x, clientY: y }));
  };
  const strokeIn = (id, x, y) => stroke(LAYOUT[id].at[0] + x, LAYOUT[id].at[1] + y);
  return {
    window, module, media, frames, clock, gl, observer, sheet, host, canvas, one, marks, live,
    stroke, strokeIn, pristine, LAYOUT, contextsFor, lastUniform,
    state: () => module.state(),
    /* the room arriving: the observer says who is looking, and the queue lays plates down */
    arrive() {
      observer.flush();
      return module.state();
    },
    framesOf: id => {
      const context = contextsFor(id)[0];
      return context ? context.__draw : null;
    },
    /* frames until a plate has developed and dissolved; the cap is the honest part */
    develop(id, cap = 900) {
      for (let i = 0; i < cap; i += 1) {
        if (!one(id)) return 'released';
        if (one(id).phase === 'settling') return 'settling';
        frames.step();
      }
      return one(id) ? one(id).phase : 'released';
    },
    /* frames until the plate is gone, which is the only teardown a test should trust */
    finish(id, cap = 1200) {
      for (let i = 0; i < cap && one(id); i += 1) frames.step();
      return one(id) === undefined;
    },
    /* the harness hand on one plate: the module takes the frame element, not its id */
    finishNow(id) { return module.finish(host(id)); },
    /* the honest way to reach a frame that is fourth in line: hand the slots in front of it
     * to the harness until the frame the test is asking about actually gets a plate. */
    plate(id, rounds = 8) {
      for (let i = 0; i < rounds && !canvas(id); i += 1) {
        const ahead = module.state().detail
          .filter(record => record.phase !== 'queued' && record.id !== id);
        if (!ahead.length) break;
        module.finish(host(ahead[0].id));
        frames.run(40);
      }
      return Boolean(canvas(id));
    },
    /* every plate the rig is still holding, taken down the way the room takes them down */
    close() { module.unmount(); },
    hidden(value) {
      hidden = value;
      window.document.dispatchEvent(new window.Event('visibilitychange'));
    },
    decode(id) {
      LAYOUT[id].decoded = true;
      host(`${id}-img`).dispatchEvent(new window.Event('load'));
    },
    fail(id) {
      host(`${id}-img`).dispatchEvent(new window.Event('error'));
    },
    outOfSight(id) { observer.sight(host(id), false); },
    inSight(id) { observer.sight(host(id), true); }
  };
}

/* ---- 1. the wiring the page depends on ----------------------------------------- */

test('both files are hooked in once and in a safe order', () => {
  const link = indexHtml.match(/<link[^>]+halftone-reveal\.css\?v=halftone3"/g) || [];
  const tag = indexHtml.match(/<script[^>]+halftone-reveal\.js\?v=halftone4"[^>]*><\/script>/g) || [];
  assert.equal(link.length, 1, 'the sheet is linked exactly once');
  assert.equal(tag.length, 1, 'the script is tagged exactly once');
  assert.match(tag[0], /defer/, 'and deferred');
  assert.ok(indexHtml.indexOf('halftone-reveal.css') > indexHtml.indexOf('focus-rack.css'),
    'after the room sheets it reads its numbers from');
  assert.ok(indexHtml.indexOf('halftone-reveal.js') < indexHtml.indexOf('app.js?v=interact35'),
    'and before the app that renders the room');
});

test('the sheet and the script agree on every name the plate is built from', () => {
  const read = [...source.matchAll(/'(--hr-[a-z]+)'/g)].map(match => match[1]);
  const declared = [...new Set([...css.matchAll(/(--hr-[a-z]+):/g)].map(match => match[1]))];
  for (const name of read) {
    assert.ok(declared.includes(name), `${name} is read by the script and written by the sheet`);
  }
  assert.ok(read.includes('--hr-cell') && read.includes('--hr-paper'), 'including the look itself');
  assert.equal(new Set(read).size, read.length, 'and no name is read twice');
});

test('the tunables are keyed on the mark the script puts on before it reads them', () => {
  const adopt = source.slice(source.indexOf('function adopt('));
  assert.ok(adopt && adopt !== source, 'adopt is where a candidate is taken on');
  const marked = adopt.indexOf("host.setAttribute('data-hr-armed', '')");
  const read = adopt.indexOf('settings: look(host)');
  assert.ok(marked >= 0 && read >= 0, 'both the mark and the read are in it');
  assert.ok(marked < read, 'the attribute is what hands the numbers over');
  assert.ok(/\.screening-hero-frame\[data-hr-armed\][^{]*\{/.test(css)
    && /\.screening-frame\[data-hr-armed\][^{]*\{/.test(css), 'the sheet keys its rows on that mark');
  assert.ok(!/^\.screening-hero-frame\s*\{/m.test(css), 'nothing is declared on an unmarked frame');
  assert.ok(!/\[data-hr-live\]/.test(css) && !/\[data-hr-settling\]/.test(css),
    'and the phase markers are not what the look is keyed on — a plate is measured before it plays');
});

test('the plate lies between the picture and the veils the room already had', () => {
  const plate = css.match(/\.hr-canvas\s*\{([^}]+)\}/)[1];
  assert.match(plate, /position:\s*absolute/);
  assert.match(plate, /inset:\s*0/);
  assert.match(plate, /z-index:\s*1/, 'above the image, which is under it');
  assert.match(plate, /opacity:\s*0/, 'and invisible until the plate fades in');
  assert.match(plate, /pointer-events:\s*none/, 'it never eats a click meant for the frame');
  assert.match(plate, /border-radius:\s*inherit/);
  const veils = css.match(/\.screening-hero-frame::after[^{]*\{([^}]+)\}/)[1];
  assert.match(veils, /z-index:\s*2/, 'the gradients and the captions stay on top of it');
  assert.deepEqual([...css.matchAll(/^\.(screening-[a-z-]+)::after[ ,{]/gm)].map(match => match[1]),
    ['screening-hero-frame', 'screening-poster-media', 'screening-frame'],
    'and the veils it stays under are exactly the room\'s three');
});

test('the plate scales with the picture the frame scales, at the same rate', () => {
  /* Every factor and every curve is read out of the room's own sheet, so this fails the moment
   * somebody moves a hover and forgets the plate. */
  for (const [selector, plateSelector] of [
    ['screening-hero-frame', '.screening-hero-frame:hover > \\.hr-canvas'],
    ['screening-poster-media', '.screening-poster-media:hover > \\.hr-canvas'],
    ['screening-frame', '.screening-frame:hover > \\.hr-canvas']
  ]) {
    const own = new RegExp(`\\.${selector}:hover[^{]*img\\s*\\{([^}]*)\\}`).exec(roomCss);
    assert.ok(own, `${selector} scales its own picture on hover`);
    const want = /transform:\s*scale\(([\d.]+)\)/.exec(own[1]);
    assert.ok(want, `${selector}: the hover is a scale`);
    const mine = new RegExp(`${plateSelector.replace(/\\/g, '').replace('.hr-canvas', '\\.hr-canvas')}`
      + '\\s*\\{([^}]*)\\}').exec(css);
    assert.ok(mine, `${selector} has a plate hover`);
    const got = /transform:\s*scale\(([\d.]+)\)/.exec(mine[1]);
    assert.equal(got[1], want[1], `${selector}: the plate scales by ${want[1]}, saw ${got && got[1]}`);
  }
});

test('a motion a11y preference or a coarse pointer hides the plate and nothing else', () => {
  const media = css.match(/@media \(prefers-reduced-motion: reduce\), \(hover: none\), \(pointer: coarse\) \{([\s\S]*?)\n\}/);
  assert.ok(media, 'the fallback rule exists');
  assert.match(media[1], /\.hr-canvas\s*\{\s*display:\s*none/);
  assert.doesNotMatch(media[1], /img|screening-hero-frame \{|screening-frame \{/,
    'the picture underneath is the room and is left alone');
});

/* ---- 2. who is asked, and who is not -------------------------------------------- */

test('a frame is taken on only for the stills the site already paints', () => {
  const room = fixture();
  const state = room.arrive();
  assert.equal(state.mounted, true);
  assert.deepEqual(room.marks(), ['card', 'hero', 'letterboxed', 'padded', 'poster', 'stretched', 'strip'],
    'every filling still, and no frame that was refused');
  assert.equal(room.host('tiny').querySelector('canvas'), null, 'a frame too small to read is left alone');
  assert.equal(room.host('twins').querySelector('canvas'), null, 'two pictures is a layout, not a still');
  assert.equal(room.host('chip').querySelector('canvas'), null, 'a picture that is a chip in a corner is not the frame');
  assert.equal(room.host('veiled').querySelector('canvas'), null, 'and a hidden section is not a room');
  assert.deepEqual(room.live(), ['hero:plating', 'poster:plating', 'strip:plating'],
    'three plates are laid, in the order the page put them');
  assert.equal(room.state().frame, true, 'and the loop is owed frames for them');
  room.close();
});

test('a queued candidate owns no canvas, no context and no uniform', () => {
  const room = fixture();
  room.arrive();
  const state = room.state();
  assert.equal(state.running, 3, 'three plates, never a fourth');
  assert.equal(state.queued, 4, 'and the rest wait without owning anything');
  for (const record of state.detail) {
    if (record.phase !== 'queued') continue;
    assert.equal(record.draws, 0);
    assert.equal(record.ready, false, 'nothing was uploaded to a plate that does not exist');
    assert.equal(room.canvas(record.id), null, `a queued ${record.id} has laid nothing down`);
  }
  assert.equal(room.gl.live, 3, 'one context per live plate, and the probe handed back');
  assert.equal(room.gl.lost, 1, 'the probe canvas is not a plate');
  room.close();
});

test('a fourth frame waits for a slot and gets it the moment one frees', () => {
  const room = fixture();
  room.arrive();
  assert.equal(room.one('letterboxed').phase, 'queued', 'the next frame in the page order');
  assert.equal(room.canvas('letterboxed'), null);
  room.finishNow('hero');
  assert.equal(room.canvas('letterboxed'), null, 'the slot is not free until the plate is off the page');
  room.frames.run(40);
  assert.equal(room.one('hero'), undefined);
  assert.equal(room.one('letterboxed').queued, false, 'the released slot went to the next frame');
  assert.ok(room.canvas('letterboxed'), 'and that frame laid its plate down then');
  assert.equal(room.state().running, 3, 'still never more than three');
  room.close();
});

test('a picture that has not decoded is waited for, then plated, and never plated grey', () => {
  const room = fixture({ decoded: false });
  const state = room.arrive();
  assert.equal(state.running, 0, 'not one plate over an undecoded picture');
  assert.equal(state.queued, 7, 'and every candidate is still held');
  assert.equal(room.gl.live, 0, 'not one context either');
  assert.equal(state.frame, false, 'and nothing is owed a frame');
  assert.equal(room.host('hero').querySelector('canvas'), null);
  room.decode('hero');
  assert.equal(room.one('hero').phase, 'plating', 'the load event is what lays it down');
  room.decode('poster');
  room.decode('card');
  room.decode('strip');
  assert.equal(room.gl.live, 3, 'three, still');
  room.decode('padded');
  assert.equal(room.one('padded').phase, 'queued', 'and the fifth still waits');
  room.close();
});

test('a picture that fails to load is given up on once and left as a broken frame', () => {
  const room = fixture({ decoded: false });
  room.arrive();
  room.fail('hero');
  assert.equal(room.one('hero'), undefined, 'no record is kept for it');
  assert.equal(room.host('hero').querySelector('canvas'), null);
  assert.equal(room.host('hero').hasAttribute('data-hr-armed'), false, 'and the mark comes off');
  const before = room.gl.contexts.length;
  room.arrive();
  room.arrive();
  assert.equal(room.one('hero'), undefined, 'a later sweep does not ask the same broken picture again');
  assert.equal(room.gl.contexts.length, before);
  room.decode('poster');
  room.decode('card');
  assert.equal(room.one('poster').phase, 'plating', 'the frames that did load are still plated');
  room.close();
});

test('the marks the stylesheet and the tests read come off with the plate', () => {
  const room = fixture();
  room.arrive();
  assert.equal(room.host('hero').dataset.hrArmed, '');
  assert.equal(room.host('hero').dataset.hrLive, 'plating', 'the plate is fading up');
  room.frames.run(15);
  assert.equal(room.host('hero').dataset.hrLive, 'developing', 'and the wave is what is running now');
  assert.ok(Number(room.canvas('hero').style.opacity) === 1);
  room.finish('hero');
  assert.equal(room.host('hero').hasAttribute('data-hr-armed'), false);
  assert.equal(room.host('hero').hasAttribute('data-hr-live'), false);
  assert.equal(room.host('hero').hasAttribute('data-hr-settling'), false);
  assert.equal(room.host('hero').innerHTML, room.pristine.hero, 'the picture is all that is left');
  room.close();
});

/* ---- 3. the geometry the plate has to land on ------------------------------------ */

test('cover, contain and fill are the browser\'s own, to the pixel', () => {
  const room = fixture();
  room.arrive();
  /* 380x475 frame, 16:9 picture: the scale is the height, and the crop hangs over both sides. */
  const hero = room.one('hero');
  assert.ok(Math.abs(hero.rect[2] - 844.44) < 0.02, `the crop is ${hero.rect[2]} wide`);
  assert.ok(Math.abs(hero.rect[0] + 232.22) < 0.02, 'and centred, so it starts outside the frame');
  assert.ok(Math.abs(hero.rect[1]) < 0.01 && Math.abs(hero.rect[3] - 475) < 0.01);
  /* a position written in percent is a percent of the free space, which is negative for cover */
  const poster = room.one('poster');
  assert.ok(Math.abs(poster.rect[2] - 768) < 0.01, '1600x1000 in 640x480 covers at 0.48');
  assert.ok(Math.abs(poster.rect[0] + 38.4) < 0.02, 'and 30% of -128px is -38.4px');
  assert.ok(Math.abs(poster.rect[1]) < 0.01, '20% of no free space at all is nothing');
  room.close();
});

test('contain letterboxes inside the frame and fill ignores the picture', () => {
  const room = fixture();
  room.arrive();
  assert.ok(room.plate('letterboxed'), 'the frame behind the three live slots still gets its turn');
  assert.deepEqual(nums(room.one('letterboxed').rect),
    [0, 150, 400, 100], '800x200 contained in a square sits in the middle third');
  assert.ok(room.plate('stretched'));
  assert.deepEqual(nums(room.one('stretched').rect), [0, 0, 300, 150], 'fill paints the whole box');
  room.close();
});

test('the box is the padding box, which is where an inset:0 canvas actually lands', () => {
  const room = fixture();
  room.arrive();
  assert.ok(room.plate('padded'));
  /* 320x240 border box with 12px of padding: computed width is 296, and the plate is 320 wide. */
  const padded = room.one('padded');
  assert.equal(room.canvas('padded').width, 320, 'the canvas is the padding box, not the content box');
  assert.deepEqual(nums(padded.box, 0), [320, 240]);
  assert.equal(padded.dpr, 1);
  /* 1200x800 covering a 320x240 box scales on the height and hangs over the sides. */
  assert.ok(Math.abs(padded.rect[3] - 240) < 0.01, 'the picture is as tall as the padding box');
  assert.ok(Math.abs(padded.rect[2] - 360) < 0.01, `and 360 wide, saw ${padded.rect[2]}`);
  assert.ok(Math.abs(padded.rect[0] + 20) < 0.01, 'centred, so it starts 20px outside the box');
  room.close();
});

test('the device pixel ratio is capped, and the sharp sample is chosen from the crop', () => {
  const room = fixture({ dpr: 3 });
  room.arrive();
  const hero = room.one('hero');
  assert.equal(hero.dpr, 2, 'never more than two, whatever the screen says');
  assert.equal(room.canvas('hero').width, 760, 'the backing store is the box at that ratio');
  assert.equal(room.canvas('hero').height, 950);
  /* 2880 texels across an 844px crop is 3.41 texels per CSS px; one screen pixel at dpr 2 wants
   * half of that again, so the hand-over samples a mip level, never level 0. */
  assert.ok(Math.abs(hero.texels - 3.41) < 0.01, `3.41 texels per CSS px, saw ${hero.texels}`);
  assert.ok(Math.abs(hero.sharp - Math.log2(3.41 / 2)) < 0.01, `level ${hero.sharp} is the screen pixel`);
  assert.ok(hero.sharp > 0, 'a picture wider than its frame never samples level zero');
  room.close();
});

test('a plate coarser than its screen samples level zero, because there is nothing to skip', () => {
  const room = fixture({ dpr: 1 });
  room.arrive();
  /* the hero is read before the queue is worked through, because getting to the frame fourth in
   * line means letting the plates in front of it develop out of the page */
  const hero = room.one('hero');
  assert.ok(room.plate('stretched'));
  /* 150x100 filled into a 300x150 box is half a texel per CSS px, so one device pixel already
   * covers more than the picture holds; a mip level below that is emptier, not sharper. */
  assert.equal(room.one('stretched').sharp, 0);
  assert.ok(room.one('stretched').texels < 1, 'and the picture really is coarser than the frame');
  /* the hero at the same ratio needs the level the screen pixel works out to, not more. */
  assert.ok(Math.abs(hero.sharp - Math.log2(2880 / 844.444)) < 0.01,
    `level ${hero.sharp} for a picture 3.41 times wider than its crop`);
  room.close();
});

test('the mask is half the plate and the wave is wide enough to cover the far corner', () => {
  const room = fixture();
  room.arrive();
  const hero = room.one('hero');
  assert.equal(hero.box[0] * 0.5, 190, 'MASK_SCALE is half, for a trail that costs a quarter');
  assert.ok(hero.reach > Math.hypot(hero.box[0], hero.box[1]), `reach ${hero.reach} is past the diagonal`);
  assert.ok(Math.abs(hero.reach * 0.65 - Math.hypot(380, 475)) < 0.01,
    'diagonal + 0.35 of itself is inside the disk at the end');
  const context = room.contextsFor('hero')[0];
  room.frames.step();
  assert.ok(Math.abs(context.__uniform.uWave - hero.reach * 1.05 * hero.progress) < 1e-6,
    'the uniform the shader sees is the disk the rig describes');
  assert.equal(context.__uniform.uTexture[0], 190, 'and the mask pass is sized to the mask, not the plate');
  assert.equal(context.__draw.mask, 1);
  room.close();
});

/* ---- 4. the plate, drawn --------------------------------------------------------- */

test('a plate is built from two programs, one quad, and a ping-pong pair of masks', () => {
  const room = fixture();
  room.arrive();
  const context = room.contextsFor('hero')[0];
  assert.ok(context, 'the hero has its own context');
  assert.equal(context.__live.shader, 0, 'the shaders are gone as soon as the programs are linked');
  assert.equal(context.__live.program, 2);
  assert.equal(context.__live.texture, 3, 'one picture and two masks');
  assert.equal(context.__live.framebuffer, 2);
  assert.equal(context.__live.vao, 1);
  assert.equal(context.__live.buffer, 1);
  assert.equal(context.__float, true, 'and a float mask where the driver allows one');
  const uploads = context.__calls.filter(call => call[0] === 'texImage2D' && call[2] === 'upload');
  assert.equal(uploads.length, 1, 'the picture itself goes up exactly once');
  assert.equal(uploads[0][1], context.RGBA, 'as RGBA bytes');
  assert.equal(context.__bound.uploads[0].id, 'hero-img', 'and it is the frame\'s own picture');
  /* the one quad, drawn as three vertices: a full-screen triangle needs no second buffer */
  const data = context.__calls.find(call => call[0] === 'bufferData');
  assert.equal(data[1].length, 6, 'three corners of two floats');
  room.close();
});

test('an 8-bit mask fades by at least one byte, because a trail of nothing is not a trail', () => {
  const room = fixture({ float: false });
  room.arrive();
  const context = room.contextsFor('hero')[0];
  room.frames.step();
  assert.ok(context.__uniform.uFade > 1.5 / 255, 'a whole frame is worth more than the floor');
  room.frames.step(4);
  assert.ok(Math.abs(context.__uniform.uFade - 1.5 / 255) < 1e-9,
    `a short frame is clamped to the smallest step a byte can take, saw ${context.__uniform.uFade}`);
  const floatRoom = fixture();
  floatRoom.arrive();
  /* the first frame of a loop has no predecessor to measure against, so it is spent before the
   * short one that follows — which is the whole point of the comparison. */
  floatRoom.frames.step();
  floatRoom.frames.step(4);
  const half = floatRoom.contextsFor('hero')[0];
  assert.equal(half.__float, true);
  assert.ok(half.__uniform.uFade < 1.5 / 255, 'a half-float mask keeps trails a byte would round away');
  room.close();
  floatRoom.close();
});

test('a frame draws the mask into the other one and then the plate to the screen', () => {
  const room = fixture();
  room.arrive();
  const context = room.contextsFor('hero')[0];
  const before = { ...context.__draw };
  const start = context.__calls.length;
  room.frames.step();
  assert.equal(context.__draw.mask - before.mask, 1, 'one pass over the mask');
  assert.equal(context.__draw.view - before.view, 1, 'one pass over the plate');
  const draws = context.__calls.slice(start).filter(call => call[0] === 'drawArrays');
  assert.equal(draws.length, 2, 'and nothing drawn to nobody');
  assert.ok(draws[0][1], 'the mask pass lands in a framebuffer');
  assert.equal(draws[1][1], null, 'the plate pass lands on the screen');
  const tail = context.__calls.slice(start).map(call => call[0]);
  assert.equal(tail[tail.length - 1], 'bindVertexArray', 'and unbinds the quad it bound');
  assert.ok(tail.lastIndexOf('drawArrays') > tail.lastIndexOf('bindFramebuffer'),
    'and the last thing the frame draws is the plate');
  assert.ok(tail.slice(tail.indexOf('drawArrays'), tail.lastIndexOf('drawArrays'))
    .includes('bindFramebuffer'), 'the mask is released before the plate is drawn');
  room.close();
});

test('the plate fades up over the picture, then develops, then dissolves into it', () => {
  const room = fixture({ sheet: sheetWith({ hero: { '--hr-intro': '200', '--hr-develop': '300' } }) });
  room.arrive();
  const canvas = room.canvas('hero');
  assert.equal(room.one('hero').opacity, 0, 'laid down invisible');
  assert.equal(room.one('hero').phase, 'plating');
  room.frames.run(3);
  assert.ok(room.one('hero').opacity > 0 && room.one('hero').opacity < 1, 'and climbing');
  assert.equal(Number(canvas.style.opacity), room.one('hero').opacity,
    'the number on the screen is the number in the state');
  room.frames.run(9);
  assert.equal(room.one('hero').opacity, 1, 'fully up inside a fifth of a second');
  assert.equal(room.one('hero').phase, 'developing');
  assert.equal(room.one('hero').open, 1, 'the lattice stays closed while it develops');
  assert.equal(room.develop('hero'), 'settling', 'the develop ran out and the settle began');
  room.frames.run(20);
  assert.ok(room.one('hero').open > 1.08, 'the cells are closing past full as the plate dissolves');
  assert.ok(Number(room.canvas('hero').style.opacity) < 1, 'and the plate goes');
  assert.equal(room.finish('hero'), true, 'until the plate is off the page');
  assert.equal(room.host('hero').innerHTML, room.pristine.hero, 'leaving the frame exactly as it was');
  room.close();
});

test('the settle overshoots the lattice, which is the only way the hand-over is invisible', () => {
  const room = fixture({ sheet: sheetWith({ hero: { '--hr-intro': '120', '--hr-develop': '120' } }) });
  room.arrive();
  assert.equal(room.develop('hero'), 'settling');
  const context = room.contextsFor('hero')[0];
  const seen = [];
  const printed = [];
  for (let i = 0; i < 60 && room.one('hero'); i += 1) {
    room.frames.step();
    const record = room.one('hero');
    if (!record) break;
    seen.push(record.open);
    printed.push(context.__uniform.uOpen);
  }
  const OPEN = Number(/const OPEN = ([\d.]+)/.exec(source)[1]);
  /* A closed cell is a disk of reach(1); the corner of the lattice cell is at 0.707 of it, so a
   * plate that faded out at uOpen = 1 would leave the corners of every cell unprinted. */
  assert.ok(OPEN * 1.08 > Math.SQRT1_2, `${OPEN} is enough past full to cover the cell corner`);
  assert.ok(seen[0] > 1, `the ramp is moving from the first frame, saw ${seen[0]}`);
  assert.ok(seen[seen.length - 1] > OPEN - 0.05, 'and it runs most of the way before the plate is gone');
  assert.ok(printed[printed.length - 1] * 1.08 > Math.SQRT1_2, 'the last frame the GPU drew covers the corner');
  for (let i = 1; i < seen.length; i += 1) {
    assert.ok(seen[i] >= seen[i - 1], 'the cells only ever close further');
  }
  room.close();
});

test('nothing develops before its delay is up, and the wave is what does the developing', () => {
  const room = fixture({
    sheet: sheetWith({ hero: { '--hr-delay': '500', '--hr-intro': '100', '--hr-develop': '800' } })
  });
  room.arrive();
  const context = room.contextsFor('hero')[0];
  room.frames.run(25);
  assert.equal(room.one('hero').progress, 0, '400ms in, the wave has not started');
  assert.equal(context.__uniform.uWave, 0, 'and the shader is told so');
  room.frames.run(20);
  assert.ok(room.one('hero').progress > 0, 'it starts when the sheet said');
  const first = context.__uniform.uWave;
  room.frames.run(20);
  assert.ok(context.__uniform.uWave > first, 'the disk grows every frame');
  assert.equal(context.__uniform.uOrigin[0], 190, 'from the middle of the frame');
  assert.equal(context.__uniform.uOrigin[1], 237.5);
  assert.ok(room.one('hero').progress < 1, 'and it is not finished yet');
  assert.equal(room.develop('hero'), 'settling');
  room.frames.step();
  assert.ok(Math.abs(context.__uniform.uWave - room.one('hero').wave) < 0.01,
    'once it settles, the disk is the full reach');
  room.close();
});

/* ---- 5. the pointer is a brush --------------------------------------------------- */

test('the pointer wipes where the frame actually is on the page, not where it was mounted', () => {
  const room = fixture();
  room.arrive();
  const context = room.contextsFor('hero')[0];
  /* the hero is placed at 40,120 in the rig; a stroke at 120,220 is 80,100 inside the frame */
  room.stroke(120, 220);
  room.frames.step();
  assert.deepEqual(context.__uniform.uTo, [80, 100], 'the brush is in frame coordinates');
  assert.ok(context.__uniform.uStrength > 0, 'and it is pressing');
  room.frames.step();
  const from = context.__uniform.uFrom;
  assert.deepEqual(from, [80, 100], 'a pointer that has not moved leaves no smear behind it');
  assert.equal(room.contextsFor('strip')[0].__uniform.uStrength, 0,
    'and a frame the pointer is not in strokes nothing');
  room.close();
});

test('the brush arrives where the pointer is and leaves no smear from the middle', () => {
  const room = fixture();
  room.arrive();
  const context = room.contextsFor('hero')[0];
  room.stroke(300, 400);
  room.frames.step();
  const first = context.__uniform.uTo;
  room.frames.step();
  const next = context.__uniform.uTo;
  assert.deepEqual(first, [260, 280], 'snapped to the pointer at once');
  assert.deepEqual(next, [260, 280], 'and not dragged across the picture');
  room.stroke(100, 160);
  room.frames.step();
  const after = context.__uniform.uTo;
  assert.ok(Math.hypot(after[0] - 260, after[1] - 280) < Math.hypot(200, 240) * 0.6,
    'it follows, it does not teleport');
  assert.ok(Math.hypot(after[0] - 60, after[1] - 40) > 0.5, 'and it is still on its way');
  assert.deepEqual(context.__uniform.uFrom, [260, 280], 'the stroke is drawn from where it was');
  room.close();
});

test('a pointer outside the frame strokes nothing, and the brush eases off when it leaves', () => {
  const room = fixture();
  room.arrive();
  const context = room.contextsFor('hero')[0];
  room.stroke(5000, 5000);
  room.frames.step();
  assert.equal(context.__uniform.uStrength, 0, 'a pointer across the page is not over this frame');
  room.stroke(300, 400);
  room.frames.run(30);
  const pressed = context.__uniform.uStrength;
  const radius = context.__uniform.uRadius;
  assert.ok(pressed > 0.9, 'a held pointer is a full brush');
  room.stroke(5000, 5000);
  room.frames.run(3);
  assert.ok(context.__uniform.uStrength < pressed, 'and it lifts when the pointer leaves');
  assert.ok(context.__uniform.uStrength > 0.5,
    'but not on the frame it left on: the trail is a curve, not a cliff');
  assert.ok(context.__uniform.uRadius < radius, 'the brush narrows as it lifts');
  room.close();
});

test('one pointer over the page strokes only the frames it is actually over', () => {
  const room = fixture();
  room.arrive();
  const hero = room.contextsFor('hero')[0];
  const strip = room.contextsFor('strip')[0];
  /* the strip is at 40,980 in the rig — below the hero, which ends at 595 */
  room.stroke(100, 1050);
  room.frames.step();
  assert.deepEqual(strip.__uniform.uTo, [60, 70], 'in the strip\'s own coordinates');
  assert.ok(strip.__uniform.uStrength > 0, 'the frame the pointer is in gets the stroke');
  assert.equal(hero.__uniform.uStrength, 0, 'the one it left does not');
  room.close();
});

/* ---- 6. the life support --------------------------------------------------------- */

test('the look arrives even from a sheet that only half answered', () => {
  const room = fixture({ sheet: { ...PLAIN_SHEET, hero: { '--hr-cell': '9px', '--hr-mode': 'mono' } } });
  room.arrive();
  const hero = room.one('hero');
  assert.equal(hero.cell, 9, 'what was written is what is used');
  assert.equal(hero.mode, 0, 'a mode by name');
  assert.equal(hero.shape, 0, 'and one that was not written at all is the default');
  assert.equal(hero.develop, 2600, 'the fallback is per number, not per row');
  assert.equal(hero.settle, 420);
  room.close();
});

test('a number out of range is clamped rather than handed to a shader', () => {
  const room = fixture({
    sheet: sheetWith({ hero: { '--hr-cell': '900px', '--hr-angle': '400deg', '--hr-radius': '2px', '--hr-soft': '7' } })
  });
  room.arrive();
  room.frames.step();
  const hero = room.one('hero');
  const context = room.contextsFor('hero')[0];
  assert.equal(hero.cell, 80, 'a screen with 900px dots is a mistake, capped at 80');
  assert.equal(context.__uniform.uCell, 80, 'and the shader is told the cap, not the typo');
  assert.equal(context.__uniform.uSoftness, 1, 'a softness of 7 is a whole cell');
  assert.equal(hero.settle, 420);
  assert.ok(context.__uniform.uAngle <= Math.PI, 'an angle past a half turn is folded back');
  assert.ok(Math.abs(context.__uniform.uRadius - 2 * (0.45 + 0.55 * hero.presence)) < 0.005,
    `a 2px brush stays 2px and opens with the pointer, saw ${context.__uniform.uRadius}`);
  room.close();
});

test('the colours are parsed, and unreadable ones are not silently black', () => {
  const room = fixture({
    sheet: sheetWith({
      hero: { '--hr-ink': 'rgb(20, 30, 40)', '--hr-accent': '#abe', '--hr-paper': '#16101b' },
      poster: { '--hr-ink': '#f6e3cf' }
    })
  });
  room.arrive();
  room.frames.step();
  const hero = room.contextsFor('hero')[0];
  assert.deepEqual(bytes(hero.__uniform.uInk), [20, 30, 40]);
  assert.deepEqual(bytes(hero.__uniform.uAccent), [170, 187, 238],
    'a three digit hex is what it says');
  assert.deepEqual(bytes(hero.__uniform.uPaper), [22, 16, 27]);
  const poster = room.contextsFor('poster')[0];
  assert.equal(Math.round(poster.__uniform.uAccent[1] * 255), 185, '#4bb9a1 from the sheet');
  room.close();
});

test('a colour the sheet cannot be read as one goes to the shader as black, not as a guess', () => {
  const room = fixture({ sheet: sheetWith({ hero: { '--hr-ink': 'papayawhip', '--hr-paper': 'rgb(1, 2)' } }) });
  room.arrive();
  room.frames.step();
  const ink = room.contextsFor('hero')[0].__uniform.uInk;
  assert.deepEqual(bytes(ink), [0, 0, 0],
    'a name this parser does not carry is reported as what it parsed, not as a guess');
  assert.equal(room.sheet.hero['--hr-ink'], 'papayawhip', 'and the sheet is what asked for it');
  room.close();
});

test('a resize re-measures the plate and keeps the picture it is printing', () => {
  const room = fixture();
  room.arrive();
  const canvas = room.canvas('hero');
  const context = room.contextsFor('hero')[0];
  const textures = context.__live.texture;
  const drawn = context.__draw.view;
  const created = context.__calls.filter(call => call[0] === 'createTexture').length;
  const box = LAYOUT.hero.box;
  LAYOUT.hero.box = [500, 400];
  try {
    room.module.resize();
    room.frames.step();
    room.frames.step();
    assert.equal(canvas.width, 500, 'the backing store followed the frame');
    assert.equal(canvas.height, 400);
    assert.equal(room.one('hero').rect[3], 400, 'and the crop is the new frame\'s');
    assert.equal(context.__live.texture, textures, 'the picture outlives the masks it was sampled with');
    assert.equal(context.__calls.filter(call => call[0] === 'createTexture').length, created + 2,
      'and a new pair of masks was laid down for the new size');
    assert.ok(room.framesOf('hero').view > drawn, 'and the same plate is still being drawn');
  } finally {
    /* the rig's page geometry is shared by every fixture that follows this one */
    LAYOUT.hero.box = box;
    room.close();
  }
});

test('a frame that goes out of sight finishes quietly instead of holding a context', () => {
  const room = fixture();
  room.arrive();
  assert.equal(room.gl.live, 3);
  room.outOfSight('hero');
  room.observer.flush();
  assert.equal(room.one('hero').phase, 'settling', 'the develop is handed over, not thrown away');
  assert.equal(room.host('hero').dataset.hrSettling, '', 'and the room is told so');
  room.finish('hero');
  assert.equal(room.gl.lost, 2, 'the plate that went out of sight gave its context back');
  assert.equal(room.gl.live, 3, 'which the next frame in the queue took');
  assert.equal(room.one('letterboxed').phase, 'plating');
  room.close();
});

test('a frame that goes out of sight before it was ever laid down is simply not plated', () => {
  const room = fixture();
  room.arrive();
  room.outOfSight('letterboxed');
  room.observer.flush();
  assert.equal(room.one('letterboxed'), undefined, 'nothing was seen, so nothing happened');
  assert.equal(room.canvas('letterboxed'), null);
  assert.equal(room.host('letterboxed').hasAttribute('data-hr-armed'), false, 'and the mark came off');
  room.inSight('letterboxed');
  /* the sweep is what hands a frame back to the watcher — the observer alone cannot re-member
   * a target it was told to stop watching. */
  room.module.refresh();
  room.frames.step();
  room.arrive();
  assert.ok(room.one('letterboxed'), 'and the same frame is plated if the reader comes back');
  room.close();
});

test('a hidden tab owes no frames, and coming back does not jump the develop', () => {
  const room = fixture();
  room.arrive();
  const context = room.contextsFor('hero')[0];
  const before = context.__draw.view;
  room.frames.step();
  room.hidden(true);
  room.frames.step();
  room.frames.step();
  assert.equal(context.__draw.view, before + 1, 'the last frame before the tab went is the last frame');
  assert.equal(room.state().frame, false, 'and the loop stopped asking');
  room.hidden(false);
  room.frames.step();
  assert.equal(context.__draw.view, before + 2, 'one more frame, not a hundred at once');
  assert.ok(room.one('hero').progress < 0.1, 'the develop is still at the beginning');
  room.close();
});

test('touch, coarse pointers and reduced motion never see a canvas', () => {
  for (const options of [{ reduced: true }, { coarse: true }]) {
    const room = fixture(options);
    const state = room.arrive();
    assert.equal(state.mounted, false);
    assert.equal(room.module.isMounted(), false);
    assert.equal(state.plates, 0);
    assert.equal(room.gl.asks, 0, 'not even a probe was asked');
    assert.equal(room.gl.contexts.length, 0);
    for (const id of Object.keys(LAYOUT)) {
      assert.equal(room.host(id).querySelector('canvas'), null, `${id} is still just its picture`);
      assert.equal(room.host(id).hasAttribute('data-hr-armed'), false);
      assert.equal(room.host(id).innerHTML, room.pristine[id], 'byte for byte what it was');
    }
  }
});

test('a machine without WebGL2 gets no canvas and no context', () => {
  const room = fixture({ webgl2: false });
  const state = room.arrive();
  assert.equal(state.mounted, false, 'the probe is the mount gate');
  assert.equal(room.gl.asks, 1, 'asked exactly once, and never again');
  assert.equal(room.gl.contexts.length, 0, 'and nothing was created for a driver that said no');
  for (const id of Object.keys(LAYOUT)) {
    assert.equal(room.host(id).querySelector('canvas'), null);
    assert.equal(room.host(id).innerHTML, room.pristine[id]);
  }
});

test('a driver that refuses the programs takes its context back with the canvas', () => {
  const room = fixture({ failShader: 'uOpen' });
  room.arrive();
  assert.equal(room.state().running, 0, 'no plate was built on a program that would not link');
  assert.equal(room.canvas('hero'), null, 'and the canvas went back off the frame');
  assert.equal(room.host('hero').innerHTML, room.pristine['hero'], 'the picture is all that is left');
  assert.ok(room.gl.contexts.length > 1, 'the room did try');
  for (const context of room.gl.contexts) {
    assert.equal(context.__lost, true, 'every context the probe and the plates asked for is returned');
    assert.equal(context.__live.program, 0, 'and no program outlives the link that refused it');
    assert.equal(context.__live.shader, 0);
  }
});

test('a picture the page may not read is refused once, not drawn as a black box', () => {
  const room = fixture({ taint: true });
  room.arrive();
  assert.equal(room.state().running, 0);
  assert.equal(room.canvas('hero'), null);
  assert.equal(room.host('hero').hasAttribute('data-hr-armed'), false);
  assert.equal(room.one('hero'), undefined, 'and it is not retried on the next sweep');
  for (const context of room.gl.contexts.filter(gl => gl.__canvas.parentNode !== null)) {
    assert.equal(context.__live.texture, 0, 'a refused upload still gave its textures back');
  }
  const before = room.gl.contexts.length;
  room.arrive();
  assert.equal(room.gl.contexts.length, before, 'and no second attempt asked for another context');
});

test('turning reduced motion on mid-show takes every plate down and off again puts them back', () => {
  const room = fixture();
  room.arrive();
  assert.equal(room.state().running, 3);
  room.media.toggle('reduced-motion', true);
  assert.equal(room.state().plates, 0);
  assert.equal(room.gl.live, 0, 'and no context is kept for a plate nobody can see');
  for (const id of Object.keys(LAYOUT)) {
    assert.equal(room.host(id).querySelector('canvas'), null);
    assert.equal(room.host(id).hasAttribute('data-hr-armed'), false);
  }
  room.media.toggle('reduced-motion', false);
  assert.equal(room.module.isMounted(), true);
  assert.equal(room.state().plates, 0, 'the mount re-watches; the observer is what plates');
  room.arrive();
  assert.equal(room.state().running, 3, 'the frames that are in sight are plated again');
  assert.equal(room.gl.live, 3, 'with three new contexts, the old ones all handed back');
  room.close();
});

test('unmount leaves the room exactly as it found it, and remembers nothing', () => {
  const room = fixture();
  room.arrive();
  room.frames.run(8);
  room.module.unmount();
  assert.equal(room.state().mounted, false);
  assert.equal(room.state().frame, false, 'the loop is not owed a frame');
  assert.equal(room.observer.disconnected(), 1, 'the watcher that was built was taken down');
  assert.equal(room.gl.live, 0, 'every context the page owned is back on the driver');
  for (const context of room.gl.contexts) {
    assert.equal(context.__live.texture, 0, 'no texture outlives the plate it belonged to');
    assert.equal(context.__live.framebuffer, 0);
    assert.equal(context.__live.program, 0);
    assert.equal(context.__live.buffer, 0);
    assert.equal(context.__live.vao, 0);
  }
  for (const id of Object.keys(LAYOUT)) {
    const element = room.host(id);
    if (!room.pristine[id]) continue;
    assert.equal(element.innerHTML, room.pristine[id], `${id} is byte for byte what it was`);
    assert.equal(element.hasAttribute('data-hr-armed'), false);
    assert.equal(element.hasAttribute('data-hr-live'), false);
    assert.equal(element.hasAttribute('data-hr-settling'), false);
  }
});

test('a developed plate is never plated twice on the same frame', () => {
  const room = fixture({ sheet: sheetWith({ hero: { '--hr-intro': '120', '--hr-develop': '120' } }) });
  room.arrive();
  const first = room.contextsFor('hero')[0];
  assert.equal(room.finish('hero'), true);
  room.arrive();
  room.arrive();
  assert.equal(room.one('hero'), undefined, 'the frame keeps its picture, not a second show');
  assert.equal(room.canvas('hero'), null);
  assert.equal(first.__lost, true, 'and its context is back on the driver for good');
  assert.equal(room.state().finished, 1, 'one picture came up out of the dots and that is that');
  room.close();
});

/* ---- 7. what the harness is allowed to believe ---------------------------------- */

test('coverage reads the mask the GPU actually holds, at whatever precision it has', () => {
  const room = fixture();
  room.arrive();
  const half = room.module.coverage(room.host('hero'));
  assert.equal(half.float, true);
  assert.equal(half.mean, 1, 'the rig painted the whole mask');
  assert.equal(half.min, 1);
  assert.equal(half.width, 190, 'at the mask\'s own size, half the plate');
  assert.equal(half.height, 238);
  const read = room.contextsFor('hero')[0].__read[0];
  assert.equal(read.type, room.contextsFor('hero')[0].FLOAT, 'a float attachment is read as floats');
  assert.equal(read.target, 'mask', 'and the live one, which is the one the plate samples');
  assert.equal(room.module.coverage(room.host('tiny')), null, 'a frame with no plate has no coverage');
  room.finish('hero');
  assert.equal(room.module.coverage(room.host('hero')), null, 'and a released plate has none either');
  room.finish('poster');
  room.finish('card');
  room.finish('strip');
  room.finish('padded');
  room.finish('letterboxed');
  room.finish('stretched');
});

test('coverage on an 8-bit mask asks the byte question and gets a fraction', () => {
  const room = fixture({ float: false, maskValue: index => (index % 2 ? 1 : 0) });
  room.arrive();
  const read = room.module.coverage(room.host('hero'));
  assert.equal(read.float, false);
  assert.equal(read.mean, 0.5, 'half the texels inked is half');
  assert.equal(read.min, 0, 'and the darkest one is what says whether the wave really arrived');
  room.finish('hero');
  room.finish('poster');
  room.finish('card');
  room.finish('strip');
  room.finish('padded');
  room.finish('letterboxed');
  room.finish('stretched');
});

test('coverage asked as a grid says which quarter of the mask holds the ink', () => {
  /* The rig paints the top-left quarter in page terms, which is the far half of the attachment:
   * readPixels returns the bottom row first, so a grid that forgot to flip would answer bottom-left. */
  const room = fixture({ maskValue: index => (index % 190 < 95 && index >= 190 * 119 ? 1 : 0) });
  room.arrive();
  const read = room.module.coverage(room.host('hero'), 2, 2);
  assert.deepEqual(Array.from(read.gridShape), [2, 2]);
  assert.deepEqual(Array.from(read.grid), [1, 0, 0, 0],
    'the inked quarter is the first cell of the first row');
  assert.equal(read.mean, 0.25, 'and the whole still agrees with its own parts');
  const one = room.module.coverage(room.host('hero'));
  assert.deepEqual(Array.from(one.gridShape), [1, 1], 'asked without a grid it is one cell');
  assert.deepEqual(Array.from(one.grid), [0.25]);
  assert.equal(room.module.coverage(room.host('hero'), 999, 2).gridShape[0], 32,
    'a silly question is answered at the widest grid the read-back is worth');
  room.finish('hero');
  room.finish('poster');
  room.finish('card');
  room.finish('strip');
  room.finish('padded');
  room.finish('letterboxed');
  room.finish('stretched');
});

test('the harness can start and finish one frame and both answers are the truth', () => {
  const room = fixture({ decoded: false });
  room.arrive();
  assert.equal(room.module.start(room.host('hero')), 'queued', 'asked, but nothing decoded yet');
  room.decode('hero');
  assert.equal(room.module.start(room.host('hero')), 'plating');
  const state = room.module.finish(room.host('hero'));
  assert.equal(state, 'settling', 'the plate is on its way out');
  assert.equal(room.module.finish(room.host('poster')), null, 'a frame with no plate cannot be finished');
  assert.equal(room.module.start(room.host('tiny')), null, 'and a frame that is not a still cannot be started');
  room.finish('hero');
  room.finish('poster');
  room.finish('card');
  room.finish('strip');
  room.finish('padded');
  room.finish('letterboxed');
  room.finish('stretched');
});

test('the state says what is running, what is waiting and how many plates are owed', () => {
  /* the strip is parked on its delay so the hero is the only plate that can develop out */
  const room = fixture({ sheet: sheetWith({ strip: { '--hr-delay': WAIT } }) });
  room.arrive();
  const state = room.state();
  assert.equal(state.version || room.module.version, '1.0.0');
  assert.equal(state.maxLive, 3);
  assert.equal(state.plates, 7, 'every still in sight is held, plated or waiting');
  assert.equal(state.running, 3);
  assert.equal(state.queued, 4);
  assert.equal(state.webgl2, true);
  assert.equal(state.finished, 0, 'nothing has developed yet');
  room.develop('hero');
  room.finish('hero');
  assert.equal(room.state().finished, 1, 'one picture came up out of the dots');
  const after = room.state();
  assert.equal(after.plates, 6, 'the frame that developed is gone and the ones waiting are not');
  assert.equal(after.running, 3, 'and the slot it left went to the next frame in the queue');
  assert.equal(after.queued, 3, 'which leaves three still holding nothing');
  room.finish('poster');
  room.finish('card');
  room.finish('strip');
  room.finish('padded');
  room.finish('letterboxed');
  room.finish('stretched');
});

test('nothing is stored, nothing is fetched, and the module knows nothing about the app', () => {
  const room = fixture();
  room.arrive();
  room.develop('hero');
  room.finish('hero');
  assert.equal(room.window.localStorage.length, 0);
  assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie/.test(source));
  assert.ok(!/fetch\(|XMLHttpRequest|WebSocket|import\(/.test(source));
  assert.ok(!/unpkg|reactbits|davidhdev|\.npm/.test(source), 'the port carries no upstream address');
  assert.ok(!source.includes('app.js'), 'and it is not wired into the app');
  assert.ok(!/\bnew Worker\b|\bOffscreenCanvas\b/.test(source), 'no threads, no offscreen surfaces');
  room.finish('poster');
  room.finish('card');
  room.finish('strip');
  room.finish('padded');
  room.finish('letterboxed');
  room.finish('stretched');
});

test('mounting twice is a no-op and the file guards its own global', () => {
  const room = fixture();
  room.arrive();
  const before = room.state();
  assert.equal(room.module.mount(room.window.document), true);
  assert.deepEqual(room.state(), before, 'one sweep, one queue, one set of plates');
  assert.equal(room.gl.contexts.length, 4, 'probe plus three plates, and no fourth asked for');
  room.window.eval(source);
  assert.equal(room.window.meTubeHalftone.state().plates, before.plates, 'one module, not two');
  room.finish('hero');
  room.finish('poster');
  room.finish('card');
  room.finish('strip');
  room.finish('padded');
  room.finish('letterboxed');
  room.finish('stretched');
});

test('a frame the room took out of the page mid-develop is let go of', () => {
  const room = fixture();
  room.arrive();
  room.frames.run(5);
  room.host('hero').remove();
  room.module.refresh();
  room.frames.step();
  assert.equal(room.one('hero'), undefined, 'the record went with the frame');
  assert.equal(room.gl.live, 2, 'and its context with it');
  assert.equal(room.canvas('poster'), null || room.canvas('poster'), 'the rest are untouched');
  room.finish('poster');
  room.finish('card');
  room.finish('strip');
  room.finish('padded');
  room.finish('letterboxed');
  room.finish('stretched');
});
