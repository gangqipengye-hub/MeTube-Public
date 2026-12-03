/* ScrollVelocity: rAF marquee for aria-hidden ribbons. Scroll delta is
   smoothed into a temporary speed boost; off-screen ribbons unsubscribe,
   hidden tabs stop the loop, and reduced motion leaves the ribbon static. */
(() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const instances = new Set();
  let raf = 0;
  let lastTime = 0;
  let lastY = scrollY;
  let velocity = 0;

  function build(ribbon) {
    if (ribbon.dataset.velocityBound) return;
    const text = ribbon.dataset.velocityText;
    if (!text) return;
    ribbon.dataset.velocityBound = '1';
    const track = document.createElement('div');
    track.className = 'velocity-ribbon__track';
    for (let groupIndex = 0; groupIndex < 2; groupIndex++) {
      const group = document.createElement('div');
      group.className = 'velocity-ribbon__group';
      for (let copy = 0; copy < 3; copy++) {
        const item = document.createElement('span');
        item.textContent = text;
        group.append(item);
      }
      track.append(group);
    }
    ribbon.append(track);

    const instance = {
      ribbon,
      track,
      group: track.firstElementChild,
      width: 1,
      offset: 0,
      direction: Number(ribbon.dataset.direction) < 0 ? -1 : 1,
      speed: Math.max(.12, Number(ribbon.dataset.speed) || .42),
      visible: true,
      measure() {
        this.width = Math.max(1, this.group.getBoundingClientRect().width);
      }
    };
    instance.measure();
    if (reduced.matches) {
      instance.track.style.transform = 'translate3d(0,0,0)';
      instances.add(instance);
      return;
    }
    if ('IntersectionObserver' in window) {
      instance.observer = new IntersectionObserver(entries => {
        instance.visible = entries[0].isIntersecting;
        if (instance.visible) start();
      }, { rootMargin: '140px 0px' });
      instance.observer.observe(ribbon);
    }
    instances.add(instance);
    if (document.fonts?.ready) document.fonts.ready.then(() => instance.measure()).catch(() => {});
  }

  function frame(now) {
    raf = 0;
    if (document.hidden) return;
    if (lastTime && now - lastTime > 0 && now - lastTime < 7.5) { raf = requestAnimationFrame(frame); return; }
    const delta = lastTime ? Math.min(48, now - lastTime) : 8.333;
    lastTime = now;
    const scrollDelta = scrollY - lastY;
    lastY = scrollY;
    velocity += (scrollDelta - velocity) * .22;
    if (Math.abs(velocity) < .05) velocity = 0;

    let running = false;
    for (const instance of instances) {
      if (reduced.matches) continue;
      if (!instance.visible) continue;
      running = true;
      const boost = Math.min(.12, Math.abs(velocity) * .0022);
      instance.offset += instance.direction * (instance.speed * .04 + boost) * delta;
      const width = instance.width;
      if (width > 1) {
        instance.offset = ((instance.offset % width) + width) % width;
        instance.track.style.transform = `translate3d(${-instance.offset.toFixed(2)}px,0,0)`;
      }
    }
    if (running) raf = requestAnimationFrame(frame);
    else { lastTime = 0; velocity = 0; }
  }

  function start() {
    if (raf || reduced.matches) return;
    lastY = scrollY;
    velocity = 0;
    lastTime = 0;
    raf = requestAnimationFrame(frame);
  }

  function onVisibility() {
    if (document.hidden) {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
    } else {
      start();
    }
  }

  function mount(root) {
    if (!root) return;
    root.querySelectorAll('[data-scroll-velocity]').forEach(build);
    if (reduced.matches) return;
    start();
  }

  function unmount() {
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    for (const instance of instances) instance.observer?.disconnect();
    instances.clear();
    lastTime = 0;
    velocity = 0;
  }

  document.addEventListener('visibilitychange', onVisibility);
  reduced.addEventListener('change', () => {
    if (reduced.matches) {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      for (const instance of instances) instance.track.style.transform = 'translate3d(0,0,0)';
    } else {
      for (const instance of instances) instance.measure();
      start();
    }
  });

  window.meTubeScrollVelocity = { mount, unmount };
})();
