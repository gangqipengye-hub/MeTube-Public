import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildDisplacementField,
  computeGlassOpticalParams,
  createDisplacementMapDataUrl,
  encodeRgbaPngDataUrl,
  sampleRefractionVector
} from '../src/glass/glass-optics.mjs';

test('sampleRefractionVector is zero outside and at center, antisymmetric across rim', () => {
  const outside = sampleRefractionVector(120, 0, 200, 60, 20, 12);
  assert.equal(outside.dx, 0);
  assert.equal(outside.dy, 0);

  const center = sampleRefractionVector(0, 0, 200, 60, 20, 12);
  assert.equal(center.dx, 0);
  assert.equal(center.dy, 0);

  const leftRim = sampleRefractionVector(-98, 0, 200, 60, 20, 12);
  const rightRim = sampleRefractionVector(98, 0, 200, 60, 20, 12);
  assert.ok(leftRim.dx > 0.7 && rightRim.dx < -0.7);
  assert.ok(Math.abs(leftRim.dx + rightRim.dx) < 1e-6);
});

test('buildDisplacementField produces midpoint 128 in flat interior and antisymmetric rim bytes', () => {
  const field = buildDisplacementField({
    width: 120,
    height: 48,
    borderRadius: 18,
    borderWidth: 0.08
  });
  const cx = Math.floor(field.width / 2);
  const cy = Math.floor(field.height / 2);
  const centerIdx = (cy * field.width + cx) * 4;
  assert.equal(field.rgba[centerIdx], 128);
  assert.equal(field.rgba[centerIdx + 2], 128);

  const leftIdx = (cy * field.width + 1) * 4;
  const rightIdx = (cy * field.width + (field.width - 2)) * 4;
  assert.ok(field.rgba[leftIdx] > 128);
  assert.ok(field.rgba[rightIdx] < 128);
});

test('encodeRgbaPngDataUrl produces valid PNG header and createDisplacementMapDataUrl caches deterministically', () => {
  const bytes = new Uint8ClampedArray(2 * 2 * 4);
  bytes.fill(128);
  const dataUrl = encodeRgbaPngDataUrl(2, 2, bytes);
  assert.ok(dataUrl.startsWith('data:image/png;base64,'));
  const raw = Buffer.from(dataUrl.slice('data:image/png;base64,'.length), 'base64');
  assert.deepEqual([...raw.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(raw.subarray(12, 16).toString('ascii'), 'IHDR');
  assert.equal(raw.readUInt32BE(16), 2);
  assert.equal(raw.readUInt32BE(20), 2);

  const a = createDisplacementMapDataUrl({ width: 393, height: 52, borderRadius: 19, borderWidth: 0.075 });
  const b = createDisplacementMapDataUrl({ width: 393, height: 52, borderRadius: 19, borderWidth: 0.075 });
  assert.equal(a, b);
  assert.ok(a.startsWith('data:image/png;base64,'));

  const opts = computeGlassOpticalParams({ distortionScale: -60, blur: 2 }, 393, 52);
  assert.equal(opts.refractionSign, -1);
  assert.equal(opts.refractionStrength, 1);
});
