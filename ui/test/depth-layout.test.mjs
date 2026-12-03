import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeIndex,
  wrapContinuousPos,
  shortestSignedDistance,
  resolveTargetPosition,
  computeResponsiveScale,
  normalizeCarouselConfig,
  computeCardLayout
} from '../src/depth/depth-layout.mjs';

test('normalizeIndex handles 0, 1, 2, 30, 100 cards in loop and non-loop modes', () => {
  assert.equal(normalizeIndex(4, 0, true), 0);
  assert.equal(normalizeIndex(-3, 0, false), 0);
  assert.equal(normalizeIndex(5, 1, true), 0);
  assert.equal(normalizeIndex(-1, 2, true), 1);
  assert.equal(normalizeIndex(2, 2, true), 0);
  assert.equal(normalizeIndex(31, 30, true), 1);
  assert.equal(normalizeIndex(-1, 100, true), 99);
  assert.equal(normalizeIndex(-5, 10, false), 0);
  assert.equal(normalizeIndex(99, 10, false), 9);
  assert.equal(normalizeIndex(Number.NaN, 10, true), 0);
});

test('shortestSignedDistance and resolveTargetPosition pick minimal cyclic deltas', () => {
  assert.equal(shortestSignedDistance(0, 9, 10, true), 1);
  assert.equal(shortestSignedDistance(9, 0, 10, true), -1);
  assert.equal(shortestSignedDistance(1, 0, 2, true), 1);
  assert.equal(resolveTargetPosition(9, 0, 10, true).targetPos, 10);
  assert.equal(resolveTargetPosition(0, 9, 10, true).targetPos, -1);
  assert.deepEqual(resolveTargetPosition(0, 99, 5, false), { index: 4, targetPos: 4 });
  assert.equal(wrapContinuousPos(-0.25, 4, true), 3.75);
  assert.equal(wrapContinuousPos(-0.25, 4, false), 0);
  assert.equal(wrapContinuousPos(5.2, 4, false), 3);
});

test('computeCardLayout matches MeTube depth rail metrics and guards hidden & non-finite inputs', () => {
  const cfg = normalizeCarouselConfig({
    count: 5,
    depth: 220,
    spread: 90,
    tilt: 22,
    tiltDirection: 'right',
    visibleCards: 4,
    falloff: 0.2,
    blur: 6,
    loop: true
  });

  const active = computeCardLayout(0, 0, cfg, 1);
  assert.equal(active.interactive, true);
  assert.equal(active.styles.opacity, '1.000');
  assert.equal(active.styles.pointerEvents, 'auto');
  assert.equal(active.styles.zIndex, '2000');
  assert.equal(active.styles.tintOpacity, '0.000');

  const second = computeCardLayout(1, 0, cfg, 1);
  assert.equal(second.styles.transform, 'translate(-50%, -50%) scale(1) translateX(90.00px) translateZ(-220.00px) rotateY(22.000deg)');
  assert.equal(second.styles.filter, 'brightness(0.800) blur(1.50px)');
  assert.equal(second.styles.pointerEvents, 'auto');

  const leftEdge = computeCardLayout(4, 0, cfg, 1);
  assert.equal(leftEdge.d, -1);
  assert.equal(leftEdge.styles.opacity, '0.000');
  assert.equal(leftEdge.styles.pointerEvents, 'none');

  const hugeCfg = normalizeCarouselConfig({
    count: 100,
    depth: Number.NaN,
    spread: Number.POSITIVE_INFINITY,
    tilt: undefined,
    visibleCards: -3,
    blur: -2,
    tiltDirection: 'left'
  });
  const far = computeCardLayout(20, 0, hugeCfg, 0.75);
  assert.equal(far.shown, false);
  assert.equal(far.styles.opacity, '0.000');
  assert.equal(far.styles.pointerEvents, 'none');
  assert.ok(!far.styles.transform.includes('NaN'));
  assert.ok(!far.styles.filter.includes('NaN'));
});

test('computeResponsiveScale shrinks smoothly for narrow viewports and ignores non-positive widths', () => {
  assert.equal(computeResponsiveScale(0, 480, 90), 1);
  assert.equal(computeResponsiveScale(1200, 480, 90), 1);
  assert.equal(computeResponsiveScale(390, 480, 90), 0.5);
  assert.equal(computeResponsiveScale(100, 480, 90), 0.4);
});
