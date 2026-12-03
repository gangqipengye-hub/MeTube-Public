/* Decrypted heading text for real page and video titles.
   Concept adapted from React Bits Decrypted Text:
   https://reactbits.dev/text-animations/decrypted-text
   Native implementation. The real title stays in the document for assistive
   technology; only a decorative copy is scrambled while it resolves. */
(() => {
  'use strict';
  if (window.meTubeDecrypt) return;
  const mounts = new Map();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  const LATIN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789/\\<>[]{}=+*#%&@$';
  const CJK = '零壹贰叁肆伍陆柒捌玖拾视频影像光年时刻收藏回忆春天夏夜秋日冬雪放映信号频道';
  const SPEED = 38;
  const CJK_CHAR = /[\u3400-\u9fff]/g;

  const poolFor = text => {
    const visible = text.replace(/\s/g, '');
    const cjk = (text.match(CJK_CHAR) || []).length;
    return visible && cjk / visible.length >= 0.34 ? CJK : LATIN;
  };

  const randomGlyph = pool => pool[Math.floor(Math.random() * pool.length)];

  function mount(scope) {
    if (!scope?.querySelectorAll) return;
    scope.querySelectorAll('[data-decrypt]').forEach(visual => {
      if (mounts.has(visual)) return;
      const text = visual.textContent || '';
      if (!text.trim()) return;
      const heading = visual.closest('h1') || visual;
      const sr = document.createElement('span');
      sr.className = 'decrypt-sr';
      sr.textContent = text;
      visual.before(sr);
      visual.setAttribute('aria-hidden', 'true');
      visual.dataset.decryptMounted = 'true';
      const previousLabel = heading.getAttribute('aria-label');
      if (previousLabel === null) heading.setAttribute('aria-label', text);

      let timer = 0;
      let running = false;
      let previousMinHeight = '';

      const finish = () => {
        if (timer) {
          clearInterval(timer);
          timer = 0;
        }
        visual.textContent = text;
        visual.classList.remove('is-decrypting');
        heading.style.minHeight = previousMinHeight;
        previousMinHeight = '';
        running = false;
      };

      const tick = (state, total) => {
        state.step += 1;
        if (state.step >= total) {
          finish();
          return;
        }
        let output = '';
        for (let i = 0; i < text.length; i++) {
          const char = text[i];
          if (/\s/.test(char) || state.step >= state.revealAt[i]) output += char;
          else output += randomGlyph(state.pool);
        }
        visual.textContent = output;
      };

      const run = () => {
        if (running || reduced.matches) return;
        const total = Math.min(24, Math.max(9, Math.ceil(text.length * 1.15)));
        const revealAt = [...text].map((char, index) => {
          if (/\s/.test(char)) return 0;
          return Math.min(total - 1, Math.floor((index / text.length) * (total - 1)) + (Math.random() < 0.5 ? 0 : 1));
        });
        if (previousMinHeight === '') {
          previousMinHeight = heading.style.minHeight;
          heading.style.minHeight = `${heading.offsetHeight}px`;
        }
        visual.classList.add('is-decrypting');
        running = true;
        const state = { step: 0, pool: poolFor(text), revealAt };
        tick(state, total);
        timer = setInterval(() => tick(state, total), SPEED);
      };

      const replay = () => {
        if (!fine.matches || reduced.matches || running) return;
        run();
      };

      heading.addEventListener('pointerenter', replay);
      mounts.set(visual, {
        finish,
        cleanup() {
          heading.removeEventListener('pointerenter', replay);
          finish();
          visual.removeAttribute('aria-hidden');
          delete visual.dataset.decryptMounted;
          if (previousLabel === null) heading.removeAttribute('aria-label');
          else heading.setAttribute('aria-label', previousLabel);
          sr.remove();
          mounts.delete(visual);
        }
      });

      run();
    });
  }

  function unmount(scope) {
    for (const [visual, entry] of [...mounts]) {
      if (!scope || !visual.isConnected || (scope.contains && scope.contains(visual))) entry.cleanup();
    }
  }

  reduced.addEventListener('change', () => {
    if (reduced.matches) for (const entry of [...mounts.values()]) entry.finish();
  });

  window.meTubeDecrypt = { mount, unmount };
})();
