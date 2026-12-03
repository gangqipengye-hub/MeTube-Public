/**
 * Fixed-substep Position-Based Dynamics (PBD) & 3D rigid-body simulation for ProfileBadgeRig.
 * Keeps strap constraints, card orientation quaternion normalization, pointer grab pin,
 * high-refresh determinism (60/120/144/240 Hz), NaN recovery, and calm sleeping decoupled from Three.js.
 */

export const CARD_DIMENSIONS = {
  portrait: [1.6, 2.25],
  landscape: [2.25, 1.6]
};

export const BADGE_ANCHORS = { left: 0.27, center: 0.5, right: 0.73 };
export const CARD_THICKNESS = 0.018;
export const CARD_BEVEL = 0.007;
export const STRAP_SEGMENTS = 5;
export const FIXED_SUBSTEP = 1 / 960;
export const MAX_SUBSTEPS = 32;
export const MAX_WALL_DT = 0.05;
export const RING_RADIUS = 0.095;
export const EYELET_RADIUS = 0.036;
export const CLAMP_BODY = 0.15;
export const FLIP_IMPULSE = 9;

// Single canonical declaration matching canvas safety margin (20 deg) inside 430px stage.
export const INTRO_TILT = Math.PI / 9;

const NODE_INV_MASS = 20;
const PBD_ITERATIONS = 2;

export const clamp = (value, min, max) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
};

export const mix = (a, b, t) => a + (b - a) * t;

function vec(x = 0, y = 0, z = 0) {
  return { x, y, z };
}

function copyVec(dst, src) {
  dst.x = src.x;
  dst.y = src.y;
  dst.z = src.z;
  return dst;
}

function normalizeQuat(q) {
  const len = Math.hypot(q.x, q.y, q.z, q.w);
  if (!Number.isFinite(len) || len < 1e-12) {
    q.x = 0; q.y = 0; q.z = 0; q.w = 1;
    return q;
  }
  const inv = 1 / len;
  q.x *= inv; q.y *= inv; q.z *= inv; q.w *= inv;
  return q;
}

function rotateVecByQuat(v, q, out) {
  const qx = q.x, qy = q.y, qz = q.z, qw = q.w;
  const vx = v.x, vy = v.y, vz = v.z;
  const ix = qw * vx + qy * vz - qz * vy;
  const iy = qw * vy + qz * vx - qx * vz;
  const iz = qw * vz + qx * vy - qy * vx;
  const iw = -qx * vx - qy * vy - qz * vz;
  out.x = ix * qw + iw * -qx + iy * -qz - iz * -qy;
  out.y = iy * qw + iw * -qy + iz * -qx - ix * -qz;
  out.z = iz * qw + iw * -qz + ix * -qy - iy * -qx;
  return out;
}

function rotateVecByInvQuat(v, q, out) {
  const qx = -q.x, qy = -q.y, qz = -q.z, qw = q.w;
  const vx = v.x, vy = v.y, vz = v.z;
  const ix = qw * vx + qy * vz - qz * vy;
  const iy = qw * vy + qz * vx - qx * vz;
  const iz = qw * vz + qx * vy - qy * vx;
  const iw = -qx * vx - qy * vy - qz * vz;
  out.x = ix * qw + iw * -qx + iy * -qz - iz * -qy;
  out.y = iy * qw + iw * -qy + iz * -qx - ix * -qz;
  out.z = iz * qw + iw * -qz + ix * -qy - iy * -qx;
  return out;
}

function integrateQuat(q, omega, dt) {
  const ox = omega.x * dt * 0.5;
  const oy = omega.y * dt * 0.5;
  const oz = omega.z * dt * 0.5;
  const qx = q.x, qy = q.y, qz = q.z, qw = q.w;
  q.x = qx + ox * qw + oy * qz - oz * qy;
  q.y = qy + oy * qw + oz * qx - ox * qz;
  q.z = qz + oz * qw + ox * qy - oy * qx;
  q.w = qw - ox * qx - oy * qy - oz * qz;
  normalizeQuat(q);
}

