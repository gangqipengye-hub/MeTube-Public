import {
  clamp,
  computeDragSensitivity,
  itemArcOffset,
  wrapSignedUnit
} from './orbit-layout.mjs';

export const ORBIT_DRAG_THRESHOLD_PX = 5;
export const ORBIT_CLICK_SUPPRESS_MS = 400;

export function createOrbitDragSession({ pointerId, x, y, lut, scale }) {
  return {
    id: pointerId,
    startX: x,
    startY: y,
    active: false,
    abortedVertical: false,
    anchorAlong: 0,
    rate: computeDragSensitivity(lut, scale),
    samples: []
  };
}

export function stepOrbitDragSession(drag, x, y, nowMs) {
  if (!drag || drag.abortedVertical) return { kind: 'ignore' };
  const dx = x - drag.startX;
  const dy = y - drag.startY;
  let justActivated = false;

  if (!drag.active) {
    if (Math.abs(dx) < ORBIT_DRAG_THRESHOLD_PX && Math.abs(dy) < ORBIT_DRAG_THRESHOLD_PX) {
      return { kind: 'pending' };
    }
    if (Math.abs(dy) > Math.abs(dx)) {
      drag.abortedVertical = true;
      return { kind: 'vertical-scroll' };
    }
    if (Math.abs(dx) < ORBIT_DRAG_THRESHOLD_PX) return { kind: 'pending' };
    drag.active = true;
    drag.anchorAlong = dx;
    justActivated = true;
  }

  const deltaPx = dx - drag.anchorAlong;
  drag.anchorAlong = dx;
  drag.samples.push([nowMs, dx]);
  while (drag.samples.length > 2 && nowMs - drag.samples[0][0] > 100) {
    drag.samples.shift();
  }

  const manualDelta = drag.rate ? deltaPx / drag.rate : 0;
  return { kind: 'drag', justActivated, manualDelta };
}

export function finishOrbitDragSession(drag, nowMs, cancelled = false) {
  if (!drag || !drag.active) {
    return { wasActive: false, glideVelocity: 0 };
  }
  let glideVelocity = 0;
  const s = drag.samples;
  if (!cancelled && s.length > 1 && drag.rate) {
    const [t0, x0] = s[0];
    const [t1, x1] = s[s.length - 1];
    if (t1 > t0 && nowMs - t1 < 80) {
      glideVelocity = clamp((((x1 - x0) / (t1 - t0)) * 1000) / drag.rate, -3, 3);
    }
  }
  return { wasActive: true, glideVelocity };
}

export function computeClickToFrontDelta(index, count, phase, cfg, lut) {
  if (!lut || index < 0 || count <= 0) return 0;
  const currentU = phase + itemArcOffset(index, count, cfg, lut.perimeter);
  return wrapSignedUnit(lut.frontPhase - currentU);
}
