import { clamp, easeInOutCubic, wrapSignedUnit } from './orbit-layout.mjs';

const INTRO_DURATION_SEC = 1.3;
const SPEED_TAU_SEC = 0.35;
const GLIDE_TAU_SEC = 0.7;
const GLIDE_MIN = 0.0004;

/**
 * Elapsed-time scheduler for SVG/CSS ellipse orbit items.
 * Guarantees:
 * - Same elapsed time produces matching orbit phase regardless of refresh rate (60/120/144/240Hz).
 * - Immediately halts and zeroes rAF on reduced motion, hidden page, offscreen, settled pause, or destroy.
 * - Resets time delta anchor on wake so tab/modal resume never causes a jump.
 */
export function createOrbitMotionController({
  getConfig,
  onRender,
  now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
  raf = cb => requestAnimationFrame(cb),
  cancelRaf = id => cancelAnimationFrame(id)
}) {
  const state = {
    phase: 0,
    manual: 0,
    speed: 1,
    seek: null,
    glide: 0,
    dragging: false,
    hovered: false,
    focused: false,
    visible: true,
    hidden: false,
    reduced: false,
    introDone: false,
    introStartMs: -1,
    lastMs: null,
    rafId: 0,
    destroyed: false
  };

  const stopRaf = () => {
    if (state.rafId) {
      cancelRaf(state.rafId);
      state.rafId = 0;
    }
    state.lastMs = null;
  };

  const totalPhase = () => {
    const cfg = getConfig();
    return state.phase * cfg.direction + state.manual;
  };

  const canAnimateLoop = cfg => !state.destroyed && state.visible && !state.hidden && !state.reduced && !cfg.paused;

  const targetSpeed = cfg => {
    if (cfg.paused || state.reduced || state.focused) return 0;
    return state.hovered ? clamp(cfg.hoverSpeed, 0, 1) : 1;
  };

  const step = ts => {
    state.rafId = 0;
    if (state.destroyed) return;
    const currentMs = Number.isFinite(ts) ? ts : now();
    const cfg = getConfig();

    const dt = state.lastMs === null ? 0 : clamp((currentMs - state.lastMs) / 1000, 0, 0.1);
    state.lastMs = currentMs;

    if (!state.introDone && state.introStartMs < 0 && state.visible && !state.hidden) {
      if (cfg.intro && !state.reduced) state.introStartMs = currentMs;
      else state.introDone = true;
    }

    let introElapsedSec = null;
    let busy = false;
    if (state.introStartMs >= 0) {
      const elapsed = (currentMs - state.introStartMs) / 1000;
      if (elapsed >= INTRO_DURATION_SEC || state.reduced || state.hidden) {
        state.introStartMs = -1;
        state.introDone = true;
      } else {
        introElapsedSec = elapsed;
        busy = true;
      }
    }

    const want = targetSpeed(cfg);
    if (state.reduced || state.hidden || cfg.paused) {
      state.speed = 0;
    } else if (state.speed !== want) {
      state.speed += (want - state.speed) * (1 - Math.exp(-dt / SPEED_TAU_SEC));
      if (Math.abs(state.speed - want) < 0.002) state.speed = want;
      busy = true;
    }

    if (state.speed > 0 && cfg.duration > 0 && !state.reduced && !state.hidden && !state.dragging) {
      state.phase = (state.phase + (dt * state.speed) / cfg.duration) % 1;
      busy = true;
    }

    if (state.dragging) {
      busy = true;
    } else if (state.seek) {
      if (state.reduced || state.hidden || state.seek.dur <= 0) {
        state.manual = (state.seek.from + state.seek.delta) % 1;
        state.seek = null;
      } else {
        state.seek.t = Math.min(1, state.seek.t + dt / state.seek.dur);
        const eased = easeInOutCubic(state.seek.t);
        state.manual = state.seek.from + state.seek.delta * eased;
        if (state.seek.t >= 1) {
          state.seek = null;
          state.manual -= Math.floor(state.manual);
        } else {
          busy = true;
        }
      }
    } else if (state.glide !== 0) {
      if (state.reduced || state.hidden) {
        state.glide = 0;
      } else {
        state.manual += state.glide * dt;
        state.glide *= Math.exp(-dt / GLIDE_TAU_SEC);
        if (Math.abs(state.glide) < GLIDE_MIN) {
          state.glide = 0;
          state.manual -= Math.floor(state.manual);
        } else {
          busy = true;
        }
      }
    }

    onRender?.(totalPhase(), introElapsedSec);

    if (busy && canAnimateLoop(cfg)) {
      state.rafId = raf(step);
    } else {
      state.lastMs = null;
    }
  };

  const wake = () => {
    const cfg = getConfig();
    if (state.destroyed) return;
    if (!canAnimateLoop(cfg)) {
      stopRaf();
      if (state.seek && state.reduced) {
        state.manual = state.seek.from + state.seek.delta;
        state.seek = null;
      }
      state.glide = 0;
      state.introDone = true;
      state.introStartMs = -1;
      onRender?.(totalPhase(), null);
      return;
    }
    if (!state.rafId) {
      state.lastMs = null;
      state.rafId = raf(step);
    }
  };

  return {
    getPhase: totalPhase,
    isActive: () => state.rafId !== 0,
    setEnvironment({ visible, hidden, reduced, hovered, focused }) {
      if (visible !== undefined) state.visible = Boolean(visible);
      if (hidden !== undefined) state.hidden = Boolean(hidden);
      if (reduced !== undefined) state.reduced = Boolean(reduced);
      if (hovered !== undefined) state.hovered = Boolean(hovered);
      if (focused !== undefined) state.focused = Boolean(focused);
      wake();
    },
    beginDrag() {
      state.dragging = true;
      state.seek = null;
      state.glide = 0;
      state.introStartMs = -1;
      state.introDone = true;
    },
    dragBy(manualDelta) {
      if (!Number.isFinite(manualDelta)) return;
      state.manual += manualDelta;
      onRender?.(totalPhase(), null);
    },
    endDrag(glideVelocity = 0) {
      state.dragging = false;
      state.glide = state.reduced || state.hidden ? 0 : clamp(Number.isFinite(glideVelocity) ? glideVelocity : 0, -3, 3);
      state.manual -= Math.floor(state.manual);
      wake();
    },
    seekByDelta(delta) {
      if (!Number.isFinite(delta) || Math.abs(delta) < 1e-6) return;
      const wrapped = wrapSignedUnit(delta);
      state.glide = 0;
      if (state.reduced || state.hidden) {
        state.manual = (state.manual + wrapped) % 1;
        onRender?.(totalPhase(), null);
        return;
      }
      state.seek = { from: state.manual, delta: wrapped, t: 0, dur: 0.45 + Math.abs(wrapped) * 1.4 };
      wake();
    },
    renderNow() {
      const elapsedSec = state.introStartMs >= 0 ? Math.max(0, (now() - state.introStartMs) / 1000) : null;
      onRender?.(totalPhase(), elapsedSec);
    },
    wake,
    destroy() {
      state.destroyed = true;
      stopRaf();
    }
  };
}
