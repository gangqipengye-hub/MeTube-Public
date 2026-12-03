/* 3D playlist card stack.
   Concept adapted from React Bits Card Swap:
   https://reactbits.dev/components/card-swap
   Native port. Real playlist links stay in the DOM; the module only arranges
   them in a perspective stack, advances on a timer or on request, and pauses
   while hovered, focused, offscreen or hidden. Reduced motion keeps the stack
   still and switches without springing. */
(() => {
  'use strict';
  if (window.meTubeCardSwap) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const DELAY = 4600;
  const mounts = new Map();
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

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

  function bind(root) {
    const deck = root.querySelector('[data-swap-deck]');
    const stage = root.querySelector('[data-swap-stage]');
    const elements = [...root.querySelectorAll('[data-swap-card]')];
    if (!deck || !stage || elements.length < 3) return null;

    const dots = [...root.querySelectorAll('[data-swap-dot]')];
    const prevButton = root.querySelector('[data-swap-prev]');
    const nextButton = root.querySelector('[data-swap-next]');
    const indexLabel = root.querySelector('[data-swap-index]');
    const cards = elements.map((el, index) => ({
      el,
      index,
      pos: index,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0
    }));
    let order = cards.map(card => card.index);
    let geometry = null;
    let timer = 0;
    let raf = 0;
    let last = 0;
    let spread = 0;
    let spreadV = 0;
    let hovered = false;
    let focused = false;
    let inView = true;
    let alive = true;
    let dragX = null;
    let dragged = 0;
    let swiped = false;

    function measure() {
      const width = stage.clientWidth || 420;
      const depthCount = Math.min(cards.length, 4) - 1;
      const dx = clamp(width * 0.075, 18, 40);
      const dy = clamp(width * 0.03, 8, 22);
      const dz = clamp(width * 0.16, 54, 104);
      return {
        dx,
        dy,
        dz,
        baseX: -(dx * depthCount) / 2,
        baseY: (dy * depthCount) / 2
      };
    }

    function slot(position) {
      const q = Math.min(position, cards.length - 1);
      const fan = 1 + spread;
      return {
        x: geometry.baseX + q * geometry.dx * fan,
        y: geometry.baseY - q * geometry.dy * fan,
        z: -q * geometry.dz
      };
    }

    function write(card) {
      card.el.style.transform =
        `translate(-50%, -50%) translate3d(${card.x.toFixed(2)}px, ${card.y.toFixed(2)}px, ${card.z.toFixed(2)}px) skewY(5deg)`;
      card.el.style.zIndex = String(60 - card.pos * 4);
      const veil = card.el.querySelector('[data-swap-veil]');
      if (veil) veil.style.opacity = String(clamp(card.pos * 0.12, 0, 0.36));
    }

    function sync() {
      cards.forEach(card => {
        const front = order[0] === card.index;
        card.el.tabIndex = front ? 0 : -1;
        if (front) card.el.removeAttribute('aria-hidden');
        else card.el.setAttribute('aria-hidden', 'true');
        card.el.classList.toggle('is-front', front);
      });
      dots.forEach((dot, index) => {
        if (order[0] === index) dot.setAttribute('aria-current', 'true');
        else dot.removeAttribute('aria-current');
      });
      if (indexLabel) indexLabel.textContent = String(order[0] + 1).padStart(2, '0');
    }

    function frame(now) {
      raf = 0;
      if (!alive) return;
      if (last && now - last > 0 && now - last < 7.5) {
        raf = requestAnimationFrame(frame);
        return;
      }
      const dt = last ? Math.min(0.05, Math.max(0.001, (now - last) / 1000)) : 1 / 120;
      last = now;
      const spreadTarget = hovered && !reduced.matches ? 0.14 : 0;
      [spread, spreadV] = settle(spread, spreadV, spreadTarget, 80, 15, dt);
      let moving = Math.abs(spread - spreadTarget) + Math.abs(spreadV);
      for (const card of cards) {
        const target = slot(card.pos);
        [card.x, card.vx] = settle(card.x, card.vx, target.x, 150, 21, dt);
        [card.y, card.vy] = settle(card.y, card.vy, target.y, 150, 21, dt);
        [card.z, card.vz] = settle(card.z, card.vz, target.z, 150, 21, dt);
        write(card);
        moving += Math.abs(target.x - card.x) + Math.abs(target.y - card.y) + Math.abs(target.z - card.z)
          + Math.abs(card.vx) + Math.abs(card.vy) + Math.abs(card.vz);
      }
      if (moving > 0.08) raf = requestAnimationFrame(frame);
      else last = 0;
    }

    function snap() {
      spread = 0;
      spreadV = 0;
      for (const card of cards) {
        const target = slot(card.pos);
        card.x = target.x;
        card.y = target.y;
        card.z = target.z;
        card.vx = 0;
        card.vy = 0;
        card.vz = 0;
        write(card);
      }
    }

    function wake() {
      if (!alive) return;
      if (reduced.matches) {
        snap();
        return;
      }
      if (raf) return;
      last = 0;
      raf = requestAnimationFrame(frame);
    }

    function paused() {
      return reduced.matches || !inView || document.visibilityState === 'hidden' || hovered || focused;
    }

    function schedule() {
      clearTimeout(timer);
      timer = 0;
      if (paused()) return;
      timer = setTimeout(() => shift(1), DELAY);
    }

    function assign() {
      order.forEach((index, position) => {
        cards[index].pos = position;
      });
    }

    function shift(direction) {
      if (direction > 0) order = [...order.slice(1), order[0]];
      else order = [order[order.length - 1], ...order.slice(0, -1)];
      assign();
      sync();
      schedule();
      wake();
    }

    function show(index) {
      if (order[0] === index) return;
      order = [index, ...order.filter(item => item !== index)];
      assign();
      sync();
      schedule();
      wake();
    }

    const onPointerEnter = event => {
      if (event.pointerType === 'touch') return;
      hovered = true;
      schedule();
      wake();
    };
    const onPointerLeave = event => {
      if (event.pointerType === 'touch') return;
      hovered = false;
      stage.style.perspectiveOrigin = '';
      schedule();
      wake();
    };
    const onPointerDown = event => {
      hovered = true;
      dragX = event.clientX;
      dragged = 0;
      swiped = false;
      schedule();
    };
    const onPointerUp = () => {
      if (dragX !== null && Math.abs(dragged) > 36) {
        swiped = true;
        shift(dragged < 0 ? 1 : -1);
      }
      dragX = null;
      hovered = false;
      schedule();
      wake();
    };
    const onPointerCancel = () => {
      dragX = null;
      hovered = false;
      schedule();
      wake();
    };
    const onPointerMove = event => {
      if (dragX !== null) dragged = event.clientX - dragX;
      if (event.pointerType === 'touch' || reduced.matches) return;
      const box = stage.getBoundingClientRect();
      if (!box.width || !box.height) return;
      const nx = clamp(((event.clientX - box.left) / box.width) * 2 - 1, -1, 1);
      const ny = clamp(((event.clientY - box.top) / box.height) * 2 - 1, -1, 1);
      stage.style.perspectiveOrigin = `${(50 + nx * 9).toFixed(2)}% ${(50 + ny * 9).toFixed(2)}%`;
    };
    const onKeyDown = event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      if (!deck.contains(document.activeElement)) return;
      event.preventDefault();
      shift(event.key === 'ArrowRight' ? 1 : -1);
      root.querySelector('[data-swap-card][tabindex="0"]')?.focus({ preventScroll: true });
    };
    const onClick = event => {
      if (swiped) {
        swiped = false;
        event.preventDefault();
        return;
      }
      const card = event.target.closest?.('[data-swap-card]');
      if (!card || !deck.contains(card)) return;
      const index = Number(card.dataset.swapIndex);
      if (order[0] === index) return;
      event.preventDefault();
      show(index);
    };
    const onFocusIn = () => {
      focused = true;
      schedule();
      wake();
    };
    const onFocusOut = event => {
      if (root.contains(event.relatedTarget)) return;
      focused = false;
      schedule();
    };
    const onVisibility = () => schedule();
    const onPrev = () => shift(-1);
    const onNext = () => shift(1);

    const resizeObserver = new ResizeObserver(() => {
      geometry = measure();
      wake();
    });
    resizeObserver.observe(stage);
    const intersection = new IntersectionObserver(entries => {
      inView = entries[entries.length - 1]?.isIntersecting ?? true;
      schedule();
      if (inView) wake();
    }, { rootMargin: '80px' });
    intersection.observe(root);

    const onReduced = () => {
      schedule();
      wake();
    };
    reduced.addEventListener('change', onReduced);
    document.addEventListener('visibilitychange', onVisibility);
    root.addEventListener('pointerenter', onPointerEnter);
    root.addEventListener('pointerleave', onPointerLeave);
    root.addEventListener('pointerdown', onPointerDown);
    root.addEventListener('pointerup', onPointerUp);
    root.addEventListener('pointercancel', onPointerCancel);
    stage.addEventListener('pointermove', onPointerMove);
    deck.addEventListener('click', onClick);
    deck.addEventListener('keydown', onKeyDown);
    root.addEventListener('focusin', onFocusIn);
    root.addEventListener('focusout', onFocusOut);
    prevButton?.addEventListener('click', onPrev);
    nextButton?.addEventListener('click', onNext);
    dots.forEach((dot, index) => {
      dot.addEventListener('click', () => show(index));
    });

    geometry = measure();
    root.classList.add('is-live');
    cards.forEach((card, index) => {
      card.pos = index;
      const target = slot(index);
      Object.assign(card, target);
      write(card);
    });
    sync();
    schedule();
    wake();

    return () => {
      alive = false;
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      intersection.disconnect();
      reduced.removeEventListener('change', onReduced);
      document.removeEventListener('visibilitychange', onVisibility);
      root.removeEventListener('pointerenter', onPointerEnter);
      root.removeEventListener('pointerleave', onPointerLeave);
      root.removeEventListener('pointerdown', onPointerDown);
      root.removeEventListener('pointerup', onPointerUp);
      root.removeEventListener('pointercancel', onPointerCancel);
      stage.removeEventListener('pointermove', onPointerMove);
      deck.removeEventListener('click', onClick);
      deck.removeEventListener('keydown', onKeyDown);
      root.removeEventListener('focusin', onFocusIn);
      root.removeEventListener('focusout', onFocusOut);
      prevButton?.removeEventListener('click', onPrev);
      nextButton?.removeEventListener('click', onNext);
      root.classList.remove('is-live');
      stage.style.perspectiveOrigin = '';
    };
  }

  function mount(scope) {
    if (!scope?.querySelectorAll) return;
    scope.querySelectorAll('[data-card-swap]').forEach(root => {
      if (mounts.has(root)) return;
      const cleanup = bind(root);
      if (!cleanup) {
        root.classList.add('is-static');
        return;
      }
      mounts.set(root, cleanup);
    });
  }

  function unmount(scope) {
    for (const [root, cleanup] of [...mounts]) {
      if (!scope || !root.isConnected || (scope.contains && scope.contains(root))) {
        cleanup();
        mounts.delete(root);
      }
    }
  }

  window.meTubeCardSwap = { mount, unmount, version: '1.0.0' };
})();
