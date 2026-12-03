import test from 'node:test';
import assert from 'node:assert/strict';

import {
  beginBadgeGrab,
  computeCardLayout,
  configureBadgeSimulation,
  createBadgeSimulation,
  createPhysicsParams,
  endBadgeGrab,
  FIXED_SUBSTEP,
  flipBadge,
  INTRO_TILT,
  isSimulationFinite,
  placeBadgeHanging,
  resetPhysicsAccumulator,
  stepBadgeSimulation,
  STRAP_SEGMENTS,
  updateBadgeGrabTarget
} from '../src/badge/badge-physics.mjs';

function snapshotState(sim) {
  return {
    pos: { ...sim.body.position },
    quat: { ...sim.body.quaternion },
    anchor: { ...sim.nodes[0] },
    lengths: [...sim.lengths],
    substeps: sim.totalSubsteps
  };
}

test('INTRO_TILT equals 20 degrees (pi/9), anchor stays fixed, and quaternions stay normalized', () => {
  assert.ok(Math.abs(INTRO_TILT - Math.PI / 9) < 1e-12);

  const sim = createBadgeSimulation();
  const layout = computeCardLayout('portrait', 0.22);
  sim.anchor = { x: 0.15, y: 3.1, z: 0 };
  configureBadgeSimulation(sim, layout, 1.4);
  placeBadgeHanging(sim, layout, true);

  const anchorStart = { ...sim.nodes[0] };
  const params = createPhysicsParams({ gravity: 1, damping: 0.55, elasticity: 0.55, breeze: 0.25 }, false);

  for (let frame = 0; frame < 180; frame += 1) {
    stepBadgeSimulation(sim, 1 / 120, params);
    const q = sim.body.quaternion;
    const qNorm = Math.hypot(q.x, q.y, q.z, q.w);
    assert.ok(Math.abs(qNorm - 1) < 1e-6, `quaternion drifted from unit norm: ${qNorm}`);
    assert.equal(sim.nodes[0].x, anchorStart.x);
    assert.equal(sim.nodes[0].y, anchorStart.y);
    assert.equal(sim.nodes[0].z, anchorStart.z);
    for (let i = 0; i < STRAP_SEGMENTS; i += 1) {
      assert.ok(sim.lengths[i] < sim.restSegmentLength * 1.45, `segment ${i} stretched excessively: ${sim.lengths[i]}`);
    }
  }
});

test('fixed-substep simulation produces consistent trajectories across 60Hz, 120Hz, 144Hz, and 240Hz', () => {
  const runAtHz = hz => {
    const sim = createBadgeSimulation();
    const layout = computeCardLayout('portrait', 0.22);
    sim.anchor = { x: 0, y: 2.8, z: 0 };
    configureBadgeSimulation(sim, layout, 1.3);
    placeBadgeHanging(sim, layout, true);
    const params = createPhysicsParams({ gravity: 1, damping: 0.55, elasticity: 0.55, breeze: 0 }, false);
    const frames = Math.round(hz * 0.5);
    const dt = 1 / hz;
    for (let f = 0; f < frames; f += 1) {
      stepBadgeSimulation(sim, dt, params);
    }
    return snapshotState(sim);
  };

  const s60 = runAtHz(60);
  const s120 = runAtHz(120);
  const s144 = runAtHz(144);
  const s240 = runAtHz(240);

  assert.equal(s60.substeps, s240.substeps);
  assert.equal(s120.substeps, s240.substeps);
  assert.ok(Math.abs(s60.pos.x - s240.pos.x) < 1e-6);
  assert.ok(Math.abs(s120.pos.y - s240.pos.y) < 1e-6);
  assert.ok(Math.abs(s144.pos.x - s240.pos.x) < 0.025, `144Hz divergence too high: ${Math.abs(s144.pos.x - s240.pos.x)}`);
  assert.ok(Math.abs(s144.quat.z - s240.quat.z) < 0.015);
});

test('extreme delta time caps compensation substeps and accumulator resets cleanly on resume', () => {
  const sim = createBadgeSimulation();
  const layout = computeCardLayout('portrait', 0.22);
  configureBadgeSimulation(sim, layout, 1.2);
  placeBadgeHanging(sim, layout, false);
  const params = createPhysicsParams({ breeze: 0 }, true);

  const res = stepBadgeSimulation(sim, 10.0, params);
  assert.equal(res.substeps, 32);
  assert.equal(sim.accumulator, 0);

  stepBadgeSimulation(sim, FIXED_SUBSTEP * 0.5, params);
  assert.ok(sim.accumulator > 0);
  resetPhysicsAccumulator(sim);
  assert.equal(sim.accumulator, 0);
});

test('grab drag, release oscillation settle, flip toggle, reduced-motion sleep, and NaN recovery work safely', () => {
  const sim = createBadgeSimulation();
  const layout = computeCardLayout('portrait', 0.22);
  sim.anchor = { x: 0, y: 2.8, z: 0 };
  configureBadgeSimulation(sim, layout, 1.3);
  placeBadgeHanging(sim, layout, false);
  const paramsNoBreeze = createPhysicsParams({ gravity: 1, damping: 0.55, elasticity: 0.55, breeze: 0 }, true);

  assert.equal(flipBadge(sim), Math.PI);
  for (let i = 0; i < 180; i += 1) stepBadgeSimulation(sim, 1 / 120, paramsNoBreeze);
  assert.ok(Math.abs(sim.body.quaternion.y) > 0.9, 'flip rotated badge near 180 deg around Y');
  assert.equal(flipBadge(sim), 0);

  beginBadgeGrab(sim, { ...sim.body.position }, 6);
  updateBadgeGrabTarget(sim, { x: sim.body.position.x + 0.6, y: sim.body.position.y + 0.2, z: 0.1 });
  stepBadgeSimulation(sim, 1 / 60, paramsNoBreeze);
  assert.ok(sim.body.position.x > 0.1);
  assert.equal(endBadgeGrab(sim), true);

  let resting = false;
  for (let i = 0; i < 1200; i += 1) {
    const out = stepBadgeSimulation(sim, 1 / 60, paramsNoBreeze);
    if (out.resting) {
      resting = true;
      break;
    }
  }
  assert.equal(resting, true, 'without breeze badge settles cleanly to rest');

  // Inject NaN corruption and verify safe reset without propagating NaN
  sim.body.position.x = Number.NaN;
  const recovered = stepBadgeSimulation(sim, 1 / 60, paramsNoBreeze);
  assert.equal(recovered.recovered, true);
  assert.equal(isSimulationFinite(sim), true);
  assert.equal(sim.resets, 1);
});
