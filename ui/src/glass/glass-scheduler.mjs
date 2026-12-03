/**
 * Dirty-driven coalescing render scheduler for LocalGlassSurface.
 * Prevents idle rAF spin on static content while honoring visibility,
 * page visibility, reduced motion, context loss, and clean disposal.
 */

import { framePolicy } from '../components/frame-policy.mjs';

export function createGlassScheduler({
  initialVisible = true,
  initialPageVisible = true,
  initialReducedMotion = false,
  raf = cb => requestAnimationFrame(cb),
  cancelRaf = id => cancelAnimationFrame(id),
  onFrame
} = {}) {
  let dirty = false;
  let continuous = false;
  let visible = Boolean(initialVisible);
  let pageVisible = Boolean(initialPageVisible);
  let reducedMotion = Boolean(initialReducedMotion);
  let contextLost = false;
  let disposed = false;
  let pendingRafId = null;
  let drawCount = 0;
  let generation = 0;

  const cancelPending = () => {
    if (pendingRafId !== null) {
      cancelRaf(pendingRafId);
      pendingRafId = null;
    }
  };

  const canPaint = () => {
    const policy = framePolicy({
      visible,
      pageVisible,
      blurred: reducedMotion,
      lost: contextLost,
      alive: !disposed,
      dirty: dirty || continuous
    });
    return policy.paint;
  };

  const flush = timestamp => {
    pendingRafId = null;
    if (!canPaint()) return;
    const wasContinuous = continuous;
    dirty = false;
    continuous = false;
    drawCount += 1;
    let keepAnimating = false;
    try {
      keepAnimating = Boolean(onFrame?.({ timestamp, reducedMotion, generation, wasContinuous }));
    } catch (err) {
      cancelPending();
      throw err;
    }
    if (keepAnimating && !reducedMotion && !disposed && !contextLost && visible && pageVisible) {
      continuous = true;
      scheduleIfNeeded();
    }
  };

  const scheduleIfNeeded = () => {
    if (pendingRafId !== null || !canPaint()) return;
    pendingRafId = raf(flush);
  };

  const markDirty = ({ animate = false, bumpGeneration = false } = {}) => {
    if (disposed) return false;
    if (bumpGeneration) generation += 1;
    dirty = true;
    if (animate && !reducedMotion) continuous = true;
    scheduleIfNeeded();
    return pendingRafId !== null;
  };

  const setEnvironment = (patch = {}) => {
    if (disposed) return;
    if ('visible' in patch) visible = Boolean(patch.visible);
    if ('pageVisible' in patch) pageVisible = Boolean(patch.pageVisible);
    if ('reducedMotion' in patch) reducedMotion = Boolean(patch.reducedMotion);
    if ('contextLost' in patch) contextLost = Boolean(patch.contextLost);

    if (disposed || contextLost || !visible || !pageVisible) {
      cancelPending();
      return;
    }
    if (reducedMotion) continuous = false;
    if (dirty || continuous) scheduleIfNeeded();
  };

  const bumpGeneration = () => {
    generation += 1;
    return generation;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    dirty = false;
    continuous = false;
    generation += 1;
    cancelPending();
  };

  const getState = () => ({
    dirty,
    continuous,
    visible,
    pageVisible,
    reducedMotion,
    contextLost,
    disposed,
    activeFrameCount: pendingRafId === null ? 0 : 1,
    drawCount,
    generation
  });

  return {
    markDirty,
    setEnvironment,
    bumpGeneration,
    dispose,
    getState
  };
}