function applyWorldInvInertia(body, worldVec, out) {
  rotateVecByInvQuat(worldVec, body.quaternion, out);
  out.x *= body.inverseInertia.x;
  out.y *= body.inverseInertia.y;
  out.z *= body.inverseInertia.z;
  return rotateVecByQuat(out, body.quaternion, out);
}

function generalizedInvMass(body, r, normal, tmpA, tmpB) {
  tmpA.x = r.y * normal.z - r.z * normal.y;
  tmpA.y = r.z * normal.x - r.x * normal.z;
  tmpA.z = r.x * normal.y - r.y * normal.x;
  applyWorldInvInertia(body, tmpA, tmpB);
  return 1 / body.mass + (tmpA.x * tmpB.x + tmpA.y * tmpB.y + tmpA.z * tmpB.z);
}

function applyBodyImpulse(body, r, impulse, tmpA, tmpB) {
  const invMass = 1 / body.mass;
  body.position.x += impulse.x * invMass;
  body.position.y += impulse.y * invMass;
  body.position.z += impulse.z * invMass;
  tmpA.x = r.y * impulse.z - r.z * impulse.y;
  tmpA.y = r.z * impulse.x - r.x * impulse.z;
  tmpA.z = r.x * impulse.y - r.y * impulse.x;
  applyWorldInvInertia(body, tmpA, tmpB);
  integrateQuat(body.quaternion, tmpB, 1);
}

export function computeCardLayout(orientation = 'portrait', cornerRadius = 0.22) {
  const [width, height] = CARD_DIMENSIONS[orientation] || CARD_DIMENSIONS.portrait;
  const radius = mix(0.03, Math.min(width, height) * 0.2, clamp(cornerRadius, 0, 1));
  const slot = { width: 0.34, height: 0.07, y: height / 2 - 0.13 };
  const ringY = height / 2 - 0.055;
  return { width, height, radius, slot, ringY, hangY: ringY + RING_RADIUS };
}

export function createPhysicsParams(settings = {}, reducedMotion = false) {
  const gravityScale = clamp(settings.gravity ?? 1, 0, 3);
  const gravity = 40 * gravityScale;
  const weight = Math.max(gravity, 20);
  const elasticity = clamp(settings.elasticity ?? 0.55, 0, 1);
  const damping = clamp(settings.damping ?? 0.55, 0, 1);
  return {
    gravity,
    hold: weight * mix(2.2, 5.5, elasticity),
    stiffness: weight * 10 * STRAP_SEGMENTS,
    spring: weight * mix(0.1, 0.4, elasticity) * STRAP_SEGMENTS,
    bandDamping: weight * mix(0.3, 0.08, elasticity) * STRAP_SEGMENTS,
    linearDrag: 0.25 * Math.pow(16, damping),
    angularDrag: 0.5 * Math.pow(12, damping),
    airDrag: 0.15,
    broadsideDrag: 0.5,
    spinDrag: 0.03,
    nodeDrag: 2,
    nodeAirDrag: 0.2,
    twistStiffness: 30,
    twistDamping: 3,
    gripStiffness: 40,
    gripDamping: 6,
    breeze: reducedMotion ? 0 : clamp(settings.breeze ?? 0.25, 0, 1)
  };
}

export function createBadgeSimulation() {
  const mkList = () => Array.from({ length: STRAP_SEGMENTS + 1 }, () => vec());
  return {
    nodes: mkList(),
    previous: mkList(),
    velocities: mkList(),
    lengths: new Float64Array(STRAP_SEGMENTS),
    impulses: new Float64Array(STRAP_SEGMENTS),
    restSegmentLength: 0.5,
    anchor: vec(0, 2, 0),
    layout: computeCardLayout('portrait', 0.22),
    body: {
      position: vec(),
      previous: vec(),
      velocity: vec(),
      quaternion: { x: 0, y: 0, z: 0, w: 1 },
      previousQuaternion: { x: 0, y: 0, z: 0, w: 1 },
      angular: vec(),
      mass: 1,
      inverseInertia: vec(1, 1, 1),
      hang: vec(0, 1.07, 0)
    },
    grab: null,
    turnTarget: 0,
    twist: 0,
    twistRaw: 0,
    calmTime: 0,
    accumulator: 0,
    simTime: 0,
    totalSubsteps: 0,
    resets: 0
  };
}

