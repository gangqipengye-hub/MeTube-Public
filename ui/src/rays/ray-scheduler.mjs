/**
 * Coalescing rAF & finite active-window scheduler for CinematicLightField.
 * Uses shared frame-policy.mjs visibility/focus gating, enforces a >=7.5ms GPU
 * draw guard, isolates host pointer bounds, and settles cleanly to zero active rAFs.
 */

import { wakeVisibleFrame } from '../components/frame-policy.mjs';

export const MIN_DRAW_INTERVAL_MS = 7.5;
export const DEFAULT_ACTIVE_WINDOW_MS = 3800;
export const FOCUS_ACTIVE_WINDOW_MS = 2000;

export function createRayScheduler({
  initialVisible = true,
  initialPageVisible = true,
  initialBlurred = false,
  initialReducedMotion = false,
  now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
  raf = cb => requestAnimationFrame(cb),
  cancelRaf = id => cancelAnimationFrame(id),
  onRender,
  onStateChange
} = {}) {
  let visible = Boolean(initialVisible);
  let pageVisible = Boolean(initialPageVisible);
  let blurred = Boolean(initialBlurred);
  let reducedMotion = Boolean(initialReducedMotion);
  let lost = false;
  let disposed = false;
  let dirty = true;
  let rafId = null;
  let lastDrawAt = 0;
  let lastDrawIntervalMs = 0;
  let activeUntil = now() + (reducedMotion ? 0 : DEFAULT_ACTIVE_WINDOW_MS);
  let contextGeneration = 0;
  let frameCallbacks = 0;
  let drawCount = 0;
  let skippedDrawCount = 0;
  let settling = false;

  const cancelPending = () => {
    if (rafId !== null) {
      cancelRaf(rafId);
      rafId = null;
    }
  };

  const notify = () => {
    onStateChange?.();
  };

  const renderFrame = (timestamp, staticFrame = false) => {
    rafId = null;
    frameCallbacks += 1;
    if (disposed || lost || !visible || !pageVisible || (blurred && !staticFrame)) {
      notify();
      return;
    }

    const elapsed = lastDrawAt > 0 ? timestamp - lastDrawAt : MIN_DRAW_INTERVAL_MS;
    if (!staticFrame && lastDrawAt > 0 && elapsed > 0 && elapsed < MIN_DRAW_INTERVAL_MS) {
      skippedDrawCount += 1;
      if (visible && pageVisible && !blurred && !reducedMotion && !lost && !disposed && (dirty || settling || timestamp < activeUntil)) {
        rafId = raf(ts => renderFrame(ts, false));
      }
      notify();
      return;
    }

    lastDrawIntervalMs = lastDrawAt > 0 ? Math.max(0, elapsed) : 0;
    lastDrawAt = timestamp;
    dirty = false;
    drawCount += 1;

    let result = { keepAnimating: false, settling: false };
    try {
      result = onRender?.({
        timestamp,
        staticFrame,
        reducedMotion,
        contextGeneration
      }) || result;
    } catch (err) {
      cancelPending();
      notify();
      throw err;
    }

    settling = Boolean(result.settling);
    const keepActive = Boolean(result.keepAnimating) && timestamp < activeUntil;
    if (!staticFrame && !reducedMotion && !blurred && !lost && !disposed && visible && pageVisible && (keepActive || settling)) {
      rafId = raf(ts => renderFrame(ts, false));
    }
    notify();
  };

  const evaluatePolicy = () => {
    if (disposed || lost || !visible || !pageVisible) {
      notify();
      return;
    }
    const isBlurredOrReduced = blurred || reducedMotion;
    wakeVisibleFrame(
      {
        visible,
        pageVisible,
        blurred: isBlurredOrReduced,
        lost,
        alive: !disposed,
        dirty: dirty || settling || now() < activeUntil
      },
      {
        pending: rafId !== null,
        paint: () => renderFrame(now(), true),
        request: () => {
          lastDrawAt = 0;
          rafId = raf(ts => renderFrame(ts, false));
        }
      }
    );
    notify();
  };

  const wake = (windowMs = DEFAULT_ACTIVE_WINDOW_MS, { markDirty = true } = {}) => {
    if (disposed) return;
    if (markDirty) dirty = true;
    const currentNow = now();
    if (!reducedMotion && windowMs > 0) {
      activeUntil = Math.max(activeUntil, currentNow + windowMs);
    }
    evaluatePolicy();
  };

  const setEnvironment = (patch = {}) => {
    if (disposed) return;
    const wasHidden = !visible || !pageVisible;
    const wasBlurred = blurred;
    const wasReduced = reducedMotion;

    if ('visible' in patch) visible = Boolean(patch.visible);
    if ('pageVisible' in patch) pageVisible = Boolean(patch.pageVisible);
    if ('blurred' in patch) blurred = Boolean(patch.blurred);
    if ('reducedMotion' in patch) reducedMotion = Boolean(patch.reducedMotion);
    if ('contextLost' in patch) {
      lost = Boolean(patch.contextLost);
      if (!lost && 'bumpGeneration' in patch && patch.bumpGeneration) {
        contextGeneration += 1;
      }
    }

    if (lost || !visible || !pageVisible) {
      cancelPending();
      lastDrawAt = 0;
      notify();
      return;
    }

    if (blurred && !wasBlurred) {
      cancelPending();
      notify();
      return;
    }

    if (reducedMotion && !wasReduced) {
      cancelPending();
      activeUntil = 0;
      settling = false;
      dirty = true;
      evaluatePolicy();
      return;
    }

    if (!reducedMotion && wasReduced) {
      dirty = true;
      activeUntil = Math.max(activeUntil, now() + DEFAULT_ACTIVE_WINDOW_MS);
    } else if ((wasHidden || wasBlurred) && visible && pageVisible && !blurred && !reducedMotion) {
      dirty = true;
      activeUntil = Math.max(activeUntil, now() + FOCUS_ACTIVE_WINDOW_MS);
    }

    evaluatePolicy();
  };

  const getContextGeneration = () => contextGeneration;
  const bumpContextGeneration = () => {
    contextGeneration += 1;
    return contextGeneration;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    dirty = false;
    settling = false;
    activeUntil = 0;
    contextGeneration += 1;
    cancelPending();
    notify();
  };

  const getDiagnostics = () => ({
    state: disposed ? 'disposed' : lost ? 'lost' : 'ready',
    activeFrameCount: rafId === null ? 0 : 1,
    frameCallbacks,
    drawCount,
    skippedDrawCount,
    contextGeneration,
    lastDrawIntervalMs: Math.round(lastDrawIntervalMs * 100) / 100,
    reducedMotion,
    visible,
    pageVisible,
    blurred
  });

  return {
    wake,
    setEnvironment,
    getContextGeneration,
    bumpContextGeneration,
    dispose,
    getDiagnostics
  };
}
