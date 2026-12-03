import test from 'node:test';
import assert from 'node:assert/strict';

import { createGlassScheduler } from '../src/glass/glass-scheduler.mjs';

function createFakeRafHarness() {
  let nextId = 1;
  const queue = new Map();
  let cancelledCount = 0;
  return {
    raf(cb) {
      const id = nextId++;
      queue.set(id, cb);
      return id;
    },
    cancelRaf(id) {
      if (queue.delete(id)) cancelledCount += 1;
    },
    flushAll(ts = 16) {
      const entries = [...queue.entries()];
      queue.clear();
      for (const [, cb] of entries) cb(ts);
    },
    pendingSize() {
      return queue.size;
    },
    cancelledCount() {
      return cancelledCount;
    }
  };
}

test('scheduler coalesces rapid dirty marks into 1 draw and stops completely when static', () => {
  const harness = createFakeRafHarness();
  let frames = 0;
  const scheduler = createGlassScheduler({
    raf: harness.raf,
    cancelRaf: harness.cancelRaf,
    onFrame() {
      frames += 1;
      return false;
    }
  });

  scheduler.markDirty({ bumpGeneration: true });
  scheduler.markDirty();
  scheduler.markDirty();
  assert.equal(harness.pendingSize(), 1);
  assert.equal(scheduler.getState().activeFrameCount, 1);

  harness.flushAll(16);
  assert.equal(frames, 1);
  assert.equal(harness.pendingSize(), 0);
  assert.equal(scheduler.getState().activeFrameCount, 0);
  assert.equal(scheduler.getState().drawCount, 1);
  assert.equal(scheduler.getState().generation, 1);
});

test('scheduler pauses on hidden/offscreen/contextLost, resumes when restored, and settles immediately under reducedMotion', () => {
  const harness = createFakeRafHarness();
  let ticks = 0;
  const scheduler = createGlassScheduler({
    raf: harness.raf,
    cancelRaf: harness.cancelRaf,
    onFrame() {
      ticks += 1;
      return ticks < 3;
    }
  });

  scheduler.markDirty({ animate: true });
  assert.equal(harness.pendingSize(), 1);

  scheduler.setEnvironment({ pageVisible: false });
  assert.equal(harness.pendingSize(), 0);
  assert.equal(harness.cancelledCount(), 1);

  scheduler.setEnvironment({ pageVisible: true });
  assert.equal(harness.pendingSize(), 1);

  scheduler.setEnvironment({ contextLost: true });
  assert.equal(harness.pendingSize(), 0);

  scheduler.setEnvironment({ contextLost: false, reducedMotion: true });
  assert.equal(harness.pendingSize(), 1);
  harness.flushAll(32);
  assert.equal(ticks, 1);
  assert.equal(harness.pendingSize(), 0);
  assert.equal(scheduler.getState().activeFrameCount, 0);
});

test('scheduler disposal drops pending RAF and ignores subsequent marks', () => {
  const harness = createFakeRafHarness();
  let frames = 0;
  const scheduler = createGlassScheduler({
    raf: harness.raf,
    cancelRaf: harness.cancelRaf,
    onFrame() {
      frames += 1;
      return true;
    }
  });

  scheduler.markDirty({ animate: true });
  assert.equal(harness.pendingSize(), 1);
  scheduler.dispose();
  assert.equal(harness.pendingSize(), 0);
  assert.equal(scheduler.markDirty(), false);
  harness.flushAll(48);
  assert.equal(frames, 0);
});