export function configureBadgeSimulation(sim, layout, totalStrapLength) {
  sim.layout = layout;
  const safeLen = Number.isFinite(totalStrapLength) && totalStrapLength > 0.05 ? totalStrapLength : 1.5;
  sim.restSegmentLength = safeLen / STRAP_SEGMENTS;
  const t = CARD_THICKNESS + CARD_BEVEL * 2;
  const { width, height } = layout;
  sim.body.mass = 1;
  sim.body.inverseInertia.x = 12 / (height * height + t * t);
  sim.body.inverseInertia.y = 12 / (width * width + t * t);
  sim.body.inverseInertia.z = 12 / (width * width + height * height);
  sim.body.hang.x = 0;
  sim.body.hang.y = layout.hangY;
  sim.body.hang.z = 0;
}

export function placeBadgeHanging(sim, layout = sim.layout, useIntro = false) {
  sim.layout = layout;
  const { nodes, previous, velocities, body, anchor } = sim;
  copyVec(nodes[0], anchor);
  const sinT = useIntro ? Math.sin(INTRO_TILT) : 0;
  const cosT = useIntro ? Math.cos(INTRO_TILT) : 1;
  for (let i = 1; i <= STRAP_SEGMENTS; i += 1) {
    nodes[i].x = nodes[i - 1].x + sim.restSegmentLength * sinT;
    nodes[i].y = nodes[i - 1].y - sim.restSegmentLength * cosT;
    nodes[i].z = nodes[i - 1].z;
  }
  const halfTilt = useIntro ? INTRO_TILT * 0.5 : 0;
  body.quaternion.x = 0;
  body.quaternion.y = 0;
  body.quaternion.z = Math.sin(halfTilt);
  body.quaternion.w = Math.cos(halfTilt);
  normalizeQuat(body.quaternion);

  body.hang.x = 0;
  body.hang.y = layout.hangY;
  body.hang.z = 0;
  const hangOffset = vec();
  rotateVecByQuat(body.hang, body.quaternion, hangOffset);
  body.position.x = nodes[STRAP_SEGMENTS].x - hangOffset.x;
  body.position.y = nodes[STRAP_SEGMENTS].y - hangOffset.y;
  body.position.z = nodes[STRAP_SEGMENTS].z - hangOffset.z;

  copyVec(body.previous, body.position);
  body.previousQuaternion = { ...body.quaternion };
  body.velocity = vec();
  body.angular = vec();
  for (let i = 0; i <= STRAP_SEGMENTS; i += 1) {
    copyVec(previous[i], nodes[i]);
    velocities[i] = vec();
  }
  sim.lengths.fill(sim.restSegmentLength);
  sim.grab = null;
  sim.turnTarget = 0;
  sim.twist = 0;
  sim.twistRaw = 0;
  sim.calmTime = 0;
  sim.accumulator = 0;
}

export function resetPhysicsAccumulator(sim) {
  if (!sim) return;
  sim.accumulator = 0;
}

export function isSimulationFinite(sim) {
  const b = sim.body;
  const sum = b.position.x + b.position.y + b.position.z
    + b.velocity.x + b.velocity.y + b.velocity.z
    + b.quaternion.x + b.quaternion.y + b.quaternion.z + b.quaternion.w
    + b.angular.x + b.angular.y + b.angular.z;
  if (!Number.isFinite(sum)) return false;
  for (let i = 0; i <= STRAP_SEGMENTS; i += 1) {
    const n = sim.nodes[i];
    if (!Number.isFinite(n.x + n.y + n.z)) return false;
  }
  return true;
}

