/**
 * Procedural 3D badge geometry & ribbon strap mesh synthesis using Three.js.
 * Separates geometry creation from shader/material wiring and tracks allocations cleanly.
 */

import * as THREE from 'three';
import {
  CARD_BEVEL,
  CARD_THICKNESS,
  CLAMP_BODY,
  EYELET_RADIUS,
  RING_RADIUS,
  STRAP_SEGMENTS
} from './badge-physics.mjs';

export const RING_TUBE = 0.0135;
export const STRAP_BASE_WIDTH = 0.36;
export const STRAP_SAMPLES = 72;

const BAND_COLUMNS = [0, 0.07, 0.93, 1];
const BAND_PROFILE_ANGLES = [-0.95, -0.28, 0.28, 0.95];

export function traceRoundedRect(path, x, y, width, height, radius) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  const k = r * 0.4477;
  path.moveTo(x + r, y);
  path.lineTo(x + width - r, y);
  path.bezierCurveTo(x + width - k, y, x + width, y + k, x + width, y + r);
  path.lineTo(x + width, y + height - r);
  path.bezierCurveTo(x + width, y + height - k, x + width - k, y + height, x + width - r, y + height);
  path.lineTo(x + r, y + height);
  path.bezierCurveTo(x + k, y + height, x, y + height - k, x, y + height - r);
  path.lineTo(x, y + r);
  path.bezierCurveTo(x, y + k, x + k, y, x + r, y);
}

export function buildCardGeometry(layout) {
  const { width, height, radius, slot } = layout;
  const outline = new THREE.Shape();
  traceRoundedRect(
    outline,
    -width / 2 + CARD_BEVEL,
    -height / 2 + CARD_BEVEL,
    width - CARD_BEVEL * 2,
    height - CARD_BEVEL * 2,
    Math.max(radius - CARD_BEVEL, 0.005)
  );
  const hole = new THREE.Path();
  traceRoundedRect(
    hole,
    -slot.width / 2 - CARD_BEVEL,
    slot.y - slot.height / 2 - CARD_BEVEL,
    slot.width + CARD_BEVEL * 2,
    slot.height + CARD_BEVEL * 2,
    slot.height / 2 + CARD_BEVEL
  );
  outline.holes.push(hole);

  const body = new THREE.ExtrudeGeometry(outline, {
    depth: CARD_THICKNESS,
    bevelEnabled: true,
    bevelThickness: CARD_BEVEL,
    bevelSize: CARD_BEVEL,
    bevelSegments: 5,
    curveSegments: 24
  });
  body.translate(0, 0, -CARD_THICKNESS / 2);

  const frontFace = new THREE.ShapeGeometry(outline, 24);
  const pos = frontFace.getAttribute('position');
  const uv = frontFace.getAttribute('uv');
  for (let i = 0; i < pos.count; i += 1) {
    uv.setXY(i, (pos.getX(i) + width / 2) / width, (pos.getY(i) + height / 2) / height);
  }
  uv.needsUpdate = true;
  const backFace = frontFace.clone();
  return { body, frontFace, backFace };
}

export function buildClampGeometry(strapWidth = STRAP_BASE_WIDTH) {
  const shape = new THREE.Shape();
  const w = strapWidth * 1.16;
  traceRoundedRect(shape, -w / 2 + 0.014, -CLAMP_BODY / 2 + 0.014, w - 0.028, CLAMP_BODY - 0.028, 0.024);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.02,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.014,
    bevelSegments: 6,
    curveSegments: 10
  });
  geom.translate(0, 0, -0.01);
  return geom;
}

export function buildRingGeometry() {
  return new THREE.TorusGeometry(RING_RADIUS, RING_TUBE, 18, 72);
}

export function buildEyeletGeometry() {
  return new THREE.TorusGeometry(EYELET_RADIUS, 0.0105, 14, 40);
}

export function buildBandGeometry(sampleCount = STRAP_SAMPLES) {
  const cols = BAND_COLUMNS.length;
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(sampleCount * cols * 3), 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(sampleCount * cols * 3), 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(sampleCount * cols * 2), 2));
  const indices = [];
  for (let i = 0; i < sampleCount - 1; i += 1) {
    for (let c = 0; c < cols - 1; c += 1) {
      const a = i * cols + c;
      indices.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1);
    }
  }
  geom.setIndex(indices);
  return geom;
}

