import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startDepthMotion } from '../src/depth/depth-motion.mjs';

function makeClock() {
  let time = 1000;
  let nextId = 0;
  const callbacks = new Map();
  return {
    now: () => time,
    raf: cb => {
      const id = ++nextId;
      callbacks.set(id, cb);
      return id;
    },
    cancelRaf: id => callbacks.delete(id),
    activeCount: () => callbacks.size,
    step(dtMs) {
      time += dtMs;
      const pending = [...callbacks.entries()];
      callbacks.clear();
      for (const [, cb] of pending) cb(time);
    }
  };
}

for (const hz of [60, 120, 144, 240]) {
  test(`duration-based easing completes cleanly at ${hz}Hz independent of frame count`, () => {
    const clock = makeClock();
    const values = [];
    let completed = 0;
    const handle = startDepthMotion({
      from: 0,
      to: 3,
      durationMs: 700,
      now: clock.now,
      raf: clock.raf,
      cancelRaf: clock.cancelRaf,
      onUpdate: v => values.push(v),
      onComplete: v => { completed++; assert.equal(v, 3); }
    });

    assert.equal(handle.isActive(), true);
    assert.equal(clock.activeCount(), 1);
    const frameMs = 1000 / hz;
    let steps = 0;
    while (clock.activeCount() > 0 && steps < 500) {
      clock.step(frameMs);
      steps++;
    }

    assert.equal(completed, 1);
    assert.equal(handle.isActive(), false);
    assert.equal(clock.activeCount(), 0, 'idle motion schedules zero rAF after settle');
    assert.equal(values.at(-1), 3);
    assert.ok(values.every((v, i) => i === 0 || v >= values[i - 1] - 1e-9), 'monotonic progress');
  });
}

test('interruptions, snap, reduced-motion, and hidden tab cancel all pending rAF immediately', () => {
  const clock = makeClock();
  let lastVal = -1;
  let doneCount = 0;
  const first = startDepthMotion({
    from: 0,
    to: 2,
    durationMs: 700,
    now: clock.now,
    raf: clock.raf,
    cancelRaf: clock.cancelRaf,
    onUpdate: v => { lastVal = v; },
    onComplete: () => { doneCount++; }
  });
  clock.step(100);
  const midVal = lastVal;
  assert.ok(midVal > 0 && midVal < 2);
  first.cancel();
  assert.equal(clock.activeCount(), 0);
  assert.equal(doneCount, 0);

  const second = startDepthMotion({
    from: midVal,
    to: 4,
    durationMs: 700,
    now: clock.now,
    raf: clock.raf,
    cancelRaf: clock.cancelRaf,
    onUpdate: v => { lastVal = v; },
    onComplete: () => { doneCount++; }
  });
  clock.step(50);
  second.snap();
  assert.equal(lastVal, 4);
  assert.equal(doneCount, 1);
  assert.equal(clock.activeCount(), 0);

  let reducedDone = 0;
  const instant = startDepthMotion({
    from: 1,
    to: 5,
    durationMs: 700,
    reducedMotion: true,
    now: clock.now,
    raf: clock.raf,
    cancelRaf: clock.cancelRaf,
    onUpdate: v => { lastVal = v; },
    onComplete: () => { reducedDone++; }
  });
  assert.equal(instant.isActive(), false);
  assert.equal(clock.activeCount(), 0);
  assert.equal(lastVal, 5);
  assert.equal(reducedDone, 1);

  let hiddenDone = 0;
  startDepthMotion({
    from: 0,
    to: 2,
    durationMs: 700,
    hidden: true,
    now: clock.now,
    raf: clock.raf,
    cancelRaf: clock.cancelRaf,
    onUpdate: v => { lastVal = v; },
    onComplete: () => { hiddenDone++; }
  });
  assert.equal(clock.activeCount(), 0);
  assert.equal(hiddenDone, 1);
});
