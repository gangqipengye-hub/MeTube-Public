import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  computeCardLayout,
  computeResponsiveScale,
  normalizeCarouselConfig,
  resolveTargetPosition,
  sanitizePositive,
  wrapContinuousPos
} from './depth-layout.mjs';
import { startDepthMotion } from './depth-motion.mjs';
import {
  computeWheelStep,
  createDragState,
  finishDragTarget,
  stepDragState
} from './depth-interaction.mjs';
import './depth-rail.css';

const EMPTY_ITEMS = [];
const normalizeItem = item => (typeof item === 'string' ? { image: item, alt: '' } : item && typeof item === 'object' ? item : { image: '', alt: '' });

export default function DepthRail({
  items = EMPTY_ITEMS,
  cardWidth = 300,
  cardHeight = 380,
  radius = 18,
  tint = '#05060a',
  depth = 220,
  spread = 90,
  tilt = 22,
  tiltDirection = 'right',
  perspective = 1400,
  visibleCards = 4,
  falloff = 0.2,
  blur = 6,
  duration = 700,
  autoplay = false,
  autoplayDelay = 3200,
  loop = true,
  showControls = true,
  showIndicators = true,
  onChange,
  className = ''
}) {
  const data = useMemo(() => (Array.isArray(items) ? items : EMPTY_ITEMS).map(normalizeItem), [items]);
  const count = data.length;
  const safeWidth = sanitizePositive(cardWidth, 300, 1);
  const safeHeight = sanitizePositive(cardHeight, 380, 1);
  const safeRadius = sanitizePositive(radius, 18, 0);
  const safePerspective = sanitizePositive(perspective, 1400, 100);

  const rootRef = useRef(null);
  const cardRefs = useRef([]);
  const overlayRefs = useRef([]);

  const posRef = useRef(0);
  const focusRef = useRef(0);
  const motionRef = useRef(null);
  const scaleRef = useRef(1);
  const dragRef = useRef(null);
  const suppressClickUntilRef = useRef(0);
  const wheelTimerRef = useRef(null);
  const autoTimerRef = useRef(null);
  const reducedRef = useRef(false);
  const hiddenRef = useRef(typeof document !== 'undefined' ? Boolean(document.hidden) : false);
  const hoveredRef = useRef(false);
  const focusedRef = useRef(false);

  const cfgRef = useRef(normalizeCarouselConfig());
  const onChangeRef = useRef(onChange);
  const dataRef = useRef(data);

  const [active, setActive] = useState(0);

  onChangeRef.current = onChange;
  dataRef.current = data;
  cfgRef.current = normalizeCarouselConfig({
    count,
    depth,
    spread,
    tilt,
    tiltDirection,
    visibleCards,
    falloff,
    blur,
    duration,
    autoplayDelay,
    loop,
    cardWidth: safeWidth,
    cardHeight: safeHeight
  });

  const applyLayout = useCallback(pos => {
    const cfg = cfgRef.current;
    const n = cfg.count;
    cardRefs.current.length = n;
    overlayRefs.current.length = n;
    if (!n) return;
    const sc = scaleRef.current;

    for (let i = 0; i < n; i++) {
      const el = cardRefs.current[i];
      if (!el) continue;
      const metrics = computeCardLayout(i, pos, cfg, sc);
      el.style.transform = metrics.styles.transform;
      el.style.opacity = metrics.styles.opacity;
      el.style.filter = metrics.styles.filter;
      el.style.zIndex = metrics.styles.zIndex;
      el.style.pointerEvents = metrics.styles.pointerEvents;

      const ov = overlayRefs.current[i];
      if (ov) ov.style.opacity = metrics.styles.tintOpacity;
    }
  }, []);

  const notify = useCallback(idx => {
    setActive(idx);
    onChangeRef.current?.(idx, dataRef.current[idx]);
  }, []);

  const stopMotion = useCallback(() => {
    motionRef.current?.cancel();
    motionRef.current = null;
  }, []);

  const animateTo = useCallback(
    (targetPos, animate) => {
      motionRef.current?.cancel();
      const cfg = cfgRef.current;
      const shouldSnap = !animate || reducedRef.current || hiddenRef.current || cfg.duration <= 0;
      motionRef.current = startDepthMotion({
        from: posRef.current,
        to: targetPos,
        durationMs: shouldSnap ? 0 : cfg.duration,
        reducedMotion: reducedRef.current,
        hidden: hiddenRef.current,
        onUpdate: val => {
          posRef.current = val;
          applyLayout(val);
        },
        onComplete: settled => {
          posRef.current = wrapContinuousPos(settled, cfgRef.current.count, cfgRef.current.loop);
          applyLayout(posRef.current);
          motionRef.current = null;
        }
      });
    },
    [applyLayout]
  );

  const setFocus = useCallback(
    (rawIndex, animate = true) => {
      const cfg = cfgRef.current;
      const n = cfg.count;
      if (!n) return;
      const { index, targetPos } = resolveTargetPosition(posRef.current, rawIndex, n, cfg.loop);
      animateTo(targetPos, animate);
      if (index !== focusRef.current) {
        focusRef.current = index;
        notify(index);
      }
    },
    [animateTo, notify]
  );

  const navigateBy = useCallback(step => {
    const cfg = cfgRef.current;
    if (!cfg.count) return;
    if (!cfg.loop && ((step < 0 && focusRef.current <= 0) || (step > 0 && focusRef.current >= cfg.count - 1))) {
      return;
    }
    setFocus(focusRef.current + step, true);
  }, [setFocus]);

  // Keep state consistent when items array grows or shrinks dynamically.
  useEffect(() => {
    if (count === 0) {
      stopMotion();
      posRef.current = 0;
      if (focusRef.current !== 0) {
        focusRef.current = 0;
        setActive(0);
      }
      return;
    }
    if (focusRef.current >= count) {
      const clamped = count - 1;
      posRef.current = clamped;
      focusRef.current = clamped;
      notify(clamped);
    } else {
      posRef.current = wrapContinuousPos(posRef.current, count, loop);
    }
    applyLayout(posRef.current);
  }, [count, loop, applyLayout, notify, stopMotion]);

  // Track reduced-motion and tab visibility changes for immediate motion settle.
  useEffect(() => {
    const query = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
    const syncPrefs = () => {
      reducedRef.current = Boolean(query?.matches);
      hiddenRef.current = typeof document !== 'undefined' ? Boolean(document.hidden) : false;
      if (reducedRef.current || hiddenRef.current) {
        motionRef.current?.snap();
      }
    };
    syncPrefs();
    query?.addEventListener?.('change', syncPrefs);
    document?.addEventListener?.('visibilitychange', syncPrefs);
    return () => {
      query?.removeEventListener?.('change', syncPrefs);
      document?.removeEventListener?.('visibilitychange', syncPrefs);
    };
  }, []);

  // Measure container width and rescale card stage proportionally on resize.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = width => {
      const cfg = cfgRef.current;
      scaleRef.current = computeResponsiveScale(width, cfg.cardWidth, cfg.spread);
      applyLayout(posRef.current);
    };
    measure(root.getBoundingClientRect?.().width || root.clientWidth || 0);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(entries => {
      const w = entries[0]?.contentRect?.width ?? 0;
      measure(w);
    });
    ro.observe(root);
    return () => ro.disconnect();
  }, [applyLayout]);

  // Wheel scrubbing + snap-settle debounce.
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const onWheel = e => {
      const cfg = cfgRef.current;
      if (cfg.count < 2) return;
      const step = computeWheelStep(e.deltaX, e.deltaY, e.deltaMode, cfg.cardWidth);
      if (step === 0) return;
      e.preventDefault();
      stopMotion();
      const rawNext = posRef.current + step;
      posRef.current = cfg.loop ? rawNext : wrapContinuousPos(rawNext, cfg.count, false);
      applyLayout(posRef.current);
      if (wheelTimerRef.current) clearTimeout(wheelTimerRef.current);
      wheelTimerRef.current = setTimeout(() => {
        wheelTimerRef.current = null;
        setFocus(Math.round(posRef.current), true);
      }, 130);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
      if (wheelTimerRef.current) {
        clearTimeout(wheelTimerRef.current);
        wheelTimerRef.current = null;
      }
    };
  }, [applyLayout, setFocus, stopMotion]);

  const releaseCapture = useCallback(pointerId => {
    const root = rootRef.current;
    if (!root || pointerId === undefined || pointerId === null) return;
    try {
      if (typeof root.hasPointerCapture === 'function' && !root.hasPointerCapture(pointerId)) return;
      root.releasePointerCapture?.(pointerId);
    } catch {
      // Ignore synthetic or detached pointer capture cleanup failures.
    }
  }, []);

  const onPointerDown = useCallback(e => {
    const cfg = cfgRef.current;
    if (cfg.count < 2 || dragRef.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    stopMotion();
    if (wheelTimerRef.current) {
      clearTimeout(wheelTimerRef.current);
      wheelTimerRef.current = null;
    }
    dragRef.current = createDragState({
      pointerId: e.pointerId,
      clientX: e.clientX,
      startPos: posRef.current,
      now: performance.now()
    });
  }, [stopMotion]);

  const onPointerMove = useCallback(e => {
    const drag = dragRef.current;
    if (!drag || (e.pointerId !== undefined && drag.id !== e.pointerId)) return;
    const cfg = cfgRef.current;
    const step = stepDragState(drag, e.clientX, performance.now(), {
      count: cfg.count,
      loop: cfg.loop,
      cardWidth: cfg.cardWidth,
      scale: scaleRef.current
    });
    if (!step) return;
    if (step.justMoved) {
      try {
        rootRef.current?.setPointerCapture?.(drag.id);
      } catch {
        // Ignore if environment omits pointer capture support.
      }
    }
    if (!step.moved) return;
    posRef.current = step.pos;
    applyLayout(posRef.current);
  }, [applyLayout]);

  const finishDrag = useCallback((e, cancelled) => {
    const drag = dragRef.current;
    if (!drag || (e?.pointerId !== undefined && drag.id !== e.pointerId)) return;
    dragRef.current = null;
    releaseCapture(drag.id);
    if (!drag.moved) return;
    suppressClickUntilRef.current = performance.now() + 250;
    const cfg = cfgRef.current;
    const target = finishDragTarget(drag, posRef.current, {
      count: cfg.count,
      loop: cfg.loop,
      cardWidth: cfg.cardWidth,
      scale: scaleRef.current,
      cancelled
    });
    if (target !== null) setFocus(target, true);
  }, [releaseCapture, setFocus]);

  const onPointerUp = useCallback(e => finishDrag(e, false), [finishDrag]);
  const onPointerCancel = useCallback(e => finishDrag(e, true), [finishDrag]);

  const onKeyDown = useCallback(e => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const n = cfgRef.current.count;
    if (!n) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      navigateBy(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      navigateBy(1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setFocus(0, true);
    } else if (e.key === 'End') {
      e.preventDefault();
      setFocus(n - 1, true);
    }
  }, [navigateBy, setFocus]);

  const onCardClick = useCallback(index => {
    if (dragRef.current?.moved || performance.now() < suppressClickUntilRef.current) return;
    setFocus(index, true);
  }, [setFocus]);

  // Autoplay pauses cleanly on hover, focus, hidden tab, active drag, or reduced motion.
  useEffect(() => {
    const stop = () => {
      if (autoTimerRef.current) {
        clearInterval(autoTimerRef.current);
        autoTimerRef.current = null;
      }
    };
    if (!autoplay || reducedRef.current || count < 2) {
      stop();
      return undefined;
    }
    const root = rootRef.current;
    const delay = sanitizePositive(autoplayDelay, 3200, 600);
    autoTimerRef.current = window.setInterval(() => {
      if (!hoveredRef.current && !focusedRef.current && !hiddenRef.current && !dragRef.current && !reducedRef.current) {
        navigateBy(1);
      }
    }, delay);
    const onEnter = () => { hoveredRef.current = true; };
    const onLeave = () => { hoveredRef.current = false; };
    const onFocusIn = () => { focusedRef.current = true; };
    const onFocusOut = () => { focusedRef.current = false; };
    root?.addEventListener('mouseenter', onEnter);
    root?.addEventListener('mouseleave', onLeave);
    root?.addEventListener('focusin', onFocusIn);
    root?.addEventListener('focusout', onFocusOut);
    return () => {
      stop();
      root?.removeEventListener('mouseenter', onEnter);
      root?.removeEventListener('mouseleave', onLeave);
      root?.removeEventListener('focusin', onFocusIn);
      root?.removeEventListener('focusout', onFocusOut);
    };
  }, [autoplay, autoplayDelay, count, navigateBy]);

  useEffect(() => {
    applyLayout(posRef.current);
  }, [applyLayout, depth, spread, tilt, tiltDirection, visibleCards, falloff, blur, safeWidth, safeHeight, safeRadius, count, loop]);

  useEffect(() => () => {
    stopMotion();
    if (wheelTimerRef.current) {
      clearTimeout(wheelTimerRef.current);
      wheelTimerRef.current = null;
    }
    if (autoTimerRef.current) {
      clearInterval(autoTimerRef.current);
      autoTimerRef.current = null;
    }
  }, [stopMotion]);

  return (
    <div
      ref={rootRef}
      className={`depth-carousel ${className}`.trim()}
      style={{ '--dc-perspective': `${safePerspective}px` }}
      role="group"
      aria-roledescription="carousel"
      aria-label="Depth carousel"
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onLostPointerCapture={onPointerCancel}
      onKeyDown={onKeyDown}
    >
      <div className="depth-carousel__stage">
        {data.map((item, i) => (
          <div
            key={i}
            className="depth-carousel__card"
            ref={el => { cardRefs.current[i] = el; }}
            style={{ width: safeWidth, height: safeHeight, borderRadius: safeRadius }}
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${count}`}
            aria-hidden={active !== i}
            onClick={() => onCardClick(i)}
          >
            <img className="depth-carousel__img" src={item.image} alt={item.alt || ''} draggable={false} />
            <span
              className="depth-carousel__tint"
              ref={el => { overlayRefs.current[i] = el; }}
              style={{ background: tint }}
            />
          </div>
        ))}
      </div>

      {showControls && count > 1 && (
        <>
          <button
            type="button"
            className="depth-carousel__arrow depth-carousel__arrow--prev"
            aria-label="Previous slide"
            onClick={() => navigateBy(-1)}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path
                d="M15 5l-7 7 7 7"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <button
            type="button"
            className="depth-carousel__arrow depth-carousel__arrow--next"
            aria-label="Next slide"
            onClick={() => navigateBy(1)}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path
                d="M9 5l7 7-7 7"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </>
      )}

      {showIndicators && count > 1 && (
        <div className="depth-carousel__dots" role="tablist" aria-label="Slides">
          {data.map((_, i) => (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={active === i}
              aria-label={`Go to slide ${i + 1}`}
              className={`depth-carousel__dot${active === i ? ' is-active' : ''}`}
              onClick={() => setFocus(i, true)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
