import { Component, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import CinematicLightField from '../rays/CinematicLightField';
import SceneWipe from './SceneWipe';
import { SCENES } from './scene-assets';

// Manual + automatic scene cadence. Autoplay interval 8-12s (contract s.4);
// crossfade duration lives in entry.css (.entry-bg opacity transition).
const AUTOPLAY_MIN = 8000;
const AUTOPLAY_MAX = 12000;
// How many plates on each side get a URL ahead of time. Autoplay walks one
// step at a time, so 3 is enough to never reveal a blank stage; strip jumps
// request their own image and are covered by the pixel wipe.
const LOAD_RADIUS = 3;

// A GPU failure is decorative: keep the actual artwork and all controls.
class RaysBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() {}
  render() { return this.state.failed ? null : this.props.children; }
}

// Test seam: set window.__meTubeEntryInjectRaysError = true before mount to
// simulate a WebGL/LightRays failure and exercise the SceneBoundary fallback.
function RaysLayer({ motionOff }) {
  const diagRef = useRef(null);
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    window.__meTubeEntryRaysDiag = () => (
      diagRef.current ? { ...diagRef.current } : { state: 'inactive', activeFrameCount: 0 }
    );
    return () => {
      if (window.__meTubeEntryRaysDiag) delete window.__meTubeEntryRaysDiag;
    };
  }, []);

  if (typeof window !== 'undefined' && window.__meTubeEntryInjectRaysError) {
    throw new Error('injected light rays failure');
  }
  if (motionOff) return null;
  return (
    <CinematicLightField
      className="entry-rays"
      raysOrigin="top-center"
      raysColor="#ffc98f"
      raysSpeed={0.55}
      lightSpread={0.55}
      rayLength={2.8}
      rayDensity={0.9}
      glow={0.5}
      haze={0.4}
      atmosphere={0.9}
      intensity={0.45}
      followMouse
      mouseInfluence={0.07}
      cursorShadow={false}
      clickPulse={false}
      noiseAmount={0.06}
      opacity={0.5}
      maxDevicePixelRatio={1.75}
      diagnosticsRef={diagRef}
    />
  );
}

