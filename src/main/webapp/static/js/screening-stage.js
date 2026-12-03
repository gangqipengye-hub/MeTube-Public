/* Screening Stage — pointer tilt and scroll drift for the screening page.
 *
 * One animation loop drives every tilt and drift node. Layout geometry is
 * measured on mount, resize and media load, so scrolling never reads layout.
 * Tilt angles are eased in JavaScript and stop once settled; drift is written
 * directly from the scroll position. Both use the individual `translate`
 * property, leaving each host's own `transform` (base rotation, hover image
 * zoom, glare layer) untouched. Coarse pointers and reduced motion fall back
 * to a fully static page.
 */
(function (global) {
  'use strict';
  if (global.meTubeScreeningStage) return;

  const TILT_SELECTOR = '[data-screening-tilt]';
  const DRIFT_SELECTOR = '[data-screening-drift]';
  const fine = global.matchMedia ? global.matchMedia('(hover: hover) and (pointer: fine)') : null;
  const reduced = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const ANGLE_MS = 48;
  const RELEASE_MS = 80;
  const LIFT_MS = 80;
  const SNAP_ANGLE = 0.01;
  const SNAP_PX = 0.02;
  let record = null;

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const scrollX = () => global.scrollX || global.pageXOffset || 0;
  const scrollY = () => global.scrollY || global.pageYOffset || 0;

  function motionAllowed() {
    return !(reduced && reduced.matches);
  }

  function finePointer() {
    return !fine || fine.matches;
  }

  function offsetChain(element, property) {
    let value = 0;
    let node = element;
    while (node) {
      value += node[property] || 0;
      node = node.offsetParent;
    }
    return value;
  }

  function layoutBox(element) {
    return {
      left: offsetChain(element, 'offsetLeft') - scrollX(),
      top: offsetChain(element, 'offsetTop') - scrollY(),
      width: element.offsetWidth || 0,
      height: element.offsetHeight || 0
    };
  }

  function measure(entry) {
    entry.top = offsetChain(entry.host, 'offsetTop');
    entry.height = entry.host.offsetHeight || 0;
  }

  function measureAll(stage) {
    for (const entry of stage.drifts) measure(entry);
  }

  function writeDrift(entry) {
    if (!entry.host.isConnected) return;
    const value = Math.abs(entry.parallax + entry.lift) < 0.005 ? 0 : entry.parallax + entry.lift;
    if (entry.written !== null && Math.abs(value - entry.written) < 0.005) return;
    entry.written = value;
    entry.host.style.setProperty('translate', `0 ${value.toFixed(2)}px`);
  }

  function writeDrifts(stage) {
    for (const entry of stage.drifts) writeDrift(entry);
  }

  function updateDriftTargets(stage) {
    const center = scrollY() + (global.innerHeight || 0) / 2;
    for (const entry of stage.drifts) {
      if (!entry.host.isConnected || !entry.speed || !entry.height) {
        entry.parallax = 0;
        continue;
      }
      const raw = (center - (entry.top + entry.height / 2)) * entry.speed;
      entry.parallax = clamp(raw, -entry.max, entry.max);
    }
  }

  function writeTilt(ctrl) {
    const rx = ctrl.angleX.toFixed(2) + 'deg';
    const ry = ctrl.angleY.toFixed(2) + 'deg';
    if (rx !== ctrl.writtenX) {
      ctrl.host.style.setProperty('--st-rx', rx);
      ctrl.writtenX = rx;
    }
    if (ry !== ctrl.writtenY) {
      ctrl.host.style.setProperty('--st-ry', ry);
      ctrl.writtenY = ry;
    }
  }

  function clearTilt(ctrl) {
    ctrl.pointer = false;
    ctrl.active = false;
    ctrl.targetX = 0;
    ctrl.targetY = 0;
    ctrl.targetLift = 0;
    ctrl.angleX = 0;
    ctrl.angleY = 0;
    ctrl.lift = 0;
    ctrl.writtenX = null;
    ctrl.writtenY = null;
    if (ctrl.drift) ctrl.drift.lift = 0;
    ctrl.host.classList.remove('is-tilting');
    ctrl.host.style.removeProperty('--st-rx');
    ctrl.host.style.removeProperty('--st-ry');
  }

  function clearTilts(stage) {
    for (const ctrl of stage.tilts) clearTilt(ctrl);
  }

  function clearDrift(stage) {
    for (const entry of stage.drifts) {
      entry.parallax = 0;
      entry.lift = 0;
      entry.written = null;
      entry.host.style.removeProperty('translate');
    }
  }

  function resetStage(stage) {
    if (stage.frame) {
      global.cancelAnimationFrame(stage.frame);
      stage.frame = 0;
    }
    stage.last = 0;
    clearTilts(stage);
    clearDrift(stage);
  }

  function stepTilt(ctrl, dt) {
    if (!ctrl.host.isConnected) {
      clearTilt(ctrl);
      return false;
    }
    if (ctrl.pointer) {
      const box = layoutBox(ctrl.host);
      if (ctrl.drift) box.top += ctrl.drift.parallax;
      if (!box.width || !box.height) {
        ctrl.pointer = false;
        ctrl.targetX = 0;
        ctrl.targetY = 0;
        ctrl.targetLift = 0;
      } else {
        const px = clamp((ctrl.pointerX - box.left) / box.width, 0, 1);
        const py = clamp((ctrl.pointerY - box.top) / box.height, 0, 1);
        ctrl.targetX = -(py * 2 - 1) * ctrl.strength * 0.8;
        ctrl.targetY = (px * 2 - 1) * ctrl.strength;
      }
    } else {
      ctrl.targetX = 0;
      ctrl.targetY = 0;
      ctrl.targetLift = 0;
    }

    const angleK = 1 - Math.exp(-dt / (ctrl.pointer ? ANGLE_MS : RELEASE_MS));
    const liftK = 1 - Math.exp(-dt / LIFT_MS);
    ctrl.angleX += (ctrl.targetX - ctrl.angleX) * angleK;
    ctrl.angleY += (ctrl.targetY - ctrl.angleY) * angleK;
    ctrl.lift += (ctrl.targetLift - ctrl.lift) * liftK;
    if (Math.abs(ctrl.targetX - ctrl.angleX) < SNAP_ANGLE) ctrl.angleX = ctrl.targetX;
    if (Math.abs(ctrl.targetY - ctrl.angleY) < SNAP_ANGLE) ctrl.angleY = ctrl.targetY;
    if (Math.abs(ctrl.targetLift - ctrl.lift) < SNAP_PX) ctrl.lift = ctrl.targetLift;

    writeTilt(ctrl);
    if (ctrl.drift) ctrl.drift.lift = ctrl.lift;

    const moving = Math.abs(ctrl.targetX - ctrl.angleX) > 0.0001
      || Math.abs(ctrl.targetY - ctrl.angleY) > 0.0001
      || Math.abs(ctrl.targetLift - ctrl.lift) > 0.0001;
    if (!moving && !ctrl.pointer) {
      ctrl.active = false;
      ctrl.host.classList.remove('is-tilting');
      ctrl.host.style.removeProperty('--st-rx');
      ctrl.host.style.removeProperty('--st-ry');
      ctrl.writtenX = null;
      ctrl.writtenY = null;
    }
    return moving;
  }

  function tick(stage, timestamp) {
    if (record !== stage) return;
    stage.frame = 0;
    if (!motionAllowed()) {
      resetStage(stage);
      return;
    }
    const dt = stage.last ? clamp(timestamp - stage.last, 4, 48) : 16.67;
    stage.last = timestamp;

    if (stage.scrollDirty) {
      updateDriftTargets(stage);
      stage.scrollDirty = false;
    }

    let busy = false;
    for (const ctrl of stage.tilts) {
      if (!ctrl.active) continue;
      if (stepTilt(ctrl, dt)) busy = true;
    }
    writeDrifts(stage);

    if (busy) {
      stage.frame = global.requestAnimationFrame(next => tick(stage, next));
    } else {
      stage.last = 0;
    }
  }

  function wake(stage) {
    if (!record || record !== stage || stage.frame || !motionAllowed()) return;
    stage.frame = global.requestAnimationFrame(next => tick(stage, next));
  }

  function bindTilt(stage, host, drift) {
    const strength = clamp(Number(host.getAttribute('data-screening-tilt')) || 4, 1, 8);
    const liftAttr = Number(host.getAttribute('data-screening-lift'));
    const ctrl = {
      host,
      drift,
      strength,
      liftTarget: Number.isFinite(liftAttr) ? liftAttr : 0,
      pointer: false,
      active: false,
      pointerX: 0,
      pointerY: 0,
      targetX: 0,
      targetY: 0,
      targetLift: 0,
      angleX: 0,
      angleY: 0,
      lift: 0,
      writtenX: null,
      writtenY: null
    };
    stage.tilts.push(ctrl);

    const aim = event => {
      if (event.pointerType === 'touch' || !motionAllowed() || !finePointer()) {
        leave();
        return;
      }
      ctrl.pointerX = event.clientX;
      ctrl.pointerY = event.clientY;
      ctrl.pointer = true;
      ctrl.active = true;
      ctrl.targetLift = ctrl.liftTarget;
      host.classList.add('is-tilting');
      wake(stage);
    };

    const leave = () => {
      if (!ctrl.pointer && !ctrl.active) return;
      ctrl.pointer = false;
      ctrl.targetX = 0;
      ctrl.targetY = 0;
      ctrl.targetLift = 0;
      ctrl.active = true;
      if (motionAllowed()) wake(stage);
      else clearTilt(ctrl);
    };

    host.addEventListener('pointerenter', aim, { passive: true });
    host.addEventListener('pointermove', aim, { passive: true });
    host.addEventListener('pointerleave', leave);
    host.addEventListener('pointercancel', leave);
    host.addEventListener('blur', leave);

    return () => {
      host.removeEventListener('pointerenter', aim);
      host.removeEventListener('pointermove', aim);
      host.removeEventListener('pointerleave', leave);
      host.removeEventListener('pointercancel', leave);
      host.removeEventListener('blur', leave);
      clearTilt(ctrl);
    };
  }

  function mount(root) {
    unmount();
    if (!root || !root.querySelectorAll) return 0;
    const stage = {
      root,
      drifts: [],
      tilts: [],
      frame: 0,
      last: 0,
      scrollDirty: true,
      cleanups: [],
      observer: null
    };

    const driftByHost = new Map();
    for (const host of root.querySelectorAll(DRIFT_SELECTOR)) {
      const speed = Number(host.getAttribute('data-screening-drift')) || 0;
      const entry = {
        host,
        speed,
        max: Math.abs(speed) >= 0.1 ? 24 : 6,
        top: 0,
        height: 0,
        parallax: 0,
        lift: 0,
        written: null
      };
      measure(entry);
      driftByHost.set(host, entry);
      stage.drifts.push(entry);
    }

    for (const host of root.querySelectorAll(TILT_SELECTOR)) {
      stage.cleanups.push(bindTilt(stage, host, driftByHost.get(host) || null));
    }

    const wakeStage = () => wake(stage);
    const remeasure = () => {
      measureAll(stage);
      stage.scrollDirty = true;
      wakeStage();
    };
    const onScroll = () => {
      stage.scrollDirty = true;
      wakeStage();
    };
    const onResize = () => remeasure();
    const onLoad = () => {
      if (record === stage) remeasure();
    };
    const onReduced = () => {
      if (reduced && reduced.matches) {
        resetStage(stage);
        return;
      }
      remeasure();
    };
    const onFine = () => {
      if (finePointer()) return;
      clearTilts(stage);
      writeDrifts(stage);
    };

    global.addEventListener('scroll', onScroll, { passive: true });
    global.addEventListener('resize', onResize, { passive: true });
    root.addEventListener('load', onLoad, true);
    if (reduced && reduced.addEventListener) reduced.addEventListener('change', onReduced);
    if (fine && fine.addEventListener) fine.addEventListener('change', onFine);
    if (global.document && global.document.fonts && global.document.fonts.ready) {
      global.document.fonts.ready.then(onLoad).catch(() => {});
    }
    if (typeof global.ResizeObserver === 'function') {
      stage.observer = new global.ResizeObserver(entries => {
        for (const item of entries) {
          const host = item.target;
          for (const entry of stage.drifts) {
            if (entry.host === host) measure(entry);
          }
        }
        stage.scrollDirty = true;
        wakeStage();
      });
      for (const entry of stage.drifts) stage.observer.observe(entry.host);
    }

    stage.cleanups.push(
      () => global.removeEventListener('scroll', onScroll),
      () => global.removeEventListener('resize', onResize),
      () => root.removeEventListener('load', onLoad, true),
      () => {
        if (reduced && reduced.removeEventListener) reduced.removeEventListener('change', onReduced);
        if (fine && fine.removeEventListener) fine.removeEventListener('change', onFine);
      }
    );

    record = stage;
    root.classList.add('is-stage-ready');
    wakeStage();
    return stage.drifts.length + stage.tilts.length;
  }

  function unmount(root) {
    if (!record) return;
    if (root && record.root !== root) return;
    const stage = record;
    record = null;
    if (stage.frame) {
      global.cancelAnimationFrame(stage.frame);
      stage.frame = 0;
    }
    stage.observer?.disconnect();
    stage.cleanups.forEach(cleanup => cleanup());
    stage.tilts.forEach(ctrl => clearTilt(ctrl));
    clearDrift(stage);
    stage.root.classList.remove('is-stage-ready');
  }

  global.meTubeScreeningStage = { mount, unmount, version: '2.0.0' };
})(window);