export function createBandUpdater() {
  const controls = [];
  const curve = new THREE.CatmullRomCurve3(controls, false, 'centripetal');
  const mouth = new THREE.Vector3();
  const tuck = new THREE.Vector3();
  const points = Array.from({ length: STRAP_SAMPLES }, () => new THREE.Vector3());
  const sides = Array.from({ length: STRAP_SAMPLES }, () => new THREE.Vector3());
  const bends = BAND_PROFILE_ANGLES.map(a => [Math.cos(a), Math.sin(a)]);
  const tangent = new THREE.Vector3();
  const toCam = new THREE.Vector3();
  const across = new THREE.Vector3();
  const facing = new THREE.Vector3();
  const endAcross = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  const axis = new THREE.Vector3();
  const bodyQuat = new THREE.Quaternion();

  return function updateBand({
    sim,
    bandGeometry,
    cameraPos,
    strapScale,
    tileRatio,
    clampGroup
  }) {
    const hang = sim.nodes[STRAP_SEGMENTS];
    const hangVec = new THREE.Vector3(hang.x, hang.y, hang.z);
    const reach = EYELET_RADIUS + CLAMP_BODY + 0.05;
    let guide = STRAP_SEGMENTS - 1;
    while (guide > 0) {
      const gn = sim.nodes[guide];
      if (Math.hypot(gn.x - hang.x, gn.y - hang.y, gn.z - hang.z) >= reach * 1.1) break;
      guide -= 1;
    }

    const gNode = sim.nodes[guide];
    axis.set(gNode.x - hang.x, gNode.y - hang.y, gNode.z - hang.z);
    if (axis.lengthSq() < 1e-8) {
      const bq = sim.body.quaternion;
      bodyQuat.set(bq.x, bq.y, bq.z, bq.w);
      axis.set(0, 1, 0).applyQuaternion(bodyQuat);
    }
    axis.normalize();

    mouth.copy(hangVec).addScaledVector(axis, reach);
    tuck.copy(hangVec).addScaledVector(axis, EYELET_RADIUS + CLAMP_BODY * 0.35);

    controls.length = 0;
    for (let i = 0; i <= guide; i += 1) {
      const n = sim.nodes[i];
      controls.push(new THREE.Vector3(n.x, n.y, n.z));
    }
    controls.push(mouth, tuck);
    curve.updateArcLengths();
    for (let i = 0; i < STRAP_SAMPLES; i += 1) {
      curve.getPointAt(i / (STRAP_SAMPLES - 1), points[i]);
    }

    const curveLen = curve.getLength();
    const held = Math.max(0.05, 1 - mouth.distanceTo(tuck) / Math.max(curveLen, 0.001));
    const position = bandGeometry.getAttribute('position');
    const normal = bandGeometry.getAttribute('normal');
    const uv = bandGeometry.getAttribute('uv');
    const cols = BAND_COLUMNS.length;
    const restLen = sim.restSegmentLength * STRAP_SEGMENTS;
    const repeats = restLen / Math.max(strapScale * tileRatio, 0.05);
    const width = strapScale / Math.pow(Math.max(1, curveLen / Math.max(restLen, 0.001)), 0.35);

    for (let i = 0; i < STRAP_SAMPLES; i += 1) {
      tangent.subVectors(points[Math.min(STRAP_SAMPLES - 1, i + 1)], points[Math.max(0, i - 1)]);
      if (tangent.lengthSq() < 1e-12) tangent.set(0, -1, 0);
      tangent.normalize();
      toCam.subVectors(cameraPos, points[i]).normalize();
      const side = sides[i].crossVectors(toCam, tangent);
      if (side.lengthSq() < 1e-10) {
        if (i > 0) side.copy(sides[i - 1]);
        else side.set(1, 0, 0);
      }
      side.normalize();
      if (i > 0 && side.dot(sides[i - 1]) < 0) side.negate();

      const angle = -sim.twist * Math.pow(Math.min(1, i / (STRAP_SAMPLES - 1) / held), 1.3);
      facing.crossVectors(tangent, side);
      across.copy(side).multiplyScalar(Math.cos(angle)).addScaledVector(facing, Math.sin(angle));
      facing.crossVectors(tangent, across);

      const pt = points[i];
      const vCoord = (1 - i / (STRAP_SAMPLES - 1)) * repeats;
      for (let c = 0; c < cols; c += 1) {
        const k = i * cols + c;
        const offset = (BAND_COLUMNS[c] - 0.5) * width;
        const [bendCos, bendSin] = bends[c];
        position.setXYZ(k, pt.x + across.x * offset, pt.y + across.y * offset, pt.z + across.z * offset);
        normal.setXYZ(
          k,
          facing.x * bendCos + across.x * bendSin,
          facing.y * bendCos + across.y * bendSin,
          facing.z * bendCos + across.z * bendSin
        );
        uv.setXY(k, BAND_COLUMNS[c], vCoord);
      }
      if (i === STRAP_SAMPLES - 1) endAcross.copy(across);
    }

    position.needsUpdate = true;
    normal.needsUpdate = true;
    uv.needsUpdate = true;

    across.copy(endAcross).addScaledVector(axis, -endAcross.dot(axis));
    if (across.lengthSq() < 1e-10) across.set(1, 0, 0);
    across.normalize();
    facing.crossVectors(across, axis).normalize();
    basis.makeBasis(across, axis, facing);
    clampGroup.quaternion.setFromRotationMatrix(basis);
    clampGroup.position.copy(hangVec);
  };
}
