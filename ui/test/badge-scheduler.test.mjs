import test from 'node:test';
import assert from 'node:assert/strict';

import { createBadgeScheduler } from '../src/badge/badge-scheduler.mjs';

function createClockHarness() {
  let time = 1000;
  let nextId = 1;
  const queue = new Map();
  return {
    now: () => time,
    advance(ms) { time += ms; },
    raf(cb) {
      const id = nextId++;
      queue.set(id, cb);
      return id;
    },
    cancelRaf(id) {
      queue.delete(id);
    },
    tickNext() {
      const first = queue.entries().next();
      if (first.done) return false;
      const [id, cb] = first.value;
      queue.delete(id);
      cb(time);
      return true;
    },
    pendingCount: () => queue.size
  };
}

test('badge scheduler enforces >=7.5ms draw guard, tracks activeFrameCount, and settles at rest', () => {
  const clock = createClockHarness();
  let steps = 0;
  let renders = 0;
  let shouldRest = false;

  const scheduler = createBadgeScheduler({
    now: clock.now,
    raf: clock.raf,
    cancelRaf: clock.cancelRaf,
    onStep() {
      steps += 1;
      return { resting: shouldRest };
    },
    onRender() {
      renders += 1;
    }
  });

  scheduler.wake();
  assert.equal(scheduler.getDiagnostics().activeFrameCount, 1);

  clock.tickNext();
  assert.equal(steps, 1);
  assert.equal(renders, 1);
  assert.equal(scheduler.getDiagnostics().activeFrameCount, 1);

  // 240Hz interval (4.17ms) skipped cleanly, 120Hz (8.34ms) proceeds
  clock.advance(4.17);
  clock.tickNext();
  assert.equal(scheduler.getDiagnostics().skippedDrawCount, 1);
  assert.equal(renders, 1);

  clock.advance(4.17);
  clock.tickNext();
  assert.equal(renders, 2);

  shouldRest = true;
  clock.advance(16);
  clock.tickNext();
  assert.equal(clock.pendingCount(), 0);
  assert.equal(scheduler.getDiagnostics().activeFrameCount, 0);
  assert.equal(scheduler.getDiagnostics().resting, true);
});

test('badge scheduler suspends hidden/blurred/reduced-motion/context-lost and refuses stale ticks after dispose', () => {
  const clock = createClockHarness();
  let renders = 0;
  const suspends = [];

  const scheduler = createBadgeScheduler({
    now: clock.now,
    raf: clock.raf,
    cancelRaf: clock.cancelRaf,
    onStep: () => ({ resting: false }),
    onRender: () => { renders += 1; },
    onSuspend: reason => suspends.push(reason)
  });

  scheduler.wake();
  assert.equal(clock.pendingCount(), 1);

  scheduler.setEnvironment({ blurred: true });
  assert.equal(clock.pendingCount(), 0);
  assert.equal(scheduler.getDiagnostics().activeFrameCount, 0);
  assert.equal(suspends.at(-1), 'blurred');
  assert.equal(renders, 1, 'blur triggers one static paint cleanly');

  scheduler.setEnvironment({ blurred: false });
  assert.equal(clock.pendingCount(), 1);

  scheduler.setEnvironment({ pageVisible: false });
  assert.equal(clock.pendingCount(), 0);
  assert.equal(suspends.at(-1), 'hidden');

  scheduler.setEnvironment({ pageVisible: true, reducedMotion: true });
  assert.equal(clock.pendingCount(), 0);
  assert.equal(suspends.at(-1), 'reduced-motion');

  scheduler.setEnvironment({ contextLost: true });
  assert.equal(scheduler.getDiagnostics().state, 'lost');

  scheduler.dispose();
  assert.equal(scheduler.getDiagnostics().state, 'disposed');
  scheduler.wake();
  assert.equal(clock.pendingCount(), 0);
});