export default function CinematicScene({
  index,
  total,
  motionOff,
  motionPaused,
  finePointer,
  formOpen,
  autoActive,
  onPrev,
  onNext,
  onSceneChange,
  onDisplayedChange,
  wipe
}) {
  const stageRef = useRef(null);
  const parallaxRef = useRef(null);
  const [ready, setReady] = useState([]);
  const [displayed, setDisplayed] = useState(null);
  const [desktopFallback, setDesktopFallback] = useState([]);
  const [cadence, setCadence] = useState(0);

  // A cached image can already be decoded before React receives its load event.
  const syncReady = useCallback(() => {
    const decoded = [...(stageRef.current?.querySelectorAll('[data-scene-index]') || [])]
      .filter(image => image.getAttribute('src') && image.complete && image.naturalWidth > 0)
      .map(image => Number(image.dataset.sceneIndex));
    if (!decoded.length) return;
    setReady(previous => {
      const next = [...new Set([...previous, ...decoded])];
      return next.length === previous.length ? previous : next;
    });
  }, []);

  // Re-sync across the first few frames after every commit: an image can finish
  // decoding between the commit and the first paint, and a late paint would
  // otherwise leave the plate invisible until the next scene change.
  useLayoutEffect(() => {
    syncReady();
    let frames = 0;
    let raf = 0;
    const tick = () => {
      syncReady();
      if (++frames < 14) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [syncReady, index]);

  // Keep the last loaded scene visible while the requested image is pending.
  useLayoutEffect(() => {
    if (ready.includes(index)) {
      setDisplayed(index);
      onDisplayedChange?.(index);
    }
  }, [index, ready, onDisplayedChange]);

  // Announce scene changes to the host page.
  useEffect(() => {
    onSceneChange?.(index, total);
  }, [index, total, onSceneChange]);

  // Automatic advance: 8-12s per scene, reset whenever the effective cadence
  // (form open / reduced motion / paused / page hidden) flips. The same wait is
  // published to state so the hairline at the bottom of the plate can show how
  // much of the hold is left.
  useEffect(() => {
    if (!autoActive) {
      setCadence(0);
      return undefined;
    }
    const wait = AUTOPLAY_MIN + Math.floor(Math.random() * (AUTOPLAY_MAX - AUTOPLAY_MIN));
    setCadence(wait);
    const timer = setTimeout(() => onNext?.(), wait);
    return () => clearTimeout(timer);
  }, [autoActive, index, onNext]);

  // Very subtle pointer parallax on the background plate only; disabled while
  // reduced motion is requested or the login panel is open.
  useEffect(() => {
    const plate = parallaxRef.current;
    if (!plate) return undefined;
    if (motionPaused || !finePointer) {
      plate.style.transform = '';
      return undefined;
    }
    let frame = 0;
    let point = null;
    const reset = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      point = null;
      plate.style.transform = '';
    };
    const onMove = event => {
      if (event.pointerType === 'touch') return;
      point = { x: event.clientX, y: event.clientY };
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const rect = plate.parentElement?.getBoundingClientRect();
        if (!rect?.width || !rect.height || !point) return;
        const x = (point.x - rect.left) / rect.width - 0.5;
        const y = (point.y - rect.top) / rect.height - 0.5;
        plate.style.transform = `translate3d(${(-x * 10).toFixed(2)}px, ${(-y * 8).toFixed(2)}px, 0)`;
      });
    };
    const host = stageRef.current?.parentElement;
    host?.addEventListener('pointermove', onMove, { passive: true });
    host?.addEventListener('pointerleave', reset);
    host?.addEventListener('pointercancel', reset);
    return () => {
      host?.removeEventListener('pointermove', onMove);
      host?.removeEventListener('pointerleave', reset);
      host?.removeEventListener('pointercancel', reset);
      reset();
    };
  }, [motionPaused, finePointer]);

  return (
    <div className="entry-stage__scene" ref={stageRef}>
      <div className="entry-parallax" ref={parallaxRef}>
        {SCENES.map((scene, i) => {
          // Only the active plate plus a small neighbourhood gets a URL; the
          // other 20+ nodes stay in the DOM (stable parallax/transition) but
          // never hit the network until a jump brings them into range.
          const shouldLoad = ready.includes(i) || Math.abs(i - index) <= LOAD_RADIUS;
          return (
          <div key={scene.id} className={`entry-bg${i === displayed ? ' is-on' : ''}`} aria-hidden="true">
            <picture>
            {shouldLoad && !desktopFallback.includes(i) && <source media="(max-width: 760px)" srcSet={scene.mobile} />}
            <img
              className={`entry-bg__img${ready.includes(i) ? ' is-loaded' : ''}`}
              data-scene-index={i}
              src={shouldLoad ? (scene.desktopSrc || scene.desktop) : undefined}
              srcSet={shouldLoad ? scene.desktopSrcSet : undefined}
              sizes="100vw"
              alt=""
              draggable={false}
              loading={i === 0 ? 'eager' : 'lazy'}
              fetchPriority={i === 0 ? 'high' : 'low'}
              decoding="async"
              style={{ '--scene-position': scene.desktopPosition, '--scene-mobile-position': scene.mobilePosition || '50% 30%' }}
              onLoad={() => setReady(previous => previous.includes(i) ? previous : [...previous, i])}
              onError={() => setDesktopFallback(previous => previous.includes(i) ? previous : [...previous, i])}
            />
            </picture>
          </div>
          );
        })}
      </div>
      {wipe ? <SceneWipe key={wipe.id} from={wipe.from} to={wipe.to} onCommit={wipe.onCommit} onDone={wipe.onDone} /> : null}
      <div className="entry-rays-wrap" aria-hidden="true">
        <RaysBoundary><RaysLayer motionOff={motionPaused || !finePointer} /></RaysBoundary>
      </div>
      <div className="entry-motes" aria-hidden="true">
        <span /><span /><span /><span /><span />
      </div>
      <div className="entry-read-gradient" aria-hidden="true" />
      <div className="entry-vignette" aria-hidden="true" />
      <svg className="entry-grain" aria-hidden="true" focusable="false">
        <filter id="entry-grain-filter" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.82" numOctaves="2" stitchTiles="stitch" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width="100%" height="100%" filter="url(#entry-grain-filter)" />
      </svg>
      <div className="entry-poster" aria-hidden="true">
        <span className="entry-poster__label">本地视频库</span>
        <strong>MeTube</strong>
        <span className="entry-poster__caption">文件保存在本机</span>
      </div>
      {autoActive && cadence > 0 ? (
        <span
          key={`cadence-${index}`}
          className="entry-cadence"
          style={{ animationDuration: `${cadence}ms` }}
          aria-hidden="true"
        />
      ) : null}
    </div>
  );
}
