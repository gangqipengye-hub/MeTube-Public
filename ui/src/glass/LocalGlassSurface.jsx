import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  computeBackdropMapping,
  computeGlassBudget,
  normalizeGlassConfig
} from './glass-geometry.mjs';
import { createDisplacementMapDataUrl } from './glass-optics.mjs';
import { createGlassScheduler } from './glass-scheduler.mjs';
import { createGlassWebGLRenderer } from './glass-webgl.mjs';
import './local-glass-surface.css';

function resolveElement(refOrEl) {
  if (!refOrEl) return null;
  if (typeof refOrEl === 'object' && 'current' in refOrEl) return refOrEl.current || null;
  return refOrEl;
}

export function detectSvgBackdropFilterSupport() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isSafariOnly = /Safari/i.test(ua) && !/Chrome|Chromium|Edg/i.test(ua);
  const isFirefox = /Firefox/i.test(ua);
  if (isSafariOnly || isFirefox) return false;
  const el = document.createElement('div');
  el.style.backdropFilter = 'url(#metube-svg-probe)';
  return Boolean(el.style.backdropFilter && el.style.backdropFilter.includes('metube-svg-probe'));
}

function chooseInitialMode(requestedRenderer, webglFailed) {
  if (requestedRenderer === 'css') return 'css';
  if (requestedRenderer === 'svg') return detectSvgBackdropFilterSupport() ? 'svg' : 'css';
  if (requestedRenderer === 'webgl') return webglFailed ? 'css' : 'webgl';
  if (detectSvgBackdropFilterSupport()) return 'svg';
  return webglFailed ? 'css' : 'webgl';
}

