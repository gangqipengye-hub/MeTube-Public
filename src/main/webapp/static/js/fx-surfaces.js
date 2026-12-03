/* Surface polish shared by the shell: ShinyText wrappers, the specular
   highlight on primary CTAs, the notification bell feedback and the two
   GradualBlur veils. Delegated listeners keep this module route-agnostic. */
(() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const fine = matchMedia('(hover:hover) and (pointer:fine)');
  const shinySelector = '.section-link, .home-category-all, .artwork-total, .screening-stamp, .discover-terminal';

  function applyShiny(root) {
    if (!root?.querySelectorAll) return;
    for (const element of root.querySelectorAll(shinySelector)) {
      if (element.querySelector('.shiny-text')) continue;
      let changed = false;
      for (const node of [...element.childNodes]) {
        if (node.nodeType !== 3 || !node.nodeValue.trim()) continue;
        const span = document.createElement('span');
        span.className = 'shiny-text';
        span.textContent = node.nodeValue;
        node.replaceWith(span);
        changed = true;
      }
      if (changed) element.classList.add('has-shiny');
    }
  }

  function ensureSheen(button) {
    if (button.querySelector('.specular-sheen')) return;
    const sheen = document.createElement('span');
    sheen.className = 'specular-sheen';
    sheen.setAttribute('aria-hidden', 'true');
    button.append(sheen);
  }

  let current = null;
  const clearCurrent = () => {
    if (!current) return;
    current.classList.remove('has-specular');
    current = null;
  };

  document.addEventListener('pointermove', event => {
    if (!fine.matches || reduced.matches || event.pointerType === 'touch') return;
    const button = event.target.closest?.('.button.primary, .screening-button.primary, .screening-button.solid-dark');
    if (!button || button.disabled || button.getAttribute('aria-disabled') === 'true') {
      clearCurrent();
      return;
    }
    const rect = button.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    if (button !== current) {
      clearCurrent();
      current = button;
      ensureSheen(button);
    }
    button.style.setProperty('--specular-x', `${(event.clientX - rect.left).toFixed(1)}px`);
    button.style.setProperty('--specular-y', `${(event.clientY - rect.top).toFixed(1)}px`);
    button.classList.add('has-specular');
  }, { passive: true });

  document.addEventListener('pointerout', event => {
    if (!current) return;
    if (!current.contains(event.relatedTarget)) clearCurrent();
  }, { passive: true });

  function ringBell(bell) {
    if (reduced.matches) return;
    bell.classList.remove('is-ringing');
    void bell.offsetWidth;
    bell.classList.add('is-ringing');
    let wave = bell.querySelector('.bell-wave');
    if (!wave) {
      wave = document.createElement('span');
      wave.className = 'bell-wave';
      wave.setAttribute('aria-hidden', 'true');
      bell.append(wave);
    }
    wave.classList.remove('is-live');
    void wave.offsetWidth;
    wave.classList.add('is-live');
    clearTimeout(bell.ringTimer);
    bell.ringTimer = setTimeout(() => {
      bell.classList.remove('is-ringing');
      wave.classList.remove('is-live');
    }, 760);
  }

  document.addEventListener('click', event => {
    const bell = event.target.closest?.('.notification-trigger');
    if (bell) ringBell(bell);
  });

  function addVeil(host, className) {
    if (!host || host.querySelector(`.${className}`)) return;
    const veil = document.createElement('span');
    veil.className = className;
    veil.setAttribute('aria-hidden', 'true');
    host.append(veil);
  }

  function init() {
    applyShiny(document);
    addVeil(document.querySelector('.topbar'), 'topbar-blur');
    addVeil(document.querySelector('footer'), 'footer-blur');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();

  window.meTubeSurfaces = { mount: root => applyShiny(root || document), init };
})();
