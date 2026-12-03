/* Screening Stars — a warm comet that travels the rounded outline of a button.
 *
 * Canvas overlay only; markup and focus order stay untouched. Idle laps are
 * painted at 30fps, hover / focus accelerate to a full-rate lap, and a press
 * sends a pulse around both sides of the outline. Offscreen buttons and
 * reduced-motion users do no animation work.
 */
(function (global) {
  'use strict';
  if (global.meTubeScreeningStars) return;

  const SELECTOR = '[data-star-border]';
  const BLEED = 28;
  const TAU = Math.PI * 2;
  const IDLE_SECONDS = 9;
  const ACTIVE_SECONDS = 2.2;
  const reduced = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
  let record = null;

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const wrap = value => value - Math.floor(value);
  const rgba = (rgb, alpha) => `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${clamp(alpha, 0, 1).toFixed(3)})`;

  function toRgb(value) {
    const text = String(value || '').trim();
    let match = /^#([0-9a-f]{3})$/i.exec(text);
    if (match) {
      const hex = match[1];
      return [0, 1, 2].map(index => parseInt(hex[index] + hex[index], 16));
    }
    match = /^#([0-9a-f]{6})$/i.exec(text);
    if (match) {
      const hex = parseInt(match[1], 16);
      return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
    }
    return [255, 232, 198];
  }

  function outline(width, height) {
    const r = Math.max(0, Math.min(width, height) / 2);
    const arc = (Math.PI * r) / 2;
    const across = Math.max(0, width - 2 * r);
    const down = Math.max(0, height - 2 * r);
    const segments = [
      { length: across, x: r, y: 0, dx: 1, dy: 0 },
      { length: arc, cx: width - r, cy: r, a0: -Math.PI / 2 },
      { length: down, x: width, y: r, dx: 0, dy: 1 },
      { length: arc, cx: width - r, cy: height - r, a0: 0 },
      { length: across, x: width - r, y: height, dx: -1, dy: 0 },
      { length: arc, cx: r, cy: height - r, a0: Math.PI / 2 },
      { length: down, x: 0, y: height - r, dx: 0, dy: -1 },
      { length: arc, cx: r, cy: r, a0: Math.PI }
    ];
    const total = Math.max(1, segments.reduce((sum, segment) => sum + segment.length, 0));
    return { r: Math.max(0.0001, r), segments, total };
  }

  const point = { x: 0, y: 0, nx: 0, ny: -1 };

  function pointAt(shape, distance, out = point) {
    let s = wrap(distance / shape.total) * shape.total;
    for (const segment of shape.segments) {
      if (s <= segment.length) {
        if (segment.dx !== undefined) {
          out.x = segment.x + segment.dx * s;
          out.y = segment.y + segment.dy * s;
          out.nx = segment.dy;
          out.ny = -segment.dx;
        } else {
          const angle = segment.a0 + s / shape.r;
          out.nx = Math.cos(angle);
          out.ny = Math.sin(angle);
          out.x = segment.cx + out.nx * shape.r;
          out.y = segment.cy + out.ny * shape.r;
        }
        return out;
      }
      s -= segment.length;
    }
    out.x = shape.r;
    out.y = 0;
    out.nx = 0;
    out.ny = -1;
    return out;
  }

  function project(shape, px, py) {
    let best = Infinity;
    let found = 0;
    let offset = 0;
    for (const segment of shape.segments) {
      if (segment.length > 0) {
        let s = 0;
        let x = 0;
        let y = 0;
        if (segment.dx !== undefined) {
          s = clamp((px - segment.x) * segment.dx + (py - segment.y) * segment.dy, 0, segment.length);
          x = segment.x + segment.dx * s;
          y = segment.y + segment.dy * s;
        } else {
          let angle = wrap((Math.atan2(py - segment.cy, px - segment.cx) - segment.a0) / TAU) * TAU;
          if (angle > Math.PI / 2) angle = angle > Math.PI * 1.25 ? 0 : Math.PI / 2;
          s = angle * shape.r;
          x = segment.cx + Math.cos(segment.a0 + angle) * shape.r;
          y = segment.cy + Math.sin(segment.a0 + angle) * shape.r;
        }
        const distance = (px - x) ** 2 + (py - y) ** 2;
        if (distance < best) {
          best = distance;
          found = offset + s;
        }
      }
      offset += segment.length;
    }
    return found;
  }

  function createInstance(host, index) {
    if (!host) return null;
    const canvas = global.document.createElement('canvas');
    canvas.className = 'screening-starline';
    canvas.setAttribute('aria-hidden', 'true');
    host.appendChild(canvas);
    host.classList.add('has-star-border');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      host.removeChild(canvas);
      host.classList.remove('has-star-border');
      return null;
    }
    return {
      host,
      canvas,
      ctx,
      tone: toRgb(host.getAttribute('data-star-border')),
      width: 0,
      height: 0,
      dpr: 1,
      shape: outline(1, 1),
      phase: (index * 0.37) % 1,
      velocity: 1 / IDLE_SECONDS,
      energy: 0,
      flash: 0,
      hover: false,
      focus: false,
      visible: true,
      sparks: [],
      pulses: [],
      lastPaint: 0,
      dirty: true,
      listeners: []
    };
  }

  function measure(instance) {
    if (!instance.host.isConnected && instance.width) return;
    instance.width = instance.host.offsetWidth || 0;
    instance.height = instance.host.offsetHeight || 0;
    instance.dpr = Math.min(global.devicePixelRatio || 1, 1.5);
    instance.shape = outline(Math.max(1, instance.width), Math.max(1, instance.height));
    const width = Math.max(1, Math.round((instance.width + BLEED * 2) * instance.dpr));
    const height = Math.max(1, Math.round((instance.height + BLEED * 2) * instance.dpr));
    if (instance.canvas.width !== width) instance.canvas.width = width;
    if (instance.canvas.height !== height) instance.canvas.height = height;
    instance.dirty = true;
  }

  function trace(ctx, shape, width, height) {
    ctx.beginPath();
    pointAt(shape, 0);
    ctx.moveTo(point.x, point.y);
    const steps = Math.max(24, Math.ceil(shape.total / 8));
    const step = shape.total / steps;
    for (let i = 1; i <= steps; i += 1) {
      pointAt(shape, i * step);
      ctx.lineTo(point.x, point.y);
    }
    ctx.closePath();
  }

  function strokeTrail(instance, head, length, direction, alpha) {
    if (length < 1 || alpha <= 0.004) return;
    const { ctx, shape, tone } = instance;
    const steps = clamp(Math.ceil(length / 3), 3, 32);
    pointAt(shape, head);
    let px = point.x;
    let py = point.y;
    ctx.lineCap = 'round';
    const shroud = alpha * 0.18;
    for (let i = 1; i <= steps; i += 1) {
      pointAt(shape, head - direction * length * (i / steps));
      const weight = 1 - (i - 0.5) / steps;
      const fade = weight * weight;
      ctx.strokeStyle = rgba([24, 8, 16], fade * shroud);
      ctx.lineWidth = 2.4 + 2 * weight;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(point.x, point.y);
      ctx.stroke();
      ctx.strokeStyle = rgba(tone, fade * alpha);
      ctx.lineWidth = 0.9 + 1.6 * weight;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(point.x, point.y);
      ctx.stroke();
      px = point.x;
      py = point.y;
    }
  }

  function draw(instance, now) {
    const { ctx, canvas, dpr, tone, shape } = instance;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (instance.width < 2 || instance.height < 2) return;
    ctx.setTransform(dpr, 0, 0, dpr, BLEED * dpr, BLEED * dpr);
    ctx.globalCompositeOperation = 'source-over';
    ctx.lineCap = 'round';

    const headDistance = instance.phase * shape.total;
    const energy = instance.energy;
    const trail = Math.min(shape.total * 0.46, 26 + 30 * energy + 20 * clamp(instance.velocity / (1 / ACTIVE_SECONDS), 0, 1));
    strokeTrail(instance, headDistance, trail, 1, 0.7 + 0.3 * energy);

    pointAt(shape, headDistance);
    const headX = point.x;
    const headY = point.y;
    const reach = 10 + 10 * energy;
    const bloom = ctx.createRadialGradient(headX, headY, 0, headX, headY, reach);
    bloom.addColorStop(0, rgba(tone, 0.5 + 0.3 * energy));
    bloom.addColorStop(0.45, rgba(tone, 0.16 + 0.16 * energy));
    bloom.addColorStop(1, rgba(tone, 0));
    ctx.fillStyle = bloom;
    ctx.fillRect(headX - reach, headY - reach, reach * 2, reach * 2);
    ctx.fillStyle = rgba([255, 250, 240], 0.86 + 0.14 * energy);
    ctx.beginPath();
    ctx.arc(headX, headY, 1.3 + 0.6 * energy, 0, TAU);
    ctx.fill();

    const spark = 4 + 3.4 * energy;
    ctx.strokeStyle = rgba(tone, 0.7 + 0.3 * energy);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(headX - spark, headY);
    ctx.lineTo(headX + spark, headY);
    ctx.moveTo(headX, headY - spark);
    ctx.lineTo(headX, headY + spark);
    ctx.stroke();

    for (const pulse of instance.pulses) {
      const progress = clamp(pulse.age / 0.7, 0, 1);
      const fade = (1 - progress) ** 2;
      const travel = (shape.total / 2) * (1 - (1 - Math.min(1, pulse.age / 0.56)) ** 2);
      const tail = Math.min(travel, shape.total * 0.15);
      for (const direction of [1, -1]) {
        strokeTrail(instance, pulse.origin + direction * travel, tail, direction, fade * 0.9);
        pointAt(shape, pulse.origin + direction * travel);
        ctx.fillStyle = rgba([255, 248, 235], fade * 0.8);
        ctx.beginPath();
        ctx.arc(point.x, point.y, 1.4, 0, TAU);
        ctx.fill();
      }
    }

    if (instance.flash > 0.01) {
      ctx.strokeStyle = rgba(tone, 0.3 * instance.flash);
      ctx.lineWidth = 1 + 2 * instance.flash;
      trace(ctx, shape, instance.width, instance.height);
      ctx.stroke();
    }

    for (const mote of instance.sparks) {
      const left = 1 - mote.age / mote.life;
      if (left <= 0) continue;
      ctx.fillStyle = rgba([255, 244, 224], left * 0.8);
      ctx.beginPath();
      ctx.arc(mote.x, mote.y, mote.size * (0.5 + 0.5 * left), 0, TAU);
      ctx.fill();
    }

    instance.lastPaint = now;
    instance.dirty = false;
  }

  function drawStill(instance) {
    if (!instance || !instance.ctx) return;
    instance.phase = 0.22;
    instance.energy = 0;
    draw(instance, 0);
  }

  function spawnSparks(instance, distance) {
    const { shape } = instance;
    pointAt(shape, distance);
    const bx = point.x;
    const by = point.y;
    const nx = point.nx;
    const ny = point.ny;
    for (let i = 0; i < 9; i += 1) {
      const drift = (Math.random() - 0.5) * 26;
      instance.sparks.push({
        x: bx + nx * Math.random() * 2,
        y: by + ny * Math.random() * 2,
        vx: nx * (18 + Math.random() * 34) - ny * drift,
        vy: ny * (18 + Math.random() * 34) + nx * drift,
        age: 0,
        life: 0.36 + Math.random() * 0.34,
        size: 0.55 + Math.random() * 0.8
      });
    }
    if (instance.sparks.length > 32) instance.sparks.splice(0, instance.sparks.length - 32);
  }

  function pulseAt(instance, clientX, clientY) {
    if (reduced && reduced.matches) return;
    const rect = instance.host.getBoundingClientRect();
    const scaleX = rect.width ? instance.width / rect.width : 1;
    const scaleY = rect.height ? instance.height / rect.height : 1;
    const localX = (clientX - rect.left) * scaleX;
    const localY = (clientY - rect.top) * scaleY;
    const distance = project(instance.shape, localX, localY);
    instance.pulses.push({ origin: distance, age: 0 });
    if (instance.pulses.length > 3) instance.pulses.shift();
    instance.flash = 1;
    spawnSparks(instance, distance);
    wake();
  }

  function pulseHead(instance) {
    if (reduced && reduced.matches) return;
    instance.pulses.push({ origin: instance.phase * instance.shape.total, age: 0 });
    if (instance.pulses.length > 3) instance.pulses.shift();
    instance.flash = 1;
    spawnSparks(instance, instance.phase * instance.shape.total);
    wake();
  }

  function tick(flow, timestamp) {
    if (record !== flow) return;
    flow.frame = 0;
    if (reduced && reduced.matches) return;
    const dt = flow.last ? clamp((timestamp - flow.last) / 1000, 0.001, 0.05) : 1 / 60;
    flow.last = timestamp;
    let busy = false;

    for (const instance of flow.instances) {
      if (!instance.visible) continue;
      busy = true;
      const engaged = instance.hover || instance.focus;
      const target = engaged ? 1 : 0;
      const targetVelocity = engaged ? 1 / ACTIVE_SECONDS : 1 / IDLE_SECONDS;
      instance.energy += (target - instance.energy) * (1 - Math.exp(-dt / 0.24));
      instance.velocity += (targetVelocity - instance.velocity) * (1 - Math.exp(-dt / (engaged ? 0.18 : 0.7)));
      instance.flash *= Math.exp(-dt / 0.26);
      instance.phase = wrap(instance.phase + instance.velocity * dt);

      for (let i = instance.pulses.length - 1; i >= 0; i -= 1) {
        instance.pulses[i].age += dt;
        if (instance.pulses[i].age >= 0.7) instance.pulses.splice(i, 1);
      }
      for (let i = instance.sparks.length - 1; i >= 0; i -= 1) {
        const mote = instance.sparks[i];
        mote.age += dt;
        if (mote.age >= mote.life) {
          instance.sparks.splice(i, 1);
          continue;
        }
        mote.x += mote.vx * dt;
        mote.y += mote.vy * dt;
        mote.vx *= Math.exp(-dt * 3.4);
        mote.vy *= Math.exp(-dt * 3.4);
      }

      const idlePaint = !engaged && timestamp - instance.lastPaint < 33 && instance.flash < 0.02;
      if (!idlePaint || instance.dirty || instance.pulses.length || instance.sparks.length) {
        draw(instance, timestamp);
      }
    }

    if (busy) flow.frame = global.requestAnimationFrame(next => tick(flow, next));
    else flow.last = 0;
  }

  function wake() {
    const flow = record;
    if (!flow || flow.frame || (reduced && reduced.matches)) return;
    flow.frame = global.requestAnimationFrame(next => tick(flow, next));
  }

  function bind(flow, instance, index) {
    const onEnter = () => {
      instance.hover = true;
      wake();
    };
    const onLeave = () => {
      instance.hover = false;
      wake();
    };
    const onFocus = () => {
      let visible = true;
      try {
        visible = instance.host.matches(':focus-visible');
      } catch (error) {
        visible = true;
      }
      instance.focus = visible;
      wake();
    };
    const onBlur = () => {
      instance.focus = false;
      wake();
    };
    const onDown = event => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      pulseAt(instance, event.clientX, event.clientY);
    };
    const onClick = event => {
      if (event.detail === 0) pulseHead(instance);
    };
    const cleanups = [
      [instance.host, 'pointerenter', onEnter],
      [instance.host, 'pointerleave', onLeave],
      [instance.host, 'pointerdown', onDown],
      [instance.host, 'click', onClick],
      [instance.host, 'focus', onFocus],
      [instance.host, 'blur', onBlur]
    ];
    for (const [target, type, listener] of cleanups) target.addEventListener(type, listener, type === 'pointerenter' ? { passive: true } : undefined);
    instance.listeners = cleanups;

    if (typeof global.ResizeObserver === 'function') {
      instance.observer = new global.ResizeObserver(() => {
        measure(instance);
        if (reduced && reduced.matches) drawStill(instance);
      });
      instance.observer.observe(instance.host);
    }
    if (typeof global.IntersectionObserver === 'function') {
      instance.visibility = new global.IntersectionObserver(entries => {
        const entry = entries[entries.length - 1];
        instance.visible = !entry || entry.isIntersecting;
        if (instance.visible) {
          measure(instance);
          if (reduced && reduced.matches) drawStill(instance);
          else wake();
        }
      });
      instance.visibility.observe(instance.host);
    }
    if (index >= 0) measure(instance);
    if (reduced && reduced.matches) drawStill(instance);
  }

  function mount(root) {
    unmount();
    if (!root || !root.querySelectorAll) return 0;
    const hosts = [...root.querySelectorAll(SELECTOR)];
    if (!hosts.length) return 0;
    const flow = { root, instances: [], frame: 0, last: 0, cleanups: [] };
    hosts.forEach((host, index) => {
      const instance = createInstance(host, index);
      if (instance) flow.instances.push(instance);
    });
    if (!flow.instances.length) return 0;

    flow.instances.forEach((instance, index) => bind(flow, instance, index));

    const onResize = () => {
      for (const instance of flow.instances) measure(instance);
      if (reduced && reduced.matches) flow.instances.forEach(drawStill);
    };
    const onReduced = () => {
      if (reduced && reduced.matches) {
        if (flow.frame) {
          global.cancelAnimationFrame(flow.frame);
          flow.frame = 0;
        }
        flow.last = 0;
        flow.instances.forEach(drawStill);
        return;
      }
      for (const instance of flow.instances) instance.dirty = true;
      wake();
    };
    global.addEventListener('resize', onResize, { passive: true });
    if (reduced && reduced.addEventListener) reduced.addEventListener('change', onReduced);
    flow.cleanups.push(
      () => global.removeEventListener('resize', onResize),
      () => {
        if (reduced && reduced.removeEventListener) reduced.removeEventListener('change', onReduced);
      }
    );

    record = flow;
    wake();
    return flow.instances.length;
  }

  function unmount(root) {
    if (!record) return;
    if (root && record.root !== root) return;
    const flow = record;
    record = null;
    if (flow.frame) {
      global.cancelAnimationFrame(flow.frame);
      flow.frame = 0;
    }
    flow.cleanups.forEach(cleanup => cleanup());
    for (const instance of flow.instances) {
      instance.observer?.disconnect();
      instance.visibility?.disconnect();
      for (const [target, type, listener] of instance.listeners) target.removeEventListener(type, listener);
      instance.listeners = [];
      instance.canvas.remove();
      instance.host.classList.remove('has-star-border');
    }
  }

  global.meTubeScreeningStars = { mount, unmount, version: '1.1.0' };
})(window);