export function flipBadge(sim, hitPoint = null, cameraPos = null) {
  if (!sim) return 0;
  const body = sim.body;
  const up = vec(0, 1, 0);
  rotateVecByQuat(up, body.quaternion, up);
  let direction = sim.turnTarget > 0 ? -1 : 1;
  if (sim.turnTarget === 0 && hitPoint && cameraPos) {
    const ax = hitPoint.x - cameraPos.x;
    const ay = hitPoint.y - cameraPos.y;
    const az = hitPoint.z - cameraPos.z;
    const bx = hitPoint.x - body.position.x;
    const by = hitPoint.y - body.position.y;
    const bz = hitPoint.z - body.position.z;
    const cx = by * az - bz * ay;
    const cy = bz * ax - bx * az;
    const cz = bx * ay - by * ax;
    direction = (cx * up.x + cy * up.y + cz * up.z) < 0 ? -1 : 1;
  }
  sim.turnTarget = sim.turnTarget === 0 ? Math.PI * direction : 0;
  body.angular.x += up.x * FLIP_IMPULSE * direction;
  body.angular.y += up.y * FLIP_IMPULSE * direction;
  body.angular.z += up.z * FLIP_IMPULSE * direction;
  sim.calmTime = 0;
  return sim.turnTarget;
}

export function beginBadgeGrab(sim, worldHitPoint, distance) {
  if (!sim || !worldHitPoint) return;
  const delta = vec(
    worldHitPoint.x - sim.body.position.x,
    worldHitPoint.y - sim.body.position.y,
    worldHitPoint.z - sim.body.position.z
  );
  const local = vec();
  rotateVecByInvQuat(delta, sim.body.quaternion, local);
  sim.grab = {
    local,
    rotation: { ...sim.body.quaternion },
    reach: distance,
    from: { ...worldHitPoint },
    target: { ...worldHitPoint }
  };
  sim.calmTime = 0;
}

export function updateBadgeGrabTarget(sim, worldPoint) {
  if (!sim?.grab || !worldPoint) return;
  copyVec(sim.grab.target, worldPoint);
  sim.calmTime = 0;
}

export function endBadgeGrab(sim) {
  if (!sim || !sim.grab) return false;
  sim.grab = null;
  sim.calmTime = 0;
  return true;
}

function solveStrapSegment(sim, idx, h, params) {
  const { nodes, body } = sim;
  const a = nodes[idx];
  const wa = idx === 0 ? 0 : NODE_INV_MASS;
  const isLast = idx === STRAP_SEGMENTS - 1;
  const r = vec();
  let b = nodes[idx + 1];
  const worldAttach = vec();
  if (isLast) {
    rotateVecByQuat(body.hang, body.quaternion, r);
    worldAttach.x = body.position.x + r.x;
    worldAttach.y = body.position.y + r.y;
    worldAttach.z = body.position.z + r.z;
    b = worldAttach;
  }
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dy, dz);
  const stretch = len - sim.restSegmentLength;
  if (stretch <= 0 || len < 1e-9) return;

  const invLen = 1 / len;
  const nx = dx * invLen;
  const ny = dy * invLen;
  const nz = dz * invLen;
  const nrm = vec(nx, ny, nz);
  const tA = vec();
  const tB = vec();
  const wb = isLast ? generalizedInvMass(body, r, nrm, tA, tB) : NODE_INV_MASS;
  const rate = (len - sim.lengths[idx]) / h;
  const tension = params.hold * Math.tanh((params.stiffness * stretch) / params.hold)
    + params.spring * stretch
    + params.bandDamping * Math.max(0, rate);
  const room = tension * h * h - sim.impulses[idx];
  if (room <= 0) return;

  const lambda = Math.min(stretch / (wa + wb), room);
  sim.impulses[idx] += lambda;
  if (wa > 0) {
    a.x += nx * lambda * wa;
    a.y += ny * lambda * wa;
    a.z += nz * lambda * wa;
  }
  if (isLast) {
    applyBodyImpulse(body, r, vec(-nx * lambda, -ny * lambda, -nz * lambda), tA, tB);
  } else {
    b.x -= nx * lambda * wb;
    b.y -= ny * lambda * wb;
    b.z -= nz * lambda * wb;
  }
}

