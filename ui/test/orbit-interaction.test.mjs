import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createOrbitDragSession,
  stepOrbitDragSession,
  finishOrbitDragSession,
  computeClickToFrontDelta
} from '../src/orbit/orbit-interaction.mjs';
import { buildEllipseOrbitLut, normalizeOrbitConfig } from '../src/orbit/orbit-layout.mjs';

test('orbit drag session yields vertical page scroll, tracks horizontal scrub, and clamps release glide', () => {
  const cfg = normalizeOrbitConfig({ radiusX: 680, radiusY: 190, itemSize: 92, rotation: -4 });
  const lut = buildEllipseOrbitLut(cfg);

  // Vertical swipe > horizontal threshold yields to vertical page scrolling
  const vDrag = createOrbitDragSession({ pointerId: 1, x: 100, y: 100, lut, scale: 0.7 });
  assert.equal(stepOrbitDragSession(vDrag, 102, 118, 100).kind, 'vertical-scroll');
  assert.equal(stepOrbitDragSession(vDrag, 200, 120, 120).kind, 'ignore');

  // Horizontal drag activates, increments manualDelta, and computes bounded glide on release
  const hDrag = createOrbitDragSession({ pointerId: 2, x: 200, y: 200, lut, scale: 0.7 });
  assert.equal(stepOrbitDragSession(hDrag, 202, 201, 100).kind, 'pending');
  const s1 = stepOrbitDragSession(hDrag, 260, 202, 120);
  assert.equal(s1.kind, 'drag');
  assert.equal(s1.justActivated, true);
  assert.equal(s1.manualDelta, 0);
  const s2 = stepOrbitDragSession(hDrag, 400, 202, 130);
  assert.equal(s2.kind, 'drag');
  assert.equal(s2.justActivated, false);
  assert.ok(Math.abs(s2.manualDelta) > 0);

  const cancelled = finishOrbitDragSession(hDrag, 135, true);
  assert.deepEqual(cancelled, { wasActive: true, glideVelocity: 0 });

  const released = finishOrbitDragSession(hDrag, 145, false);
  assert.equal(released.wasActive, true);
  assert.ok(released.glideVelocity >= -3 && released.glideVelocity <= 3);
  assert.ok(released.glideVelocity !== 0);
});

test('computeClickToFrontDelta wraps cleanly across 0/1 boundary', () => {
  const cfg = normalizeOrbitConfig({ radiusX: 680, radiusY: 190, itemSize: 92 });
  const lut = buildEllipseOrbitLut(cfg);
  const delta = computeClickToFrontDelta(5, 30, 0, cfg, lut);
  assert.ok(delta >= -0.5 && delta <= 0.5);
});
