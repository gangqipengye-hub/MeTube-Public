/* Rolling Gallery.
   Concept adapted from React Bits Rolling Gallery:
   https://reactbits.dev/components/rolling-gallery
   Native cover-flow rail for the video library. Every card is a real video
   link; the module only lays them on a shallow 3D arc, rolls on a timer or on
   request, and pauses while hovered, focused, offscreen or hidden. Drag and
   arrow keys move the rail; reduced motion snaps without springs or autoplay. */
(() => {
  'use strict';
  if (window.meTubeRollingGallery) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const DELAY = 4200;
  const STEP = 0.46;
  const mounts = new Map();
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const wrap = (value, size) => {
    let result = value % size;
    if (result < -size / 2) result += size;
    if (result >= size / 2) result -= size;
    return result;
  };
  const pad = value => String(value).padStart(2, '0');

  function bind(root) {
    const stage = root.querySelector('[data-roll-stage]');
    const ring = root.querySelector('[data-roll-ring]');
    const cards = [...root.querySelectorAll('[data-roll-card]')];
    if (!stage || !ring || cards.length < 5) return null;

    const label = root.querySelector('[data-roll-index]');
    const prevButton = root.querySelector('[data-roll-prev]');
    const nextButton = root.querySelector('[data-roll-next]');
    const count = cards.length;
    let pos = 0;
    let target = 0;
    let raf = 0;
    let last = 0;
    let timer = 0;
    let hovered = false;
    let focused = false;
    let inView = true;
    let pointerDown = false;
    let dragging = false;
    let dragId = null;
    let dragStartX = 0;
    let dragStartPos = 0;
    let dragged = 0;
    let swiped = 0;
    let alive = true;

    function metrics() {
      const width = stage.clientWidth || 520;
      const cardWidth = cards[0].offsetWidth || clamp(width * 0.32, 150, 230);
      return { gap: cardWidth * 0.68 };
    }

    function frontIndex() {
      return ((Math.round(target) % count) + count) % count;
    }

    function write() {
      const { gap } = metrics();
      const radius = gap / STEP;
      const front = frontIndex();
      cards.forEach((card, index) => {
        const delta = wrap(index - pos, count);
        const angle = delta * STEP;
        const depth = Math.abs(delta);
        const visible = depth < 2.85;
        const x = Math.sin(angle) * radius;
        const y = depth * 7;
        const z = (Math.cos(angle) - 1) * radius;
        const rotate = -delta * STEP * (180 / Math.PI);
        const scale = 1 - Math.min(0.16, depth * 0.045);
        card.style.transform = `translate(-50%, -50%) translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, ${z.toFixed(2)}px) rotateY(${rotate.toFixed(2)}deg) scale(${scale.toFixed(4)})`;
        card.style.zIndex = String(120 - Math.round(depth * 10));
        card.style.opacity = visible ? String(clamp(1 - (depth - 1.7) * 0.55, 0.2, 1)) : '0';
        card.style.pointerEvents = visible ? 'auto' : 'none';
        card.style.visibility = visible ? 'visible' : 'hidden';
        card.style.filter = depth > 0.2 ? `blur(${Math.min(3, depth * 0.7).toFixed(2)}px) brightness(${(1 - Math.min(0.3, depth * 0.085)).toFixed(3)})` : '';
        const isFront = index === front;
        card.tabIndex = depth < 1.55 ? 0 : -1;
        card.classList.toggle('is-front', isFront);
        if (isFront) card.setAttribute('aria-current', 'true');
        else card.removeAttribute('aria-current');
      });
      if (label) label.textContent = pad(front + 1);
      root.classList.add('is-live');
    }

    function frame(now) {
      raf = 0;
      if (!alive || dragging) return;
      if (last && now - last > 0 && now - last < 7.5) {
        raf = requestAnimationFrame(frame);
        return;
      }
      if (reduced.matches) {
        pos = target;
        write();
        return;
      }
      const dt = last ? Math.min(0.05, Math.max(0.001, (now - last) / 1000)) : 1 / 120;
      last = now;
      const diff = target - pos;
      pos += diff * Math.min(1, dt * 9);
      if (Math.abs(diff) < 0.002) {
        pos = target;
        last = 0;
        write();
        return;
      }
      write();
      raf = requestAnimationFrame(frame);
    }

    function wake() {
      if (!alive || raf || dragging) return;
      if (reduced.matches) {
        pos = target;
        write();
        return;
      }
      last = 0;
      raf = requestAnimationFrame(frame);
    }

    function paused() {
      return reduced.matches || !inView || document.visibilityState === 'hidden' || hovered || focused || pointerDown || dragging;
    }

    function schedule() {
      clearTimeout(timer);
      timer = 0;
      if (paused()) return;
      timer = setTimeout(() => {
        timer = 0;
        if (paused()) return;
        target = Math.round(target) + 1;
        write();
        wake();
        schedule();
      }, DELAY);
    }

    function step(direction, moveFocus) {
      target = Math.round(target) + direction;
      write();
      schedule();
      wake();
      if (moveFocus && root.contains(document.activeElement)) {
        cards[frontIndex()]?.focus({ preventScroll: true });
      }
    }

    const onPointerEnter = event => {
      if (event.pointerType === 'touch') return;
      hovered = true;
      schedule();
    };
    const onPointerLeave = event => {
      if (event.pointerType === 'touch') return;
      hovered = false;
      schedule();
    };
    const onPointerDown = event => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      pointerDown = true;
      dragId = event.pointerId;
      dragStartX = event.clientX;
      dragStartPos = pos;
      dragged = 0;
      swiped = 0;
    };
    const beginDrag = () => {
      dragging = true;
      target = pos;
      clearTimeout(timer);
      timer = 0;
      cancelAnimationFrame(raf);
      raf = 0;
      last = 0;
      try {
        stage.setPointerCapture(dragId);
      } catch {}
    };
    const onPointerMove = event => {
      if (!pointerDown || event.pointerId !== dragId) return;
      const dx = event.clientX - dragStartX;
      if (!dragging) {
        if (Math.abs(dx) < 8) return;
        beginDrag();
      }
      if (Math.abs(dx) > Math.abs(dragged)) dragged = dx;
      pos = dragStartPos - dx / metrics().gap;
      target = Math.round(pos);
      write();
    };
    const finishDrag = () => {
      if (!pointerDown) return;
      const wasDragging = dragging;
      pointerDown = false;
      dragging = false;
      if (dragId !== null) {
        try {
          stage.releasePointerCapture(dragId);
        } catch {}
      }
      dragId = null;
      if (wasDragging) {
        if (Math.abs(dragged) > 36) swiped = performance.now() || 1;
        target = Math.round(pos);
        write();
        wake();
      }
      schedule();
    };
    const onPointerUp = () => finishDrag();
    const onPointerCancel = () => {
      if (!pointerDown) return;
      pointerDown = false;
      const wasDragging = dragging;
      dragging = false;
      dragId = null;
      if (wasDragging) {
        target = Math.round(pos);
        write();
        schedule();
      } else {
        schedule();
      }
    };
    const onClickCapture = event => {
      if (!swiped || performance.now() - swiped > 700) return;
      swiped = 0;
      event.preventDefault();
      event.stopPropagation();
    };
    const onKeyDown = event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      step(event.key === 'ArrowRight' ? 1 : -1, true);
    };
    const onFocusIn = event => {
      if (event.target === stage && (hovered || dragging)) return;
      const card = event.target.closest?.('[data-roll-card]');
      if (card) {
        target = Number(card.dataset.rollAt) || 0;
        write();
        wake();
      }
      focused = true;
      schedule();
    };
    const onFocusOut = event => {
      if (root.contains(event.relatedTarget)) return;
      focused = false;
      schedule();
    };
    const onVisibility = () => {
      schedule();
      if (document.visibilityState !== 'hidden') wake();
    };
    const onReduced = () => {
      if (reduced.matches) {
        clearTimeout(timer);
        timer = 0;
        cancelAnimationFrame(raf);
        raf = 0;
        pos = target;
        write();
      } else {
        schedule();
        wake();
      }
    };
    const onPrev = () => step(-1, false);
    const onNext = () => step(1, false);

    const resizeObserver = new ResizeObserver(() => write());
    resizeObserver.observe(stage);
    const intersection = new IntersectionObserver(entries => {
      inView = entries[entries.length - 1]?.isIntersecting ?? true;
      schedule();
      if (inView) wake();
    }, { rootMargin: '100px', threshold: 0.15 });
    intersection.observe(root);

    reduced.addEventListener('change', onReduced);
    document.addEventListener('visibilitychange', onVisibility);
    root.addEventListener('pointerenter', onPointerEnter);
    root.addEventListener('pointerleave', onPointerLeave);
    stage.addEventListener('pointerdown', onPointerDown);
    stage.addEventListener('pointermove', onPointerMove);
    stage.addEventListener('pointerup', onPointerUp);
    stage.addEventListener('pointercancel', onPointerCancel);
    stage.addEventListener('keydown', onKeyDown);
    stage.addEventListener('click', onClickCapture, true);
    root.addEventListener('focusin', onFocusIn);
    root.addEventListener('focusout', onFocusOut);
    prevButton?.addEventListener('click', onPrev);
    nextButton?.addEventListener('click', onNext);

    write();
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
      stage.removeEventListener('pointerdown', onPointerDown);
      stage.removeEventListener('pointermove', onPointerMove);
      stage.removeEventListener('pointerup', onPointerUp);
      stage.removeEventListener('pointercancel', onPointerCancel);
      stage.removeEventListener('keydown', onKeyDown);
      stage.removeEventListener('click', onClickCapture, true);
      root.removeEventListener('focusin', onFocusIn);
      root.removeEventListener('focusout', onFocusOut);
      prevButton?.removeEventListener('click', onPrev);
      nextButton?.removeEventListener('click', onNext);
      root.classList.remove('is-live');
    };
  }

  function mount(scope = document) {
    const roots = [];
    if (scope.matches?.('[data-rolling-gallery]')) roots.push(scope);
    roots.push(...scope.querySelectorAll('[data-rolling-gallery]'));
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

  window.meTubeRollingGallery = { mount, unmount, version: '1.0.0' };
})();
