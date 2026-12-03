/* Jelly Radio — a radio group of chips where the chosen one swells and barges its neighbours outward.
 *
 * Ported from React Bits Jelly Radio: https://www.reactbits.dev/micro/jelly-radio
 * Clean-room native implementation. The chips stay real focusable buttons inside a
 * role="radiogroup" with roving tabindex, so the group works with the keyboard and with a
 * screen reader before this module ever runs; the module only adds the jelly travel and keeps
 * group.value in sync with the selection. Transforms go through CSSOM, never a style attribute.
 */
(function (global) {
  'use strict';
  if (global.meTubeJellyRadio) return;

  const SWELL = 0.16, BARGE = 9, SHRINK = 0.05, JELLY = 0.22, STAGGER = 26, TRAVEL = 480;
  const EASE = 'cubic-bezier(0.23, 1, 0.32, 1)';
  const reduced = () => global.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const mounted = new Set();
  const byElement = new WeakMap();

  const chipsOf = group => [...group.querySelectorAll('.jelly-radio__chip')];
  const indexOf = group => Math.max(0, chipsOf(group).findIndex(chip => chip.getAttribute('aria-checked') === 'true'));

  function target(group, chips, sel) {
    const rtl = global.getComputedStyle(group).direction === 'rtl';
    const push = ((chips[sel]?.offsetWidth || 0) * SWELL) / 2 + BARGE;
    return chips.map((chip, i) => {
      const scale = i === sel ? 1 + SWELL : 1 - SHRINK;
      const x = Math.sign(i - sel) * push * (rtl ? -1 : 1);
      return { chip, i, sel, x, scale, on: i === sel };
    });
  }

  function paint(entry, animate) {
    const { group } = entry;
    const chips = chipsOf(group);
    for (const spot of target(group, chips, entry.sel)) {
      const { chip } = spot;
      const finish = `translateX(${spot.x}px) scale(${spot.scale}, ${spot.scale})`;
      const previous = chip.style.transform;
      chip.style.transform = finish;
      const running = entry.animations.get(chip);
      if (running) for (const animation of running) { try { animation.cancel(); } catch {} }
      entry.animations.delete(chip);
      if (!animate || reduced() || typeof chip.animate !== 'function' || previous === finish) continue;
      /* The chip stretches along its own axis on the way out and squashes on the way in; that
         overshoot is the whole point of the component, so it is a middle keyframe, not a curve. */
      const far = Math.abs(spot.i - spot.sel);
      const midScale = spot.on ? spot.scale + JELLY : spot.scale - JELLY * 0.6;
      const frames = [
        { transform: previous },
        { transform: `translateX(${spot.x}px) scale(${midScale}, ${2 - midScale})`, offset: 0.42 },
        { transform: finish }
      ];
      entry.animations.set(chip, [chip.animate(frames, { duration: TRAVEL + far * 45, delay: far * STAGGER, easing: EASE })]);
    }
  }

  function measure(entry) {
    const group = entry.group;
    const chips = chipsOf(group);
    const widest = Math.max(0, ...chips.map(chip => chip.offsetWidth || 0));
    const height = chips[0]?.offsetHeight || 0;
    group.style.setProperty('--jr-pad-x', `${Math.ceil((widest * SWELL * 1.3) / 2 + BARGE) + 2}px`);
    group.style.setProperty('--jr-pad-y', `${Math.ceil((height * SWELL) / 2) + 2}px`);
    paint(entry, false);
  }

  function sync(entry, sel) {
    const chips = chipsOf(entry.group);
    entry.sel = sel;
    chips.forEach((chip, i) => {
      const on = i === sel;
      chip.setAttribute('aria-checked', String(on));
      chip.setAttribute('data-on', String(on));
      chip.tabIndex = on ? 0 : -1;
    });
    entry.group.value = chips[sel]?.dataset.value ?? '';
  }

  function commit(entry, sel, instant) {
    const chips = chipsOf(entry.group);
    const chip = chips[sel];
    if (!chip || chip.disabled || entry.group.dataset.disabled !== undefined) return;
    if (sel === entry.sel) return;
    sync(entry, sel);
    paint(entry, !instant);
    entry.group.dispatchEvent(new global.CustomEvent('jelly-change', { bubbles: true }));
  }

  function step(entry, from, dir) {
    const chips = chipsOf(entry.group);
    let index = from;
    for (let tries = 0; tries < chips.length; tries++) {
      index = (index + dir + chips.length) % chips.length;
      if (!chips[index].disabled) return index;
    }
    return entry.sel;
  }

  function attach(group, options = {}) {
    if (!group || byElement.has(group)) return byElement.get(group);
    const entry = { group, sel: 0, animations: new Map(), bound: [], observer: null, options };
    const chips = chipsOf(group);
    if (!chips.length) return null;
    sync(entry, indexOf(group));
    const on = (type, handler) => { group.addEventListener(type, handler); entry.bound.push([type, handler]); };
    on('click', event => {
      const chip = event.target instanceof global.Element ? event.target.closest('.jelly-radio__chip') : null;
      if (chip && group.contains(chip)) commit(entry, chips.indexOf(chip), event.detail === 0);
    });
    on('keydown', event => {
      const chip = event.target instanceof global.Element ? event.target.closest('.jelly-radio__chip') : null;
      if (!chip) return;
      const at = chips.indexOf(chip);
      let next = null;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = step(entry, at, 1);
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = step(entry, at, -1);
      else if (event.key === 'Home') next = step(entry, -1, 1);
      else if (event.key === 'End') next = step(entry, chips.length, -1);
      else return;
      event.preventDefault();
      commit(entry, next, true);
      chips[entry.sel]?.focus();
    });
    if (global.ResizeObserver) {
      entry.observer = new global.ResizeObserver(() => measure(entry));
      entry.observer.observe(group);
    }
    if (group.dataset.jellySize) group.style.setProperty('--jr-h', group.dataset.jellySize === 'sm' ? '28px' : '30px');
    measure(entry);
    if (global.document?.fonts?.ready?.then) global.document.fonts.ready.then(() => measure(entry)).catch(() => {});
    mounted.add(entry);
    byElement.set(group, entry);
    return entry;
  }

  function detach(entry) {
    if (!entry) return;
    for (const [type, handler] of entry.bound) entry.group.removeEventListener(type, handler);
    entry.observer?.disconnect();
    for (const running of entry.animations.values()) for (const animation of running) { try { animation.cancel(); } catch {} }
    entry.animations.clear();
    for (const chip of chipsOf(entry.group)) chip.style.transform = '';
    entry.group.style.removeProperty('--jr-pad-x');
    entry.group.style.removeProperty('--jr-pad-y');
    entry.group.style.removeProperty('--jr-h');
    mounted.delete(entry);
    byElement.delete(entry.group);
  }

  function mount(scope) {
    if (!scope?.querySelectorAll) return [];
    const created = [];
    for (const group of scope.querySelectorAll('.jelly-radio')) {
      if (byElement.has(group)) continue;
      const entry = attach(group);
      if (entry) created.push(entry.group);
    }
    return created;
  }

  function unmount(scope) {
    for (const entry of [...mounted]) {
      if (scope && entry.group !== scope && !(scope.contains?.call(scope, entry.group))) continue;
      detach(entry);
    }
  }

  function select(group, value) {
    const entry = byElement.get(group);
    if (!entry) return false;
    const chips = chipsOf(group);
    const at = chips.findIndex(chip => chip.dataset.value === String(value));
    if (at < 0) return false;
    commit(entry, at, false);
    return true;
  }

  global.meTubeJellyRadio = { mount, unmount, attach, select, value: group => byElement.get(group)?.group.value ?? null, SWELL, BARGE };
})(window);
