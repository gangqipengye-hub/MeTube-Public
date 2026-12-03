/* Hold-to-confirm for destructive dialogs. Concept adapted from React Bits
   Hold Button: https://reactbits.dev/micro/hold-button
   The real action still runs through the existing confirmAction callers and
   the backend permission/CSRF checks. */
(() => {
  'use strict';
  if (window.meTubeHoldConfirm) return;
  const HOLD_MS = 1000;
  const TAP_GUARD = 450;
  let dialog = null, titleEl = null, messageEl = null, ok = null, cancel = null;
  let fill = null, label = null, hint = null;
  let settle = null, holding = false, pointerId = null, started = 0, trigger = null;
  let frame = 0, completion = 0, suppressClickUntil = 0, bound = false;

  const now = () => performance.now();

  function init() {
    if (bound) return true;
    dialog = document.getElementById('confirm-dialog');
    if (!dialog) return false;
    titleEl = document.getElementById('confirm-title');
    messageEl = document.getElementById('confirm-message');
    ok = document.getElementById('confirm-ok');
    cancel = document.getElementById('confirm-cancel');
    if (!ok || !cancel) return false;

    ok.classList.add('hold-confirm');
    ok.innerHTML = '<span class="hold-confirm__fill" aria-hidden="true"></span><span class="hold-confirm__label" aria-live="polite">按住 1 秒确认</span>';
    ok.setAttribute('aria-describedby', 'confirm-hold-hint');
    fill = ok.querySelector('.hold-confirm__fill');
    label = ok.querySelector('.hold-confirm__label');
    hint = document.createElement('p');
    hint.id = 'confirm-hold-hint';
    hint.className = 'hold-confirm__hint';
    hint.textContent = '鼠标按住确认按钮 1 秒；键盘按 Enter 或空格直接确认。';
    dialog.querySelector('.dialog-actions')?.before(hint);

    ok.addEventListener('pointerdown', onPointerDown);
    ok.addEventListener('pointermove', onPointerMove);
    ok.addEventListener('pointerup', onPointerUp);
    ok.addEventListener('pointercancel', onPointerCancel);
    ok.addEventListener('pointerleave', onPointerCancel);
    ok.addEventListener('lostpointercapture', onPointerCancel);
    ok.addEventListener('click', onClick);
    // Keep native button semantics: Enter activates on keydown, Space on keyup.
    // Repeated keydown must not create a second destructive confirmation.
    ok.addEventListener('keydown', event => {
      if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
    });
    ok.addEventListener('blur', cancelHold);
    cancel.addEventListener('click', () => finish(false));
    dialog.addEventListener('cancel', event => { event.preventDefault(); finish(false); });
    // A close event is queued asynchronously, so a dialog reopened immediately
    // after close() can receive the previous close and resolve the new promise.
    dialog.addEventListener('close', () => { if (!dialog.open && settle) finish(false, true); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) cancelHold(); });
    window.addEventListener('blur', cancelHold);
    window.addEventListener('hashchange', () => { if (settle) finish(false); });
    bound = true;
    return true;
  }

  function resetVisual() {
    if (!ok) return;
    ok.disabled = false;
    ok.classList.remove('is-holding', 'is-complete');
    ok.style.setProperty('--hold-progress', '0');
    if (label) label.textContent = '按住 1 秒确认';
    if (hint) hint.removeAttribute('data-state');
  }

  function setProgress(value) {
    if (!ok) return;
    ok.style.setProperty('--hold-progress', Math.max(0, Math.min(1, value)).toFixed(4));
  }

  function tick() {
    frame = 0;
    if (!holding) return;
    const progress = (now() - started) / HOLD_MS;
    setProgress(progress);
    if (progress >= 1) { complete(); return; }
    frame = requestAnimationFrame(tick);
  }

  function startHold() {
    if (!ok || holding || ok.disabled || settle === null) return false;
    holding = true;
    started = now();
    ok.classList.add('is-holding');
    ok.setAttribute('aria-busy', 'true');
    setProgress(0);
    if (label) label.textContent = '继续按住…';
    if (hint) hint.dataset.state = 'holding';
    frame = requestAnimationFrame(tick);
    completion = setTimeout(complete, HOLD_MS + 30);
    return true;
  }

  function cancelHold() {
    if (!holding) return;
    holding = false;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    clearTimeout(completion);
    completion = 0;
    suppressClickUntil = now() + TAP_GUARD;
    if (pointerId !== null) {
      try { ok.releasePointerCapture(pointerId); } catch {}
      pointerId = null;
    }
    ok.classList.remove('is-holding');
    ok.setAttribute('aria-busy', 'false');
    setProgress(0);
    if (label) label.textContent = '按住 1 秒确认';
  }

  function complete() {
    if (!holding) return;
    holding = false;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    clearTimeout(completion);
    completion = 0;
    suppressClickUntil = now() + TAP_GUARD;
    if (pointerId !== null) {
      try { ok.releasePointerCapture(pointerId); } catch {}
      pointerId = null;
    }
    setProgress(1);
    if (label) label.textContent = '已确认';
    ok.classList.remove('is-holding');
    ok.classList.add('is-complete');
    ok.disabled = true;
    finish(true);
  }

  function onPointerDown(event) {
    if (event.button !== 0 || !event.isPrimary || event.pointerType === 'mouse' && event.buttons !== 1) return;
    if (!startHold()) return;
    pointerId = event.pointerId;
    try { ok.setPointerCapture(event.pointerId); } catch {}
  }

  function onPointerMove(event) {
    if (!holding || pointerId === null || event.pointerId !== pointerId) return;
    const rect = ok.getBoundingClientRect();
    const outside = event.clientX < rect.left - 12 || event.clientX > rect.right + 12 || event.clientY < rect.top - 12 || event.clientY > rect.bottom + 12;
    if (outside) cancelHold();
  }

  function onPointerUp(event) {
    if (pointerId !== null && event.pointerId !== pointerId) return;
    if (holding) cancelHold();
  }

  function onPointerCancel() {
    if (holding) cancelHold();
  }

  function onClick(event) {
    if (!dialog?.open || settle === null || ok.disabled) {
      event.preventDefault();
      return;
    }
    // Keyboard and assistive-technology activation arrives as a click without
    // pointer detail; it is an explicit confirmation and stays available
    // without competing with the pointer hold.
    if (event.detail === 0) {
      event.preventDefault();
      ok.disabled = true;
      if (label) label.textContent = '已确认';
      finish(true);
      return;
    }
    if (now() < suppressClickUntil) { event.preventDefault(); event.stopPropagation(); }
  }

  function finish(result, fromClose = false) {
    cancelHold();
    const resolve = settle;
    settle = null;
    holding = false;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    clearTimeout(completion);
    completion = 0;
    ok?.setAttribute('aria-busy', 'false');
    if (dialog?.open && !fromClose) dialog.close();
    const original=trigger;trigger=null;
    if (resolve) {
      let target=original;const menu=target?.closest?.('details:not([open])');if(menu)target=menu.querySelector('summary');
      if(target?.isConnected&&!target.closest?.('[hidden],[inert]'))target.focus?.({preventScroll:true});
      resolve(result);
    }
    resetVisual();
    if (pointerId !== null) { try { ok.releasePointerCapture(pointerId); } catch {} pointerId = null; }
  }

  function open(title, message, source=document.activeElement) {
    if (!init()) return Promise.resolve(false);
    if (settle) finish(false);
    trigger=source;
    resetVisual();
    titleEl.textContent = title;
    messageEl.textContent = message;
    ok.disabled = false;
    ok.removeAttribute('aria-busy');
    setProgress(0);
    settle = null;
    return new Promise(resolve => {
      settle = resolve;
      if (!dialog.open) dialog.showModal();
      cancel.focus({ preventScroll: true });
    });
  }

  window.meTubeHoldConfirm = { open, close: () => finish(false) };
})();