function solveGrabPin(body, grab, target) {
  const r = vec();
  rotateVecByQuat(grab.local, body.quaternion, r);
  const dx = target.x - body.position.x - r.x;
  const dy = target.y - body.position.y - r.y;
  const dz = target.z - body.position.z - r.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 1e-9) return;
  const nrm = vec(dx / dist, dy / dist, dz / dist);
  const tA = vec();
  const tB = vec();
  const invM = generalizedInvMass(body, r, nrm, tA, tB);
  const lambda = dist / Math.max(invM, 1e-6);
  applyBodyImpulse(body, r, vec(nrm.x * lambda, nrm.y * lambda, nrm.z * lambda), tA, tB);
}

function stepFixedSubstep(sim, h, params, timeSec, pinTarget) {
  const { nodes, previous, velocities, body } = sim;
  const windX = params.breeze * (Math.sin(timeSec * 0.53) * 0.7 + Math.sin(timeSec * 1.31 + 1.7) * 0.3) * 3;
  const windZ = params.breeze * Math.sin(timeSec * 0.37 + 0.6) * 2;
  const nodeDrag = Math.exp(-params.nodeDrag * h);
  const linearDrag = Math.exp(-params.linearDrag * h);
  const angularDrag = Math.exp(-params.angularDrag * h);

  copyVec(nodes[0], sim.anchor);
  copyVec(previous[0], sim.anchor);
  for (let i = 1; i < STRAP_SEGMENTS; i += 1) {
    const v = velocities[i];
    v.y -= params.gravity * h;
    v.x += windX * h;
    v.z += windZ * h;
    copyVec(previous[i], nodes[i]);
    nodes[i].x += v.x * h;
    nodes[i].y += v.y * h;
    nodes[i].z += v.z * h;
  }

  copyVec(body.previous, body.position);
  body.previousQuaternion = { ...body.quaternion };
  const q = body.quaternion;
  const grab = sim.grab;
  if (grab) {
    // Quaternion turnDelta = grab.rotation * inv(q)
    const ix = -q.x, iy = -q.y, iz = -q.z, iw = q.w;
    const gr = grab.rotation;
    let tx = gr.w * ix + gr.x * iw + gr.y * iz - gr.z * iy;
    let ty = gr.w * iy - gr.x * iz + gr.y * iw + gr.z * ix;
    let tz = gr.w * iz + gr.x * iy - gr.y * ix + gr.z * iw;
    const tw = gr.w * iw - gr.x * ix - gr.y * iy - gr.z * iz;
    if (tw < 0) { tx = -tx; ty = -ty; tz = -tz; }
    const torque = vec(
      tx * 2 * params.gripStiffness - body.angular.x * params.gripDamping,
      ty * 2 * params.gripStiffness - body.angular.y * params.gripDamping,
      tz * 2 * params.gripStiffness - body.angular.z * params.gripDamping
    );
    const angAcc = vec();
    applyWorldInvInertia(body, torque, angAcc);
    body.angular.x += angAcc.x * h;
    body.angular.y += angAcc.y * h;
    body.angular.z += angAcc.z * h;
  }

  const up = vec(0, 1, 0);
  rotateVecByQuat(up, q, up);
  const frontX = -up.x * up.z;
  const frontY = -up.y * up.z;
  const frontZ = 1 - up.z * up.z;
  if (frontX * frontX + frontY * frontY + frontZ * frontZ > 1e-3) {
    const facing = vec(0, 0, 1);
    rotateVecByQuat(facing, q, facing);
    const cx = frontY * facing.z - frontZ * facing.y;
    const cy = frontZ * facing.x - frontX * facing.z;
    const cz = frontX * facing.y - frontY * facing.x;
    const sinYaw = cx * up.x + cy * up.y + cz * up.z;
    const cosYaw = frontX * facing.x + frontY * facing.y + frontZ * facing.z;
    const raw = Math.atan2(sinYaw, cosYaw);
    let turned = raw - sim.twistRaw;
    if (turned > Math.PI) turned -= Math.PI * 2;
    else if (turned < -Math.PI) turned += Math.PI * 2;
    sim.twist += turned;
    sim.twistRaw = raw;
  }

  if (!grab) {
    const spin = body.angular.x * up.x + body.angular.y * up.y + body.angular.z * up.z;
    const impulse = (params.twistStiffness * (sim.turnTarget - sim.twist) - params.twistDamping * spin) * h;
    body.angular.x += up.x * impulse;
    body.angular.y += up.y * impulse;
    body.angular.z += up.z * impulse;
  }

  body.velocity.y -= params.gravity * h;
  body.velocity.x += windX * 0.35 * h;
  body.velocity.z += windZ * 0.35 * h;
  body.position.x += body.velocity.x * h;
  body.position.y += body.velocity.y * h;
  body.position.z += body.velocity.z * h;
  integrateQuat(body.quaternion, body.angular, h);

  sim.impulses.fill(0);
  for (let it = 0; it < PBD_ITERATIONS; it += 1) {
    for (let i = 0; i < STRAP_SEGMENTS; i += 1) solveStrapSegment(sim, i, h, params);
    if (grab && pinTarget) solveGrabPin(body, grab, pinTarget);
  }

  for (let i = 1; i < STRAP_SEGMENTS; i += 1) {
    const v = velocities[i];
    v.x = ((nodes[i].x - previous[i].x) / h) * nodeDrag;
    v.y = ((nodes[i].y - previous[i].y) / h) * nodeDrag;
    v.z = ((nodes[i].z - previous[i].z) / h) * nodeDrag;
    const speed = Math.hypot(v.x, v.y, v.z);
    const scale = 1 / (1 + params.nodeAirDrag * speed * h);
    v.x *= scale; v.y *= scale; v.z *= scale;
  }

  body.velocity.x = (body.position.x - body.previous.x) / h;
  body.velocity.y = (body.position.y - body.previous.y) / h;
  body.velocity.z = (body.position.z - body.previous.z) / h;

  // dq = body.quaternion * inv(body.previousQuaternion)
  const pq = body.previousQuaternion;
  const pix = -pq.x, piy = -pq.y, piz = -pq.z, piw = pq.w;
  const q2 = body.quaternion;
  const dqx = q2.w * pix + q2.x * piw + q2.y * piz - q2.z * piy;
  const dqy = q2.w * piy - q2.x * piz + q2.y * piw + q2.z * pix;
  const dqz = q2.w * piz + q2.x * piy - q2.y * pix + q2.z * piw;
  const dqw = q2.w * piw - q2.x * pix - q2.y * piy - q2.z * piz;
  const sign = dqw < 0 ? -1 : 1;
  const angScale = (2 / h) * sign;
  body.angular.x = dqx * angScale;
  body.angular.y = dqy * angScale;
  body.angular.z = dqz * angScale;

  const normal = vec(0, 0, 1);
  rotateVecByQuat(normal, body.quaternion, normal);
  const across = body.velocity.x * normal.x + body.velocity.y * normal.y + body.velocity.z * normal.z;
  const alongX = body.velocity.x - normal.x * across;
  const alongY = body.velocity.y - normal.y * across;
  const alongZ = body.velocity.z - normal.z * across;
  const alongSpeed = Math.hypot(alongX, alongY, alongZ);
  const alongScale = 1 / (1 + params.airDrag * alongSpeed * h);
  const acrossOut = across / (1 + params.broadsideDrag * Math.abs(across) * h);
  body.velocity.x = (alongX * alongScale + normal.x * acrossOut) * linearDrag;
  body.velocity.y = (alongY * alongScale + normal.y * acrossOut) * linearDrag;
  body.velocity.z = (alongZ * alongScale + normal.z * acrossOut) * linearDrag;

  const spinSpeed = Math.hypot(body.angular.x, body.angular.y, body.angular.z);
  const spinScale = angularDrag / (1 + params.spinDrag * spinSpeed * h);
  body.angular.x *= spinScale;
  body.angular.y *= spinScale;
  body.angular.z *= spinScale;

  const linSq = body.velocity.x ** 2 + body.velocity.y ** 2 + body.velocity.z ** 2;
  if (linSq > 3600) {
    const k = 60 / Math.sqrt(linSq);
    body.velocity.x *= k; body.velocity.y *= k; body.velocity.z *= k;
  }
  const angSq = body.angular.x ** 2 + body.angular.y ** 2 + body.angular.z ** 2;
  if (angSq > 1600) {
    const k = 40 / Math.sqrt(angSq);
    body.angular.x *= k; body.angular.y *= k; body.angular.z *= k;
  }

  const endPin = vec();
  rotateVecByQuat(body.hang, body.quaternion, endPin);
  nodes[STRAP_SEGMENTS].x = body.position.x + endPin.x;
  nodes[STRAP_SEGMENTS].y = body.position.y + endPin.y;
  nodes[STRAP_SEGMENTS].z = body.position.z + endPin.z;
  for (let i = 0; i < STRAP_SEGMENTS; i += 1) {
    const d = nodes[i + 1];
    const c = nodes[i];
    sim.lengths[i] = Math.hypot(d.x - c.x, d.y - c.y, d.z - c.z);
  }
}

