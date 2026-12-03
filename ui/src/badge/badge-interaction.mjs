/**
 * Pointer drag, click-to-flip, and forced pointer-capture cleanup controller for ProfileBadgeRig.
 * Ensures pointercancel, lostpointercapture, window blur, hidden tab, or reduced-motion transition
 * releases active grab & pointer capture deterministically (L-R04 / P06).
 */

export const CLICK_MAX_DURATION_MS = 450;
export const CLICK_MAX_TRAVEL_PX = 6;

export function createBadgeInteraction({
  canvas,
  isInteractive = () => true,
  isReducedMotion = () => false,
  pickHit,
  projectTarget,
  onGrabStart,
  onGrabMove,
  onGrabEnd,
  onFlip,
  onWake,
  now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())
} = {}) {
  let press = null;
  let activePointerId = null;
  let grabbing = false;
  let hovering = false;
  let disposed = false;

  const setCursor = value => {
    if (canvas?.style && canvas.style.cursor !== value) {
      canvas.style.cursor = value;
    }
  };

  const releaseCapture = pointerId => {
    const id = pointerId ?? activePointerId;
    activePointerId = null;
    if (id === null || id === undefined) return;
    try {
      if (typeof canvas?.hasPointerCapture === 'function') {
        if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
      } else {
        canvas?.releasePointerCapture?.(id);
      }
    } catch {}
  };

  const finishGrab = ({ allowFlip = false, eventType = '', pointerType = 'mouse', pointerId = null } = {}) => {
    if (!grabbing && activePointerId === null && !press) return false;
    const activePress = press;
    press = null;
    grabbing = false;
    releaseCapture(pointerId);
    onGrabEnd?.();
    if (allowFlip && activePress && eventType === 'pointerup' && (now() - activePress.time) < CLICK_MAX_DURATION_MS) {
      onFlip?.(activePress.point);
    }
    setCursor(hovering && pointerType !== 'touch' && !isReducedMotion() ? 'grab' : '');
    onWake?.();
    return true;
  };

  const onPointerDown = event => {
    if (disposed || !isInteractive() || isReducedMotion() || event.button > 0) return;
    const hit = pickHit?.(event);
    if (!hit) return;
    grabbing = true;
    activePointerId = event.pointerId ?? null;
    press = { x: event.clientX, y: event.clientY, time: now(), point: hit.point };
    if (activePointerId !== null) {
      try { canvas?.setPointerCapture?.(activePointerId); } catch {}
    }
    onGrabStart?.(hit);
    setCursor('grabbing');
    event.preventDefault?.();
    onWake?.();
  };

  const onPointerMove = event => {
    if (disposed || !isInteractive()) return;
    if (grabbing) {
      if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > CLICK_MAX_TRAVEL_PX) {
        press = null;
      }
      const nextTarget = projectTarget?.(event);
      if (nextTarget) onGrabMove?.(nextTarget);
      onWake?.();
      return;
    }
    if (event.pointerType === 'touch' || isReducedMotion()) return;
    hovering = Boolean(pickHit?.(event));
    setCursor(hovering ? 'grab' : '');
  };

  const onPointerUp = event => {
    if (disposed) return;
    finishGrab({
      allowFlip: event.type === 'pointerup',
      eventType: event.type,
      pointerType: event.pointerType,
      pointerId: event.pointerId
    });
  };

  const onTouchStart = event => {
    if (disposed || !isInteractive() || isReducedMotion() || event.touches?.length !== 1) return;
    if (pickHit?.(event.touches[0])) {
      event.preventDefault?.();
    }
  };

  const cancelGrab = () => {
    hovering = false;
    return finishGrab({ allowFlip: false, eventType: 'cancel' });
  };

  canvas?.addEventListener?.('pointerdown', onPointerDown);
  canvas?.addEventListener?.('pointermove', onPointerMove);
  canvas?.addEventListener?.('pointerup', onPointerUp);
  canvas?.addEventListener?.('pointercancel', onPointerUp);
  canvas?.addEventListener?.('lostpointercapture', onPointerUp);
  canvas?.addEventListener?.('touchstart', onTouchStart, { passive: false });

  const dispose = () => {
    if (disposed) return;
    cancelGrab();
    disposed = true;
    canvas?.removeEventListener?.('pointerdown', onPointerDown);
    canvas?.removeEventListener?.('pointermove', onPointerMove);
    canvas?.removeEventListener?.('pointerup', onPointerUp);
    canvas?.removeEventListener?.('pointercancel', onPointerUp);
    canvas?.removeEventListener?.('lostpointercapture', onPointerUp);
    canvas?.removeEventListener?.('touchstart', onTouchStart);
  };

  return {
    cancelGrab,
    isGrabbing: () => grabbing,
    hasActiveCapture: () => activePointerId !== null,
    dispose
  };
}
