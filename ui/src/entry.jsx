import { Component, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import CinematicScene from './entry/CinematicScene';
import EntryHeadline from './entry/EntryHeadline';
import SceneCaption from './entry/SceneCaption';
import SceneControls from './entry/SceneControls';
import SceneStrip from './entry/SceneStrip';
import { SCENES } from './entry/scene-assets';
import { labelFor } from './entry/scene-labels';
import './entry/entry.css';

// External control surface mutated by the public API functions below; the
// running React tree subscribes through `notify` so mount never re-renders.
const external = {
  formOpen: false,
  reducedMotion: false,
  paused: false,
  notify: null
};

// Catches LightRays/WebGL (or whole-scene) failures and degrades to a static
// gradient plate behind the still-interactive headline + CTA.
class SceneBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error) {
    this.props.onError?.(error);
  }
  render() {
    if (this.state.failed) {
      return <div className="entry-scene entry-scene--fallback" aria-hidden="true" />;
    }
    return this.props.children;
  }
}

function useMedia(query) {
  const [matches, setMatches] = useState(() => Boolean(window.matchMedia?.(query).matches));
  useEffect(() => {
    const media = window.matchMedia?.(query);
    if (!media) return undefined;
    const sync = () => setMatches(media.matches);
    sync();
    media.addEventListener?.('change', sync);
    return () => media.removeEventListener?.('change', sync);
  }, [query]);
  return matches;
}

// `?scene=12` opens the reel on a specific plate (1-based, clamped). Used by
// the docs screenshots and for sharing a favourite frame; invalid values fall
// back to the first scene rather than throwing.
function initialScene() {
  try {
    const raw = new URLSearchParams(window.location.search).get('scene');
    if (!raw) return 0;
    const value = Number(raw);
    if (Number.isInteger(value)) {
      return value >= 1 && value <= SCENES.length ? value - 1 : 0;
    }
    const byId = SCENES.findIndex(scene => scene.id === raw);
    return byId >= 0 ? byId : 0;
  } catch {
    return 0;
  }
}

