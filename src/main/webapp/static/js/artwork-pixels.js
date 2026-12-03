/* Pixel dissolve for the real artwork lightbox.
   Concept adapted from React Bits Pixel Transition:
   https://reactbits.dev/animations/pixel-transition
   Native implementation. Pixels are sampled from the local artwork that is
   already on screen, so the mosaic matches the image it reveals. The overlay
   is decorative, sits above the image only and never receives pointer input. */
(() => {
  'use strict';
  if (window.meTubeArtworkPixels) return;
  const jobs = new Map();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const FALLBACK = ['#422632', '#814354', '#c87587', '#f3bcc6', '#84c6d8', '#c8b7ef'];
  const COVER_MS = 320;
  const HOLD_MS = 120;
  const CLEAR_MS = 400;
  const MIN_SIZE = 32;
  const MAX_COLS = 26;
  const MAX_ROWS = 16;

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  function sampleColors(image, cols, rows) {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = cols;
      canvas.height = rows;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) return null;
      context.drawImage(image, 0, 0, cols, rows);
      const data = context.getImageData(0, 0, cols, rows).data;
      return Array.from({ length: cols * rows }, (_, index) => {
        const offset = index * 4;
        if (data[offset + 3] < 12) return null;
        return `rgb(${data[offset]}, ${data[offset + 1]}, ${data[offset + 2]})`;
      });
    } catch {
      return null;
    }
  }

  function paintSample(job) {
    const colors = sampleColors(job.image, job.cols, job.rows);
    if (!colors) return false;
    colors.forEach((color, index) => {
      if (color) job.cells[index].style.setProperty('--apx-color', color);
    });
    return true;
  }

  function cancel(stage) {
    const job = stage ? jobs.get(stage) : null;
    if (!job) return;
    for (const timer of job.timers) clearTimeout(timer);
    if (job.onLoad) job.image.removeEventListener('load', job.onLoad);
    if (job.layer) job.layer.remove();
    job.image.classList.remove('is-pixel-covering');
    job.stage.classList.remove('is-pixel-transitioning');
    jobs.delete(stage);
  }

  function cancelAll() {
    for (const stage of [...jobs.keys()]) cancel(stage);
  }

  function reveal(stage, image, origin) {
    cancel(stage);
    if (!stage?.isConnected || !image || reduced.matches || document.hidden) return;
    if (!image.complete || !image.naturalWidth) {
      const pending = { stage, image, layer: null, cells: [], timers: [], onLoad: null };
      jobs.set(stage, pending);
      pending.onLoad = () => {
        if (jobs.get(stage) !== pending) return;
        jobs.delete(stage);
        for (const timer of pending.timers) clearTimeout(timer);
        reveal(stage, image, origin);
      };
      image.addEventListener('load', pending.onLoad, { once: true });
      pending.timers.push(setTimeout(() => {
        if (jobs.get(stage) === pending) cancel(stage);
      }, 1500));
      return;
    }
    const width = image.offsetWidth;
    const height = image.offsetHeight;
    if (width < MIN_SIZE || height < MIN_SIZE) return;
    const rect = image.getBoundingClientRect();
    const relativeX = rect.width ? ((Number.isFinite(origin?.x) ? origin.x : rect.left + rect.width / 2) - rect.left) / rect.width : 0.5;
    const relativeY = rect.height ? ((Number.isFinite(origin?.y) ? origin.y : rect.top + rect.height / 2) - rect.top) / rect.height : 0.5;
    const left = image.offsetLeft;
    const top = image.offsetTop;
    const originX = left + clamp(relativeX, 0, 1) * width;
    const originY = top + clamp(relativeY, 0, 1) * height;
    const cols = clamp(Math.round(width / 52), 10, MAX_COLS);
    const rows = clamp(Math.round(height / 52), 6, MAX_ROWS);
    const cellWidth = width / cols;
    const cellHeight = height / rows;
    const maxDistance = Math.max(
      Math.hypot(originX - left, originY - top),
      Math.hypot(originX - left, originY - top - height),
      Math.hypot(originX - left - width, originY - top),
      Math.hypot(originX - left - width, originY - top - height)
    ) || 1;

    const layer = document.createElement('div');
    layer.className = 'artwork-pixel-layer';
    layer.setAttribute('aria-hidden', 'true');
    layer.style.left = `${left}px`;
    layer.style.top = `${top}px`;
    layer.style.width = `${width}px`;
    layer.style.height = `${height}px`;
    layer.style.setProperty('--apx-cols', cols);
    layer.style.setProperty('--apx-rows', rows);

    const cells = [];
    const fragment = document.createDocumentFragment();
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const cell = document.createElement('i');
        const centerX = left + (col + 0.5) * cellWidth;
        const centerY = top + (row + 0.5) * cellHeight;
        const distance = Math.hypot(centerX - originX, centerY - originY) / maxDistance;
        cell.style.setProperty('--apx-color', FALLBACK[(col * 3 + row * 5) % FALLBACK.length]);
        cell.style.setProperty('--apx-in', `${Math.round(distance * 130 + ((row * 5 + col * 3) % 4) * 9)}ms`);
        cell.style.setProperty('--apx-out', `${Math.round(distance * 150 + ((col * 7 + row * 4) % 5) * 11)}ms`);
        cells.push(cell);
        fragment.append(cell);
      }
    }
    layer.append(fragment);

    const job = { stage, image, layer, cells, cols, rows, timers: [], onLoad: null };
    jobs.set(stage, job);
    paintSample(job);

    stage.classList.add('is-pixel-transitioning');
    image.classList.add('is-pixel-covering');
    stage.append(layer);
    void layer.offsetWidth;
    layer.classList.add('is-covering');
    job.timers.push(setTimeout(() => {
      if (jobs.get(stage) !== job) return;
      for (const cell of cells) cell.style.transitionDelay = cell.style.getPropertyValue('--apx-out');
      image.classList.remove('is-pixel-covering');
      layer.classList.add('is-clearing');
    }, COVER_MS + HOLD_MS));
    job.timers.push(setTimeout(() => {
      if (jobs.get(stage) === job) cancel(stage);
    }, COVER_MS + HOLD_MS + CLEAR_MS));
  }

  reduced.addEventListener('change', () => {
    if (reduced.matches) cancelAll();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancelAll();
  });
  window.addEventListener('pagehide', cancelAll);

  window.meTubeArtworkPixels = { reveal, cancel, cancelAll };
})();
