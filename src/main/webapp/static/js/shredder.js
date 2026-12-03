/* Shredder: history-page removal turns each cover into slices that fall into
   a dock. It only decorates the existing DELETE flow; when motion is reduced
   or WAAPI is missing the caller simply deletes immediately. */
(() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let dock = null;
  let active = null;

  function ensureDock() {
    if (dock?.isConnected) return dock;
    dock = document.createElement('div');
    dock.className = 'shredder-dock';
    dock.setAttribute('aria-hidden', 'true');
    dock.innerHTML = '<span class="shredder-dock__slot"><i></i><i></i><i></i><i></i></span><span class="shredder-dock__label">碎纸机</span>';
    document.body.append(dock);
    return dock;
  }

  function mount(root) {
    if (!root) return;
    if (!root.querySelector('[data-action="remove-history"], [data-action="clear-history"]')) return;
    ensureDock();
  }

  /* Depth galleries hide the source covers and render the visible artwork in a
     sibling React carousel. Slides follow source order, so match by index. */
  function carouselCover(card) {
    const browser = card.closest('.depth-browser');
    if (!browser) return null;
    const index = [...browser.querySelectorAll('.depth-source > .video-card')].indexOf(card);
    if (index < 0) return null;
    const slide = browser.querySelectorAll('.depth-carousel__card')[index];
    if (!slide || Number(getComputedStyle(slide).opacity) < .35) return null;
    const image = slide.querySelector('img');
    return image ? { image, slide } : null;
  }

  function resolveCover(card) {
    const own = card.querySelector('.cover img');
    if (own) {
      const rect = own.getBoundingClientRect();
      if (rect.width > 2 && rect.height > 2) return { image: own, slide: null };
    }
    return carouselCover(card);
  }

  function stripFrames(rect, centerX, index, targetX, targetY) {
    const dropY = targetY - rect.top;
    const shiftX = targetX - centerX;
    return [
      { transform: 'translate3d(0,0,0) rotate(0deg)', opacity: 1 },
      { transform: 'translate3d(0,14px,0) rotate(0deg)', opacity: 1, offset: .12 },
      { transform: `translate3d(${(shiftX * .28).toFixed(1)}px,${(dropY * .52).toFixed(1)}px,0) rotate(${(index % 2 ? 1 : -1) * 9}deg)`, opacity: .92, offset: .62 },
      { transform: `translate3d(${shiftX.toFixed(1)}px,${dropY.toFixed(1)}px,0) rotate(${(index % 2 ? 1 : -1) * 26}deg) scaleY(.28)`, opacity: 0 }
    ];
  }

  function begin(cards) {
    const list = [...(cards || [])].filter(card => card && card.isConnected);
    if (reduced.matches || !list.length || typeof Element.prototype.animate !== 'function') return null;
    active?.cancel();
    const machine = ensureDock();
    const machineRect = machine.getBoundingClientRect();
    const burst = document.createElement('div');
    burst.className = 'shredder-burst';
    burst.setAttribute('aria-hidden', 'true');
    document.body.append(burst);

    const animations = [];
    const animators = [];
    const hidden = [];
    const targetX = machineRect.left + machineRect.width / 2;
    const targetY = machineRect.top + 16;

    list.slice(0, 14).forEach((card, cardIndex) => {
      const found = resolveCover(card);
      if (!found) return;
      const { image: cover, slide } = found;
      const rect = cover.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const strips = 9;
      const stripWidth = rect.width / strips;
      const source = cover.currentSrc || cover.src;
      if (!source) return;
      const naturalWidth = cover.naturalWidth || rect.width;
      const naturalHeight = cover.naturalHeight || rect.height;
      const scale = Math.max(rect.width / naturalWidth, rect.height / naturalHeight);
      const backgroundWidth = naturalWidth * scale;
      const backgroundHeight = naturalHeight * scale;
      const offsetX = Math.max(0, (backgroundWidth - rect.width) / 2);
      const offsetY = Math.max(0, (backgroundHeight - rect.height) / 2);

      for (let index = 0; index < strips; index++) {
        const strip = document.createElement('div');
        strip.className = 'shredder-strip';
        strip.style.left = `${rect.left + index * stripWidth}px`;
        strip.style.top = `${rect.top}px`;
        strip.style.width = `${stripWidth + 1}px`;
        strip.style.height = `${rect.height}px`;
        strip.style.backgroundImage = `url("${source}")`;
        strip.style.backgroundRepeat = 'no-repeat';
        strip.style.backgroundSize = `${backgroundWidth.toFixed(1)}px ${backgroundHeight.toFixed(1)}px`;
        strip.style.backgroundPosition = `-${(offsetX + index * stripWidth).toFixed(1)}px -${offsetY.toFixed(1)}px`;
        burst.append(strip);
        const animation = strip.animate(stripFrames(rect, rect.left + index * stripWidth + stripWidth / 2, index, targetX, targetY), {
          duration: 760 + cardIndex * 40,
          delay: index * 13 + cardIndex * 55,
          easing: 'cubic-bezier(.36,.07,.19,.97)',
          fill: 'forwards'
        });
        animations.push(animation.finished.catch(() => {}));
        animators.push(animation);
      }
      hidden.push({ card, slide });
    });

    if (!animations.length) {
      burst.remove();
      return null;
    }

    machine.classList.add('is-shredding');
    const hideTimer = setTimeout(() => hidden.forEach(({ card, slide }) => {
      card.classList.add('is-shredded');
      slide?.classList.add('is-shredded');
    }), 120);

    let stopped = false;
    const restore = () => {
      if (stopped) return;
      stopped = true;
      clearTimeout(hideTimer);
      for (const animation of animators) {
        try { animation.cancel(); } catch {}
      }
      burst.remove();
      machine.classList.remove('is-shredding');
      hidden.forEach(({ card, slide }) => {
        card.classList.remove('is-shredded');
        slide?.classList.remove('is-shredded');
      });
    };

    const done = Promise.all(animations).then(() => {
      if (stopped) return;
      burst.remove();
      machine.classList.remove('is-shredding');
    });

    const handle = {
      done,
      cancel: restore,
      restore
    };
    active = handle;
    return handle;
  }

  function unmount() {
    active?.cancel();
    active = null;
    dock?.remove();
    dock = null;
    document.querySelector('.shredder-burst')?.remove();
  }

  window.meTubeShredder = { mount, begin, unmount };
})();
