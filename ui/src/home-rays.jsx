import { Component, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import CinematicLightField from './rays/CinematicLightField';
import { GlassBoundary, HomeGlass } from './home-glass';
import './home-rays.css';

// The image and controls remain usable when WebGL is unavailable.
class RaysBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? null : this.props.children; }
}

const defaultRaysDiag = () => ({
  mounted: false,
  state: 'unmounted',
  activeFrameCount: 0,
  frameCallbacks: 0,
  drawCount: 0,
  skippedDrawCount: 0,
  canvasPixels: 0,
  effectiveDpr: 0,
  contextGeneration: 0,
  lastDrawIntervalMs: 0
});

let activeDiagReader = null;

function HomeRays() {
  const raysDiagRef = useRef(null);
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(query.matches);
    query.addEventListener('change', update);
    update();
    return () => {
      query.removeEventListener('change', update);
      activeDiagReader = null;
    };
  }, []);

  activeDiagReader = () => (
    reduced
      ? { ...defaultRaysDiag(), state: 'reduced' }
      : { mounted: true, ...(raysDiagRef.current || defaultRaysDiag()) }
  );

  if (reduced) return null;
  // The fan aims subtly at the pointer; no cursor shadow or click pulse over the artwork (legibility, ClickSpark already owns clicks).
  return <RaysBoundary><CinematicLightField raysOrigin="top-left" raysColor="#ffd3a0" raysSpeed={0.55}
    lightSpread={0.45} rayLength={2.1} rayDensity={0.7} glow={0.5} haze={0.3}
    atmosphere={0.7} intensity={0.65} followMouse mouseInfluence={0.1} cursorShadow={false}
    clickPulse={false} noiseAmount={0.03} opacity={0.5} maxDevicePixelRatio={1}
    diagnosticsRef={raysDiagRef} /></RaysBoundary>;
}

let root = null;
let glassRoot = null;
window.meTubeHomeRays = {
  mount(node) {
    if (!node || root) return;
    try { root = createRoot(node); root.render(<HomeRays />); }
    catch { root = null; }
  },
  unmount() {
    if (!root) return;
    const previous = root;
    root = null;
    activeDiagReader = null;
    previous.unmount();
  },
  getDiagnostics() {
    return root && activeDiagReader ? activeDiagReader() : defaultRaysDiag();
  }
};
window.meTubeHomeGlass = {
  mount(node) {
    if (!node || glassRoot) return;
    try { glassRoot = createRoot(node); glassRoot.render(<GlassBoundary><HomeGlass /></GlassBoundary>); }
    catch { glassRoot = null; }
  },
  unmount() {
    if (!glassRoot) return;
    const previous = glassRoot;
    glassRoot = null;
    previous.unmount();
  }
};
