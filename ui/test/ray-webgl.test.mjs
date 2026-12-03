import test from 'node:test';
import assert from 'node:assert/strict';

import { normalizeLightFieldConfig } from '../src/rays/ray-optics.mjs';
import { createRayWebGLRenderer } from '../src/rays/ray-webgl.mjs';

function createMockRayCanvas({ failCompileAt = 0, failLink = false, failVao = false } = {}) {
  const activePrograms = new Set();
  const activeVaos = new Set();
  const counts = {
    shadersCreated: 0,
    shadersDeleted: 0,
    programsCreated: 0,
    programsDeleted: 0,
    vaosCreated: 0,
    vaosDeleted: 0,
    drawArraysCalls: 0,
    get activePrograms() { return activePrograms.size; },
    get activeVaos() { return activeVaos.size; }
  };
  let lost = false;
  let compileSeq = 0;
  const listeners = new Map();

  const gl = {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    COLOR_BUFFER_BIT: 0x4000,
    TRIANGLES: 0x0004,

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
    getShaderParameter(shader, p) { return p === gl.COMPILE_STATUS ? shader.ok : true; },
    getShaderInfoLog() { return 'compile fail'; },
    deleteShader(shader) {
      if (shader && !shader.deleted) {
        shader.deleted = true;
        counts.shadersDeleted += 1;
      }
    },
    createProgram() {
      counts.programsCreated += 1;
      const p = { id: counts.programsCreated };
      activePrograms.add(p);
      return p;
    },
    attachShader() {},
    detachShader() {},
    linkProgram(p) { p.ok = !failLink; },
    getProgramParameter(p, param) { return param === gl.LINK_STATUS ? p.ok : true; },
    getProgramInfoLog() { return 'link fail'; },
    deleteProgram(p) {
      if (p && !p.deleted) {
        p.deleted = true;
        activePrograms.delete(p);
        counts.programsDeleted += 1;
      }
    },
    createVertexArray() {
      if (failVao) return null;
      counts.vaosCreated += 1;
      const v = { id: counts.vaosCreated };
      activeVaos.add(v);
      return v;
    },
    deleteVertexArray(v) {
      if (v && !v.deleted) {
        v.deleted = true;
        activeVaos.delete(v);
        counts.vaosDeleted += 1;
      }
    },
    bindVertexArray() {},
    getUniformLocation(_p, name) { return { name }; },
    viewport() {},
    clearColor() {},
    clear() {},
    useProgram() {},
    uniform1f() {},
    uniform2f() {},
    uniform3f() {},
    drawArrays() { counts.drawArraysCalls += 1; }
  };

  const canvas = {
    width: 0,
    height: 0,
    getContext(type) { return type === 'webgl2' ? gl : null; },
    addEventListener(name, fn) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(fn);
    },
    removeEventListener(name, fn) { listeners.get(name)?.delete(fn); },
    trigger(name, e = {}) {
      if (name === 'webglcontextlost') {
        lost = true;
        activePrograms.clear();
        activeVaos.clear();
      }
      if (name === 'webglcontextrestored') lost = false;
      for (const fn of listeners.get(name) || []) fn(e);
    }
  };

  return { canvas, counts };
}

test('createRayWebGLRenderer frees shaders/programs cleanly on compile, link, or VAO errors', () => {
  for (const cfg of [{ failCompileAt: 1 }, { failCompileAt: 2 }, { failLink: true }, { failVao: true }]) {
    const errors = [];
    const { canvas, counts } = createMockRayCanvas(cfg);
    const renderer = createRayWebGLRenderer(canvas, { onInitFailed: reason => errors.push(reason) });
    assert.equal(renderer, null);
    assert.equal(errors.length, 1);
    assert.equal(counts.shadersCreated, counts.shadersDeleted);
    assert.equal(counts.programsCreated, counts.programsDeleted);
    assert.equal(counts.vaosCreated, counts.vaosDeleted);
  }
});

test('ray renderer handles renderFrame, webglcontextlost, webglcontextrestored, and idempotent dispose', () => {
  let lostCount = 0;
  let restoredCount = 0;
  const { canvas, counts } = createMockRayCanvas();
  const renderer = createRayWebGLRenderer(canvas, {
    onContextLost: () => { lostCount += 1; },
    onContextRestored: () => { restoredCount += 1; }
  });
  assert.ok(renderer);
  const cfg = normalizeLightFieldConfig({ raysOrigin: 'top-left', raysColor: '#ffd3a0' });

  assert.equal(renderer.renderFrame({ cssWidth: 575, cssHeight: 435, pixelWidth: 575, pixelHeight: 435, cfg }), true);
  assert.equal(counts.drawArraysCalls, 1);

  let prevented = false;
  canvas.trigger('webglcontextlost', { preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(lostCount, 1);
  assert.equal(renderer.renderFrame({ cssWidth: 575, cssHeight: 435, pixelWidth: 575, pixelHeight: 435, cfg }), false);

  canvas.trigger('webglcontextrestored');
  assert.equal(restoredCount, 1);
  assert.equal(renderer.renderFrame({ cssWidth: 575, cssHeight: 435, pixelWidth: 575, pixelHeight: 435, cfg }), true);
  assert.equal(counts.drawArraysCalls, 2);

  renderer.dispose();
  renderer.dispose();
  assert.equal(counts.shadersCreated, counts.shadersDeleted);
  assert.equal(counts.programsCreated, 2);
  assert.equal(counts.programsDeleted, 1);
  assert.equal(counts.vaosCreated, 2);
  assert.equal(counts.vaosDeleted, 1);
  assert.equal(counts.activePrograms, 0);
  assert.equal(counts.activeVaos, 0);
});
