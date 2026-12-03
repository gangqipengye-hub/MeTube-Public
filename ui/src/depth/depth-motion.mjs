import { clamp, sanitizePositive } from './depth-layout.mjs';

export function easeOutCubic(t) {
  const x = clamp(t, 0, 1);
  return 1 - Math.pow(1 - x, 3);
}

/**
 * Elapsed-time driver for depth rail transitions.
 * Synchronously settles when reduced-motion is enabled, the page is hidden,
 * duration is zero, or the travel delta is negligible.
 */
export function startDepthMotion({
  from,
  to,
  durationMs = 700,
  reducedMotion = false,
  hidden = false,
  now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
  raf = cb => requestAnimationFrame(cb),
  cancelRaf = id => cancelAnimationFrame(id),
  onUpdate,
  onComplete
}) {
  const startVal = Number.isFinite(from) ? from : 0;
  const endVal = Number.isFinite(to) ? to : startVal;
  const dur = sanitizePositive(durationMs, 700, 0);

  let cancelled = false;
  let finished = false;
  let rafId = null;
  let startTime = null;

  const finishImmediately = () => {
    if (cancelled || finished) return;
    finished = true;
    rafId = null;
    onUpdate?.(endVal);
    onComplete?.(endVal);
  };

  if (reducedMotion || hidden || dur <= 0 || Math.abs(endVal - startVal) < 1e-6) {
    finishImmediately();
    return {
      isActive: () => false,
      snap() {},
      cancel() { cancelled = true; }
    };
  }

  const tick = ts => {
    if (cancelled || finished) {
      rafId = null;
      return;
    }
    const currentTs = Number.isFinite(ts) ? ts : now();
    if (startTime === null) startTime = currentTs;
    const elapsed = Math.max(0, currentTs - startTime);
    const progress = clamp(elapsed / dur, 0, 1);
    const value = startVal + (endVal - startVal) * easeOutCubic(progress);
    onUpdate?.(value);
    if (progress >= 1) {
      finished = true;
      rafId = null;
      onComplete?.(endVal);
      return;
    }
    rafId = raf(tick);
  };

  startTime = now();
  rafId = raf(tick);

  return {
    isActive: () => !cancelled && !finished && rafId !== null,
    snap() {
      if (cancelled || finished) return;
      if (rafId !== null) {
        cancelRaf(rafId);
        rafId = null;
      }
      finishImmediately();
    },
    cancel() {
      if (cancelled) return;
      cancelled = true;
      if (rafId !== null) {
        cancelRaf(rafId);
        rafId = null;
      }
    }
  };
}