function readReducedMotion() {
  try {
    return typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function buildSvgChannels(cfg) {
  const sameOffsets = cfg.redOffset === cfg.greenOffset && cfg.greenOffset === cfg.blueOffset;
  if (sameOffsets) {
    return [{ key: 'all', scale: cfg.distortionScale + cfg.redOffset, matrix: null }];
  }
  return [
    { key: 'red', scale: cfg.distortionScale + cfg.redOffset, matrix: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0' },
    { key: 'green', scale: cfg.distortionScale + cfg.greenOffset, matrix: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0' },
    { key: 'blue', scale: cfg.distortionScale + cfg.blueOffset, matrix: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0' }
  ];
}

/**
 * Independent adaptive glass refraction surface supporting SVG displacement filters,
 * bounded WebGL2 shaders, and native CSS backdrop fallbacks with strict readiness gating.
 */
export default function LocalGlassSurface({
  children,
  width = '100%',
  height = '100%',
  borderRadius = 20,
  borderWidth = 0.075,
  brightness = 38,
  opacity = 0.34,
  blur = 2,
  displace = 0.25,
  backgroundOpacity = 0,
  saturation = 1.18,
  distortionScale = -60,
  redOffset = 0,
  greenOffset = 0,
  blueOffset = 0,
  xChannel = 'R',
  yChannel = 'B',
  mixBlendMode = 'normal',
  refraction = false,
  renderer = 'auto',
  backdrop = null,
  backdropStatus = '',
  requireBackdrop = false,
  className = '',
  style = {},
  onStatusChange,
  diagnosticsRef
}) {
  const rawUid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const filterId = `metube-glass-filter-${rawUid}`;
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const schedulerRef = useRef(null);
  const glRendererRef = useRef(null);
  const lastStatusRef = useRef({ state: 'pending', renderer: 'css', reason: '' });
  const latestRef = useRef(null);

  const cfg = useMemo(() => normalizeGlassConfig({
    borderRadius,
    borderWidth,
    brightness,
    opacity,
    blur,
    displace,
    backgroundOpacity,
    saturation,
    distortionScale,
    redOffset,
    greenOffset,
    blueOffset,
    xChannel,
    yChannel,
    mixBlendMode,
    refraction,
    renderer
  }), [
    borderRadius,
    borderWidth,
    brightness,
    opacity,
    blur,
    displace,
    backgroundOpacity,
    saturation,
    distortionScale,
    redOffset,
    greenOffset,
    blueOffset,
    xChannel,
    yChannel,
    mixBlendMode,
    refraction,
    renderer
  ]);

  const [webglFailed, setWebglFailed] = useState(false);
  const [surfaceState, setSurfaceState] = useState('pending');
  const [displacementUrl, setDisplacementUrl] = useState('');
  const [metrics, setMetrics] = useState({ width: 320, height: 52, pixelWidth: 0, pixelHeight: 0 });

  latestRef.current = { backdrop, backdropStatus, requireBackdrop, cfg, width, height };

  const activeMode = useMemo(
    () => chooseInitialMode(cfg.renderer, webglFailed),
    [cfg.renderer, webglFailed]
  );

  const emitStatus = (nextState, nextRenderer, reason = '') => {
    setSurfaceState(prev => (prev === nextState ? prev : nextState));
    const prev = lastStatusRef.current;
    if (prev.state === nextState && prev.renderer === nextRenderer && prev.reason === reason) {
      return;
    }
    lastStatusRef.current = { state: nextState, renderer: nextRenderer, reason };
    onStatusChange?.({
      state: nextState,
      renderer: nextRenderer,
      reason
    });
  };

  const getBackdropState = () => {
    const cur = latestRef.current;
    const el = resolveElement(cur.backdrop);
    if (!el) {
      return {
        element: null,
        valid: !cur.requireBackdrop,
        broken: cur.backdropStatus === 'broken'
      };
    }
    const nw = Number(el.naturalWidth ?? el.width ?? 0);
    const nh = Number(el.naturalHeight ?? el.height ?? 0);
    const complete = el.complete !== false;
    const valid = complete && nw > 0 && nh > 0 && cur.backdropStatus !== 'broken';
    const broken = cur.backdropStatus === 'broken' || (complete && (nw <= 0 || nh <= 0));
    return { element: el, valid, broken };
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    let glRenderer = null;
    const modeAtSetup = activeMode;
    let disposed = false;

    const readBox = () => {
      const cur = latestRef.current;
      const rect = container.getBoundingClientRect?.() || { left: 0, top: 0, width: 0, height: 0 };
      const w = rect.width > 0 ? rect.width : (typeof cur.width === 'number' ? cur.width : 0);
      const h = rect.height > 0 ? rect.height : (typeof cur.height === 'number' ? cur.height : 0);
      return { left: rect.left || 0, top: rect.top || 0, width: w, height: h };
    };

    const syncDiagnostics = extraState => {
      if (!diagnosticsRef) return;
      const schedState = schedulerRef.current?.getState?.() || {};
      const glDiag = glRenderer?.getDiagnostics?.() || {};
      diagnosticsRef.current = {
        renderer: modeAtSetup,
        state: extraState || lastStatusRef.current.state,
        textureGeneration: schedState.generation || 0,
        uploadCount: glDiag.uploadCount || 0,
        drawCount: schedState.drawCount || 0,
        activeFrameCount: schedState.activeFrameCount || 0,
        pixelWidth: glDiag.pixelWidth || metrics.pixelWidth || 0,
        pixelHeight: glDiag.pixelHeight || metrics.pixelHeight || 0
      };
    };

    const scheduler = createGlassScheduler({
      initialVisible: true,
      initialPageVisible: typeof document !== 'undefined' ? document.visibilityState !== 'hidden' : true,
      initialReducedMotion: readReducedMotion(),
      onFrame({ generation }) {
        if (disposed) return false;
        const cur = latestRef.current;
        const curCfg = cur.cfg;
        const box = readBox();
        const bd = getBackdropState();
        if (bd.broken || (cur.requireBackdrop && !bd.valid)) {
          const nextState = bd.broken ? 'failed' : 'pending';
          emitStatus(nextState, modeAtSetup, bd.broken ? 'broken-backdrop' : 'awaiting-backdrop');
          syncDiagnostics(nextState);
          return false;
        }
        if (box.width < 1 || box.height < 1) {
          emitStatus('pending', modeAtSetup, 'zero-size');
          syncDiagnostics('pending');
          return false;
        }

        if (modeAtSetup === 'webgl') {
          if (!glRenderer || !bd.element) {
            emitStatus(glRenderer ? 'pending' : 'failed', modeAtSetup, 'no-webgl-or-backdrop');
            syncDiagnostics();
            return false;
          }
          const uploaded = glRenderer.uploadSource(bd.element, generation);
          if (!uploaded) {
            emitStatus('failed', modeAtSetup, 'texture-upload-failed');
            syncDiagnostics('failed');
            return false;
          }
          const budget = computeGlassBudget({
            width: box.width,
            height: box.height,
            devicePixelRatio: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
            maxDpr: curCfg.maxDpr,
            maxPixelBudget: curCfg.maxPixelBudget
          });
          const bdRect = bd.element.getBoundingClientRect?.() || box;
          const computed = typeof window !== 'undefined' && window.getComputedStyle
            ? window.getComputedStyle(bd.element)
            : {};
          const mapping = computeBackdropMapping({
            surfaceRect: box,
            backdropRect: bdRect,
            naturalWidth: bd.element.naturalWidth,
            naturalHeight: bd.element.naturalHeight,
            objectFit: computed.objectFit || 'cover',
            objectPosition: computed.objectPosition || '50% 50%'
          });
          const rendered = glRenderer.render({
            width: box.width,
            height: box.height,
            pixelWidth: budget.pixelWidth,
            pixelHeight: budget.pixelHeight,
            uvOffset: { x: mapping.uvWebglFlipY.offsetX, y: mapping.uvWebglFlipY.offsetY },
            uvScale: { x: mapping.uvWebglFlipY.scaleX, y: mapping.uvWebglFlipY.scaleY },
            optical: curCfg
          });
          if (rendered) {
            setMetrics({
              width: box.width,
              height: box.height,
              pixelWidth: budget.pixelWidth,
              pixelHeight: budget.pixelHeight
            });
          }
          syncDiagnostics();
          return false;
        }

        if (modeAtSetup === 'svg') {
          const uri = createDisplacementMapDataUrl({
            width: box.width,
            height: box.height,
            borderRadius: curCfg.borderRadius,
            borderWidth: curCfg.borderWidth
          });
          setDisplacementUrl(uri);
          setMetrics({ width: box.width, height: box.height, pixelWidth: 0, pixelHeight: 0 });
          emitStatus('ready', 'svg', '');
          syncDiagnostics('ready');
          return false;
        }

        setMetrics({ width: box.width, height: box.height, pixelWidth: 0, pixelHeight: 0 });
        emitStatus('ready', 'css', '');
        syncDiagnostics('ready');
        return false;
      }
    });
    schedulerRef.current = scheduler;

    if (modeAtSetup === 'webgl') {
      glRenderer = createGlassWebGLRenderer(canvasRef.current, {
        onStatusChange(nextState, reason) {
          if (disposed) return;
          if (nextState === 'failed') {
            if (cfg.renderer === 'auto') {
              setWebglFailed(true);
            } else {
              emitStatus('failed', 'webgl', reason);
            }
            syncDiagnostics('failed');
            return;
          }
          if (nextState === 'lost') {
            scheduler.setEnvironment({ contextLost: true });
            emitStatus('lost', 'webgl', reason);
            syncDiagnostics('lost');
            return;
          }
          if (nextState === 'pending' && reason === 'webglcontextrestored') {
            scheduler.setEnvironment({ contextLost: false });
            scheduler.markDirty({ bumpGeneration: true });
          }
          emitStatus(nextState, 'webgl', reason);
          syncDiagnostics(nextState);
        }
      });
      glRendererRef.current = glRenderer;
      if (!glRenderer && cfg.renderer === 'auto') {
        setWebglFailed(true);
      }
    }

    let resizeObserver = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => scheduler.markDirty());
      resizeObserver.observe(container);
    }

    let intersectionObserver = null;
    if (typeof IntersectionObserver !== 'undefined') {
      intersectionObserver = new IntersectionObserver(entries => {
        const entry = entries[0];
        if (entry) scheduler.setEnvironment({ visible: entry.isIntersecting });
      }, { threshold: 0.01 });
      intersectionObserver.observe(container);
    }

    const handleVisibility = () => {
      scheduler.setEnvironment({ pageVisible: document.visibilityState !== 'hidden' });
    };
    document.addEventListener?.('visibilitychange', handleVisibility, false);

    let mediaQuery = null;
    const handleMotionChange = () => {
      scheduler.setEnvironment({ reducedMotion: Boolean(mediaQuery?.matches) });
    };
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      try {
        mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
        mediaQuery.addEventListener?.('change', handleMotionChange);
      } catch {
        mediaQuery = null;
      }
    }

    scheduler.markDirty({ bumpGeneration: true });
    syncDiagnostics();

    return () => {
      disposed = true;
      mediaQuery?.removeEventListener?.('change', handleMotionChange);
      document.removeEventListener?.('visibilitychange', handleVisibility, false);
      intersectionObserver?.disconnect?.();
      resizeObserver?.disconnect?.();
      scheduler.dispose();
      glRenderer?.dispose();
      schedulerRef.current = null;
      glRendererRef.current = null;
      if (diagnosticsRef) {
        diagnosticsRef.current = {
          ...(diagnosticsRef.current || {}),
          renderer: modeAtSetup,
          state: 'disposed',
          activeFrameCount: 0
        };
      }
    };
  }, [activeMode, cfg.renderer]);

  useEffect(() => {
    const scheduler = schedulerRef.current;
    if (!scheduler) return;
    glRendererRef.current?.invalidateTexture?.();
    scheduler.markDirty({ bumpGeneration: true });
    if (diagnosticsRef?.current) {
      diagnosticsRef.current.textureGeneration = scheduler.getState().generation;
    }
  }, [backdrop, backdropStatus, requireBackdrop, cfg]);

  const modeClass =
    activeMode === 'svg'
      ? 'glass-surface--svg'
      : activeMode === 'webgl'
        ? 'glass-surface--webgl'
        : 'glass-surface--fallback';

  const channels = useMemo(() => buildSvgChannels(cfg), [cfg]);
  const rootStyle = {
    width: typeof width === 'number' ? `${width}px` : width,
    height: typeof height === 'number' ? `${height}px` : height,
    borderRadius: `${cfg.borderRadius}px`,
    mixBlendMode: cfg.mixBlendMode,
    '--glass-radius': `${cfg.borderRadius}px`,
    '--glass-frost': cfg.opacity,
    '--glass-bg-opacity': cfg.backgroundOpacity,
    '--glass-saturation': cfg.saturation,
    '--glass-blur': `${Math.max(4, cfg.blur * 4)}px`,
    '--filter-id': `url(#${filterId})`,
    ...style
  };

  return (
    <div
      ref={containerRef}
      className={`glass-surface ${modeClass}${className ? ` ${className}` : ''}`}
      style={rootStyle}
      data-glass-renderer={activeMode}
      data-glass-state={surfaceState}
    >
      {activeMode === 'svg' && (
        <svg className="glass-surface__filter" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <defs>
            <filter id={filterId} colorInterpolationFilters="sRGB" x="0%" y="0%" width="100%" height="100%">
              <feImage
                href={displacementUrl || undefined}
                x="0"
                y="0"
                width="100%"
                height="100%"
                preserveAspectRatio="none"
                result="dispMap"
              />
              {channels.length === 1 ? (
                <feDisplacementMap
                  in="SourceGraphic"
                  in2="dispMap"
                  scale={channels[0].scale}
                  xChannelSelector={cfg.xChannel}
                  yChannelSelector={cfg.yChannel}
                  result="displaced"
                />
              ) : (
                <>
                  {channels.map(ch => (
                    <feDisplacementMap
                      key={ch.key}
                      in="SourceGraphic"
                      in2="dispMap"
                      scale={ch.scale}
                      xChannelSelector={cfg.xChannel}
                      yChannelSelector={cfg.yChannel}
                      result={`disp-${ch.key}`}
                    />
                  ))}
                  {channels.map(ch => (
                    <feColorMatrix
                      key={`cm-${ch.key}`}
                      in={`disp-${ch.key}`}
                      type="matrix"
                      values={ch.matrix}
                      result={`ch-${ch.key}`}
                    />
                  ))}
                  <feBlend in="ch-red" in2="ch-green" mode="screen" result="rg" />
                  <feBlend in="rg" in2="ch-blue" mode="screen" result="displaced" />
                </>
              )}
              {cfg.displace > 0.05 ? (
                <feGaussianBlur in="displaced" stdDeviation={cfg.displace} />
              ) : null}
            </filter>
          </defs>
        </svg>
      )}
      {activeMode === 'webgl' && (
        <canvas ref={canvasRef} className="glass-surface__canvas" aria-hidden="true" />
      )}
      <span className="glass-surface__sheen" aria-hidden="true" />
      <span className="glass-surface__rim" aria-hidden="true" />
      {children ? <div className="glass-surface__content">{children}</div> : null}
    </div>
  );
}
