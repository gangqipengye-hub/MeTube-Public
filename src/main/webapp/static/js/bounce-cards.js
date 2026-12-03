/* Bounce Cards.
   Concept adapted from React Bits Bounce Cards:
   https://reactbits.dev/components/bounce-cards
   Native port for decorative empty-state art. The cards are presentation
   only: aria-hidden, never focusable, no extra tab stops. Hovering or
   focusing the empty state fans the stack; a click gives it a small bounce.
   Offscreen cards sleep, and reduced motion renders the fan static. */
(() => {
  'use strict';
  if (window.meTubeBounceCards) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const mounts = new Map();
  const SPRING = 210;
  const DAMPING = 2 * 0.72 * Math.sqrt(SPRING);
  const POP = 170;
  const POP_DAMPING = 2 * (1 - 0.85 * 0.6) * Math.sqrt(POP);
  const DELAY = 150;
  const STAGGER = 50;

  function settle(value, velocity, target, stiffness, damping, dt) {
    const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / steps;
    let x = value;
    let v = velocity;
    for (let i = 0; i < steps; i++) {
      v += ((target - x) * stiffness - v * damping) * h;
      x += v * h;
    }
    return [x, v];
  }

  function readSlot(el, index) {
    const x = Number(el.dataset.x);
    const y = Number(el.dataset.y);
    const rotate = Number(el.dataset.rotate);
    const fallback = [[-34, 5, -12], [0, -4, 0], [34, 5, 12]][Math.min(index, 2)];
    return {
      x: Number.isFinite(x) ? x : fallback[0],
      y: Number.isFinite(y) ? y : fallback[1],
      rotate: Number.isFinite(rotate) ? rotate : fallback[2]
    };
  }

  function bind(root) {
    const elements = [...root.querySelectorAll('[data-bounce-card]')];
    if (elements.length < 2) return null;
    const surface = root.closest('.empty') || root;
    const cards = elements.map((el, index) => {
      const slot = readSlot(el, index);
      return {
        el,
        slot,
        x: slot.x,
        y: slot.y,
        rotate: slot.rotate,
        scale: reduced.matches ? 1 : 0,
        vx: 0,
        vy: 0,
        vr: 0,
        vs: 0
      };
    });
    let raf = 0;
    let last = 0;
    let bornAt = 0;
    let hovered = false;
    let inView = false;
    let alive = true;

    function write(card) {
      card.el.style.transform = `translate(-50%, -50%) translate3d(${card.x.toFixed(2)}px, ${card.y.toFixed(2)}px, 0) rotate(${card.rotate.toFixed(2)}deg) scale(${Math.max(0, card.scale).toFixed(4)})`;
    }

    function snap() {
      for (const card of cards) {
        card.x = card.slot.x;
        card.y = card.slot.y;
        card.rotate = card.slot.rotate;
        card.scale = 1;
        card.vx = card.vy = card.vr = card.vs = 0;
        write(card);
      }
    }

    function frame(now) {
      raf = 0;
      if (!alive) return;
      if (last && now - last > 0 && now - last < 7.5) {
        raf = requestAnimationFrame(frame);
        return;
      }
      const dt = last ? Math.min(1 / 30, Math.max(1 / 120, (now - last) / 1000)) : 1 / 120;
      last = now;
      if (reduced.matches) {
        snap();
        return;
      }
      let moving = 0;
      const fan = hovered;
      for (const card of cards) {
        const index = cards.indexOf(card);
        const appeared = bornAt > 0 && now - bornAt >= DELAY + index * STAGGER;
        const targetX = fan && appeared ? card.slot.x * 1.45 : card.slot.x;
        const targetY = fan && appeared ? card.slot.y - 7 : card.slot.y;
        const targetR = fan && appeared ? card.slot.rotate * 1.3 : card.slot.rotate;
        const targetS = appeared ? (fan ? 1.06 : 1) : 0;
        [card.x, card.vx] = settle(card.x, card.vx, targetX, SPRING, DAMPING, dt);
        [card.y, card.vy] = settle(card.y, card.vy, targetY, SPRING, DAMPING, dt);
        [card.rotate, card.vr] = settle(card.rotate, card.vr, targetR, SPRING, DAMPING, dt);
        [card.scale, card.vs] = settle(card.scale, card.vs, targetS, POP, POP_DAMPING, dt);
        moving += Math.abs(card.vx) + Math.abs(card.vy) + Math.abs(card.vr) + Math.abs(card.vs) * 100 +
          Math.abs(targetX - card.x) + Math.abs(targetY - card.y) + Math.abs(targetR - card.rotate) + Math.abs(targetS - card.scale) * 100 +
          (appeared ? 0 : 1);
        write(card);
      }
      if (moving > 0.02) raf = requestAnimationFrame(frame);
    }

    function wake() {
      if (raf || !alive) return;
      last = 0;
      raf = requestAnimationFrame(frame);
    }

    function bounce() {
      if (reduced.matches) return;
      cards.forEach((card, index) => {
        if (card.scale > 0.01) card.vs -= 1.8 + index * 0.18;
      });
      wake();
    }

    const onEnter = event => {
      if (event.pointerType === 'touch') return;
      hovered = true;
      wake();
    };
    const onLeave = () => {
      hovered = false;
      wake();
    };
    const onFocusIn = () => {
      hovered = true;
      wake();
    };
    const onFocusOut = event => {
      if (surface.contains(event.relatedTarget)) return;
      hovered = false;
      wake();
    };
    const onClick = () => bounce();
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && inView) wake();
    };
    const onReduced = () => {
      if (reduced.matches) {
        snap();
      } else {
        for (const card of cards) card.scale = 0;
        bornAt = performance.now();
        wake();
      }
    };
    const intersection = new IntersectionObserver(entries => {
      inView = entries[entries.length - 1]?.isIntersecting ?? true;
      if (inView && !bornAt) {
        bornAt = performance.now();
        if (reduced.matches) snap();
        else wake();
      }
    }, { threshold: 0.25 });

    reduced.addEventListener('change', onReduced);
    document.addEventListener('visibilitychange', onVisibility);
    surface.addEventListener('pointerenter', onEnter);
    surface.addEventListener('pointerleave', onLeave);
    surface.addEventListener('focusin', onFocusIn);
    surface.addEventListener('focusout', onFocusOut);
    surface.addEventListener('click', onClick);
    intersection.observe(root);
    root.classList.add('is-live');
    if (reduced.matches) snap();

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      intersection.disconnect();
      reduced.removeEventListener('change', onReduced);
      document.removeEventListener('visibilitychange', onVisibility);
      surface.removeEventListener('pointerenter', onEnter);
      surface.removeEventListener('pointerleave', onLeave);
      surface.removeEventListener('focusin', onFocusIn);
      surface.removeEventListener('focusout', onFocusOut);
      surface.removeEventListener('click', onClick);
      root.classList.remove('is-live');
    };
  }

  function mount(scope = document) {
    const roots = [];
    if (scope.matches?.('[data-bounce-cards]')) roots.push(scope);
    roots.push(...scope.querySelectorAll('[data-bounce-cards]'));
    for (const root of roots) {
      if (mounts.has(root) || !root.isConnected) continue;
      const cleanup = bind(root);
      if (cleanup) mounts.set(root, cleanup);
    }
  }

  function unmount(scope = document) {
    for (const [root, cleanup] of [...mounts]) {
      if (scope === document || scope === root || scope.contains?.(root) || !root.isConnected) {
        cleanup();
        mounts.delete(root);
      }
    }
  }

  window.meTubeBounceCards = { mount, unmount, version: '1.0.0' };
})();
