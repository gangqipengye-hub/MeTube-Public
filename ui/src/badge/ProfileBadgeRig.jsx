import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  BADGE_ANCHORS,
  beginBadgeGrab,
  CARD_BEVEL,
  CARD_THICKNESS,
  CLAMP_BODY,
  clamp,
  computeCardLayout,
  configureBadgeSimulation,
  createBadgeSimulation,
  createPhysicsParams,
  endBadgeGrab,
  EYELET_RADIUS,
  flipBadge,
  INTRO_TILT,
  mix,
  placeBadgeHanging,
  resetPhysicsAccumulator,
  stepBadgeSimulation,
  updateBadgeGrabTarget
} from './badge-physics.mjs';
import {
  buildBandGeometry,
  buildCardGeometry,
  buildClampGeometry,
  buildEyeletGeometry,
  buildRingGeometry,
  createBandUpdater,
  STRAP_BASE_WIDTH
} from './badge-geometry.mjs';
import {
  buildBadgeEnvironment,
  buildGrainNormalTexture,
  buildWeaveNormalTexture,
  FACE_TEX_WIDTH,
  FINISH_PRESETS,
  loadImageAsset,
  makeCanvasTexture,
  METAL_PRESETS,
  paintFaceCanvas,
  paintStrapCanvas,
  parseCssColor
} from './badge-materials.mjs';
import { createBadgeResourceRegistry } from './badge-resources.mjs';
import { createBadgeScheduler } from './badge-scheduler.mjs';
import { createBadgeInteraction } from './badge-interaction.mjs';
import './profile-badge-rig.css';

export { INTRO_TILT };

const FOV_DEG = 24;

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
 * Independent Three.js 3D profile badge component replacing Lanyard.
 * Enforces fixed-substep PBD physics, strict GPU resource ownership, dynamic reduced-motion
 * pause & capture release, first-frame + texture takeover gating, and accessible keyboard flip.
 */
