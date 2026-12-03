import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeConfigWakeSignature,
  computeSourceAndAim,
  evaluateLightFieldSample,
  normalizeLightFieldConfig,
  parseRayColor
} from '../src/rays/ray-optics.mjs';

test('parseRayColor and normalizeLightFieldConfig handle hex, rgb, and bounds safely', () => {
  assert.deepEqual(parseRayColor('#ffd3a0').map(x => Math.round(x * 255)), [255, 211, 160]);
  assert.deepEqual(parseRayColor('#abc').map(x => Math.round(x * 255)), [170, 187, 204]);
  assert.deepEqual(parseRayColor('rgb(255, 128, 0)').map(x => Math.round(x * 255)), [255, 128, 0]);
  assert.deepEqual(parseRayColor('not-a-color'), [1, 1, 1]);

  const rawHome = {
    raysOrigin: 'top-left',
    raysColor: '#ffd3a0',
    raysSpeed: 0.55,
    lightSpread: 0.45,
    rayLength: 2.1,
    rayDensity: 0.7,
    glow: 0.5,
    haze: 0.3,
    atmosphere: 0.7,
    intensity: 0.65,
    followMouse: true,
    mouseInfluence: 0.1,
    cursorShadow: false,
    clickPulse: false,
    noiseAmount: 0.03,
    opacity: 0.5,
    maxDevicePixelRatio: 1
  };
  const homeCfg = normalizeLightFieldConfig(rawHome);
  const sigA = computeConfigWakeSignature(homeCfg);
  const sigB = computeConfigWakeSignature(normalizeLightFieldConfig({ ...rawHome, className: 'extra', style: { a: 1 } }));
  assert.equal(sigA, sigB);
});

test('computeSourceAndAim aligns emitter and blends finite mouseInfluence safely', () => {
  const topLeft = normalizeLightFieldConfig({ raysOrigin: 'top-left', mouseInfluence: 0.1 });
  const centered = computeSourceAndAim({
    width: 1000,
    height: 600,
    origin: topLeft.origin,
    aimX: 0.5,
    aimY: 0.5,
    followMouse: true,
    mouseInfluence: 0.1
  });
  assert.equal(centered.sourceX, 0);
  assert.ok(centered.sourceY < 0);
  assert.ok(Math.abs(Math.hypot(centered.dirX, centered.dirY) - 1) < 1e-6);
  assert.ok(centered.dirX > 0 && centered.dirY > 0.9);
});

test('evaluateLightFieldSample decreases radially and highlights beam cone axis', () => {
  const entryCfg = normalizeLightFieldConfig({
    raysOrigin: 'top-center',
    lightSpread: 0.55,
    rayLength: 2.8,
    intensity: 0.45,
    opacity: 0.5
  });
  const nearAxis = evaluateLightFieldSample(500, 180, entryCfg, { width: 1000, height: 600, time: 0.5 });
  const farAxis = evaluateLightFieldSample(500, 560, entryCfg, { width: 1000, height: 600, time: 0.5 });
  const offAxis = evaluateLightFieldSample(30, 180, entryCfg, { width: 1000, height: 600, time: 0.5 });

  assert.ok(nearAxis > farAxis, 'light energy decays radially');
  assert.ok(nearAxis > offAxis, 'angular fan peaks inside beam cone');
});
