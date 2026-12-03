/* Pulse Heart — the action contracts to a dot, flips colour and beats back while the count ticks over.
 *
 * Ported from React Bits Pulse Heart: https://www.reactbits.dev/micro/pulse-heart
 * Clean-room native implementation of the official curve (a cubic settle down to a dot, then a
 * 1.7-overshoot spring home, with the colour swap and the digit roll at 40% of the travel).
 * The real decision still belongs to the server: app.js only calls pulse() after the coin
 * endpoint answered, so a rejected request never animates a state the backend does not have.
 */
(function (global) {
  'use strict';
  if (global.meTubePulseHeart) return;

  const OUT = 0.4, DURATION = 560, DOT = 0.3, OVERSHOOT = 1.7, BEAT = 3, ROLL = 350;
  const reduced = () => global.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const byElement = new WeakMap();
  const mounted = new Set();

  const back = (k, c) => { const u = k - 1; return 1 + (c + 1) * u ** 3 + c * u ** 2; };
  const swellOf = (t, c) => (t <= 0 ? 0 : t < OUT ? 1 - (1 - t / OUT) ** 3 : 1 - back((t - OUT) / (1 - OUT), c));
  const format = n => String(Math.max(0, Math.round(Number(n) || 0)));

  /* The count stays aria-hidden in the page: the rolling column would read both digits, so
     app.js puts the total into the control's own accessible label instead. */
  function plain(host, text) {
    if (host.count) host.count.textContent = text;
  }

  function cells(host, digits) {
    const el = host.count;
    if (!el) return;
    el.textContent = '';
    for (const char of digits) { const span = global.document.createElement('span'); span.textContent = char; el.append(span); }
  }

  /* One column of the count: a clipping slot with the old digits above or below the new ones. */
  function column(top, bottom) {
    const slot = global.document.createElement('span');
    slot.className = 'pulse-heart__slot';
    const strip = global.document.createElement('span');
    strip.className = 'pulse-heart__roll';
    for (const digits of [top, bottom]) { const span = global.document.createElement('span'); span.textContent = digits; strip.append(span); }
    slot.append(strip);
    return { slot, strip };
  }

  function roll(host, text) {
    const el = host.count;
    if (!el) return;
    const from = host.shown;
    host.shown = text;
    if (from === null || reduced()) { cells(host, text); return; }
    const changed = from.length === text.length ? [...text].flatMap((ch, i) => (ch !== from[i] ? [i] : [])) : [];
    el.textContent = '';
    if (changed.length !== 1) {
      /* Two different lengths cannot share a single rolling column, so the whole number swaps. */
      const up = Number(text) > Number(from);
      const { slot, strip } = column(...(up ? [from, text] : [text, from]));
      el.append(slot);
      travel(strip, up);
    } else {
      const index = changed[0];
      [...text].forEach((char, i) => {
        if (i !== index) { const span = global.document.createElement('span'); span.textContent = char; el.append(span); return; }
        const up = Number(char) >= Number(from[i]);
        const { slot, strip } = column(...(up ? [from[i], char] : [char, from[i]]));
        el.append(slot);
        travel(strip, up);
      });
    }
    global.clearTimeout(host.timer);
    host.timer = global.setTimeout(() => { host.timer = 0; cells(host, text); }, ROLL + 60);
  }

  function travel(strip, up) {
    strip.style.transition = 'none';
    strip.style.transform = up ? 'translateY(0)' : 'translateY(-1em)';
    void strip.offsetHeight;
    strip.style.transition = '';
    strip.style.transform = up ? 'translateY(-1em)' : 'translateY(0)';
  }

  function swap(host) {
    host.swapped = true;
    host.el.setAttribute('data-liked', String(host.liked));
    roll(host, host.text);
  }

  function settle(host) {
    host.frame = 0;
    host.swapped = false;
    host.icon.style.transform = '';
    host.pill.style.transform = '';
    host.el.removeAttribute('data-running');
  }

  function run(host) {
    const { icon, pill } = host;
    host.el.setAttribute('data-running', '');
    host.swapped = false;
    let previous = 0;
    const start = global.performance.now();
    const tick = () => {
      const now = global.performance.now();
      const t = Math.min(1, (now - start) / DURATION);
      /* The frame gap stands in for the animation clock: the swap has to land at the same
         point of the curve even when the browser hands over fewer frames than we asked for. */
      const gap = previous ? now - previous : 1000 / 60;
      previous = now;
      const s = swellOf(t, OVERSHOOT);
      icon.style.transform = `scale(${1 - (1 - DOT) * s})`;
      pill.style.transform = `scale(${1 - (BEAT / 100) * s})`;
      if (!host.swapped && t + gap / 2 / DURATION >= OUT) swap(host);
      if (t < 1) { host.frame = global.requestAnimationFrame(tick); return; }
      settle(host);
    };
    host.frame = global.requestAnimationFrame(tick);
  }

  function attach(el, options = {}) {
    if (!el || byElement.has(el)) return byElement.get(el);
    const pill = el.querySelector('.pulse-heart__pill') || el;
    const icon = el.querySelector('.pulse-heart__icon');
    const count = el.querySelector('.pulse-heart__count');
    if (!icon) return null;
    const host = { el, pill, icon, count, shown: null, text: null, liked: false, swapped: false, frame: 0, timer: 0, bound: [] };
    host.shown = host.text = count ? format(count.textContent) : null;
    el.setAttribute('data-liked', String(options.liked ?? el.classList.contains('is-saved')));
    const on = (type, handler) => { el.addEventListener(type, handler); host.bound.push([type, handler]); };
    on('pointerdown', event => { if (event.button === 0 && !reduced()) el.setAttribute('data-pressed', ''); });
    const release = () => el.removeAttribute('data-pressed');
    on('pointerup', release);
    on('pointerleave', release);
    on('pointercancel', release);
    if (count) plain(host, host.shown ?? '0');
    mounted.add(host);
    byElement.set(el, host);
    return host;
  }

  function detach(el) {
    const host = byElement.get(el);
    if (!host) return;
    if (host.frame) global.cancelAnimationFrame(host.frame);
    global.clearTimeout(host.timer);
    for (const [type, handler] of host.bound) el.removeEventListener(type, handler);
    el.removeAttribute('data-pressed');
    settle(host);
    if (host.count) { host.count.style.transform = ''; plain(host, host.text ?? '0'); }
    mounted.delete(host);
    byElement.delete(el);
  }

  function pulse(el, state = {}) {
    const host = byElement.get(el) || attach(el, state);
    if (!host) return false;
    host.liked = !!state.liked;
    host.text = format(state.count);
    if (reduced()) { instant(host); return true; }
    /* A second decision while the beat is still running never restarts it: the in-flight
       animation simply swaps to the newest state, and one that has already swapped rolls again. */
    if (host.frame) { if (host.swapped) swap(host); return true; }
    run(host);
    return true;
  }

  function instant(host) {
    if (host.frame) global.cancelAnimationFrame(host.frame);
    global.clearTimeout(host.timer);
    host.timer = 0;
    host.shown = host.text;
    settle(host);
    host.el.setAttribute('data-liked', String(host.liked));
    plain(host, host.text);
  }

  function mount(scope) {
    if (!scope?.querySelectorAll) return [];
    const done = [];
    for (const el of scope.querySelectorAll('.pulse-heart')) if (attach(el)) done.push(el);
    return done;
  }

  function unmount(scope) {
    for (const host of [...mounted]) {
      if (scope && host.el !== scope && !(scope.contains?.call(scope, host.el))) continue;
      detach(host.el);
    }
  }

  global.meTubePulseHeart = { mount, unmount, attach, detach, pulse, format, swellOf, back, OUT, DURATION, DOT, OVERSHOOT };
})(window);
