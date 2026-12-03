/* Progressive enhancement for the profile Lanyard. The static card is always
   present; the official three.js scene is loaded only on capable desktops. */
(() => {
  'use strict';
  if (window.meTubeLanyard) return;
  const BUNDLE = 'static/js/profile-lanyard.js?v=lanyard4-b98edaf9d9789';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let active = null;
  let loading = null;
  let token = 0;
  let resizeTimer = 0;

  const scriptUrl = () => new URL(BUNDLE, document.baseURI).href;

  function supportsWebGL() {
    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
      if (!gl) return false;
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return true;
    } catch {
      return false;
    }
  }

  function fallbackReason() {
    if (reduced.matches) return '已按减少动效偏好显示静态账号卡。';
    if (window.innerWidth < 860) return '窄屏下使用静态账号卡。';
    if (navigator.connection?.saveData) return '已按省流量设置显示静态账号卡。';
    if (Number.isFinite(navigator.hardwareConcurrency) && navigator.hardwareConcurrency < 4) return '低性能设备使用静态账号卡。';
    if (!supportsWebGL()) return '当前浏览器没有可用的 WebGL，已换成静态账号卡。';
    return '';
  }

  function status(text) {
    const el = active?.statusEl;
    if (el) el.textContent = text;
  }

  function wireStatic(stage) {
    const controller = new AbortController();
    const card = stage.querySelector('[data-lanyard-static]');
    const flip = stage.querySelector('[data-lanyard-flip]');
    flip?.addEventListener('click', () => {
      const flipped = card?.classList.toggle('is-flipped') || false;
      flip.setAttribute('aria-pressed', String(flipped));
      flip.textContent = flipped ? '翻回正面' : '翻到背面';
    }, { signal: controller.signal });
    return { controller, card, flip };
  }

  function loadBundle() {
    if (loading) return loading;
    loading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = scriptUrl();
      script.async = true;
      script.dataset.lanyardBundle = 'true';
      script.onload = () => {
        if (window.meTubeProfileLanyard) resolve(window.meTubeProfileLanyard);
        else reject(new Error('Lanyard bundle did not register'));
      };
      script.onerror = () => reject(new Error('Lanyard bundle failed to load'));
      document.head.append(script);
    }).catch(error => {
      loading = null;
      throw error;
    });
    return loading;
  }

  function fallback(myToken, text) {
    if (myToken !== token || !active) return;
    // Invalidate current token immediately so pending async mount/load promises cannot race back to ready (C23).
    token += 1;
    const current = active;
    try { current.module?.unmount(current.host); } catch {}
    current.module = null;
    current.host.hidden = true;
    current.host.innerHTML = '';
    current.stage.classList.remove('is-webgl-ready', 'is-lanyard-loading');
    current.wire.card?.removeAttribute('aria-hidden');
    if (current.wire.flip) current.wire.flip.hidden = false;
    status(text);
  }

  function mount(root, payload) {
    const stage = root?.querySelector?.('#profile-lanyard-stage');
    if (!stage) return;
    unmount(root);
    const myToken = ++token;
    const host = stage.querySelector('#profile-lanyard-webgl');
    if (!host) return;
    const wire = wireStatic(stage);
    active = {
      stage,
      host,
      wire,
      module: null,
      statusEl: root.querySelector('#profile-lanyard-status'),
      payload: payload && typeof payload === 'object' ? payload : {}
    };
    const reason = fallbackReason();
    if (reason) {
      status(reason);
      return;
    }
    stage.classList.add('is-lanyard-loading');
    status('正在加载账号卡…');
    loadBundle().then(module => {
      if (myToken !== token || !active || !stage.isConnected) return false;
      active.module = module;
      return module.mount(host, active.payload, {
        onFallback: () => fallback(myToken, '账号卡没能启动，已换成可以翻面的静态卡。')
      });
    }).then(ok => {
      if (myToken !== token || !active || !stage.isConnected) return;
      const runtimeBlock = reduced.matches
        || window.innerWidth < 860
        || navigator.connection?.saveData
        || (Number.isFinite(navigator.hardwareConcurrency) && navigator.hardwareConcurrency < 4);
      if (!ok || runtimeBlock) {
        fallback(myToken, runtimeBlock ? fallbackReason() || '当前设备显示静态账号卡，数据仍可查看。' : '当前设备显示静态账号卡，数据仍可查看。');
        return;
      }
      stage.classList.remove('is-lanyard-loading');
      stage.classList.add('is-webgl-ready');
      host.hidden = false;
      active.wire.card?.setAttribute('aria-hidden', 'true');
      if (active.wire.flip) active.wire.flip.hidden = true;
      status('可以拖动，也可以翻面。');
    }).catch(error => {
      if (myToken !== token) return;
      console.warn('MeTube Lanyard:', error);
      fallback(myToken, '账号卡资源没能加载，已换成可以翻面的静态卡。');
    });
  }

  function unmount(scope) {
    const current = active;
    if (!current) return;
    if (scope && !(scope === current.stage || scope.contains?.(current.stage))) return;
    token += 1;
    active = null;
    clearTimeout(resizeTimer);
    current.wire.controller.abort();
    try { current.module?.unmount(current.host); } catch {}
    current.host.hidden = true;
    if (current.host.isConnected) current.host.innerHTML = '';
    current.stage.classList.remove('is-webgl-ready', 'is-lanyard-loading');
    current.wire.card?.removeAttribute('aria-hidden');
    if (current.wire.flip) current.wire.flip.hidden = false;
  }

  reduced.addEventListener('change', () => {
    if (reduced.matches && active) fallback(token, '已按减少动效偏好显示静态账号卡。');
  });

  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (
        active
        && window.innerWidth < 860
        && (active.stage.classList.contains('is-webgl-ready') || active.stage.classList.contains('is-lanyard-loading'))
      ) {
        fallback(token, '窄屏下已换成静态账号卡。');
      }
    }, 180);
  }, { passive: true });

  window.meTubeLanyard = { mount, unmount };
})();