export default function ProfileBadgeRig({
  frontImage,
  backImage,
  imageFit = 'cover',
  cardColor = '#0a0c12',
  orientation = 'portrait',
  finish = 'glossy',
  cornerRadius = 0.22,
  size = 0.66,
  anchor = 'center',
  strapLength = 0.52,
  strapImage,
  strapColor = '#10141c',
  strapWidth = 0.62,
  metal = 'graphite',
  gravity = 1,
  damping = 0.55,
  elasticity = 0.55,
  breeze = 0.25,
  interactive = true,
  intro = true,
  accountSummary = '',
  className = '',
  style,
  onFirstFrameReady,
  onFallback,
  onFlippedChange,
  controllerRef
}) {
  const containerRef = useRef(null);
  const settingsRef = useRef(null);
  const applyRef = useRef(null);
  const schedulerRef = useRef(null);
  const simRef = useRef(null);
  const callbacksRef = useRef({ onFirstFrameReady, onFallback, onFlippedChange });
  callbacksRef.current = { onFirstFrameReady, onFallback, onFlippedChange };
  const [flippedState, setFlippedState] = useState(false);

  settingsRef.current = {
    frontImage,
    backImage,
    imageFit: imageFit === 'contain' ? 'contain' : 'cover',
    cardColor,
    orientation: orientation === 'landscape' ? 'landscape' : 'portrait',
    finish,
    cornerRadius,
    size,
    anchor,
    strapLength,
    strapImage,
    strapColor,
    strapWidth,
    metal,
    gravity,
    damping,
    elasticity,
    breeze,
    interactive,
    intro
  };

  useEffect(() => {
    applyRef.current?.();
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const registry = createBadgeResourceRegistry();
    const probeCanvas = document.createElement('canvas');
    const glAttrs = { antialias: true, alpha: true, powerPreference: 'high-performance' };
    let preGl = null;
    try {
      preGl = probeCanvas.getContext('webgl2', glAttrs) || probeCanvas.getContext('webgl', glAttrs);
    } catch {
      preGl = null;
    }
    if (!preGl) {
      registry.disposeAll();
      callbacksRef.current.onFallback?.(new Error('WebGL context unavailable'));
      return undefined;
    }

    let renderer = null;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: probeCanvas,
        context: preGl,
        ...glAttrs
      });
    } catch (err) {
      registry.disposeAll();
      callbacksRef.current.onFallback?.(err);
      return undefined;
    }

    const canvas = renderer.domElement;
    registry.setRenderer(renderer, canvas);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1;
    canvas.className = 'lanyard-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    container.appendChild(canvas);

    let disposed = false;
    let alive = true;
    let firstFrameNotified = false;
    let placed = false;
    let layout = computeCardLayout(settingsRef.current.orientation, settingsRef.current.cornerRadius);
    let strapScale = STRAP_BASE_WIDTH;
    let tileRatio = 2;
    let imageToken = 0;
    let applied = {};
    let texturesReady = !settingsRef.current.frontImage && !settingsRef.current.backImage;
    let diagState = {
      mounted: true,
      state: 'initializing',
      flipped: false,
      activeFrameCount: 0,
      drawCount: 0,
      skippedDrawCount: 0,
      substeps: 0,
      grabActive: false,
      contextLost: false
    };

    const publishDiag = () => {
      if (!controllerRef) return;
      const sDiag = schedulerRef.current?.getDiagnostics?.() || {};
      diagState = {
        ...diagState,
        state: sDiag.state || diagState.state,
        activeFrameCount: sDiag.activeFrameCount || 0,
        drawCount: sDiag.drawCount || 0,
        skippedDrawCount: sDiag.skippedDrawCount || 0,
        substeps: simRef.current?.totalSubsteps || 0,
        flipped: Math.abs(simRef.current?.turnTarget || 0) > Math.PI * 0.5,
        contextLost: sDiag.state === 'lost'
      };
      controllerRef.current = {
        flip: () => flipAction(),
        getDiagnostics: () => ({ ...diagState })
      };
    };

    let flipAction = () => false;

    let environment = null;
    let grain = null;
    let weave = null;
    let frontTexture = null;
    let backTexture = null;
    let strapTexture = null;
    let frontMaterial = null;
    let backMaterial = null;
    let edgeMaterial = null;
    let metalMaterial = null;
    let bandMaterial = null;
    let bodyMesh = null;
    let frontMesh = null;
    let backMesh = null;
    let ring = null;
    let clampMesh = null;
    let eyelet = null;
    let band = null;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(FOV_DEG, 1, 0.1, 200);
    const frontCanvas = document.createElement('canvas');
    const backCanvas = document.createElement('canvas');
    const strapCanvas = document.createElement('canvas');
    const images = { front: null, back: null, strap: null };

    try {
      const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy?.() || 1);
      environment = registry.trackTarget(buildBadgeEnvironment(renderer));
      scene.environment = environment.texture;

      const keyLight = new THREE.DirectionalLight(0xffffff, 1.6);
      keyLight.position.set(-2.5, 4, 6);
      const fillLight = new THREE.DirectionalLight(0xffffff, 0.35);
      fillLight.position.set(3, -1, 4);
      scene.add(keyLight, fillLight);

      frontTexture = registry.trackTexture(makeCanvasTexture(frontCanvas, anisotropy));
      backTexture = registry.trackTexture(makeCanvasTexture(backCanvas, anisotropy));
      strapTexture = registry.trackTexture(makeCanvasTexture(strapCanvas, anisotropy));
      strapTexture.wrapS = THREE.ClampToEdgeWrapping;
      strapTexture.wrapT = THREE.RepeatWrapping;
      grain = registry.trackTexture(buildGrainNormalTexture());
      weave = registry.trackTexture(buildWeaveNormalTexture());

      frontMaterial = registry.trackMaterial(new THREE.MeshPhysicalMaterial({
        map: frontTexture,
        normalMap: grain,
        normalScale: new THREE.Vector2(0.06, 0.06)
      }));
      backMaterial = registry.trackMaterial(new THREE.MeshPhysicalMaterial({
        map: backTexture,
        normalMap: grain,
        normalScale: new THREE.Vector2(0.06, 0.06)
      }));
      edgeMaterial = registry.trackMaterial(new THREE.MeshPhysicalMaterial());
      metalMaterial = registry.trackMaterial(new THREE.MeshStandardMaterial({ metalness: 1 }));
      bandMaterial = registry.trackMaterial(new THREE.MeshPhysicalMaterial({
        map: strapTexture,
        normalMap: weave,
        normalScale: new THREE.Vector2(0.7, 0.7),
        roughness: 0.68,
        sheen: 1,
        sheenRoughness: 0.42,
        sheenColor: new THREE.Color(0.32, 0.32, 0.34),
        side: THREE.DoubleSide
      }));

      const cardGroup = new THREE.Group();
      const cardGeoms = buildCardGeometry(layout);
      registry.trackGeometry(cardGeoms.body);
      registry.trackGeometry(cardGeoms.frontFace);
      registry.trackGeometry(cardGeoms.backFace);

      bodyMesh = new THREE.Mesh(cardGeoms.body, edgeMaterial);
      frontMesh = new THREE.Mesh(cardGeoms.frontFace, frontMaterial);
      backMesh = new THREE.Mesh(cardGeoms.backFace, backMaterial);
      frontMesh.position.z = CARD_THICKNESS / 2 + CARD_BEVEL + 0.0006;
      backMesh.rotation.y = Math.PI;
      backMesh.position.z = -(CARD_THICKNESS / 2 + CARD_BEVEL + 0.0006);

      const ringGeom = registry.trackGeometry(buildRingGeometry());
      ring = new THREE.Mesh(ringGeom, metalMaterial);
      ring.rotation.y = Math.PI / 2 - 0.7;
      ring.position.set(0, layout.ringY, 0);
      cardGroup.add(bodyMesh, frontMesh, backMesh, ring);
      scene.add(cardGroup);

      const bandGeom = registry.trackGeometry(buildBandGeometry());
      band = new THREE.Mesh(bandGeom, bandMaterial);
      band.frustumCulled = false;
      scene.add(band);

      const clampGroup = new THREE.Group();
      const clampGeom = registry.trackGeometry(buildClampGeometry(STRAP_BASE_WIDTH));
      clampMesh = new THREE.Mesh(clampGeom, metalMaterial);
      clampMesh.position.y = EYELET_RADIUS + CLAMP_BODY / 2 - 0.004;
      const eyeletGeom = registry.trackGeometry(buildEyeletGeometry());
      eyelet = new THREE.Mesh(eyeletGeom, metalMaterial);
      clampGroup.add(clampMesh, eyelet);
      scene.add(clampGroup);

      const updateBand = createBandUpdater();
      const sim = createBadgeSimulation();
      simRef.current = sim;
      const view = { width: 1, height: 1 };
      let reducedMotion = readReducedMotion();

      const syncMeshFromSim = () => {
        const bp = sim.body.position;
        const bq = sim.body.quaternion;
        cardGroup.position.set(bp.x, bp.y, bp.z);
        cardGroup.quaternion.set(bq.x, bq.y, bq.z, bq.w);
        updateBand({
          sim,
          bandGeometry: band.geometry,
          cameraPos: camera.position,
          strapScale,
          tileRatio,
          clampGroup
        });
      };

      const renderScene = () => {
        if (disposed || !alive) return;
        syncMeshFromSim();
        renderer.render(scene, camera);
        if (!firstFrameNotified && texturesReady && placed) {
          firstFrameNotified = true;
          diagState.state = 'ready';
          callbacksRef.current.onFirstFrameReady?.();
          publishDiag();
        }
      };

      const renderInitialFrameIfReady = () => {
        if (disposed || !alive || firstFrameNotified || !texturesReady || !placed) return;
        try {
          renderScene();
        } catch (err) {
          disposed = true;
          alive = false;
          registry.disposeAll();
          callbacksRef.current.onFallback?.(err);
        }
      };

      let interaction = null;
      const scheduler = createBadgeScheduler({
        initialVisible: true,
        initialPageVisible: typeof document !== 'undefined' ? !document.hidden : true,
        initialBlurred: typeof document !== 'undefined' && typeof document.hasFocus === 'function' ? !document.hasFocus() : false,
        initialReducedMotion: reducedMotion,
        onStep({ dt, reducedMotion: rm }) {
          const physics = createPhysicsParams(settingsRef.current, rm);
          return stepBadgeSimulation(sim, dt, physics);
        },
        onRender() {
          renderScene();
        },
        onSuspend() {
          resetPhysicsAccumulator(sim);
          interaction?.cancelGrab();
          diagState.grabActive = false;
        },
        onStateChange() {
          if (!disposed) publishDiag();
        }
      });
      schedulerRef.current = scheduler;

      const triggerFlip = (hitPoint = null) => {
        if (disposed) return false;
        const target = flipBadge(sim, hitPoint, camera.position);
        const nowFlipped = Math.abs(target) > Math.PI * 0.5;
        setFlippedState(nowFlipped);
        callbacksRef.current.onFlippedChange?.(nowFlipped);
        scheduler.wake({ resetResting: true });
        publishDiag();
        return nowFlipped;
      };
      flipAction = () => triggerFlip();

      const raycaster = new THREE.Raycaster();
      const ndcPointer = new THREE.Vector2();
      const pickAtEvent = event => {
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        ndcPointer.set(
          ((event.clientX - rect.left) / rect.width) * 2 - 1,
          -((event.clientY - rect.top) / rect.height) * 2 + 1
        );
        raycaster.setFromCamera(ndcPointer, camera);
        cardGroup.updateMatrixWorld();
        const hits = raycaster.intersectObjects([bodyMesh, frontMesh, backMesh], false);
        return hits[0] || null;
      };

      interaction = createBadgeInteraction({
        canvas,
        isInteractive: () => Boolean(settingsRef.current.interactive),
        isReducedMotion: () => readReducedMotion(),
        pickHit: pickAtEvent,
        projectTarget(event) {
          if (!sim.grab) return null;
          const rect = canvas.getBoundingClientRect();
          if (!rect.width || !rect.height) return null;
          ndcPointer.set(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1
          );
          raycaster.setFromCamera(ndcPointer, camera);
          const out = new THREE.Vector3();
          raycaster.ray.at(sim.grab.reach, out);
          return { x: out.x, y: out.y, z: out.z };
        },
        onGrabStart(hit) {
          beginBadgeGrab(sim, { x: hit.point.x, y: hit.point.y, z: hit.point.z }, hit.distance);
          diagState.grabActive = true;
          publishDiag();
        },
        onGrabMove(pt) {
          updateBadgeGrabTarget(sim, pt);
        },
        onGrabEnd() {
          endBadgeGrab(sim);
          diagState.grabActive = false;
          publishDiag();
        },
        onFlip(pt) {
          triggerFlip(pt);
        },
        onWake() {
          scheduler.wake({ resetResting: true });
        }
      });

      const paintFaces = () => {
        const s = settingsRef.current;
        const cardRgb = parseCssColor(s.cardColor, [1, 1, 1]);
        const texHeight = Math.round((FACE_TEX_WIDTH * layout.height) / layout.width);
        if (frontCanvas.width !== FACE_TEX_WIDTH || frontCanvas.height !== texHeight) {
          frontCanvas.width = FACE_TEX_WIDTH;
          frontCanvas.height = texHeight;
          backCanvas.width = FACE_TEX_WIDTH;
          backCanvas.height = texHeight;
          frontTexture.dispose();
          backTexture.dispose();
        }
        paintFaceCanvas(frontCanvas, images.front, cardRgb, s.imageFit);
        paintFaceCanvas(backCanvas, images.back || images.front, cardRgb, s.imageFit);
        frontTexture.needsUpdate = true;
        backTexture.needsUpdate = true;
        scheduler.wake({ resetResting: true });
      };

      const repaintStrap = () => {
        const s = settingsRef.current;
        const strapRgb = parseCssColor(s.strapColor, [0.06, 0.08, 0.11]);
        tileRatio = paintStrapCanvas(strapCanvas, images.strap, strapRgb);
        weave.repeat.set(2, 2 * tileRatio);
        strapTexture.dispose();
        strapTexture.needsUpdate = true;
        scheduler.wake({ resetResting: true });
      };

      const frameViewport = () => {
        const s = settingsRef.current;
        const aspect = view.width / Math.max(1, view.height);
        let viewHeight = layout.height / clamp(s.size, 0.15, 0.9);
        const minWidth = layout.width / 0.72;
        if (viewHeight * aspect < minWidth) viewHeight = minWidth / aspect;
        const viewWidth = viewHeight * aspect;
        camera.aspect = aspect;
        camera.position.set(0, 0, viewHeight / 2 / Math.tan((FOV_DEG * Math.PI) / 360));
        camera.lookAt(0, 0, 0);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();

        const anchorX = ((BADGE_ANCHORS[s.anchor] ?? 0.5) - 0.5) * viewWidth;
        const anchorY = viewHeight / 2 + 0.2;
        const cardTop = viewHeight / 2 - viewHeight * mix(0.12, 0.42, clamp(s.strapLength, 0, 1));
        const hangTop = cardTop + (layout.hangY - layout.height / 2);
        sim.anchor.x = anchorX;
        sim.anchor.y = anchorY;
        sim.anchor.z = 0;
        configureBadgeSimulation(sim, layout, anchorY - hangTop);
      };

      const applyProps = () => {
        if (disposed || !alive) return;
        const s = settingsRef.current;
        const layoutKey = `${s.orientation}|${s.cornerRadius}`;
        if (layoutKey !== applied.layoutKey) {
          layout = computeCardLayout(s.orientation, s.cornerRadius);
          const next = buildCardGeometry(layout);
          bodyMesh.geometry = registry.replaceGeometry(bodyMesh.geometry, next.body);
          frontMesh.geometry = registry.replaceGeometry(frontMesh.geometry, next.frontFace);
          backMesh.geometry = registry.replaceGeometry(backMesh.geometry, next.backFace);
          frontMesh.position.z = CARD_THICKNESS / 2 + CARD_BEVEL + 0.0006;
          backMesh.rotation.y = Math.PI;
          backMesh.position.z = -(CARD_THICKNESS / 2 + CARD_BEVEL + 0.0006);
          ring.position.set(0, layout.ringY, 0);
          applied.framingKey = '';
        }

        const framingKey = `${layoutKey}|${s.size}|${s.anchor}|${s.strapLength}|${view.width}|${view.height}`;
        if (framingKey !== applied.framingKey) {
          frameViewport();
          if (!placed) {
            const blurNow = typeof document !== 'undefined' && typeof document.hasFocus === 'function' && !document.hasFocus();
            placeBadgeHanging(sim, layout, Boolean(s.intro && !reducedMotion && !blurNow));
            placed = true;
          } else if (layoutKey !== applied.layoutKey) {
            placeBadgeHanging(sim, layout, false);
          }
        }

        const imageKey = `${s.frontImage || ''}|${s.backImage || ''}|${s.strapImage || ''}`;
        if (imageKey !== applied.imageKey) {
          const token = ++imageToken;
          texturesReady = !s.frontImage && !s.backImage;
          Promise.all([
            loadImageAsset(s.frontImage),
            loadImageAsset(s.backImage),
            loadImageAsset(s.strapImage)
          ]).then(([frontRes, backRes, strapRes]) => {
            if (disposed || !alive || token !== imageToken) return;
            if ((s.frontImage && !frontRes.ok) || (s.backImage && !backRes.ok)) {
              callbacksRef.current.onFallback?.(new Error('Badge face image load failed'));
              return;
            }
            images.front = frontRes.image;
            images.back = backRes.image;
            images.strap = strapRes.image;
            texturesReady = true;
            paintFaces();
            repaintStrap();
            renderInitialFrameIfReady();
          });
        }

        const faceKey = `${layoutKey}|${s.cardColor}|${s.imageFit}`;
        if (faceKey !== applied.faceKey) paintFaces();
        if (s.strapColor !== applied.strapColor) repaintStrap();

        const finishPreset = FINISH_PRESETS[s.finish] || FINISH_PRESETS.glossy;
        const cardRgb = parseCssColor(s.cardColor, [1, 1, 1]);
        [frontMaterial, backMaterial].forEach(mat => {
          mat.roughness = finishPreset.roughness;
          mat.metalness = finishPreset.metalness;
          mat.clearcoat = finishPreset.clearcoat;
          mat.clearcoatRoughness = finishPreset.clearcoatRoughness;
          mat.anisotropy = finishPreset.anisotropy;
        });
        edgeMaterial.color.setRGB(cardRgb[0] * 0.92, cardRgb[1] * 0.92, cardRgb[2] * 0.92, THREE.SRGBColorSpace);
        edgeMaterial.roughness = Math.min(finishPreset.roughness, 0.35);
        edgeMaterial.metalness = finishPreset.metalness;
        edgeMaterial.clearcoat = 1;
        edgeMaterial.clearcoatRoughness = 0.08;

        const metalPreset = METAL_PRESETS[s.metal] || METAL_PRESETS.graphite;
        metalMaterial.color.set(metalPreset.color);
        metalMaterial.roughness = metalPreset.roughness;

        strapScale = STRAP_BASE_WIDTH * clamp(s.strapWidth, 0.4, 2);
        if (strapScale !== applied.strapScale) {
          clampMesh.geometry = registry.replaceGeometry(clampMesh.geometry, buildClampGeometry(strapScale));
        }

        canvas.style.touchAction = s.interactive ? 'pan-y' : 'auto';
        applied = { layoutKey, framingKey, imageKey, faceKey, strapColor: s.strapColor, strapScale };
        renderInitialFrameIfReady();
        scheduler.wake({ resetResting: true });
      };

      const onResize = () => {
        if (disposed || !alive) return;
        const stageW = container.clientWidth || container.parentElement?.clientWidth || 430;
        const stageH = container.clientHeight || Math.max(1, (container.parentElement?.clientHeight || 570) - 28) || 542;
        view.width = Math.max(1, stageW);
        view.height = Math.max(1, stageH);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(view.width, view.height, false);
        applyProps();
      };

      const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
      resizeObserver?.observe(container);

      const intersectionObserver = typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(entries => {
          const isVis = entries.some(entry => entry.isIntersecting);
          scheduler.setEnvironment({ visible: isVis });
        })
        : null;
      intersectionObserver?.observe(container);

      const onVisibility = () => scheduler.setEnvironment({ pageVisible: !document.hidden });
      const onBlur = () => scheduler.setEnvironment({ blurred: true });
      const onFocus = () => scheduler.setEnvironment({ blurred: false });

      let motionQuery = null;
      const onMotionChange = () => {
        reducedMotion = Boolean(motionQuery?.matches);
        scheduler.setEnvironment({ reducedMotion });
      };
      if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        try {
          motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
          motionQuery.addEventListener?.('change', onMotionChange);
        } catch {
          motionQuery = null;
        }
      }

      const onContextLost = event => {
        event?.preventDefault?.();
        if (registry.isIntentionalContextLoss() || disposed) return;
        alive = false;
        scheduler.setEnvironment({ contextLost: true });
        diagState.state = 'lost';
        diagState.contextLost = true;
        publishDiag();
        callbacksRef.current.onFallback?.(new Error('WebGL context lost'));
      };
      canvas.addEventListener('webglcontextlost', onContextLost, false);

      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('blur', onBlur);
      window.addEventListener('focus', onFocus);

      applyRef.current = applyProps;
      onResize();
      publishDiag();

      return () => {
        disposed = true;
        alive = false;
        applyRef.current = null;
        scheduler.dispose();
        interaction.dispose();
        resizeObserver?.disconnect?.();
        intersectionObserver?.disconnect?.();
        motionQuery?.removeEventListener?.('change', onMotionChange);
        document.removeEventListener('visibilitychange', onVisibility);
        window.removeEventListener('blur', onBlur);
        window.removeEventListener('focus', onFocus);
        canvas.removeEventListener('webglcontextlost', onContextLost, false);
        registry.disposeAll();
        schedulerRef.current = null;
        simRef.current = null;
        if (controllerRef) {
          controllerRef.current = {
            flip: () => false,
            getDiagnostics: () => ({
              mounted: false,
              state: 'disposed',
              flipped: false,
              activeFrameCount: 0,
              drawCount: diagState.drawCount,
              skippedDrawCount: diagState.skippedDrawCount,
              substeps: diagState.substeps,
              grabActive: false,
              contextLost: false
            })
          };
        }
      };
    } catch (err) {
      disposed = true;
      alive = false;
      registry.disposeAll();
      callbacksRef.current.onFallback?.(err);
      return undefined;
    }
  }, []);

  return (
    <div ref={containerRef} className={`lanyard ${className}`.trim()} style={style}>
      {accountSummary ? (
        <div className="lanyard-a11y" role="region" aria-label="三维账号卡信息">
          <span>{accountSummary}</span>
          <span>{flippedState ? '当前显示背面统计' : '当前显示正面资料'}</span>
        </div>
      ) : null}
      <button
        type="button"
        className="button compact lanyard-a11y-flip"
        aria-pressed={flippedState}
        onClick={() => controllerRef?.current?.flip?.()}
      >
        {flippedState ? '翻回正面' : '翻到背面'}
      </button>
    </div>
  );
}
