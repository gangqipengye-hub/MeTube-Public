import test from 'node:test';
import assert from 'node:assert/strict';

import { createBadgeResourceRegistry } from '../src/badge/badge-resources.mjs';

function makeDisposable(log, id) {
  return {
    disposed: false,
    dispose() {
      if (this.disposed) throw new Error(`double dispose ${id}`);
      this.disposed = true;
      log.push(id);
    }
  };
}

test('createBadgeResourceRegistry disposes in reverse order and distinguishes intentional context loss', () => {
  const log = [];
  let forceLossCalls = 0;
  let rendererDisposeCalls = 0;
  let removed = false;
  const fakeCanvas = { parentNode: { removeChild() { removed = true; } } };
  const fakeRenderer = {
    domElement: fakeCanvas,
    dispose() { rendererDisposeCalls += 1; },
    forceContextLoss() { forceLossCalls += 1; }
  };

  const registry = createBadgeResourceRegistry();
  registry.setRenderer(fakeRenderer, fakeCanvas);

  const rt = registry.trackTarget(makeDisposable(log, 'rt'));
  const tex1 = registry.trackTexture(makeDisposable(log, 'tex1'));
  const mat1 = registry.trackMaterial(makeDisposable(log, 'mat1'));
  const geo1 = registry.trackGeometry(makeDisposable(log, 'geo1'));
  const geo2 = registry.replaceGeometry(geo1, makeDisposable(log, 'geo2'));

  assert.equal(geo1.disposed, true);
  assert.equal(geo2.disposed, false);
  assert.equal(rt.disposed, false);
  assert.equal(tex1.disposed, false);
  assert.equal(mat1.disposed, false);
  assert.equal(registry.isIntentionalContextLoss(), false);

  registry.disposeAll();
  registry.disposeAll(); // Idempotent second call

  assert.equal(registry.isIntentionalContextLoss(), true);
  assert.equal(registry.isDisposed(), true);
  assert.equal(forceLossCalls, 1);
  assert.equal(rendererDisposeCalls, 1);
  assert.equal(removed, true);
  assert.deepEqual(log, ['geo1', 'geo2', 'mat1', 'tex1', 'rt']);

  const stats = registry.getStats();
  assert.equal(stats.activeEntries, 0);
  assert.equal(stats.geometriesCreated, stats.geometriesDisposed);
  assert.equal(stats.materialsCreated, stats.materialsDisposed);
  assert.equal(stats.texturesCreated, stats.texturesDisposed);
  assert.equal(stats.targetsCreated, stats.targetsDisposed);
});

test('partial initialization failures free every already-allocated resource safely', () => {
  const log = [];
  const registry = createBadgeResourceRegistry();

  try {
    registry.trackTarget(makeDisposable(log, 'pmrem'));
    registry.trackTexture(makeDisposable(log, 'grain'));
    registry.trackMaterial(makeDisposable(log, 'cardMat'));
    throw new Error('simulated geometry failure');
  } catch {
    registry.disposeAll();
  }

  assert.deepEqual(log, ['cardMat', 'grain', 'pmrem']);
  assert.equal(registry.getStats().activeEntries, 0);
});

test('skips forceContextLoss when WebGL context is already lost', () => {
  let forceLossCalls = 0;
  let rendererDisposeCalls = 0;
  const registry = createBadgeResourceRegistry();
  registry.setRenderer({
    getContext: () => ({ isContextLost: () => true }),
    dispose() { rendererDisposeCalls += 1; },
    forceContextLoss() { forceLossCalls += 1; }
  });
  registry.disposeAll();
  assert.equal(rendererDisposeCalls, 1);
  assert.equal(forceLossCalls, 0);
});
