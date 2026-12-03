/* TextPressure: heading glyphs thicken toward the pointer by riding the weight
   axis of the locally hosted variable CJK faces. Weight is the only axis those
   files expose, and full-width ideographs keep their advance, so the module may
   only ever write --tp-wght: no transforms, spacing or other layout properties. */
(() => {
  if (window.meTubeTextPressure) return;
  const SELECTOR = '[data-text-pressure]';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const falloff = (distance, radius) => {
    const t = clamp(1 - distance / radius, 0, 1);
    return t * t * (3 - 2 * t);
  };
  const compact = text => text.replace(/\s+/g, ' ').trim();

  const sessions = [];
  const pointer = { x: 0, y: 0, active: false };
  let observer = null;
  let frame = 0;
  let lastPaint = 0;
  let bound = false;
  let lastRoot = null;

  function measure(session) {
    session.dirty = false;
    session.box = session.host.getBoundingClientRect();
    session.points = session.chars.map(char => {
      const box = char.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    });
  }

  /* Async media above a heading can settle after prepare() and move the whole
     block without resizing it, so a stale point cloud would put the pressure
     field where the title used to be. One cheap host read on each pointer
     event catches that without measuring every glyph every frame. */
  function ensureMeasured(session) {
    if (session.dirty || !session.box) {
      measure(session);
      return session.box;
    }
    const box = session.host.getBoundingClientRect();
    if (box.left !== session.box.left || box.top !== session.box.top
      || box.width !== session.box.width || box.height !== session.box.height) measure(session);
    return session.box;
  }

  function split(node, chars) {
    if (node.nodeType === 3) {
      let created = 0;
      const fragment = document.createDocumentFragment();
      for (const glyph of Array.from(node.data)) {
        if (!glyph || /\s/.test(glyph)) {
          if (created) fragment.appendChild(document.createTextNode(glyph));
          continue;
        }
        const char = document.createElement('span');
        char.className = 'tp-char';
        char.dataset.tpIndex = String(chars.length);
        char.setAttribute('aria-hidden', 'true');
        char.textContent = glyph;
        fragment.appendChild(char);
        chars.push(char);
        created += 1;
      }
      if (created) node.replaceWith(fragment);
      return;
    }
    if (node.nodeType !== 1 || node.tagName === 'SCRIPT' || node.tagName === 'STYLE') return;
    for (const child of Array.from(node.childNodes)) split(child, chars);
  }

  function prepare(host) {
    if (host.dataset.tpPrepared === '1') return false;
    const style = getComputedStyle(host);
    const base = clamp(parseFloat(style.fontWeight) || 700, 300, 900);
    const radius = clamp(parseFloat(style.getPropertyValue('--tp-radius')) || 200, 80, 360);
    const label = host.getAttribute('aria-label');
    const labelAdded = !label || !label.trim();
    if (labelAdded) host.setAttribute('aria-label', compact(host.textContent));
    const chars = [];
    split(host, chars);
    if (!chars.length) {
      if (labelAdded) host.removeAttribute('aria-label');
      return false;
    }
    host.dataset.tpPrepared = '1';
    host.dataset.tpLive = '1';
    host.classList.add('is-tp-live');
    host.style.setProperty('--tp-base', String(Math.round(base)));
    sessions.push({
      host,
      chars,
      base,
      min: Math.max(400, base - 160),
      max: Math.min(800, base + 100),
      radius,
      weights: chars.map(() => base),
      written: chars.map(() => Math.round(base)),
      points: chars.map(() => ({ x: 0, y: 0 })),
      box: null,
      dirty: true,
      visible: true,
      near: false,
      touched: false,
      pulse: 0,
      pulseAt: 0,
      pulseX: 0,
      pulseY: 0,
      labelAdded
    });
    observer?.observe(host);
    return true;
  }

  function schedule() {
    if (!frame && !document.hidden) frame = requestAnimationFrame(step);
  }

  function step(now) {
    frame = 0;
    if (document.hidden) return;
    if (lastPaint && now - lastPaint > 0 && now - lastPaint < 7.5) {
      frame = requestAnimationFrame(step);
      return;
    }
    const delta = lastPaint ? clamp(now - lastPaint, 1, 64) : 8.333;
    lastPaint = now;
    const ease = 1 - Math.pow(0.0025, delta / 1000);
    let busy = false;
    for (const session of sessions) {
      if (!session.visible) continue;
      const woken = pointer.active && session.near;
      if (woken && session.dirty) measure(session);
      if (!woken && !session.touched && session.pulse <= 0) continue;
      if (session.pulse > 0) {
        session.pulse = Math.max(0, 1 - (now - session.pulseAt) / 650);
        if (session.pulse > 0) busy = true;
      }
      let moving = false;
      for (let index = 0; index < session.chars.length; index += 1) {
        let target = session.base;
        if (woken) {
          const point = session.points[index];
          const distance = Math.hypot(point.x - pointer.x, point.y - pointer.y);
          target = session.min + (session.max - session.min) * falloff(distance, session.radius);
        }
        if (session.pulse > 0) {
          const point = session.points[index];
          const distance = Math.hypot(point.x - session.pulseX, point.y - session.pulseY);
          target += 80 * session.pulse * falloff(distance, 260);
        }
        target = clamp(target, 400, 820);
        const current = session.weights[index];
        const next = Math.abs(target - current) < 0.5 ? target : current + (target - current) * ease;
        if (next !== current) {
          session.weights[index] = next;
          moving = true;
        }
        const rounded = Math.round(next);
        if (rounded !== session.written[index]) {
          session.written[index] = rounded;
          session.chars[index].style.setProperty('--tp-wght', String(rounded));
        }
      }
      if (moving) busy = true;
      session.touched = woken || moving || session.pulse > 0;
      if (!session.touched) {
        for (let index = 0; index < session.chars.length; index += 1) {
          session.weights[index] = session.base;
          session.written[index] = Math.round(session.base);
          session.chars[index].style.removeProperty('--tp-wght');
        }
      }
    }
    if (busy) schedule();
  }

  function onMove(event) {
    if (event.pointerType && event.pointerType !== 'mouse') return;
    if (document.hidden) return;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.active = true;
    let wake = false;
    for (const session of sessions) {
      if (!session.visible) { session.near = false; continue; }
      const box = ensureMeasured(session);
      if (!box || !box.width || !box.height) { session.near = false; continue; }
      session.near = pointer.x >= box.left - session.radius
        && pointer.x <= box.right + session.radius
        && pointer.y >= box.top - session.radius
        && pointer.y <= box.bottom + session.radius;
      if (session.near) wake = true;
    }
    if (wake || sessions.some(session => session.touched || session.pulse > 0)) schedule();
  }

  function onDown(event) {
    if (event.pointerType && event.pointerType !== 'mouse') return;
    for (const session of sessions) {
      if (!session.visible) continue;
      const box = ensureMeasured(session);
      if (!box || !box.width || !box.height) continue;
      if (event.clientX < box.left - 40 || event.clientX > box.right + 40
        || event.clientY < box.top - 40 || event.clientY > box.bottom + 40) continue;
      session.pulse = 1;
      session.pulseAt = performance.now();
      session.pulseX = event.clientX;
      session.pulseY = event.clientY;
      session.touched = true;
      schedule();
    }
  }

  function onOut(event) {
    if (event.relatedTarget) return;
    pointer.active = false;
    if (sessions.some(session => session.touched || session.pulse > 0)) schedule();
  }

  function invalidate() {
    for (const session of sessions) session.dirty = true;
    if (pointer.active && sessions.some(session => session.touched)) schedule();
  }

  function onVisibility() {
    if (document.hidden) {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      return;
    }
    if (pointer.active && sessions.some(session => session.touched)) schedule();
    else if (sessions.some(session => session.pulse > 0)) schedule();
  }

  function bind() {
    if (bound) return;
    bound = true;
    document.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerdown', onDown, { passive: true });
    document.addEventListener('pointerout', onOut, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('resize', invalidate, { passive: true });
    window.addEventListener('scroll', invalidate, { passive: true });
  }

  function unbind() {
    if (!bound) return;
    bound = false;
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerdown', onDown);
    document.removeEventListener('pointerout', onOut);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('resize', invalidate);
    window.removeEventListener('scroll', invalidate);
  }

  function teardown() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    lastPaint = 0;
    pointer.active = false;
    observer?.disconnect();
    observer = null;
    for (const session of sessions) {
      for (const char of session.chars) {
        char.replaceWith(document.createTextNode(char.textContent));
      }
      session.host.normalize();
      session.host.classList.remove('is-tp-live');
      session.host.removeAttribute('data-tp-live');
      delete session.host.dataset.tpPrepared;
      session.host.style.removeProperty('--tp-base');
      if (session.labelAdded) session.host.removeAttribute('aria-label');
    }
    sessions.length = 0;
    unbind();
  }

  function ensureObserver() {
    if (observer || !('IntersectionObserver' in window)) return;
    observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const session = sessions.find(item => item.host === entry.target);
        if (!session) continue;
        session.visible = entry.isIntersecting;
        session.dirty = true;
        if (session.visible && (pointer.active || session.pulse > 0)) schedule();
      }
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0 });
  }

  function mount(root) {
    lastRoot = root || null;
    if (!root || reduced.matches || !fine.matches) return false;
    ensureObserver();
    for (const host of root.querySelectorAll(SELECTOR)) prepare(host);
    if (sessions.length) bind();
    return sessions.length > 0;
  }

  function unmount() {
    lastRoot = null;
    teardown();
    return true;
  }

  function onPreference() {
    if (reduced.matches || !fine.matches) {
      teardown();
      return;
    }
    if (!lastRoot || !lastRoot.isConnected) return;
    ensureObserver();
    bind();
    for (const host of lastRoot.querySelectorAll(SELECTOR)) prepare(host);
  }

  if (reduced.addEventListener) {
    reduced.addEventListener('change', onPreference);
    fine.addEventListener('change', onPreference);
  } else {
    reduced.addListener(onPreference);
    fine.addListener(onPreference);
  }

  window.meTubeTextPressure = {
    mount,
    unmount,
    version: '1.0.0',
    isMounted: () => sessions.length > 0
  };
})();
