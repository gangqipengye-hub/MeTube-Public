import test from 'node:test';
import assert from 'node:assert/strict';

import { createRayScheduler, DEFAULT_ACTIVE_WINDOW_MS } from '../src/rays/ray-scheduler.mjs';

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

test('ray scheduler enforces >=7.5ms draw throttle at 240Hz without clipping 120Hz or sleeping past window (B21)', () => {
  const clock = createClockHarness();
  const renderedTimes = [];
  const scheduler = createRayScheduler({
    now: clock.now,
    raf: clock.raf,
    cancelRaf: clock.cancelRaf,
    onRender({ timestamp }) {
      renderedTimes.push(timestamp);
      return { keepAnimating: true, settling: false };
    }
  });

  scheduler.wake(DEFAULT_ACTIVE_WINDOW_MS);
  assert.equal(clock.pendingCount(), 1);

  // 240Hz step (~4.17ms): draw 1 at 1000, step at 1004.17 skipped (<7.5ms), draw 2 at 1008.34
  clock.tickNext();
  assert.equal(scheduler.getDiagnostics().activeFrameCount, 1);
  clock.advance(4.17);
  clock.tickNext();
  assert.equal(scheduler.getDiagnostics().activeFrameCount, 1);
  clock.advance(4.17);
  clock.tickNext();
  assert.equal(renderedTimes.length, 2);
  assert.equal(renderedTimes[0], 1000);
  assert.ok(Math.abs(renderedTimes[1] - 1008.34) < 1e-6);
  assert.equal(scheduler.getDiagnostics().skippedDrawCount, 1);

  // 120Hz step (8.33ms > 7.5ms): every tick draws cleanly without 60FPS lock
  clock.advance(8.33);
  clock.tickNext();
  assert.equal(scheduler.getDiagnostics().drawCount, 3);

  // Advance past 3800ms window: scheduler stops rescheduling -> idle activeFrameCount === 0
  clock.advance(4000);
  clock.tickNext();
  assert.equal(clock.pendingCount(), 0);
  assert.equal(scheduler.getDiagnostics().activeFrameCount, 0);
});

test('ray scheduler handles hidden, blurred, reduced-motion, context loss, and disposal safely (B22)', () => {
  const clock = createClockHarness();
  let staticDraws = 0;
  let animDraws = 0;
  const scheduler = createRayScheduler({
    now: clock.now,
    raf: clock.raf,
    cancelRaf: clock.cancelRaf,
    onRender({ staticFrame }) {
      if (staticFrame) staticDraws += 1;
      else animDraws += 1;
      return { keepAnimating: true, settling: false };
    }
  });

  scheduler.wake(DEFAULT_ACTIVE_WINDOW_MS);
  assert.equal(clock.pendingCount(), 1);

  // Blur cancels pending continuous rAF and draws static only on wake
  scheduler.setEnvironment({ blurred: true });
  assert.equal(clock.pendingCount(), 0);
  scheduler.wake(2000);
  assert.equal(staticDraws, 1);
  assert.equal(clock.pendingCount(), 0);

  // Reduced motion: stops rAF, paints single settled frame
  scheduler.setEnvironment({ blurred: false, reducedMotion: true });
  assert.equal(staticDraws, 2);
  assert.equal(clock.pendingCount(), 0);

  // Page hidden blocks painting cleanly; context loss pauses and restore does NOT re-enable while reduced
  scheduler.setEnvironment({ pageVisible: false, contextLost: true });
  scheduler.setEnvironment({ contextLost: false, bumpGeneration: true });
  assert.equal(clock.pendingCount(), 0);
  assert.equal(scheduler.getContextGeneration(), 1);

  // Re-enabling motion + page visible resumes once
  scheduler.setEnvironment({ pageVisible: true, reducedMotion: false });
  assert.equal(clock.pendingCount(), 1);
  clock.tickNext();
  assert.equal(animDraws, 1);

  scheduler.dispose();
  assert.equal(clock.pendingCount(), 0);
  assert.equal(scheduler.getDiagnostics().state, 'disposed');
  scheduler.wake(3800);
  assert.equal(clock.pendingCount(), 0);
});
