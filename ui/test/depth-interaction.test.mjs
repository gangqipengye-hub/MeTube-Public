import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDragStepPx,
  createDragState,
  stepDragState,
  finishDragTarget,
  computeWheelStep
} from '../src/depth/depth-interaction.mjs';

test('drag state separates micro-taps from drags, clamps non-loop movement, and distinguishes cancel vs release', () => {
  const drag = createDragState({ pointerId: 7, clientX: 500, startPos: 1, now: 100 });
  const micro = stepDragState(drag, 497, 116, { count: 4, loop: true, cardWidth: 480, scale: 1 });
  assert.equal(micro.moved, false);
  assert.equal(finishDragTarget(drag, 1, { count: 4, loop: true, cardWidth: 480, scale: 1 }), null);

  const stepPx = computeDragStepPx(480, 1);
  const moved = stepDragState(drag, 500 - stepPx, 160, { count: 4, loop: true, cardWidth: 480, scale: 1 });
  assert.equal(moved.moved, true);
  assert.equal(moved.justMoved, true);
  assert.equal(Math.round(moved.pos), 2);

  const cancelledTarget = finishDragTarget(drag, 2.3, { count: 4, loop: true, cardWidth: 480, scale: 1, cancelled: true });
  assert.equal(cancelledTarget, 2);

  const flickTarget = finishDragTarget(drag, 2.1, { count: 4, loop: true, cardWidth: 480, scale: 1, cancelled: false });
  assert.ok(flickTarget >= 2);

  const spikeDrag = { ...createDragState({ pointerId: 9, clientX: 500, startPos: 0, now: 100 }), moved: true, v: -320 };
  const clampedTarget = finishDragTarget(spikeDrag, 1.2, { count: 4, loop: true, cardWidth: 480, scale: 1 });
  assert.ok(clampedTarget >= 2 && clampedTarget <= 4, 'extreme velocity spike cannot overspin dozens of turns');

  const boundedDrag = createDragState({ pointerId: 8, clientX: 200, startPos: 0, now: 200 });
  const pullPastStart = stepDragState(boundedDrag, 900, 232, { count: 3, loop: false, cardWidth: 300, scale: 1 });
  assert.equal(pullPastStart.pos, 0, 'non-loop drag stops cleanly at index 0');
});

test('computeWheelStep bounds fast scroll bursts and supports line-mode deltas', () => {
  assert.equal(computeWheelStep(0, 0, 0, 480), 0);
  assert.equal(computeWheelStep(Number.NaN, Number.NaN, 0, 480), 0);
  assert.ok(computeWheelStep(Number.NaN, 120, 0, 480) > 0);
  assert.equal(computeWheelStep(0, 5000, 0, 480), 0.6);
  assert.equal(computeWheelStep(0, -5000, 0, 480), -0.6);
  const lineStep = computeWheelStep(0, 3, 1, 300);
  assert.ok(lineStep > 0 && lineStep < 0.3);
});
