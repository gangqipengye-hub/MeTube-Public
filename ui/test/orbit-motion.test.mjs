import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOrbitMotionController } from '../src/orbit/orbit-motion.mjs';
import { normalizeOrbitConfig } from '../src/orbit/orbit-layout.mjs';

function makeClock() {
  let t = 1000;
  let id = 0;
  const cbs = new Map();
  return {
    now: () => t,
    raf: cb => { const k = ++id; cbs.set(k, cb); return k; },
    cancelRaf: k => cbs.delete(k),
    activeCount: () => cbs.size,
    advance(dtMs) {
      t += dtMs;
      const list = [...cbs.entries()];
      cbs.clear();
      for (const [, cb] of list) cb(t);
    }
  };
}

test('orbit motion keeps phase identical across 60Hz, 120Hz, 144Hz, 240Hz elapsed-time simulations', () => {
  const results = [];
  for (const hz of [60, 120, 144, 240]) {
    const clock = makeClock();
    const cfg = normalizeOrbitConfig({ duration: 54, intro: false });
    const ctrl = createOrbitMotionController({
      getConfig: () => cfg,
      now: clock.now,
      raf: clock.raf,
      cancelRaf: clock.cancelRaf
    });
    ctrl.wake();
    const frameMs = 1000 / hz;
    const totalFrames = Math.round(5400 / frameMs);
    for (let i = 0; i < totalFrames; i++) clock.advance(frameMs);
    results.push({ hz, phase: ctrl.getPhase() });
    ctrl.destroy();
    assert.equal(clock.activeCount(), 0);
  }
  const expected = 5.4 / 54;
  for (const r of results) {
    assert.ok(Math.abs(r.phase - expected) < 0.005, `${r.hz}Hz drifted: ${r.phase} vs ${expected}`);
  }
});

test('orbit motion pauses cleanly without time jumps on hidden, paused modal, reduced-motion, offscreen, and hover', () => {
  const clock = makeClock();
  const cfg = normalizeOrbitConfig({ duration: 54, hoverSpeed: 0.28, intro: false });
  const ctrl = createOrbitMotionController({
    getConfig: () => cfg,
    now: clock.now,
    raf: clock.raf,
    cancelRaf: clock.cancelRaf
  });
  ctrl.wake();
  clock.advance(16);
  clock.advance(100);
  const phaseBeforeHide = ctrl.getPhase();

  // Hidden tab stops rAF immediately and discards elapsed hidden duration on resume
  ctrl.setEnvironment({ hidden: true });
  assert.equal(ctrl.isActive(), false);
  assert.equal(clock.activeCount(), 0);
  clock.advance(60000);
  assert.equal(ctrl.getPhase(), phaseBeforeHide);

  ctrl.setEnvironment({ hidden: false });
  assert.equal(ctrl.isActive(), true);
  clock.advance(16);
  assert.ok(Math.abs(ctrl.getPhase() - phaseBeforeHide) < 0.002, 'no jump after hidden wake');

  // Offscreen stops rAF
  ctrl.setEnvironment({ visible: false });
  assert.equal(clock.activeCount(), 0);
  ctrl.setEnvironment({ visible: true });
  assert.equal(ctrl.isActive(), true);

  // Modal pause slows/halts without accumulating rAF forever once settled
  cfg.paused = true;
  ctrl.wake();
  assert.equal(clock.activeCount(), 0, 'paused config halts continuous rAF');

  cfg.paused = false;
  ctrl.setEnvironment({ reduced: true });
  assert.equal(clock.activeCount(), 0);
  ctrl.seekByDelta(0.25);
  assert.equal(clock.activeCount(), 0, 'reduced-motion seek settles synchronously without rAF');
  ctrl.destroy();
  assert.equal(clock.activeCount(), 0);
});
