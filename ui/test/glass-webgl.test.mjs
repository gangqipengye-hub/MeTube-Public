import test from 'node:test';
import assert from 'node:assert/strict';

import { createGlassWebGLRenderer } from '../src/glass/glass-webgl.mjs';

function createMockWebGLCanvas({
  failCompileAt = 0,
  failLink = false,
  failTexUpload = false
} = {}) {
  const counts = {
    shadersCreated: 0,
    shadersDeleted: 0,
    programsCreated: 0,
    programsDeleted: 0,
    buffersCreated: 0,
    buffersDeleted: 0,
    vaosCreated: 0,
    vaosDeleted: 0,
    texturesCreated: 0,
    texturesDeleted: 0,
    texImage2DCalls: 0,
    drawArraysCalls: 0
  };
  let lost = false;
  let compileSeq = 0;
  const listeners = new Map();

  const gl = {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    ARRAY_BUFFER: 0x8892,
    STATIC_DRAW: 0x88e4,
    FLOAT: 0x1406,
    TEXTURE_2D: 0x0de1,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    CLAMP_TO_EDGE: 0x812f,
    LINEAR: 0x2601,
    UNPACK_FLIP_Y_WEBGL: 0x9240,
    RGBA: 0x1908,
    UNSIGNED_BYTE: 0x1401,
    COLOR_BUFFER_BIT: 0x4000,
    TEXTURE0: 0x84c0,
    TRIANGLE_STRIP: 0x0005,

    isContextLost: () => lost,
    createShader() {
      counts.shadersCreated += 1;
      return { id: counts.shadersCreated };
    },
    shaderSource() {},
    compileShader(shader) {
      compileSeq += 1;
      shader.ok = compileSeq !== failCompileAt;
    },
    getShaderParameter(shader, param) {
      return param === gl.COMPILE_STATUS ? shader.ok : true;
    },
    getShaderInfoLog() { return 'mock compile failure'; },
    deleteShader(shader) {
      if (shader && !shader.deleted) {
        shader.deleted = true;
        counts.shadersDeleted += 1;
      }
    },
    createProgram() {
      counts.programsCreated += 1;
      return { id: counts.programsCreated };
    },
    attachShader() {},
    detachShader() {},
    linkProgram(program) {
      program.ok = !failLink;
    },
    getProgramParameter(program, param) {
      return param === gl.LINK_STATUS ? program.ok : true;
    },
    getProgramInfoLog() { return 'mock link failure'; },
    deleteProgram(program) {
      if (program && !program.deleted) {
        program.deleted = true;
        counts.programsDeleted += 1;
      }
    },
    createVertexArray() {
      counts.vaosCreated += 1;
      return { id: counts.vaosCreated };
    },
    deleteVertexArray(vao) {
      if (vao && !vao.deleted) {
        vao.deleted = true;
        counts.vaosDeleted += 1;
      }
    },
    bindVertexArray() {},
    createBuffer() {
      counts.buffersCreated += 1;
      return { id: counts.buffersCreated };
    },
    deleteBuffer(buf) {
      if (buf && !buf.deleted) {
        buf.deleted = true;
        counts.buffersDeleted += 1;
      }
    },
    bindBuffer() {},
    bufferData() {},
    enableVertexAttribArray() {},
    vertexAttribPointer() {},
    createTexture() {
      counts.texturesCreated += 1;
      return { id: counts.texturesCreated };
    },
    deleteTexture(tex) {
      if (tex && !tex.deleted) {
        tex.deleted = true;
        counts.texturesDeleted += 1;
      }
    },
    bindTexture() {},
    texParameteri() {},
    pixelStorei() {},
    texImage2D() {
      if (failTexUpload) throw new Error('tainted canvas error');
      counts.texImage2DCalls += 1;
    },
    getUniformLocation(_prog, name) { return { name }; },
    viewport() {},
    clearColor() {},
    clear() {},
    useProgram() {},
    activeTexture() {},
    uniform1i() {},
    uniform1f() {},
    uniform2f() {},
    uniform3f() {},
    drawArrays() { counts.drawArraysCalls += 1; }
  };

  const canvas = {
    width: 0,
    height: 0,
    getContext(kind) {
      return kind === 'webgl2' ? gl : null;
    },
    addEventListener(name, fn) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(fn);
    },
    removeEventListener(name, fn) {
      listeners.get(name)?.delete(fn);
    },
    trigger(name, event = {}) {
      if (name === 'webglcontextlost') lost = true;
      if (name === 'webglcontextrestored') lost = false;
      for (const fn of listeners.get(name) || []) fn(event);
    }
  };

  return { canvas, counts };
}

