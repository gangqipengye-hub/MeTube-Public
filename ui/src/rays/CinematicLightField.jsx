import { useEffect, useMemo, useRef, useState } from 'react';
import { clamp, computeRayBudget } from './ray-budget.mjs';
import { computeConfigWakeSignature, normalizeLightFieldConfig } from './ray-optics.mjs';
import { createRayScheduler, DEFAULT_ACTIVE_WINDOW_MS } from './ray-scheduler.mjs';
import { createRayWebGLRenderer } from './ray-webgl.mjs';
import './cinematic-light-field.css';

function readReducedMotion() {
  try {
    return typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/**
 * Independent adaptive WebGL2 volumetric light field replacing LightRays.
 * Preserves .light-rays / .light-rays__canvas DOM contracts, finite active-window
 * scheduling, 400k pixel cap, >=7.5ms draw throttle, and host-bounded pointer aim.
 */
export default function CinematicLightField({
  raysOrigin = 'top-center',
  raysColor = '#ffffff',
  raysSpeed = 1,
  lightSpread = 0.5,
  rayLength = 3,
  rayDensity = 1,
  tilt = 0,
  raySharpness = 0.35,
  glow = 0.6,
  haze = 0.25,
  atmosphere = 1,
  intensity = 1,
  pulsating = false,
  fadeDistance = 1,
  saturation = 1,
  followMouse = true,
  mouseInfluence = 0.1,
  cursorShadow = false,
  clickPulse = false,
  noiseAmount = 0,
  distortion = 0,
  intro = true,
  lightMode = false,
  opacity = 1,
  maxDevicePixelRatio = 2,
  className = '',
  style,
  diagnosticsRef
}) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const schedulerRef = useRef(null);
  const cfgRef = useRef(null);
  const lastWakeSigRef = useRef('');
  const [fieldState, setFieldState] = useState('ready');

  const cfg = useMemo(() => normalizeLightFieldConfig({
    raysOrigin,
    raysColor,
    raysSpeed,
    lightSpread,
    rayLength,
    rayDensity,
    tilt,
    raySharpness,
    glow,
    haze,
    atmosphere,
    intensity,
    pulsating,
    fadeDistance,
    saturation,
    followMouse,
    mouseInfluence,
    cursorShadow,
    clickPulse,
    noiseAmount,
    distortion,
    intro,
    lightMode,
    opacity,
    maxDevicePixelRatio
  }), [
    raysOrigin,
    raysColor,
    raysSpeed,
    lightSpread,
    rayLength,
    rayDensity,
    tilt,
    raySharpness,
    glow,
    haze,
    atmosphere,
    intensity,
    pulsating,
    fadeDistance,
    saturation,
    followMouse,
    mouseInfluence,
    cursorShadow,
    clickPulse,
    noiseAmount,
    distortion,
    intro,
    lightMode,
    opacity,
    maxDevicePixelRatio
  ]);

  cfgRef.current = cfg;
  const wakeSignature = useMemo(() => computeConfigWakeSignature(cfg), [cfg]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return undefined;

    let disposed = false;
    let mediaQuery = null;
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      try {
        mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      } catch {
        mediaQuery = null;
      }
    }
    const isReducedMotion = () => Boolean(mediaQuery ? mediaQuery.matches : readReducedMotion());
    let time = 0;
    let lastTimestamp = 0;
    let opening = cfgRef.current.intro && !isReducedMotion() ? 0 : 1;
    let canvasPixels = 0;
    let effectiveDpr = 1;
    const pointer = { x: 0.5, y: 0.5, inside: false, seen: false };
    const aim = { x: 0.5, y: 0.5 };
    let glRenderer = null;

    const writeDiagnostics = explicitState => {
      if (!diagnosticsRef) return;
      const diag = schedulerRef.current?.getDiagnostics?.() || {};
      diagnosticsRef.current = {
        state: explicitState || diag.state || 'ready',
        activeFrameCount: diag.activeFrameCount || 0,
        frameCallbacks: diag.frameCallbacks || 0,
        drawCount: diag.drawCount || 0,
        skippedDrawCount: diag.skippedDrawCount || 0,
        canvasPixels,
        effectiveDpr: Math.round(effectiveDpr * 1000) / 1000,
        contextGeneration: diag.contextGeneration || 0,
        lastDrawIntervalMs: diag.lastDrawIntervalMs || 0
      };
    };

    const readContainerSize = () => {
      const rect = container.getBoundingClientRect?.() || { width: 0, height: 0 };
      const cw = rect.width > 0 ? rect.width : container.clientWidth || 1;
      const ch = rect.height > 0 ? rect.height : container.clientHeight || 1;
      return { width: cw, height: ch };
    };

    const scheduler = createRayScheduler({
      initialVisible: true,
      initialPageVisible: typeof document !== 'undefined' ? document.visibilityState !== 'hidden' : true,
      initialBlurred: typeof document !== 'undefined' && typeof document.hasFocus === 'function' ? !document.hasFocus() : false,
      initialReducedMotion: isReducedMotion(),
      onStateChange: () => {
        if (!disposed) writeDiagnostics();
      },
      onRender({ timestamp, staticFrame, reducedMotion }) {
        if (disposed || !glRenderer) return { keepAnimating: false, settling: false };
        const liveReduced = reducedMotion || isReducedMotion();
        const curCfg = cfgRef.current;
        const box = readContainerSize();
        const budget = computeRayBudget({
          width: box.width,
          height: box.height,
          devicePixelRatio: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
          maxDevicePixelRatio: curCfg.maxDevicePixelRatio,
          density: curCfg.density,
          sharpness: curCfg.sharpness,
          noiseAmount: curCfg.noiseAmount
        });
        if (budget.pixelCount <= 0) {
          return { keepAnimating: false, settling: false };
        }

        const dt = staticFrame || lastTimestamp === 0
          ? 0
          : clamp((timestamp - lastTimestamp) / 1000, 0, 0.05);
        lastTimestamp = timestamp;
        if (staticFrame) opening = 1;

        const pace = liveReduced ? 0.35 : 1;
        time += dt * curCfg.speed * pace;
        if (liveReduced) opening = 1;
        else if (opening < 1) opening = Math.min(1, opening + dt / 1.8);

        const targetAimX = curCfg.followMouse && pointer.inside && pointer.seen ? pointer.x : 0.5;
        const targetAimY = curCfg.followMouse && pointer.inside && pointer.seen ? pointer.y : 0.5;
        if (dt > 0) {
          const steer = 1 - Math.exp(-dt / 0.2);
          aim.x += (targetAimX - aim.x) * steer;
          aim.y += (targetAimY - aim.y) * steer;
        } else {
          aim.x = targetAimX;
          aim.y = targetAimY;
        }

        canvasPixels = budget.pixelCount;
        effectiveDpr = budget.effectiveDpr;

        const drawn = glRenderer.renderFrame({
          cssWidth: box.width,
          cssHeight: box.height,
          pixelWidth: budget.pixelWidth,
          pixelHeight: budget.pixelHeight,
          time,
          opening,
          aimX: aim.x,
          aimY: aim.y,
          cfg: curCfg
        });
        if (!drawn) {
          return { keepAnimating: false, settling: false };
        }

        const settling = !liveReduced && curCfg.followMouse && curCfg.mouseInfluence > 0 && (
          Math.abs(aim.x - targetAimX) > 1e-4 || Math.abs(aim.y - targetAimY) > 1e-4
        );
        const keepAnimating = !liveReduced && (curCfg.speed > 0 || opening < 1);
        return { keepAnimating, settling };
      }
    });
    schedulerRef.current = scheduler;

    glRenderer = createRayWebGLRenderer(canvas, {
      onInitFailed() {
        if (disposed) return;
        setFieldState('fallback');
        writeDiagnostics('fallback');
      },
      onContextLost() {
        if (disposed) return;
        lastTimestamp = 0;
        pointer.inside = false;
        scheduler.setEnvironment({ contextLost: true });
        setFieldState('lost');
        writeDiagnostics('lost');
      },
      onContextRestored() {
        if (disposed) return;
        lastTimestamp = 0;
        const reduced = isReducedMotion();
        if (reduced) opening = 1;
        scheduler.setEnvironment({ contextLost: false, reducedMotion: reduced, bumpGeneration: true });
        setFieldState('ready');
        writeDiagnostics('ready');
      }
    });

    if (!glRenderer) {
      setFieldState('fallback');
      writeDiagnostics('fallback');
    } else {
      lastWakeSigRef.current = wakeSignature;
      scheduler.wake(DEFAULT_ACTIVE_WINDOW_MS);
      writeDiagnostics('ready');
    }

    const locate = event => {
      const rect = container.getBoundingClientRect?.();
      if (!rect || rect.width <= 0 || rect.height <= 0) {
        return { x: 0.5, y: 0.5, inside: false };
      }
      const x = (event.clientX - rect.left) / rect.width;
      const y = (event.clientY - rect.top) / rect.height;
      const inside = event.clientX >= rect.left
        && event.clientX <= rect.right
        && event.clientY >= rect.top
        && event.clientY <= rect.bottom;
      return { x: clamp(x, 0, 1), y: clamp(y, 0, 1), inside };
    };

    const onPointerMove = event => {
      if (disposed || event.pointerType === 'touch') return;
      const diag = scheduler.getDiagnostics();
      if (!diag.visible || !diag.pageVisible || diag.blurred || diag.state !== 'ready') return;
      const spot = locate(event);
      const curCfg = cfgRef.current;
      // B19: Pointer movement outside host never wakes an already-dormant light field.
      if (!spot.inside) {
        if (pointer.inside) {
          pointer.inside = false;
          if (curCfg.followMouse && curCfg.mouseInfluence > 0) {
            scheduler.wake(800, { markDirty: false });
          }
        }
        return;
      }
      pointer.x = spot.x;
      pointer.y = spot.y;
      pointer.inside = true;
      pointer.seen = true;
      if (curCfg.followMouse) {
        scheduler.wake(DEFAULT_ACTIVE_WINDOW_MS);
      }
    };

    const onLeave = () => {
      if (!pointer.inside) return;
      pointer.inside = false;
      if (cfgRef.current.followMouse && cfgRef.current.mouseInfluence > 0) {
        scheduler.wake(800, { markDirty: false });
      }
    };

    const onPointerUp = event => {
      if (event.pointerType !== 'mouse') onLeave();
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointercancel', onPointerUp, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);

    let resizeObserver = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => scheduler.wake(1000));
      resizeObserver.observe(container);
    }

    let intersectionObserver = null;
    if (typeof IntersectionObserver !== 'undefined') {
      intersectionObserver = new IntersectionObserver(entries => {
        const isVisible = entries.some(entry => entry.isIntersecting);
        if (!isVisible) {
          lastTimestamp = 0;
          pointer.inside = false;
        }
        scheduler.setEnvironment({ visible: isVisible });
        writeDiagnostics();
      });
      intersectionObserver.observe(container);
    }

    const onVisibility = () => {
      const pageVisible = document.visibilityState !== 'hidden';
      if (!pageVisible) {
        lastTimestamp = 0;
        pointer.inside = false;
      }
      scheduler.setEnvironment({ pageVisible, reducedMotion: isReducedMotion() });
      writeDiagnostics();
    };
    const onBlur = () => {
      lastTimestamp = 0;
      pointer.inside = false;
      scheduler.setEnvironment({ blurred: true });
      writeDiagnostics();
    };
    const onFocus = () => {
      lastTimestamp = 0;
      scheduler.setEnvironment({ blurred: false, reducedMotion: isReducedMotion() });
      writeDiagnostics();
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      intersectionObserver?.disconnect?.();
      resizeObserver?.disconnect?.();
      scheduler.dispose();
      glRenderer?.dispose();
      schedulerRef.current = null;
      if (diagnosticsRef) {
        diagnosticsRef.current = {
          ...(diagnosticsRef.current || {}),
          state: 'disposed',
          activeFrameCount: 0
        };
      }
    };
  }, []);

  // B18: Only wake the 3800ms active window when visual parameters actually differ.
  useEffect(() => {
    if (!lastWakeSigRef.current) {
      lastWakeSigRef.current = wakeSignature;
      return;
    }
    if (lastWakeSigRef.current !== wakeSignature) {
      lastWakeSigRef.current = wakeSignature;
      schedulerRef.current?.wake(DEFAULT_ACTIVE_WINDOW_MS);
    }
  }, [wakeSignature]);

  return (
    <div
      ref={containerRef}
      className={`light-rays${className ? ` ${className}` : ''}`}
      data-rays-state={fieldState}
      style={style}
    >
      <canvas ref={canvasRef} className="light-rays__canvas" aria-hidden="true" />
    </div>
  );
}
