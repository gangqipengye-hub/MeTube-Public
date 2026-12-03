import { Component, useCallback, useEffect, useRef, useState } from 'react';
import LocalGlassSurface from './glass/LocalGlassSurface';

export class GlassBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error) { console.error('MeTube LocalGlassSurface:', error); }
  render() { return this.state.failed ? null : this.props.children; }
}

const readGlassMode = () => document.documentElement.dataset.glass || 'full';

const readPreferredRenderer = () => {
  const value = document.documentElement.dataset.glassRenderer;
  return value === 'webgl' || value === 'svg' || value === 'css' ? value : 'auto';
};

const readReducedMotion = () => {
  try {
    return typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
};

/**
 * Mounts LocalGlassSurface onto the homepage hero carousel bar slot.
 * Tracks live Hero image replacements via MutationObserver, gates .is-ready on
 * actual rendered status, and cleans up resources on soft/off/reduced modes.
 */
export function HomeGlass() {
  const layerRef = useRef(null);
  const surfaceDiagRef = useRef(null);
  const snapshotRef = useRef(null);
  const [image, setImage] = useState(null);
  const [backdropStatus, setBackdropStatus] = useState('pending');
  const [glassMode, setGlassMode] = useState(readGlassMode);
  const [preferredRenderer, setPreferredRenderer] = useState(readPreferredRenderer);
  const [reduced, setReduced] = useState(readReducedMotion);
  const [surfaceStatus, setSurfaceStatus] = useState({ state: 'pending', renderer: 'css' });

  const enabled = glassMode === 'full' && !reduced;
  const effectiveState = !enabled
    ? 'unmounted'
    : backdropStatus === 'broken'
      ? 'failed'
      : backdropStatus !== 'ready'
        ? 'pending'
        : surfaceStatus.state;

  snapshotRef.current = {
    mounted: enabled,
    glassMode,
    reducedMotion: reduced,
    hasBackdrop: Boolean(image && backdropStatus === 'ready'),
    backdropSrc: image?.currentSrc || image?.getAttribute?.('src') || '',
    backdropStatus,
    state: effectiveState,
    renderer: enabled ? surfaceStatus.renderer : 'none',
    textureGeneration: surfaceDiagRef.current?.textureGeneration || 0,
    uploadCount: surfaceDiagRef.current?.uploadCount || 0,
    drawCount: surfaceDiagRef.current?.drawCount || 0,
    activeFrameCount: enabled ? (surfaceDiagRef.current?.activeFrameCount || 0) : 0,
    pixelWidth: surfaceDiagRef.current?.pixelWidth || 0,
    pixelHeight: surfaceDiagRef.current?.pixelHeight || 0
  };

  if (typeof window !== 'undefined' && window.meTubeHomeGlass) {
    window.meTubeHomeGlass.getDiagnostics = () => ({ ...snapshotRef.current });
  }

  useEffect(() => () => {
    snapshotRef.current = {
      ...(snapshotRef.current || {}),
      mounted: false,
      hasBackdrop: false,
      state: 'unmounted',
      renderer: 'none',
      activeFrameCount: 0
    };
  }, []);

  const handleStatusChange = useCallback(next => {
    setSurfaceStatus(prev => (
      prev.state === next.state && prev.renderer === next.renderer ? prev : next
    ));
  }, []);

  useEffect(() => {
    const syncPrefs = () => {
      const nextGlass = readGlassMode();
      const nextRenderer = readPreferredRenderer();
      const nextReduced = readReducedMotion();
      setGlassMode(nextGlass);
      setReduced(nextReduced);
      setPreferredRenderer(prev => {
        if (prev !== nextRenderer) {
          setSurfaceStatus({ state: 'pending', renderer: nextRenderer === 'auto' ? 'css' : nextRenderer });
        }
        return nextRenderer;
      });
    };

    const rootObserver = new MutationObserver(syncPrefs);
    rootObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-glass', 'data-motion', 'data-glass-renderer']
    });

    let media = null;
    try {
      media = window.matchMedia?.('(prefers-reduced-motion: reduce)') || null;
      media?.addEventListener?.('change', syncPrefs);
    } catch {
      media = null;
    }

    return () => {
      rootObserver.disconnect();
      media?.removeEventListener?.('change', syncPrefs);
    };
  }, []);

  useEffect(() => {
    if (!enabled) {
      setImage(null);
      setBackdropStatus('pending');
      setSurfaceStatus({ state: 'unmounted', renderer: 'css' });
      return undefined;
    }

    let disposed = false;
    let generation = 0;
    let trackedImg = null;
    let handleLoad = null;
    let handleError = null;

    const detachImageListeners = () => {
      if (trackedImg && handleLoad) trackedImg.removeEventListener('load', handleLoad);
      if (trackedImg && handleError) trackedImg.removeEventListener('error', handleError);
      trackedImg = null;
      handleLoad = null;
      handleError = null;
    };

    const resolveScope = () => layerRef.current?.closest('.spotlight') || document;

    const inspectHeroImage = () => {
      const scope = resolveScope();
      const nextImg = scope.querySelector('.spotlight-image');
      if (!nextImg) {
        detachImageListeners();
        setImage(null);
        setBackdropStatus('pending');
        return;
      }
      if (nextImg === trackedImg) {
        if (nextImg.complete) {
          setBackdropStatus(nextImg.naturalWidth > 0 ? 'ready' : 'broken');
        }
        return;
      }

      detachImageListeners();
      trackedImg = nextImg;
      const token = ++generation;

      const acceptImage = () => {
        if (disposed || token !== generation) return;
        const ok = nextImg.complete !== false && Number(nextImg.naturalWidth) > 0;
        setImage(nextImg);
        setBackdropStatus(ok ? 'ready' : 'broken');
      };

      const failImage = () => {
        if (disposed || token !== generation) return;
        setImage(nextImg);
        setBackdropStatus('broken');
      };

      if (nextImg.complete) {
        if (Number(nextImg.naturalWidth) > 0) {
          acceptImage();
          if (typeof nextImg.decode === 'function') {
            nextImg.decode().then(() => {
              if (!disposed && token === generation) setImage(nextImg);
            }).catch(() => {});
          }
        } else {
          failImage();
        }
        return;
      }

      setImage(nextImg);
      setBackdropStatus('pending');
      handleLoad = acceptImage;
      handleError = failImage;
      nextImg.addEventListener('load', handleLoad, { once: true });
      nextImg.addEventListener('error', handleError, { once: true });
    };

    inspectHeroImage();
    const heroScope = resolveScope();
    const domObserver = new MutationObserver(() => inspectHeroImage());
    domObserver.observe(heroScope, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['src', 'srcset']
    });

    return () => {
      disposed = true;
      generation += 1;
      domObserver.disconnect();
      detachImageListeners();
    };
  }, [enabled]);

  if (!enabled) return null;

  const isReady = effectiveState === 'ready';

  return (
    <div
      ref={layerRef}
      className={`home-glass-layer${isReady ? ' is-ready' : ''}`}
      data-glass-state={effectiveState}
      data-glass-renderer={surfaceStatus.renderer}
      aria-hidden="true"
    >
      <LocalGlassSurface
        width="100%"
        height="100%"
        borderRadius={19}
        borderWidth={0.075}
        brightness={38}
        opacity={0.34}
        blur={2}
        displace={0.25}
        backgroundOpacity={0}
        saturation={1.18}
        distortionScale={-60}
        redOffset={0}
        greenOffset={0}
        blueOffset={0}
        xChannel="R"
        yChannel="B"
        mixBlendMode="normal"
        refraction
        renderer={preferredRenderer}
        backdrop={image}
        backdropStatus={backdropStatus}
        requireBackdrop
        onStatusChange={handleStatusChange}
        diagnosticsRef={surfaceDiagRef}
      />
    </div>
  );
}