test('createGlassWebGLRenderer cleans up shaders and fails cleanly on compile/link errors', () => {
  for (const cfg of [{ failCompileAt: 1 }, { failCompileAt: 2 }, { failLink: true }]) {
    const statuses = [];
    const { canvas, counts } = createMockWebGLCanvas(cfg);
    const renderer = createGlassWebGLRenderer(canvas, {
      onStatusChange: state => statuses.push(state)
    });
    assert.equal(renderer, null);
    assert.ok(statuses.includes('failed'));
    assert.equal(counts.shadersCreated, counts.shadersDeleted);
    assert.equal(counts.programsCreated, counts.programsDeleted);
  }
});

test('renderer deduplicates static backdrop uploads and handles context loss/restoration without leaks', () => {
  const statuses = [];
  const { canvas, counts } = createMockWebGLCanvas();
  const renderer = createGlassWebGLRenderer(canvas, {
    onStatusChange: state => statuses.push(state)
  });
  assert.ok(renderer);

  const imgA = { currentSrc: '/a.webp', complete: true, naturalWidth: 1200, naturalHeight: 800 };
  const imgB = { currentSrc: '/b.webp', complete: true, naturalWidth: 1200, naturalHeight: 800 };

  assert.equal(renderer.uploadSource(imgA, 1), true);
  assert.equal(renderer.uploadSource(imgA, 1), true);
  assert.equal(counts.texImage2DCalls, 1);

  assert.equal(renderer.render({ width: 393, height: 52, pixelWidth: 786, pixelHeight: 104 }), true);
  assert.equal(statuses.at(-1), 'ready');
  assert.equal(counts.drawArraysCalls, 1);

  // Stale generation upload is ignored
  assert.equal(renderer.uploadSource(imgB, 0), false);
  assert.equal(counts.texImage2DCalls, 1);

  // New slide generation uploads once
  assert.equal(renderer.uploadSource(imgB, 2), true);
  assert.equal(counts.texImage2DCalls, 2);

  // Context lost & restored lifecycle
  let prevented = false;
  canvas.trigger('webglcontextlost', { preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(statuses.at(-1), 'lost');
  assert.equal(renderer.render({ width: 393, height: 52, pixelWidth: 786, pixelHeight: 104 }), false);

  canvas.trigger('webglcontextrestored');
  assert.equal(statuses.at(-1), 'pending');
  assert.equal(renderer.uploadSource(imgB, 3), true);
  assert.equal(renderer.render({ width: 393, height: 52, pixelWidth: 786, pixelHeight: 104 }), true);
  assert.equal(statuses.at(-1), 'ready');

  renderer.dispose();
  renderer.dispose();
  assert.equal(counts.shadersCreated, counts.shadersDeleted);
  assert.equal(counts.programsCreated, counts.programsDeleted);
  assert.equal(counts.vaosCreated, counts.vaosDeleted);
  assert.equal(counts.buffersCreated, counts.buffersDeleted);
  assert.equal(counts.texturesCreated, counts.texturesDeleted);
});

test('renderer reports failed cleanly when texImage2D throws and leaves zero leaks on dispose', () => {
  const statuses = [];
  const { canvas, counts } = createMockWebGLCanvas({ failTexUpload: true });
  const renderer = createGlassWebGLRenderer(canvas, {
    onStatusChange: state => statuses.push(state)
  });
  assert.ok(renderer);
  const badImg = { currentSrc: '/tainted.png', complete: true, naturalWidth: 800, naturalHeight: 600 };
  assert.equal(renderer.uploadSource(badImg, 1), false);
  assert.equal(statuses.at(-1), 'failed');
  assert.equal(renderer.getDiagnostics().hasTexture, false);
  renderer.dispose();
  assert.equal(counts.texturesCreated, counts.texturesDeleted);
  assert.equal(counts.programsCreated, counts.programsDeleted);
});
