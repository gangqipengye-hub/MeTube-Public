/* Lattice loader for real skeleton states.
   Concept and orbit timing adapted from React Bits Lattice Loader:
   https://reactbits.dev/micro/lattice-loader
   Native DOM/CSS implementation. The timer measures elapsed request time only. */
(() => {
  'use strict';
  if (window.meTubeLattice) return;
  const mounts = new Map();
  // React Bits' orbit pattern for a 3x3 lattice, at the same 90ms step and
  // 1.2 scale used by the official component.
  const ORBIT = [0, 1, 2, 7, null, 3, 6, 5, 4];
  const STEP = 108;
  const CYCLE = 864;

  const formatElapsed = ms => {
    const tenths = Math.max(0, Math.floor(ms / 100));
    return tenths < 600
      ? `${(tenths / 10).toFixed(1)}s`
      : `${Math.floor(tenths / 600)}m ${((tenths % 600) / 10).toFixed(1)}s`;
  };

  function hydrate(loader) {
    const label = loader.dataset.latticeLabel || '正在加载内容';
    const document = loader.ownerDocument;
    loader.replaceChildren();
    loader.classList.add('lattice-loader');
    loader.dataset.status = 'working';
    loader.dataset.shape = 'round';
    loader.style.setProperty('--ll-cycle', `${CYCLE}ms`);
    loader.setAttribute('role', 'status');

    const grid = document.createElement('span');
    grid.className = 'lattice-loader__grid';
    grid.setAttribute('aria-hidden', 'true');
    const layer = document.createElement('span');
    layer.className = 'lattice-loader__layer lattice-loader__run';
    ORBIT.forEach(unit => {
      const cell = document.createElement('span');
      cell.className = 'lattice-loader__cell';
      if (unit == null) cell.dataset.hole = '';
      else cell.style.animationDelay = `${unit * STEP}ms`;
      layer.append(cell);
    });
    grid.append(layer);

    const text = document.createElement('span');
    text.className = 'lattice-loader__label';
    text.textContent = label;
    text.setAttribute('aria-hidden', 'true');

    const timer = document.createElement('span');
    timer.className = 'lattice-loader__timer';
    timer.textContent = '0.0s';
    timer.setAttribute('aria-hidden', 'true');

    const spoken = document.createElement('span');
    spoken.className = 'lattice-loader__sr';
    spoken.textContent = label;

    loader.append(grid, text, timer, spoken);
    const startedAt = performance.now();
    let interval = 0;
    const tick = () => {
      if (!loader.isConnected) {
        clearInterval(interval);
        interval = 0;
        return;
      }
      timer.textContent = formatElapsed(performance.now() - startedAt);
    };
    interval = window.setInterval(tick, 100);
    return () => {
      clearInterval(interval);
      interval = 0;
    };
  }

  function mount(scope) {
    if (!scope?.querySelectorAll) return;
    scope.querySelectorAll('[data-lattice-loader]').forEach(loader => {
      if (mounts.has(loader) || loader.dataset.latticeMounted === 'true') return;
      loader.dataset.latticeMounted = 'true';
      mounts.set(loader, hydrate(loader));
    });
  }

  function unmount(scope) {
    for (const [loader, cleanup] of mounts) {
      if (loader === scope || scope?.contains?.(loader) || !loader.isConnected) {
        cleanup();
        loader.classList.remove('lattice-loader');
        loader.dataset.latticeMounted = 'false';
        mounts.delete(loader);
      }
    }
  }

  window.meTubeLattice = { mount, unmount };
})();
