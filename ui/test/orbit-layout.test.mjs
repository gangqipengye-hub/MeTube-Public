import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEllipseOrbitLut,
  computeContainerMetrics,
  estimateOrbitAspect,
  itemArcOffset,
  normalizeOrbitConfig,
  projectOrbitItem,
  sampleOrbitLut
} from '../src/orbit/orbit-layout.mjs';

test('buildEllipseOrbitLut distributes equal-arc points, finds bottom front, and avoids NaN on invalid config', () => {
  const wideCfg = normalizeOrbitConfig({ radiusX: 680, radiusY: 190, itemSize: 92, rotation: -4, baseWidth: 1400, depth: 0.6 });
  const lut = buildEllipseOrbitLut(wideCfg);
  assert.equal(lut.samples, 720);
  assert.ok(lut.perimeter > 2600 && lut.perimeter < 3300);
  assert.ok(lut.aspect > 1.5 && lut.aspect < 4);

  const [fx, fy] = sampleOrbitLut(lut, lut.frontPhase);
  assert.ok(Math.abs(fx - lut.origin) < 200);
  assert.ok(fy > lut.yMid);

  const p0 = sampleOrbitLut(lut, 0);
  const pQuarter = sampleOrbitLut(lut, 0.25);
  const pHalf = sampleOrbitLut(lut, 0.5);
  assert.ok(p0[0] < lut.origin && pQuarter[1] > lut.yMid && pHalf[0] > lut.origin);

  const badCfg = normalizeOrbitConfig({
    baseWidth: Number.NaN,
    radiusX: -10,
    radiusY: Number.POSITIVE_INFINITY,
    itemSize: 0,
    depth: 99,
    hoverScale: -2
  });
  const badLut = buildEllipseOrbitLut(badCfg);
  assert.ok(Number.isFinite(badLut.aspect) && badLut.aspect > 0);
  assert.equal(estimateOrbitAspect({ radiusX: 0, radiusY: 0, itemSize: 0 }) > 0, true);
});

test('projectOrbitItem handles 0, 1, 2, 3, 30, 100 items, zero host size, and front/back depth ordering', () => {
  const cfg = normalizeOrbitConfig({ radiusX: 680, radiusY: 190, itemSize: 92, rotation: -4, depth: 0.6, hoverScale: 1.14 });
  const lut = buildEllipseOrbitLut(cfg);

  const zeroMetrics = computeContainerMetrics(0, 0, lut, cfg);
  assert.equal(zeroMetrics.valid, false);
  assert.equal(projectOrbitItem({ index: 0, count: 3, phase: 0, lut, cfg, metrics: zeroMetrics }), null);

  const metrics = computeContainerMetrics(1200, 420, lut, cfg);
  assert.equal(metrics.valid, true);
  assert.ok(metrics.itemPx > 0);

  for (const count of [1, 2, 3, 30, 100]) {
    const items = [];
    for (let i = 0; i < count; i++) {
      const p = projectOrbitItem({ index: i, count, phase: 0, lut, cfg, metrics, hoveredIndex: count === 30 && i === 5 ? 5 : -1 });
      assert.ok(p && !p.transform.includes('NaN') && !p.transform.includes('Infinity'));
      items.push(p);
    }
    if (count >= 4) {
      const zValues = items.map(it => it.zIndex);
      assert.ok(Math.max(...zValues) > 100, 'front orbit items sit above center panel z=100');
      assert.ok(Math.min(...zValues) < 100, 'back orbit items sit behind center panel z=100');
    }
    assert.ok(Math.abs(itemArcOffset(0, count, cfg, lut.perimeter)) < 1e-9);
  }
});