export function stepBadgeSimulation(sim, rawDt, params) {
  if (!sim) return { substeps: 0, resting: true, recovered: false };
  const clampedDt = Number.isFinite(rawDt) && rawDt > 0 ? Math.min(rawDt, MAX_WALL_DT) : 0;
  sim.accumulator += clampedDt;
  let substeps = Math.floor(sim.accumulator / FIXED_SUBSTEP);
  if (substeps > MAX_SUBSTEPS) {
    substeps = MAX_SUBSTEPS;
    sim.accumulator = 0;
  } else {
    sim.accumulator -= substeps * FIXED_SUBSTEP;
  }

  const grab = sim.grab;
  const pinTarget = grab ? vec() : null;
  for (let s = 0; s < substeps; s += 1) {
    sim.simTime += FIXED_SUBSTEP;
    sim.totalSubsteps += 1;
    if (grab && pinTarget) {
      const alpha = (s + 1) / substeps;
      pinTarget.x = mix(grab.from.x, grab.target.x, alpha);
      pinTarget.y = mix(grab.from.y, grab.target.y, alpha);
      pinTarget.z = mix(grab.from.z, grab.target.z, alpha);
    }
    stepFixedSubstep(sim, FIXED_SUBSTEP, params, sim.simTime, pinTarget);
  }
  if (grab && substeps > 0) {
    copyVec(grab.from, grab.target);
  }

  let recovered = false;
  if (!isSimulationFinite(sim)) {
    sim.resets += 1;
    recovered = true;
    placeBadgeHanging(sim, sim.layout, false);
  }

  const b = sim.body;
  let energy = b.velocity.x ** 2 + b.velocity.y ** 2 + b.velocity.z ** 2
    + (b.angular.x ** 2 + b.angular.y ** 2 + b.angular.z ** 2) * 0.3;
  for (let i = 1; i < STRAP_SEGMENTS; i += 1) {
    const v = sim.velocities[i];
    energy += (v.x ** 2 + v.y ** 2 + v.z ** 2) * 0.05;
  }
  sim.calmTime = energy < 2e-4 ? sim.calmTime + clampedDt : 0;
  const resting = sim.calmTime > 1.2 && !sim.grab && params.breeze === 0;
  return { substeps, resting, recovered };
}
