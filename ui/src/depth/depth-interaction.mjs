import { clamp, normalizeIndex, sanitizePositive, wrapContinuousPos } from './depth-layout.mjs';

export function computeDragStepPx(cardWidth, scale) {
  return Math.max(sanitizePositive(cardWidth, 300, 1) * 0.55 * sanitizePositive(scale, 1, 0.1), 40);
}

export function createDragState({ pointerId, clientX, startPos, now }) {
  return {
    id: pointerId,
    x: clientX,
    startPos,
    lastX: clientX,
    lastT: now,
    v: 0,
    moved: false
  };
}

export function stepDragState(drag, clientX, now, { count, loop, cardWidth, scale }) {
  if (!drag || count < 2) return null;
  const stepPx = computeDragStepPx(cardWidth, scale);
  const dx = clientX - drag.x;
  const justMoved = !drag.moved && Math.abs(dx) > 4;
  if (justMoved) drag.moved = true;
  if (!drag.moved) return { moved: false, justMoved: false, pos: drag.startPos };

  const dt = Math.max(now - drag.lastT, 1);
  drag.v = (clientX - drag.lastX) / dt;
  drag.lastX = clientX;
  drag.lastT = now;

  const rawPos = drag.startPos - dx / stepPx;
  const nextPos = loop ? rawPos : wrapContinuousPos(rawPos, count, false);
  return { moved: true, justMoved, pos: nextPos };
}

export function finishDragTarget(drag, currentPos, { count, loop, cardWidth, scale, cancelled = false }) {
  if (!drag || !drag.moved || count <= 0) return null;
  if (cancelled) {
    return normalizeIndex(Math.round(currentPos), count, loop);
  }
  const stepPx = computeDragStepPx(cardWidth, scale);
  const momentum = clamp(-(drag.v * 180) / stepPx, -2, 2);
  const rounded = Math.round(currentPos + momentum);
  return loop ? rounded : clamp(rounded, 0, count - 1);
}

export function computeWheelStep(deltaX, deltaY, deltaMode, cardWidth) {
  const dx = Number.isFinite(deltaX) ? deltaX : 0;
  const dy = Number.isFinite(deltaY) ? deltaY : 0;
  const raw = Math.abs(dx) > Math.abs(dy) ? dx : dy;
  if (raw === 0) return 0;
  const delta = deltaMode === 1 ? raw * 24 : raw;
  return clamp(delta / (sanitizePositive(cardWidth, 300, 1) * 0.9), -0.6, 0.6);
}
