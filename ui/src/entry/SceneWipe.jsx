import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { SCENES } from './scene-assets';
import { startSceneGridWipe } from './scene-grid-wipe.mjs';

// One full-bleed plate with the same crop the stage uses for that scene.
function Plate({ scene, fallback, onLoad, onError, eager, imgRef }) {
  if (!scene) return null;
  return (
    <picture>
      {!fallback && <source media="(max-width: 760px)" srcSet={scene.mobile} />}
      <img
        ref={imgRef}
        className="entry-wipe__img"
        src={scene.desktopSrc || scene.desktop}
        srcSet={scene.desktopSrcSet}
        sizes="100vw"
        alt=""
        draggable={false}
        loading={eager ? 'eager' : undefined}
        decoding="async"
        onLoad={onLoad}
        onError={onError}
        style={{
          '--scene-position': scene.desktopPosition,
          '--scene-mobile-position': scene.mobilePosition || '50% 30%'
        }}
      />
    </picture>
  );
}

// Manual scene switches only: an independent 22x22 canvas cover/reveal wipe
// between the outgoing and incoming plates. Auto advance keeps the CSS crossfade
// so the reel never redraws a canvas every 8-12s on low-end hardware.
export default function SceneWipe({ from, to, onCommit, onDone }) {
  const canvasRef = useRef(null);
  const incomingImgRef = useRef(null);
  const incomingFallbackRef = useRef(false);
  const swapStateRef = useRef('pending');
  const decodeTokenRef = useRef(0);
  const mountedRef = useRef(true);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const pairKey = `${from}-${to}`;
  const [state, setState] = useState(() => ({
    pairKey,
    phase: 'outgoing',
    outgoingFallback: false,
    incomingFallback: false
  }));
  const current = state.pairKey === pairKey
    ? state
    : { pairKey, phase: 'outgoing', outgoingFallback: false, incomingFallback: false };
  const { phase, outgoingFallback, incomingFallback } = current;
  const swapped = phase === 'incoming';

  const outgoing = SCENES[from];
  const incoming = SCENES[to];
  const valid = Boolean(outgoing && incoming && from !== to);

  const startDecode = img => {
    if (!img || !img.complete || img.naturalWidth <= 0) return false;
    const token = ++decodeTokenRef.current;
    swapStateRef.current = 'pending';
    if (typeof img.decode === 'function') {
      img.decode().then(
        () => {
          if (!mountedRef.current || decodeTokenRef.current !== token) return;
          swapStateRef.current = img.complete && img.naturalWidth > 0 ? 'decoded' : 'failed';
        },
        () => {
          if (!mountedRef.current || decodeTokenRef.current !== token) return;
          swapStateRef.current = 'failed';
        }
      );
    } else {
      swapStateRef.current = 'decoded';
    }
    return true;
  };

  useEffect(() => {
    mountedRef.current = true;
    const canvas = canvasRef.current;
    if (!valid || !canvas) return () => {
      mountedRef.current = false;
      decodeTokenRef.current += 1;
    };

    setState(prev => (
      prev.pairKey === pairKey && prev.phase === 'outgoing' && !prev.outgoingFallback && !prev.incomingFallback
        ? prev
        : { pairKey, phase: 'outgoing', outgoingFallback: false, incomingFallback: false }
    ));

    decodeTokenRef.current += 1;
    incomingFallbackRef.current = false;
    swapStateRef.current = 'pending';
    startDecode(incomingImgRef.current);

    let inSetup = true;
    const setPhase = nextPhase => {
      const update = prev => {
        const base = prev.pairKey === pairKey
          ? prev
          : { pairKey, outgoingFallback: false, incomingFallback: false };
        return base.phase === nextPhase ? prev : { ...base, pairKey, phase: nextPhase };
      };
      if (inSetup) setState(update);
      else flushSync(() => setState(update));
    };

    const dispose = startSceneGridWipe({
      canvas,
      getSwapState: () => swapStateRef.current,
      onSwap() {
        setPhase('incoming');
        onCommitRef.current?.(to);
      },
      onFallback() {
        // Safe degradation: keep the valid outgoing plate visible rather than revealing an undecoded/broken image.
        setPhase('fallback');
      },
      onDone() {
        onDoneRef.current?.();
      }
    });
    inSetup = false;

    return () => {
      mountedRef.current = false;
      decodeTokenRef.current += 1;
      dispose();
    };
  }, [from, to, pairKey, valid]);

  if (!valid) return null;

  const markFallback = key => () => {
    if (key === 'incomingFallback') {
      decodeTokenRef.current += 1;
      if (incomingFallbackRef.current) {
        swapStateRef.current = 'failed';
      } else {
        incomingFallbackRef.current = true;
        swapStateRef.current = 'pending';
      }
    }
    setState(prev => {
      const base = prev.pairKey === pairKey
        ? prev
        : { pairKey, phase: 'outgoing', outgoingFallback: false, incomingFallback: false };
      return base[key] ? prev : { ...base, pairKey, [key]: true };
    });
  };

  const handleIncomingLoad = () => {
    startDecode(incomingImgRef.current);
  };

  return (
    <div className="entry-wipe" aria-hidden="true" data-wipe-state={phase}>
      {phase !== 'fallback' ? (
        <div className="entry-wipe__plate" style={swapped ? undefined : { visibility: 'hidden' }}>
          <Plate
            scene={incoming}
            fallback={incomingFallback}
            eager
            imgRef={incomingImgRef}
            onLoad={handleIncomingLoad}
            onError={markFallback('incomingFallback')}
          />
        </div>
      ) : null}
      {!swapped ? (
        <div className="entry-wipe__plate">
          <Plate
            scene={outgoing}
            fallback={outgoingFallback}
            eager
            onError={markFallback('outgoingFallback')}
          />
        </div>
      ) : null}
      <canvas ref={canvasRef} className="entry-wipe__canvas" aria-hidden="true" />
    </div>
  );
}