function EntryApp({ options }) {
  const [index, setIndex] = useState(initialScene);
  const [manualPaused, setManualPaused] = useState(false);
  const [pageHidden, setPageHidden] = useState(() => typeof document !== 'undefined' && document.hidden);
  const systemReduced = useMedia('(prefers-reduced-motion: reduce)');
  const finePointer = useMedia('(hover: hover) and (pointer: fine)');
  const narrow = useMedia('(max-width: 760px)');
  const [ext, setExt] = useState(() => ({
    formOpen: external.formOpen,
    reducedMotion: external.reducedMotion,
    paused: external.paused
  }));

  useEffect(() => {
    // flushSync so the external command API (setFormOpen / setReducedMotion /
    // setPaused) commits to the DOM synchronously, the way app.js and the
    // offline contract tests read it.
    external.notify = patch => flushSync(() => setExt(prev => ({ ...prev, ...patch })));
    return () => {
      external.notify = null;
    };
  }, []);

  useEffect(() => {
    const onVisibility = () => setPageHidden(Boolean(document.hidden));
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const motionOff = ext.reducedMotion || systemReduced;
  const motionPaused = motionOff || ext.formOpen || ext.paused || manualPaused || pageHidden;
  // Autoplay stops while the form panel is open, reduced motion is on, the
  // external pause flag is set, the user paused manually, or the tab hidden.
  const autoActive = !motionPaused;

  // Refs mirror render-time values for callbacks that deliberately keep an
  // empty dependency list (the select handler below).
  const indexRef = useRef(index);
  indexRef.current = index;
  const displayedRef = useRef(null);
  const motionOffRef = useRef(motionOff);
  motionOffRef.current = motionOff;
  const wipeSeqRef = useRef(0);
  const [wipe, setWipe] = useState(null);
  const [stripOpen, setStripOpen] = useState(false);

  const onDisplayedChange = useCallback(scene => {
    displayedRef.current = scene;
  }, []);

  const advance = useCallback(delta => {
    setIndex(previous => (previous + delta + SCENES.length) % SCENES.length);
  }, []);
  const onAdvance = useCallback(() => advance(1), [advance]);
  // Absolute jump, shared by the arrow controls, the keyboard and the film
  // strip: commit synchronously (flushSync), then hand the actually visible plate
  // to the pixel wipe with a monotonic generation id. Reduced motion commits without canvas.
  const jumpTo = useCallback(
    target => {
      const from = displayedRef.current ?? indexRef.current;
      const to = ((target % SCENES.length) + SCENES.length) % SCENES.length;
      if (to === indexRef.current) return;
      flushSync(() => {
        setManualPaused(true);
        setIndex(to);
      });
      if (motionOffRef.current || to === from) return;
      const id = `${++wipeSeqRef.current}-${from}-${to}`;
      setWipe({
        id,
        from,
        to,
        onCommit: scene => { displayedRef.current = scene; },
        onDone: () => setWipe(current => (current?.id === id ? null : current))
      });
    },
    []
  );
  const select = useCallback(delta => jumpTo(indexRef.current + delta), [jumpTo]);
  const onPrev = useCallback(() => select(-1), [select]);
  const onNext = useCallback(() => select(1), [select]);
  const toggleStrip = useCallback(() => setStripOpen(value => !value), []);
  const pickScene = useCallback(
    target => {
      jumpTo(target);
      setStripOpen(false);
    },
    [jumpTo]
  );
  const closeStrip = useCallback(() => setStripOpen(false), []);

  // Keyboard: ←/→ step the reel, Esc closes the film strip. Never steal keys
  // from the login form or from a focused text field.
  useEffect(() => {
    const onKey = event => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (stripOpen && event.key === 'Escape') {
        event.preventDefault();
        setStripOpen(false);
        return;
      }
      if (ext.formOpen) return;
      const target = event.target;
      if (target && (target.isContentEditable || /^(input|textarea|select)$/i.test(target.tagName))) return;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        onPrev();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        onNext();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ext.formOpen, stripOpen, onPrev, onNext]);

  // The panel dims and blurs the plate; a film strip floating over it would
  // only fight the form.
  useEffect(() => {
    if (ext.formOpen) setStripOpen(false);
  }, [ext.formOpen]);
  const onSceneChange = useCallback(
    (sceneIndex, total) => options.onSceneChange?.(sceneIndex, total),
    // options is fixed for the lifetime of this mounted root
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [options]
  );
  const onPrimary = useCallback(() => options.onPrimary?.(), [options]);
  const onRegister = useCallback(() => options.onRegister?.(), [options]);
  // A decorative scene failure must not expose a second native headline/CTA.
  const onBoundaryError = useCallback(error => options.onSceneError?.(error), [options]);
  const onTogglePause = useCallback(() => {
    flushSync(() => setManualPaused(value => !value));
  }, []);

  return (
    <div className={`entry-root${ext.formOpen ? ' is-form-open' : ''}${motionOff ? ' is-reduced' : ''}${motionPaused ? ' is-paused' : ''}${stripOpen ? ' is-strip-open' : ''}`}>
      <SceneBoundary onError={onBoundaryError}>
        <CinematicScene
          index={index}
          total={SCENES.length}
          motionOff={motionOff}
          motionPaused={motionPaused}
          finePointer={finePointer && !narrow}
          formOpen={ext.formOpen}
          autoActive={autoActive}
          onPrev={onPrev}
          onNext={onAdvance}
          onSceneChange={onSceneChange}
          onDisplayedChange={onDisplayedChange}
          wipe={wipe}
        />
      </SceneBoundary>
      <EntryHeadline onPrimary={onPrimary} onRegister={onRegister} reduced={motionOff} />
      <SceneCaption index={index} label={labelFor(SCENES[index])} />
      <SceneControls
        index={index}
        total={SCENES.length}
        paused={manualPaused}
        stripOpen={stripOpen}
        onPrev={onPrev}
        onNext={onNext}
        onTogglePause={onTogglePause}
        onToggleStrip={toggleStrip}
      />
      <SceneStrip index={index} open={stripOpen} onPick={pickScene} onClose={closeStrip} />
    </div>
  );
}

let root = null;

function mount(node, options = {}) {
  if (!node || !node.isConnected) return false;
  if (root) return true; // idempotent: never create a second root
  external.formOpen = false;
  external.paused = false;
  const current = createRoot(node, { onUncaughtError: error => options.onError?.(error) });
  root = current;
  try {
    flushSync(() => current.render(<EntryApp options={options} />));
  } catch (error) {
    console.error('MeTube entry cinematic mount:', error);
    try {
      current.unmount();
    } catch {}
    root = null;
    options.onError?.(error);
    return false;
  }
  return true;
}

function unmount() {
  if (!root) return; // safe to call when nothing is mounted
  const current = root;
  root = null;
  try {
    current.unmount();
  } catch {}
  // Child GSAP contexts own their cleanup. Never stop a shared ticker here:
  // the authenticated carousel may already be mounting in the same turn.
}

function setFormOpen(value) {
  external.formOpen = Boolean(value);
  external.notify?.({ formOpen: Boolean(value) });
}

function setReducedMotion(value) {
  external.reducedMotion = Boolean(value);
  external.notify?.({ reducedMotion: Boolean(value) });
}

function setPaused(value) {
  external.paused = Boolean(value);
  external.notify?.({ paused: Boolean(value) });
}

window.meTubeEntry = { mount, unmount, setFormOpen, setReducedMotion, setPaused };
