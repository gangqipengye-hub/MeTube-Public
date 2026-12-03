import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeBackdropMapping,
  computeGlassBudget,
  inwardEdgeNormal,
  inwardRimAttenuation,
  normalizeGlassConfig,
  parseObjectPosition,
  signedDistanceRoundedRect
} from '../src/glass/glass-geometry.mjs';

test('signedDistanceRoundedRect evaluates negative inside, zero on edge, positive outside', () => {
  assert.ok(signedDistanceRoundedRect(0, 0, 200, 60, 20) <= -30 + 1e-6);
  assert.equal(signedDistanceRoundedRect(100, 0, 200, 60, 20), 0);
  assert.equal(signedDistanceRoundedRect(0, 30, 200, 60, 20), 0);
  const cornerDiag = 80 + 20 * Math.SQRT1_2;
  assert.ok(Math.abs(signedDistanceRoundedRect(cornerDiag, 10 + 20 * Math.SQRT1_2, 200, 60, 20)) < 1e-6);
  assert.ok(signedDistanceRoundedRect(120, 0, 200, 60, 20) > 19.9);
});

test('inwardEdgeNormal points inward along flat edges and rounded corners', () => {
  const left = inwardEdgeNormal(-100, 0, 200, 60, 20);
  assert.deepEqual(left, { x: 1, y: 0 });
  const top = inwardEdgeNormal(0, -30, 200, 60, 20);
  assert.deepEqual(top, { x: 0, y: 1 });
  const corner = inwardEdgeNormal(95, 25, 200, 60, 20);
  assert.ok(corner.x < 0 && corner.y < 0);
  assert.ok(Math.abs(Math.hypot(corner.x, corner.y) - 1) < 1e-6);
});

test('inwardRimAttenuation equals 1 at boundary and decays smoothly to 0 in interior', () => {
  assert.equal(inwardRimAttenuation(1, 10), 0);
  assert.equal(inwardRimAttenuation(0, 10), 1);
  assert.equal(inwardRimAttenuation(-5, 10), 0.5);
  assert.equal(inwardRimAttenuation(-10, 10), 0);
  assert.equal(inwardRimAttenuation(-30, 10), 0);
});

test('computeGlassBudget clamps pixel count strictly under maxPixelBudget', () => {
  const huge = computeGlassBudget({
    width: 1600,
    height: 900,
    devicePixelRatio: 3,
    maxDpr: 2,
    maxPixelBudget: 400000
  });
  assert.ok(huge.pixelCount <= 400000);
  assert.ok(huge.dpr < 1);

  const bar = computeGlassBudget({
    width: 393,
    height: 52,
    devicePixelRatio: 2,
    maxDpr: 2,
    maxPixelBudget: 400000
  });
  assert.equal(bar.dpr, 2);
  assert.equal(bar.pixelWidth, 786);
  assert.equal(bar.pixelHeight, 104);

  const empty = computeGlassBudget({ width: 0, height: 50 });
  assert.equal(empty.pixelCount, 0);
});

test('normalizeGlassConfig clamps invalid inputs and preserves valid defaults', () => {
  const cfg = normalizeGlassConfig({
    borderRadius: -20,
    borderWidth: 99,
    distortionScale: -9999,
    renderer: 'unknown',
    xChannel: 'Z'
  });
  assert.equal(cfg.borderRadius, 0);
  assert.equal(cfg.borderWidth, 0.45);
  assert.equal(cfg.distortionScale, -400);
  assert.equal(cfg.renderer, 'auto');
  assert.equal(cfg.xChannel, 'R');
});

test('computeBackdropMapping handles cover crop and WebGL UNPACK_FLIP_Y transform', () => {
  assert.deepEqual(parseObjectPosition('top'), [0.5, 0]);
  assert.deepEqual(parseObjectPosition('right 25%'), [1, 0.25]);

  // 16:9 image inside 1000x500 container with cover -> scale 1000/1600? Wait: 1000/1920=0.5208 vs 500/1080=0.4629 -> drawnW=1000, drawnH=562.5
  const mapped = computeBackdropMapping({
    surfaceRect: { left: 0, top: 437.5, width: 1000, height: 62.5 },
    backdropRect: { left: 0, top: 0, width: 1000, height: 500 },
    naturalWidth: 1920,
    naturalHeight: 1080,
    objectFit: 'cover',
    objectPosition: '50% 0%'
  });
  assert.ok(Math.abs(mapped.drawnRect.width - 1000) < 1e-6);
  assert.ok(Math.abs(mapped.drawnRect.height - 562.5) < 1e-6);
  assert.equal(mapped.drawnRect.top, 0);
  // Top-down: bottom 62.5px of 562.5px image starts at 437.5/562.5 = 7/9
  assert.ok(Math.abs(mapped.uvTopDown.offsetY - 437.5 / 562.5) < 1e-6);
  // WebGL flipY: bottom edge gl_uv.y=0 corresponds to 1 - (437.5 + 62.5)/562.5 = 62.5/562.5 above bottom edge
  const bottomTexV = mapped.uvWebglFlipY.offsetY;
  const topTexV = mapped.uvWebglFlipY.offsetY + mapped.uvWebglFlipY.scaleY;
  assert.ok(Math.abs(bottomTexV - 62.5 / 562.5) < 1e-6);
  assert.ok(Math.abs(topTexV - 125 / 562.5) < 1e-6);
});
