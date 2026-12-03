/* Curved Input — the field shell arches when the pointer or keyboard arrives.
 *
 * Geometry is ported from React Bits' Curved Input (buildGeometry / bentRectPath):
 * the flat bar is mapped onto a circular arc whose sagitta is driven by a damped
 * spring. The real <input> is left alone, so typing, autofill, validation and
 * screen readers keep working; only the painted shell bends. Reduced motion,
 * coarse pointers and narrow layouts leave the native field untouched.
 */
(function (global) {
  'use strict';
  if (global.meTubeCurvedInput) return;

  const NS = 'http://www.w3.org/2000/svg';
  const FIELD_SELECTOR = [
    '#auth-form input:not([type="hidden"]):not([type="file"])',
    '#password-form input:not([type="hidden"]):not([type="file"])',
    '.admin-search'
  ].join(', ');
  const PAD = 7;
  const FLAT_LIMIT = 0.75;
  const HOVER_RATIO = 0.42;
  const STIFFNESS = 190;
  const DAMPING = 22;
  const SNAP_POS = 0.02;
  const SNAP_VEL = 0.4;
  const reduced = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const coarse = global.matchMedia ? global.matchMedia('(hover: none), (pointer: coarse)') : null;
  const narrow = global.matchMedia ? global.matchMedia('(max-width: 700px)') : null;
  const fields = new Map();
  let frame = 0;
  let clock = 0;
  let observer = null;
  let queued = 0;
  let queuedRefresh = 0;
  let watcher = null;

  const DEG = 180 / Math.PI;
  const round2 = value => Math.round(value * 100) / 100;

  // Maps the flat space (u along the bar, v offset from the centre line) onto an
  // arc of the given sagitta. Positive bend arches up, 0 stays flat.
  function buildGeometry(width, bend, thickness, pad) {
    const W = width;
    const T = thickness;
    const s = Math.max(-W * 0.35, Math.min(bend, W * 0.35));
    const a = Math.abs(s);
    const dir = s >= 0 ? 1 : -1;
    if (a < FLAT_LIMIT) {
      const midY = pad + T / 2;
      return {
        straight: true, W, T, pad,
        point: (u, v) => [u, midY + v],
        angleAt: () => 0
      };
    }
    const R = (W * W * 0.25 + a * a) / (2 * a);
    const cx = W / 2;
    const apexY = pad + T / 2 + (dir > 0 ? 0 : a);
    const cy = apexY + dir * R;
    const phi = Math.asin(Math.min(1, W / (2 * R)));
    return {
      straight: false, W, T, pad, R, dir,
      point: (u, v) => {
        const th = ((u - cx) / cx) * phi;
        const rho = R - dir * v;
        return [cx + rho * Math.sin(th), cy - dir * rho * Math.cos(th)];
      },
      angleAt: u => dir * ((u - cx) / cx) * phi * DEG
    };
  }

  function fmt(g, u, v) {
    const point = g.point(u, v);
    return `${round2(point[0])} ${round2(point[1])}`;
  }

  // Segment along a constant-v edge: a circular arc, or a line when flat.
  function edgeSeg(g, uTo, v, ltr) {
    if (g.straight) return `L ${fmt(g, uTo, v)}`;
    const rho = round2(g.R - g.dir * v);
    const sweep = (ltr === (g.dir > 0)) ? 1 : 0;
    return `A ${rho} ${rho} 0 0 ${sweep} ${fmt(g, uTo, v)}`;
  }

  // A rectangle bent along the arc: circular edges, radial caps, rounded corners.
  function bentRectPath(g, u0, u1, vTop, vBot, radius) {
    const rc = Math.max(0, Math.min(radius, (vBot - vTop) / 2, (u1 - u0) / 2));
    return [
      `M ${fmt(g, u0 + rc, vTop)}`,
      edgeSeg(g, u1 - rc, vTop, true),
      `Q ${fmt(g, u1, vTop)} ${fmt(g, u1, vTop + rc)}`,
      `L ${fmt(g, u1, vBot - rc)}`,
      `Q ${fmt(g, u1, vBot)} ${fmt(g, u1 - rc, vBot)}`,
      edgeSeg(g, u0 + rc, vBot, false),
      `Q ${fmt(g, u0, vBot)} ${fmt(g, u0, vBot - rc)}`,
      `L ${fmt(g, u0, vTop + rc)}`,
      `Q ${fmt(g, u0, vTop)} ${fmt(g, u0 + rc, vTop)}`,
      'Z'
    ].join(' ');
  }

  function bentLinePath(g, u0, u1, v) {
    return `M ${fmt(g, u0, v)} ${edgeSeg(g, u1, v, true)}`;
  }

  function blocked() {
    if (reduced && reduced.matches) return true;
    if (coarse && coarse.matches) return true;
    if (narrow && narrow.matches) return true;
    return false;
  }

  // React Bits bends about 44% of the field height (28 on a 64px bar); below that
  // the arch reads as a misaligned box rather than a deliberate curve.
  function bendLimit(thickness) {
    return Math.max(8, Math.min(26, Math.round(thickness * 0.44)));
  }

  function makePath(className) {
    const node = global.document.createElementNS(NS, 'path');
    node.setAttribute('class', className);
    return node;
  }

  // The shell box never moves while the spring runs: only the drawn sagitta
  // changes, and the extra half-bend is reserved symmetrically around the field.
  function measure(field) {
    const input = field.input;
    const rect = input.getBoundingClientRect();
    field.width = Math.max(1, Math.round(rect.width));
    field.thickness = Math.max(1, Math.round(rect.height));
    field.limit = bendLimit(field.thickness);
    field.radius = Math.max(6, Math.min(12, Math.round(field.thickness * 0.26)));
    const hostRect = field.host.getBoundingClientRect();
    const hostStyle = global.getComputedStyle(field.host);
    const borderLeft = parseFloat(hostStyle.borderLeftWidth) || 0;
    const borderTop = parseFloat(hostStyle.borderTopWidth) || 0;
    field.svg.setAttribute('width', field.width + PAD * 2);
    field.svg.setAttribute('height', field.thickness + field.limit + PAD * 2);
    field.svg.setAttribute('viewBox', `0 0 ${field.width + PAD * 2} ${field.thickness + field.limit + PAD * 2}`);
    field.inner.setAttribute('transform', `translate(${PAD} 0)`);
    // The arc pivots about the horizontal centre, so only the vertical axis needs
    // the half-bend reservation; the bar keeps the field's own left edge.
    field.svg.style.left = `${rect.left - hostRect.left - borderLeft - PAD}px`;
    field.svg.style.top = `${rect.top - hostRect.top - borderTop - PAD - field.limit / 2}px`;
  }

  function draw(field, bend) {
    const a = Math.min(Math.abs(bend), field.limit * 1.3);
    const g = buildGeometry(field.width, bend, field.thickness, PAD + (field.limit - a) / 2);
    const band = bentRectPath(g, 0, g.W, -g.T / 2, g.T / 2, field.radius);
    field.band.setAttribute('d', band);
    field.ring.setAttribute('d', band);
    field.hair.setAttribute('d', bentLinePath(g, 16, g.W - 16, -g.T / 2 + 5.5));
  }

  function targetFor(field) {
    if (field.focused) return field.limit;
    if (field.hovered) return field.limit * HOVER_RATIO;
    return 0;
  }

  function setTarget(field) {
    const next = targetFor(field);
    if (next === field.target) return;
    field.target = next;
    wake();
  }

  function wake() {
    if (frame) return;
    frame = global.requestAnimationFrame(tick);
  }

  function tick(now) {
    frame = 0;
    if (clock && now - clock > 0 && now - clock < 7.5) {
      frame = global.requestAnimationFrame(tick);
      return;
    }
    const dt = clock ? Math.min(0.032, Math.max(0.001, (now - clock) / 1000)) : 1 / 120;
    clock = now;
    let alive = false;
    for (const field of Array.from(fields.values())) {
      if (releaseable(field)) { destroy(field); continue; }
      const clampTo = field.limit * 1.3;
      const dx = field.target - field.bend;
      if (Math.abs(dx) < SNAP_POS && Math.abs(field.vel) < SNAP_VEL) {
        if (field.bend !== field.target) {
          field.bend = field.target;
          field.vel = 0;
          draw(field, field.bend);
        }
        continue;
      }
      field.vel += (STIFFNESS * dx - DAMPING * field.vel) * dt;
      field.bend = Math.max(-clampTo, Math.min(clampTo, field.bend + field.vel * dt));
      draw(field, field.bend);
      alive = true;
    }
    if (alive) frame = global.requestAnimationFrame(tick);
    else clock = 0;
  }

  function create(input) {
    if (fields.has(input)) return null;
    const host = input.parentElement;
    if (!host) return null;
    const svg = global.document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'ci-shell');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const inner = global.document.createElementNS(NS, 'g');
    const ring = makePath('ci-ring');
    const band = makePath('ci-band');
    const hair = makePath('ci-hair');
    inner.appendChild(ring);
    inner.appendChild(band);
    inner.appendChild(hair);
    svg.appendChild(inner);
    const field = {
      input, host, svg, inner, ring, band, hair,
      width: 0, thickness: 0, limit: 0, radius: 0,
      bend: 0, vel: 0, target: 0, focused: false, hovered: false, handlers: null
    };
    const onFocus = () => { field.focused = true; setTarget(field); };
    const onBlur = () => { field.focused = false; setTarget(field); };
    const onEnter = () => { field.hovered = true; setTarget(field); };
    const onLeave = () => { field.hovered = false; setTarget(field); };
    field.handlers = { onFocus, onBlur, onEnter, onLeave };
    input.addEventListener('focus', onFocus);
    input.addEventListener('blur', onBlur);
    input.addEventListener('pointerenter', onEnter, { passive: true });
    input.addEventListener('pointerleave', onLeave, { passive: true });
    host.classList.add('ci-host');
    host.insertBefore(svg, input);
    input.dataset.ciLive = 'true';
    fields.set(input, field);
    measure(field);
    draw(field, 0);
    // The host box, not only the viewport, decides where the shell sits: the login
    // drawer and the admin toolbars animate their own layout.
    const ro = sizeWatcher();
    if (ro) {
      ro.observe(host);
      field.watched = host;
    }
    // The login sheet focuses its first field as it opens, so a field can already
    // be active before it is ever measured. Honour that instead of waiting for focus.
    field.focused = global.document.activeElement === input;
    field.target = targetFor(field);
    if (field.target) wake();
    return field;
  }

  function destroy(field) {
    const input = field.input;
    input.removeEventListener('focus', field.handlers.onFocus);
    input.removeEventListener('blur', field.handlers.onBlur);
    input.removeEventListener('pointerenter', field.handlers.onEnter);
    input.removeEventListener('pointerleave', field.handlers.onLeave);
    if (watcher && field.watched) watcher.unobserve(field.watched);
    delete input.dataset.ciLive;
    if (field.svg.parentNode) field.svg.parentNode.removeChild(field.svg);
    if (field.host && field.host.nodeType === 1 && !field.host.querySelector('.ci-shell')) {
      field.host.classList.remove('ci-host');
    }
    fields.delete(input);
  }

  function adopt(scope) {
    const nodes = scope.querySelectorAll ? scope.querySelectorAll(FIELD_SELECTOR) : [];
    for (const input of nodes) {
      if (fields.has(input)) continue;
      if (input.hidden || !input.offsetWidth) continue;
      create(input);
    }
  }

  // A field can be hidden instead of removed: the auth page only sets `hidden`
  // when the session starts, so a tracked field with no layout must let go of its
  // shell rather than keep a stale one painted behind an invisible control.
  function releaseable(field) {
    return !field.input.isConnected || !field.input.offsetWidth;
  }

  function sync() {
    queued = 0;
    if (blocked()) return;
    adopt(global.document);
    for (const field of Array.from(fields.values())) {
      if (releaseable(field)) destroy(field);
    }
  }

  function scheduleSync() {
    if (queued) return;
    queued = global.requestAnimationFrame(() => sync());
  }

  function refresh() {
    for (const field of Array.from(fields.values())) {
      if (releaseable(field)) { destroy(field); continue; }
      measure(field);
      setTarget(field);
      draw(field, field.bend);
    }
  }

  // Layout settles one frame after a resize or a ResizeObserver notification, so
  // measuring in the event itself would read the box the field is leaving.
  function scheduleRefresh() {
    if (queuedRefresh) return;
    queuedRefresh = global.requestAnimationFrame(() => {
      queuedRefresh = 0;
      refresh();
    });
  }

  function sizeWatcher() {
    if (!global.ResizeObserver) return null;
    if (!watcher) watcher = new global.ResizeObserver(scheduleRefresh);
    return watcher;
  }

  function mount(root) {
    const scope = root || global.document;
    if (!blocked()) adopt(scope);
    if (!observer && global.MutationObserver) {
      observer = new global.MutationObserver(scheduleSync);
      // childList covers SPA re-renders; the hidden attribute covers panels that
      // reveal an already rendered field (the login sheet opens without new nodes).
      observer.observe(global.document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    }
    return fields.size;
  }

  function unmount() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (queued) {
      global.cancelAnimationFrame(queued);
      queued = 0;
    }
    for (const field of Array.from(fields.values())) destroy(field);
    fields.clear();
    if (queuedRefresh) {
      global.cancelAnimationFrame(queuedRefresh);
      queuedRefresh = 0;
    }
    if (watcher) {
      watcher.disconnect();
      watcher = null;
    }
    if (frame) {
      global.cancelAnimationFrame(frame);
      frame = 0;
      clock = 0;
    }
  }

  function onMedia() {
    if (blocked()) unmount();
    else mount(global.document);
  }

  function boot() {
    mount(global.document);
    global.addEventListener('resize', scheduleRefresh, { passive: true });
    if (reduced && reduced.addEventListener) reduced.addEventListener('change', onMedia);
    if (coarse && coarse.addEventListener) coarse.addEventListener('change', onMedia);
    if (narrow && narrow.addEventListener) narrow.addEventListener('change', onMedia);
  }

  global.meTubeCurvedInput = { mount, unmount, refresh, version: '1.0.0' };
  if (global.document.readyState === 'loading') {
    global.document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})(window);
