/**
 * Frame-policy-aware rAF scheduler for ProfileBadgeRig.
 * Integrates shared framePolicy and wakeVisibleFrame contracts, enforces >=7.5ms GPU draw cadence,
 * resets accumulated clock gaps on visibility/focus resume, and updates activeFrameCount cleanly.
 */

import { framePolicy, wakeVisibleFrame } from '../components/frame-policy.mjs';

export const MIN_DRAW_INTERVAL_MS = 7.5;

export function createBadgeScheduler({
  initialVisible = true,
  initialPageVisible = true,
  initialBlurred = false,
  initialReducedMotion = false,
  now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
  raf = cb => requestAnimationFrame(cb),
  cancelRaf = id => cancelAnimationFrame(id),
  onStep,
  onRender,
  onSuspend,
  onStateChange
} = {}) {
  let alive = true;
  let visible = Boolean(initialVisible);
  let pageVisible = Boolean(initialPageVisible);
  let blurred = Boolean(initialBlurred);
  let reducedMotion = Boolean(initialReducedMotion);
  let contextLost = false;
  let resting = false;
  let rafId = null;
  let lastFrameAt = 0;
  let lastDrawAt = 0;
  let lastDrawIntervalMs = 0;
  let frameCallbacks = 0;
  let drawCount = 0;
  let skippedDrawCount = 0;
  let renderErrors = 0;

  const buildPolicyState = () => ({
    alive,
    visible,
    pageVisible,
    blurred: blurred || reducedMotion,
    lost: contextLost,
    dirty: true
  });

  const canPaint = () => framePolicy(buildPolicyState()).paint;
  const canAnimate = () => framePolicy(buildPolicyState()).animate;

  const notify = () => {
    onStateChange?.();
  };

  const cancelPending = () => {
    if (rafId !== null) {
      cancelRaf(rafId);
      rafId = null;
    }
    lastFrameAt = 0;
  };

  const suspend = reason => {
    cancelPending();
    lastDrawAt = 0;
    onSuspend?.(reason);
    notify();
  };

  const executeStaticPaint = () => {
    if (!canPaint()) {
      notify();
      return;
    }
    try {
      drawCount += 1;
      onRender?.({ staticFrame: true });
    } catch {
      renderErrors += 1;
    }
    notify();
  };

  const tick = timestamp => {
    rafId = null;
    frameCallbacks += 1;
    if (!canAnimate()) {
      notify();
      return;
    }

    const elapsedDraw = lastDrawAt > 0 ? timestamp - lastDrawAt : MIN_DRAW_INTERVAL_MS;
    if (lastDrawAt > 0 && elapsedDraw > 0 && elapsedDraw < MIN_DRAW_INTERVAL_MS) {
      skippedDrawCount += 1;
      if (canAnimate()) {
        rafId = raf(tick);
      }
      notify();
      return;
    }

    const dt = lastFrameAt > 0 ? Math.max(0, (timestamp - lastFrameAt) / 1000) : 0;
    lastFrameAt = timestamp;
    lastDrawIntervalMs = lastDrawAt > 0 ? Math.max(0, elapsedDraw) : 0;
    lastDrawAt = timestamp;

    let stepResult = { resting: false };
    try {
      stepResult = onStep?.({ dt, timestamp, reducedMotion }) || stepResult;
    } catch {
      renderErrors += 1;
      cancelPending();
      notify();
      return;
    }

    if (canPaint()) {
      try {
        drawCount += 1;
        onRender?.({ staticFrame: false });
      } catch {
        renderErrors += 1;
      }
    }

    resting = Boolean(stepResult.resting);
    if (canAnimate() && !resting) {
      rafId = raf(tick);
    }
    notify();
  };

  const wake = ({ resetResting = true } = {}) => {
    if (!alive || contextLost) {
      notify();
      return;
    }
    if (resetResting) resting = false;
    wakeVisibleFrame(buildPolicyState(), {
      pending: rafId !== null,
      paint: executeStaticPaint,
      request: () => {
        resting = false;
        lastFrameAt = now();
        lastDrawAt = 0;
        rafId = raf(tick);
      }
    });
    notify();
  };

  const setEnvironment = (patch = {}) => {
    if (!alive) return;
    if ('visible' in patch) visible = Boolean(patch.visible);
    if ('pageVisible' in patch) pageVisible = Boolean(patch.pageVisible);
    if ('blurred' in patch) blurred = Boolean(patch.blurred);
    if ('reducedMotion' in patch) reducedMotion = Boolean(patch.reducedMotion);
    if ('contextLost' in patch) contextLost = Boolean(patch.contextLost);

    if (contextLost) {
      suspend('context-lost');
      return;
    }
    if (!visible || !pageVisible) {
      suspend('hidden');
      return;
    }
    if (blurred || reducedMotion) {
      cancelPending();
      onSuspend?.(reducedMotion ? 'reduced-motion' : 'blurred');
      executeStaticPaint();
      return;
    }
    wake({ resetResting: true });
  };

  const dispose = () => {
    if (!alive) return;
    alive = false;
    cancelPending();
    lastDrawAt = 0;
    notify();
  };

  const getDiagnostics = () => ({
    state: !alive ? 'disposed' : contextLost ? 'lost' : 'ready',
    activeFrameCount: rafId === null ? 0 : 1,
    frameCallbacks,
    drawCount,
    skippedDrawCount,
    lastDrawIntervalMs: Math.round(lastDrawIntervalMs * 100) / 100,
    renderErrors,
    resting,
    visible,
    pageVisible,
    blurred,
    reducedMotion
  });

  return {
    wake,
    setEnvironment,
    suspend,
    canPaint,
    canAnimate,
    dispose,
    getDiagnostics
  };
}
