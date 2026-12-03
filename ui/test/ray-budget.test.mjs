import test from 'node:test';
import assert from 'node:assert/strict';

import { computeRayBudget, PIXEL_BUDGET } from '../src/rays/ray-budget.mjs';

test('computeRayBudget strictly respects 400,000 integer pixel cap across DPR and extreme aspect ratios (B20)', () => {
  const cases = [
    { width: 1440, height: 900, devicePixelRatio: 1, maxDevicePixelRatio: 1 },
    { width: 1440, height: 900, devicePixelRatio: 1.25, maxDevicePixelRatio: 1.75 },
    { width: 1440, height: 900, devicePixelRatio: 1.5, maxDevicePixelRatio: 1.75 },
    { width: 1440, height: 900, devicePixelRatio: 2, maxDevicePixelRatio: 1.75 },
    { width: 1440, height: 900, devicePixelRatio: 3, maxDevicePixelRatio: 3, density: 2, raySharpness: 1 },
    { width: 3840, height: 2160, devicePixelRatio: 2, maxDevicePixelRatio: 2, density: 2, sharpness: 1, noiseAmount: 0.1 },
    { width: 390, height: 844, devicePixelRatio: 3, maxDevicePixelRatio: 1.75, density: 0.9, noiseAmount: 0.06 },
    { width: 4000, height: 100, devicePixelRatio: 2, maxDevicePixelRatio: 2, density: 2, sharpness: 1 },
    { width: 100, height: 4000, devicePixelRatio: 2, maxDevicePixelRatio: 2, density: 2, sharpness: 1 }
  ];

  for (const cfg of cases) {
    const out = computeRayBudget(cfg);
    assert.ok(out.pixelWidth >= 1 && out.pixelHeight >= 1);
    assert.equal(out.pixelWidth * out.pixelHeight, out.pixelCount);
    assert.ok(out.pixelCount <= PIXEL_BUDGET, `pixelCount=${out.pixelCount} exceeded ${PIXEL_BUDGET}`);
  }
});

test('computeRayBudget handles zero, negative, and non-finite inputs safely', () => {
  for (const bad of [
    { width: 0, height: 500 },
    { width: 500, height: 0 },
    { width: -100, height: 300 },
    { width: Number.NaN, height: 300 },
    { width: 500, height: Number.POSITIVE_INFINITY }
  ]) {
    const out = computeRayBudget(bad);
    assert.equal(out.pixelCount, 0);
    assert.equal(out.pixelWidth, 0);
    assert.equal(out.pixelHeight, 0);
  }
});
