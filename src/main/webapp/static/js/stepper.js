/* Stepper for the upload dialog. Concept adapted from React Bits Stepper:
 * https://www.reactbits.dev/components/stepper
 * Field groups keep their original ids and stay inside #upload-form, so the
 * upload itself still runs through the untouched submit handler; the stepper
 * only decides which group is on screen and which one has to validate first. */
(() => {
  'use strict';
  if (window.meTubeStepper) return;

  const SPRING = 'linear(0, 0.0603, 0.2033, 0.3821, 0.5633, 0.7258, 0.8584, 0.9574, 1.0242, 1.0634, 1.0809, 1.0828, 1.0747, 1.0613, 1.046, 1.0313, 1.0186, 1.0085, 1.0012, 0.9965, 0.994, 0.9931, 0.9933, 0.9941, 0.9953, 0.9966, 0.9978, 0.9988, 1)';
  const SETTLE = 'cubic-bezier(0.22, 1, 0.36, 1)';
  const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 13 4 4 10-10"/></svg>';
  const GROUPS = [
    { sel: '.video-file-field', title: '视频文件', desc: 'MP4 / WebM / MOV' },
    { sel: '.form-grid', title: '基本信息', desc: '标题与分类' },
    { sel: ':scope > label:not(.file-drop)', title: '视频简介', desc: '可选' },
    { sel: '.cover-editor', title: '封面', desc: '自动生成或自定义' }
  ];

  let form = null, dialog = null, shell = null, track = null, glider = null;
  let viewport = null, footer = null, back = null, next = null, actions = null;
  let steps = [], visible = [], current = 0, placed = false, observer = null;

  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ease = () => (window.CSS?.supports?.('transition-timing-function', 'linear(0, 1)') ? SPRING : 'cubic-bezier(0.34, 1.4, 0.64, 1)');

  function build() {
    if (shell) return true;
    form = document.getElementById('upload-form');
    dialog = document.getElementById('upload-dialog');
    if (!form || !dialog) return false;
    const nodes = GROUPS.map(group => form.querySelector(group.sel));
    if (nodes.some(node => !node)) return false;
    actions = form.querySelector('.dialog-actions');

    shell = document.createElement('div');
    shell.className = 'stepper';
    track = document.createElement('div');
    track.className = 'stepper__track';
    track.setAttribute('role', 'group');
    track.setAttribute('aria-label', '上传步骤');
    glider = document.createElement('span');
    glider.className = 'stepper__glider';
    glider.setAttribute('aria-hidden', 'true');
    viewport = document.createElement('div');
    viewport.className = 'stepper__viewport';
    viewport.setAttribute('aria-live', 'polite');
    footer = document.createElement('div');
    footer.className = 'stepper__footer';
    back = document.createElement('button');
    back.type = 'button';
    back.className = 'stepper__button stepper__button--back';
    back.textContent = '← 上一步';
    next = document.createElement('button');
    next.type = 'button';
    next.className = 'stepper__button stepper__button--next';
    next.textContent = '下一步 →';
    footer.append(back, next);
    shell.append(track, viewport, footer);
    form.prepend(shell);

    steps = GROUPS.map((group, index) => {
      const pane = document.createElement('div');
      pane.className = 'stepper__pane';
      pane.setAttribute('role', 'group');
      pane.setAttribute('aria-label', `第 ${index + 1} 步：${group.title}`);
      pane.tabIndex = -1;
      pane.hidden = true;
      viewport.append(pane);
      return { ...group, index, pane, node: nodes[index], fields: [], base: [] };
    });
    steps.forEach(step => {
      step.node.before(step.pane);
      step.pane.append(step.node);
      step.fields = [...step.pane.querySelectorAll('input,select,textarea')];
      // Stepping away clears a required flag, so what a step really asked for has
      // to be written down before the first move ever happens.
      step.authentic = step.fields.map(field => field.required);
    });

    back.addEventListener('click', () => goTo(current - 1, -1));
    next.addEventListener('click', advance);
    dialog.addEventListener('close', reset);
    // The rail is measured while the dialog is still display:none, so the glider
    // has no box until the browser hands the dialog its first frame.
    dialog.addEventListener('toggle', () => { if (dialog.open) place(false); });
    // Chrome skips Enter submission when the form's default button has no layout,
    // and the stepper keeps that footer hidden until the last step, so without
    // this the key goes dead mid-flow instead of stepping.
    form.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.defaultPrevented) return;
      if (current === visible.length - 1) return;
      const field = event.target.closest?.('input,select,textarea');
      if (!field || field.matches('textarea,[type=file],[type=color]')) return;
      event.preventDefault();
      advance();
    });
    observer = new ResizeObserver(() => place(false));
    observer.observe(track);
    return true;
  }

  function renderRail() {
    track.querySelectorAll('.stepper__segment').forEach(node => node.remove());
    // Every rebuild drops the old buttons, so the observation set starts over.
    observer?.disconnect();
    observer?.observe(track);
    visible.forEach((step, position) => {
      const segment = document.createElement('button');
      segment.type = 'button';
      segment.className = 'stepper__segment';
      segment.dataset.step = String(position);
      segment.setAttribute('aria-label', `第 ${position + 1} 步：${step.title}`);
      const badge = document.createElement('span');
      badge.className = 'stepper__badge';
      badge.dataset.status = 'upcoming';
      badge.textContent = String(position + 1);
      const title = document.createElement('span');
      title.className = 'stepper__title';
      title.textContent = step.title;
      const description = document.createElement('span');
      description.className = 'stepper__description';
      description.textContent = step.desc;
      const text = document.createElement('span');
      text.className = 'stepper__text';
      text.append(title, description);
      segment.append(badge, text);
      segment.addEventListener('click', () => jumpTo(position));
      // The tile copies this box, so any re-flow that moves it has to be measured
      // again: the rail itself keeps its width when a webfont re-shares the space.
      observer?.observe(segment);
      track.append(segment);
    });
    track.append(glider);
  }

  const segments = () => [...track.querySelectorAll('.stepper__segment')];

  function place(animate) {
    const segment = segments()[current];
    if (!segment) return;
    glider.style.transition = animate && !reduced()
      ? `transform 560ms ${ease()}, width 560ms ${ease()}, height 560ms ${ease()}, opacity 200ms ease`
      : 'opacity 200ms ease';
    glider.style.transform = `translate3d(${segment.offsetLeft}px, ${segment.offsetTop}px, 0)`;
    glider.style.width = `${segment.offsetWidth}px`;
    glider.style.height = `${segment.offsetHeight}px`;
    glider.style.opacity = '1';
  }

  function paint() {
    segments().forEach((segment, position) => {
      const badge = segment.querySelector('.stepper__badge');
      if (position === current) segment.setAttribute('aria-current', 'step');
      else segment.removeAttribute('aria-current');
      const done = position < current;
      badge.dataset.status = position === current ? 'active' : done ? 'complete' : 'upcoming';
      if (done) {
        if (!badge.querySelector('svg')) badge.innerHTML = CHECK;
      } else if (badge.textContent !== String(position + 1)) {
        badge.textContent = String(position + 1);
      }
    });
    place(placed);
    placed = true;
    const atFinal = current === visible.length - 1;
    back.toggleAttribute('data-hidden', current === 0);
    next.toggleAttribute('data-hidden', atFinal);
    actions?.toggleAttribute('data-stepper-hidden', !atFinal);
    steps.forEach(step => { step.pane.hidden = step !== visible[current]; });
    visible.forEach((step, position) => {
      step.fields.forEach((field, order) => { field.required = position === current && !!step.base[order]; });
    });
  }

  // A field parked in a hidden pane has its required flag cleared, so a step we
  // are only passing through has to be measured against the flags it was opened with.
  function firstInvalid(step, applyBase) {
    const restore = applyBase ? step.fields.map(field => field.required) : null;
    if (applyBase) step.fields.forEach((field, order) => { field.required = !!step.base[order]; });
    const invalid = step.fields.find(field => !field.disabled && !field.checkValidity());
    if (restore) step.fields.forEach((field, order) => { field.required = restore[order]; });
    return invalid;
  }

  function validStep(position) {
    const step = visible[position];
    if (!step) return true;
    const invalid = firstInvalid(step, position !== current);
    if (!invalid) return true;
    // A browser cannot report on an invisible control, so land on the step first.
    if (position !== current) goTo(position, 1);
    invalid.reportValidity();
    invalid.focus({ preventScroll: true });
    return false;
  }

  function goTo(index, direction) {
    if (index < 0 || index >= visible.length || index === current) return;
    const leaving = visible[current].pane;
    const entering = visible[index].pane;
    const focusInside = leaving.contains(document.activeElement);
    const from = viewport.offsetHeight;
    entering.hidden = false;
    current = index;
    paint();
    const to = viewport.offsetHeight;
    // Re-show the outgoing pane as an overlay only after the new height is
    // known, otherwise both panes would stack in flow and inflate the morph.
    leaving.hidden = false;
    leaving.classList.add('stepper__pane--leaving');
    const soft = reduced();
    if (Math.abs(from - to) > .5) {
      viewport.animate([{ height: `${from}px` }, { height: `${to}px` }],
        { duration: soft ? 200 : 560, easing: soft ? SETTLE : ease() });
    }
    if (focusInside) entering.focus({ preventScroll: true });
    if (soft) {
      leaving.hidden = true;
      leaving.classList.remove('stepper__pane--leaving');
      return;
    }
    entering.animate([{ transform: `translateX(${direction * 36}px)` }, { transform: 'none' }], { duration: 560, easing: ease() });
    const reveal = entering.animate([{ opacity: 0 }, { opacity: 0, offset: .25 }, { opacity: 1 }], { duration: 420, easing: 'ease-out' });
    leaving.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: 'cubic-bezier(0.2, 0, 0.4, 1)', fill: 'forwards' });
    const exit = leaving.animate([{ transform: 'none' }, { transform: `translateX(${-direction * 36}px)` }], {
      duration: 200, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards'
    });
    exit.onfinish = () => {
      if (visible[current].pane !== entering) return;
      leaving.hidden = true;
      leaving.classList.remove('stepper__pane--leaving');
      leaving.getAnimations().forEach(animation => animation.cancel());
      entering.getAnimations().forEach(animation => { if (animation !== reveal) animation.cancel(); });
    };
  }

  function advance() {
    if (validStep(current) && current < visible.length - 1) goTo(current + 1, 1);
  }

  function jumpTo(index) {
    if (index <= current) { goTo(index, -1); return; }
    for (let position = current; position < index; position++) if (!validStep(position)) return;
    goTo(index, 1);
  }

  function open(isEdit) {
    if (!build()) return;
    visible = steps.filter(step => !(isEdit && step.node.hidden));
    visible.forEach(step => { step.base = step.fields.map((field, order) => step.authentic[order] || field.required); });
    current = 0;
    placed = false;
    renderRail();
    paint();
  }

  function reset() {
    if (!shell) return;
    current = 0;
    placed = false;
    steps.forEach(step => {
      step.pane.classList.remove('stepper__pane--leaving');
      step.pane.getAnimations().forEach(animation => animation.cancel());
    });
    viewport.getAnimations().forEach(animation => animation.cancel());
    paint();
  }

  // Enter inside a field used to submit the whole form from any step; the
  // capture listener runs before the form's own handler so it can step first.
  document.addEventListener('submit', event => {
    if (!shell || event.target !== form) return;
    if (current !== visible.length - 1) {
      event.preventDefault();
      // app.js submits by hand, so preventDefault alone still lets its own
      // handler reach the server from a step that is not ready.
      event.stopImmediatePropagation();
      advance();
      return;
    }
    // A field cleared after its step was left sits in a hidden pane, where the
    // browser can neither focus nor report on it, so saving would fail silently.
    const position = visible.findIndex(step => !!firstInvalid(step, true));
    if (position === -1) return;
    const invalid = firstInvalid(visible[position], true);
    event.preventDefault();
    event.stopImmediatePropagation();
    if (position !== current) goTo(position, -1);
    invalid.reportValidity();
    invalid.focus({ preventScroll: true });
  }, true);

  window.meTubeStepper = { open, reset, get step() { return current; }, get steps() { return visible.length; } };
})();
