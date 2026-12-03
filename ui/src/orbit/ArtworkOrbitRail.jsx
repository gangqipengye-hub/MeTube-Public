import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  buildEllipseOrbitLut,
  clamp,
  computeContainerMetrics,
  estimateOrbitAspect,
  normalizeOrbitConfig,
  projectOrbitItem
} from './orbit-layout.mjs';
import { createOrbitMotionController } from './orbit-motion.mjs';
import {
  computeClickToFrontDelta,
  createOrbitDragSession,
  finishOrbitDragSession,
  ORBIT_CLICK_SUPPRESS_MS,
  stepOrbitDragSession
} from './orbit-interaction.mjs';
import './artwork-orbit-rail.css';

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const EMPTY_IMAGES = [];
const toCssLength = value => (typeof value === 'number' ? `${value}px` : value);

export default function ArtworkOrbitRail({
  images = EMPTY_IMAGES,
  altPrefix = 'Orbiting image',
  shape = 'ellipse',
  baseWidth = 1400,
  radiusX = 680,
  radiusY = 190,
  rotation = -4,
  duration = 54,
  itemSize = 92,
  direction = 'normal',
  fill = true,
  width = '100%',
  height = 'auto',
  className = '',
  paused = false,
  depth = 0.6,
  itemRadius = 14,
  shadow = 0.45,
  hoverScale = 1.14,
  hoverSpeed = 0.28,
  draggable = true,
  clickToFront = true,
  onItemClick,
  intro = true,
  centerContent
}) {
  const rootRef = useRef(null);
  const itemRefs = useRef([]);
  const writeCacheRef = useRef([]);
  const lutRef = useRef(null);
  const metricsRef = useRef({ valid: false, width: 0, height: 0, scale: 0, itemPx: 0 });
  const hoverIndexRef = useRef(-1);
  const dragRef = useRef(null);
  const suppressUntilRef = useRef(0);
  const motionRef = useRef(null);
  const configRef = useRef(normalizeOrbitConfig());
  const callbacksRef = useRef({ onItemClick, count: 0, sources: [] });

  const items = useMemo(
    () =>
      (Array.isArray(images) ? images : EMPTY_IMAGES).map((entry, index) => {
        if (typeof entry === 'string') {
          return { src: entry, alt: `${altPrefix} ${index + 1}`, sourceIndex: index };
        }
        if (entry && typeof entry === 'object') {
          return {
            src: entry.src || '',
            alt: entry.alt ?? `${altPrefix} ${index + 1}`,
            sourceIndex: Number.isInteger(entry.sourceIndex) ? entry.sourceIndex : index
          };
        }
        return { src: '', alt: `${altPrefix} ${index + 1}`, sourceIndex: index };
      }),
    [images, altPrefix]
  );

  const normalizedCfg = useMemo(
    () =>
      normalizeOrbitConfig({
        baseWidth,
        radiusX,
        radiusY,
        rotation,
        duration,
        itemSize,
        direction,
        fill,
        paused,
        depth,
        shadow,
        hoverScale,
        hoverSpeed,
        draggable,
        clickToFront,
        intro
      }),
    [baseWidth, radiusX, radiusY, rotation, duration, itemSize, direction, fill, paused, depth, shadow, hoverScale, hoverSpeed, draggable, clickToFront, intro]
  );

  const lut = useMemo(() => buildEllipseOrbitLut(normalizedCfg), [normalizedCfg]);
  const [introPending, setIntroPending] = useState(() => Boolean(intro));
  const [staticMode, setStaticMode] = useState(false);

  configRef.current = normalizedCfg;
  lutRef.current = lut;
  callbacksRef.current = {
    onItemClick,
    count: items.length,
    sources: items.map(it => it.src)
  };

  useIsomorphicLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;

    const query = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;

    const applySize = () => {
      const cfg = configRef.current;
      const curLut = lutRef.current;
      const metrics = computeContainerMetrics(root.clientWidth, root.clientHeight, curLut, cfg);
      metricsRef.current = metrics;
      const n = callbacksRef.current.count;
      itemRefs.current.length = n;
      writeCacheRef.current.length = n;
      if (metrics.itemPx > 0) {
        const sizeCss = `${metrics.itemPx}px`;
        for (let i = 0; i < n; i++) {
          const el = itemRefs.current[i];
          if (!el) continue;
          if (el.style.width !== sizeCss) el.style.width = sizeCss;
          if (el.style.height !== sizeCss) el.style.height = sizeCss;
        }
      }
    };

    const renderPhase = (phase, introElapsedSec) => {
      const curLut = lutRef.current;
      const cfg = configRef.current;
      const metrics = metricsRef.current;
      if (!curLut || !metrics.valid) return;
      if (introElapsedSec === null && root.hasAttribute('data-intro')) {
        root.removeAttribute('data-intro');
        setIntroPending(false);
      }
      const n = callbacksRef.current.count;
      const hoverIdx = hoverIndexRef.current;
      for (let i = 0; i < n; i++) {
        const el = itemRefs.current[i];
        if (!el) continue;
        const proj = projectOrbitItem({
          index: i,
          count: n,
          phase,
          lut: curLut,
          cfg,
          metrics,
          hoveredIndex: hoverIdx,
          introElapsedSec
        });
        if (!proj) continue;
        let cache = writeCacheRef.current[i];
        if (!cache) {
          cache = { t: '', o: '', z: '' };
          writeCacheRef.current[i] = cache;
        }
        if (cache.t !== proj.transform) {
          cache.t = proj.transform;
          el.style.transform = proj.transform;
        }
        if (cache.o !== proj.opacityCss) {
          cache.o = proj.opacityCss;
          el.style.opacity = proj.opacityCss;
        }
        if (cache.z !== proj.zIndexCss) {
          cache.z = proj.zIndexCss;
          el.style.zIndex = proj.zIndexCss;
        }
      }
    };

    const ctrl = createOrbitMotionController({
      getConfig: () => configRef.current,
      onRender: renderPhase
    });
    motionRef.current = ctrl;

    const itemIndexOf = target => {
      const el = target instanceof Element ? target.closest('[data-orbit-item]') : null;
      return el && root.contains(el) ? Number(el.getAttribute('data-orbit-item')) : -1;
    };

    const toLocalCoords = e => {
      const rect = root.getBoundingClientRect();
      const k = root.offsetWidth ? rect.width / root.offsetWidth || 1 : 1;
      return [(e.clientX - rect.left) / k, (e.clientY - rect.top) / k];
    };

    const releaseCaptureSafe = pointerId => {
      try {
        if (typeof root.hasPointerCapture === 'function' && !root.hasPointerCapture(pointerId)) return;
        root.releasePointerCapture?.(pointerId);
      } catch {
        // Ignore unavailable pointer capture implementations.
      }
    };

    const onEnter = () => ctrl.setEnvironment({ hovered: true });
    const onLeave = () => {
      hoverIndexRef.current = -1;
      ctrl.setEnvironment({ hovered: false });
    };
    const onOver = e => {
      const idx = itemIndexOf(e.target);
      if (idx !== hoverIndexRef.current) {
        hoverIndexRef.current = idx;
        ctrl.renderNow();
      }
    };
    const onDown = e => {
      if (!configRef.current.draggable || dragRef.current) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.target instanceof Element && e.target.closest('[data-orbit-center]')) return;
      const [x, y] = toLocalCoords(e);
      dragRef.current = createOrbitDragSession({
        pointerId: e.pointerId,
        x,
        y,
        lut: lutRef.current,
        scale: metricsRef.current.scale
      });
    };
    const onMove = e => {
      const drag = dragRef.current;
      if (!drag || (e.pointerId !== undefined && e.pointerId !== drag.id)) return;
      const [x, y] = toLocalCoords(e);
      const step = stepOrbitDragSession(drag, x, y, performance.now());
      if (step.kind === 'vertical-scroll') {
        dragRef.current = null;
        return;
      }
      if (step.kind !== 'drag') return;
      if (step.justActivated) {
        ctrl.beginDrag();
        try {
          root.setPointerCapture?.(drag.id);
        } catch {
          // Ignore unsupported synthetic pointer capture.
        }
        root.setAttribute('data-dragging', '');
      }
      if (step.manualDelta) ctrl.dragBy(step.manualDelta);
    };
    const finishDrag = (e, cancelled) => {
      const drag = dragRef.current;
      if (!drag || (e?.pointerId !== undefined && e.pointerId !== drag.id)) return;
      dragRef.current = null;
      releaseCaptureSafe(drag.id);
      const { wasActive, glideVelocity } = finishOrbitDragSession(drag, performance.now(), cancelled);
      if (!wasActive) return;
      root.removeAttribute('data-dragging');
      suppressUntilRef.current = performance.now() + ORBIT_CLICK_SUPPRESS_MS;
      ctrl.endDrag(glideVelocity);
    };
    const onUp = e => finishDrag(e, false);
    const onCancel = e => finishDrag(e, true);

    const activate = idx => {
      if (idx < 0 || idx >= callbacksRef.current.count) return;
      if (configRef.current.clickToFront && lutRef.current) {
        const delta = computeClickToFrontDelta(
          idx,
          callbacksRef.current.count,
          ctrl.getPhase(),
          configRef.current,
          lutRef.current
        );
        ctrl.seekByDelta(delta);
      }
      callbacksRef.current.onItemClick?.(idx, callbacksRef.current.sources[idx]);
    };

    const onClick = e => {
      if (performance.now() < suppressUntilRef.current) {
        e.preventDefault();
        e.stopPropagation();
        suppressUntilRef.current = 0;
        return;
      }
      activate(itemIndexOf(e.target));
    };
    const onKeyDown = e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const idx = itemIndexOf(e.target);
      if (idx < 0) return;
      e.preventDefault();
      activate(idx);
    };
    const onFocusIn = e => {
      const idx = itemIndexOf(e.target);
      if (idx >= 0) {
        ctrl.setEnvironment({ focused: true });
        if (configRef.current.clickToFront && lutRef.current && e.target instanceof Element && e.target.matches(':focus-visible')) {
          const delta = computeClickToFrontDelta(
            idx,
            callbacksRef.current.count,
            ctrl.getPhase(),
            configRef.current,
            lutRef.current
          );
          ctrl.seekByDelta(delta);
        }
      }
    };
    const onFocusOut = e => {
      if (!e.relatedTarget || !root.contains(e.relatedTarget)) {
        ctrl.setEnvironment({ focused: false });
      }
    };

    const syncStaticAndEnv = () => {
      const reduced = Boolean(query?.matches);
      const hidden = typeof document !== 'undefined' ? Boolean(document.hidden) : false;
      const isStatic = reduced || Boolean(configRef.current.paused);
      if (isStatic) root.setAttribute('data-orbit-static', '');
      else root.removeAttribute('data-orbit-static');
      setStaticMode(isStatic);
      ctrl.setEnvironment({ reduced, hidden });
    };

    root.addEventListener('pointerenter', onEnter);
    root.addEventListener('pointerleave', onLeave);
    root.addEventListener('pointerover', onOver);
    root.addEventListener('pointerdown', onDown);
    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerup', onUp);
    root.addEventListener('pointercancel', onCancel);
    root.addEventListener('lostpointercapture', onCancel);
    root.addEventListener('click', onClick);
    root.addEventListener('keydown', onKeyDown);
    root.addEventListener('focusin', onFocusIn);
    root.addEventListener('focusout', onFocusOut);
    query?.addEventListener?.('change', syncStaticAndEnv);
    document?.addEventListener?.('visibilitychange', syncStaticAndEnv);

    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        applySize();
        ctrl.renderNow();
      });
      ro.observe(root);
    }

    let io = null;
    const hasIo = typeof IntersectionObserver !== 'undefined';
    if (hasIo) {
      io = new IntersectionObserver(
        entries => {
          const visible = entries[entries.length - 1]?.isIntersecting ?? false;
          ctrl.setEnvironment({ visible });
        },
        { threshold: 0.05 }
      );
      io.observe(root);
    }

    const onResize = () => {
      applySize();
      ctrl.renderNow();
    };
    window.addEventListener('resize', onResize);

    applySize();
    syncStaticAndEnv();
    ctrl.setEnvironment({ visible: !hasIo || true });
    ctrl.renderNow();

    return () => {
      ctrl.destroy();
      motionRef.current = null;
      root.removeEventListener('pointerenter', onEnter);
      root.removeEventListener('pointerleave', onLeave);
      root.removeEventListener('pointerover', onOver);
      root.removeEventListener('pointerdown', onDown);
      root.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerup', onUp);
      root.removeEventListener('pointercancel', onCancel);
      root.removeEventListener('lostpointercapture', onCancel);
      root.removeEventListener('click', onClick);
      root.removeEventListener('keydown', onKeyDown);
      root.removeEventListener('focusin', onFocusIn);
      root.removeEventListener('focusout', onFocusOut);
      query?.removeEventListener?.('change', syncStaticAndEnv);
      document?.removeEventListener?.('visibilitychange', syncStaticAndEnv);
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
      io?.disconnect();
    };
  }, []);

  useIsomorphicLayoutEffect(() => {
    const root = rootRef.current;
    const ctrl = motionRef.current;
    if (!root || !ctrl) return;
    const metrics = computeContainerMetrics(root.clientWidth, root.clientHeight, lut, normalizedCfg);
    metricsRef.current = metrics;
    itemRefs.current.length = items.length;
    writeCacheRef.current = new Array(items.length);
    if (metrics.itemPx > 0) {
      const sizeCss = `${metrics.itemPx}px`;
      for (let i = 0; i < items.length; i++) {
        const el = itemRefs.current[i];
        if (!el) continue;
        el.style.width = sizeCss;
        el.style.height = sizeCss;
      }
    }
    const reduced = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? Boolean(window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      : false;
    const isStatic = reduced || Boolean(normalizedCfg.paused);
    if (isStatic) root.setAttribute('data-orbit-static', '');
    else root.removeAttribute('data-orbit-static');
    setStaticMode(isStatic);
    ctrl.setEnvironment({ reduced });
    ctrl.renderNow();
  }, [lut, normalizedCfg, items.length, height]);

  const interactive = Boolean(onItemClick);
  const aspect = lut?.aspect ?? estimateOrbitAspect({ radiusX, radiusY, itemSize });
  const autoHeight = height === 'auto' || height === undefined;

  return (
    <div
      ref={rootRef}
      className={`orbit-container ${className}`.trim()}
      style={{
        width: toCssLength(width),
        height: autoHeight ? undefined : toCssLength(height),
        aspectRatio: autoHeight ? String(aspect) : undefined,
        '--orbit-radius':
          typeof itemRadius === 'number' ? `${(itemRadius / Math.max(1, normalizedCfg.itemSize)) * 100}%` : itemRadius,
        '--orbit-shadow': String(clamp(normalizedCfg.shadow, 0, 1)),
        '--orbit-hover-scale': String(normalizedCfg.hoverScale)
      }}
      data-orbit-shape={shape}
      data-orbit-static={staticMode ? '' : undefined}
      aria-hidden={interactive ? undefined : true}
      data-intro={introPending ? '' : undefined}
      data-draggable={normalizedCfg.draggable ? '' : undefined}
    >
      {items.map((item, index) => (
        <div
          key={index}
          ref={el => { itemRefs.current[index] = el; }}
          className="orbit-item"
          data-orbit-item={index}
          data-clickable={normalizedCfg.clickToFront || interactive ? '' : undefined}
          role={interactive ? 'button' : undefined}
          tabIndex={interactive ? 0 : undefined}
          aria-label={interactive ? item.alt : undefined}
        >
          <div className="orbit-item-inner">
            <img
              src={item.src}
              alt={item.alt}
              draggable={false}
              decoding="async"
              className="orbit-image"
              onError={e => {
                e.currentTarget.closest('[data-orbit-item]')?.setAttribute('data-orbit-broken', 'true');
              }}
            />
          </div>
        </div>
      ))}
      {centerContent && (
        <div className="orbit-center-content" data-orbit-center="">
          {centerContent}
        </div>
      )}
    </div>
  );
}
