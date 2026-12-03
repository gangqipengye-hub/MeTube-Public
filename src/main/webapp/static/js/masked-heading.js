/* MaskedHeading: fills a home-section title with its section's first cover
   after that image has really loaded, so a broken cover never leaves
   transparent letters. Pointer parallax is optional sugar on top. */
(() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let observer = null;
  const cleanups = new Set();

  function reveal(heading) {
    heading.classList.add('is-mask-revealed');
  }

  function prepare(heading) {
    if (heading.dataset.maskBound) return;
    const section = heading.closest('.home-section');
    if (!section) return;
    const image = section.querySelector('img[src]');
    if (!image) return;
    const source = image.currentSrc || image.src;
    if (!source) return;
    heading.dataset.maskBound = '1';

    const probe = new Image();
    probe.decoding = 'async';
    probe.onload = () => {
      if (!heading.isConnected) return;
      heading.style.setProperty('--mask-image', `url("${source}")`);
      heading.classList.add('has-mask-image');
      if (reduced.matches || !observer) reveal(heading);
      else observer.observe(heading);
    };
    probe.onerror = () => {
      heading.classList.remove('has-mask-image');
      reveal(heading);
    };
    probe.src = source;

    if (reduced.matches) return;
    let frame = 0, x = 0, y = 0;
    const paint = () => {
      frame = 0;
      if (!heading.isConnected) return;
      heading.style.setProperty('--mask-x', `${(x * 14).toFixed(1)}px`);
      heading.style.setProperty('--mask-y', `${(y * 10).toFixed(1)}px`);
    };
    const move = event => {
      if (event.pointerType === 'touch' || reduced.matches) return;
      const rect = section.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      x = (event.clientX - rect.left) / rect.width - .5;
      y = (event.clientY - rect.top) / rect.height - .5;
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const leave = () => {
      x = 0; y = 0;
      if (!frame) frame = requestAnimationFrame(paint);
    };
    section.addEventListener('pointermove', move, { passive: true });
    section.addEventListener('pointerleave', leave, { passive: true });
    cleanups.add(() => {
      section.removeEventListener('pointermove', move);
      section.removeEventListener('pointerleave', leave);
      if (frame) cancelAnimationFrame(frame);
    });
  }

  function mount(root) {
    if (!root) return;
    if (!observer && 'IntersectionObserver' in window && !reduced.matches) {
      observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          reveal(entry.target);
          observer.unobserve(entry.target);
        }
      }, { rootMargin: '0px 0px -8% 0px', threshold: .24 });
    }
    root.querySelectorAll('.home-section > .section-heading h2').forEach(prepare);
  }

  function unmount() {
    observer?.disconnect();
    observer = null;
    for (const cleanup of cleanups) cleanup();
    cleanups.clear();
  }

  window.meTubeMaskedHeading = { mount, unmount };
})();
