import { Component, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import DepthRail from './depth/DepthRail';
import ArtworkOrbitRail from './orbit/ArtworkOrbitRail';
import './integration.css';
import './orbit-gallery.css';

const roots = new Map();
const orbitRoots = new Map();
const CONFIG = { depth: 220, spread: 90, tilt: 22, tiltDirection: 'right', perspective: 1400, visibleCards: 4, falloff: 0.2, blur: 6, loop: true };

function usePlaybackAvailability(host) {
  const reduced = useRef(matchMedia('(prefers-reduced-motion: reduce)'));
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    let alive = true, inView = false;
    const sync = () => {
      if (alive) setAvailable(inView && !document.hidden && !reduced.current.matches && !document.querySelector('dialog[open]') && !host.matches(':hover,:focus-within') && !host.querySelector('details[open]'));
    };
    const later = () => queueMicrotask(sync);
    const observer = new IntersectionObserver(entries => { inView = entries[0].isIntersecting; sync(); });
    observer.observe(host);
    document.addEventListener('visibilitychange', sync);
    document.addEventListener('focusin', later);
    document.addEventListener('close', later, true);
    host.addEventListener('pointerenter', sync);
    host.addEventListener('pointerleave', sync);
    host.addEventListener('focusout', later);
    host.addEventListener('toggle', later, true);
    reduced.current.addEventListener('change', sync);
    return () => {
      alive = false; observer.disconnect();
      document.removeEventListener('visibilitychange', sync);
      document.removeEventListener('focusin', later);
      document.removeEventListener('close', later, true);
      host.removeEventListener('pointerenter', sync);
      host.removeEventListener('pointerleave', sync);
      host.removeEventListener('focusout', later);
      host.removeEventListener('toggle', later, true);
      reduced.current.removeEventListener('change', sync);
    };
  }, [host]);
  return available;
}

function MediaDepth({ host, items, kind, selectNative, decorate }) {
  const [index, setIndex] = useState(0);
  const [grid, setGrid] = useState(false);
  const [paused, setPaused] = useState(false);
  const available = usePlaybackAvailability(host);
  const start = useRef(null), suppressUntil = useRef(0);
  const video = kind === 'video', noun = video ? '视频' : '图片';
  const change = useCallback(next => setIndex(next), []);
  useLayoutEffect(() => {
    selectNative(index, grid);
    const root = host.querySelector('.depth-carousel');
    if (root) {
      root.setAttribute('aria-label', `${noun}堆叠选择`);
      root.setAttribute('aria-roledescription', '堆叠轮播');
      root.querySelector('.depth-carousel__arrow--prev')?.setAttribute('aria-label', video ? '上一个视频' : '上一张图片');
      root.querySelector('.depth-carousel__arrow--next')?.setAttribute('aria-label', video ? '下一个视频' : '下一张图片');
      root.querySelector('.depth-carousel__dots')?.setAttribute('aria-label', `选择${noun}`);
      root.querySelectorAll('.depth-carousel__dot').forEach((dot, i) => dot.setAttribute('aria-label', `选择第 ${i + 1} 个${noun}`));
    }
    decorate();
  }, [index, grid, selectNative, decorate, noun, video, host]);
  return <section className="metube-depth" aria-label={`${noun}浏览方式`}>
    <div className="depth-toolbar">
      <div className="depth-view-toggle" role="group" aria-label={`${noun}布局`}>
        <button type="button" aria-pressed={!grid} onClick={() => { if (grid) setIndex(0); setGrid(false); }}><span aria-hidden="true">▱</span> 堆叠浏览</button>
        <button type="button" aria-pressed={grid} onClick={() => setGrid(true)}><span aria-hidden="true">▦</span> 网格浏览</button>
      </div>
      <span className="depth-count" role="status" aria-label={`当前${noun}`}>{grid ? `共 ${items.length} 个` : `${String(index + 1).padStart(2, '0')} / ${String(items.length).padStart(2, '0')}`}</span>
      {!grid && <button type="button" className="depth-autoplay" disabled={items.length < 2} aria-pressed={paused} aria-label={`${paused ? '继续' : '暂停'}${noun}自动切换`} onClick={() => setPaused(!paused)}>{paused ? '▷ 自动切换' : 'Ⅱ 暂停切换'}</button>}
    </div>
    {!grid && <div className="depth-react-scene"
      onWheelCapture={event => { if (Math.abs(event.deltaY) >= Math.abs(event.deltaX) && !event.shiftKey) event.stopPropagation(); }}
      onPointerDownCapture={event => { start.current = { x: event.clientX, y: event.clientY }; }}
      onPointerMoveCapture={event => { if (start.current && Math.abs(event.clientX - start.current.x) > 5) suppressUntil.current = performance.now() + 500; }}
      onPointerUpCapture={() => { start.current = null; }}
      onPointerCancelCapture={() => { start.current = null; }}
      onClickCapture={event => { if (performance.now() < suppressUntil.current) { event.preventDefault(); event.stopPropagation(); } }}>
      <DepthRail items={items} {...CONFIG} cardWidth={video ? 480 : 300} cardHeight={video ? 270 : 380} radius={12}
        autoplay={!paused && available} autoplayDelay={5500} onChange={change} className={video ? 'metube-depth-video' : 'metube-depth-image'} />
      <span className="depth-drag-hint">拖动卡片 / 使用左右键选择</span>
    </div>}
  </section>;
}

class DepthBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error) { console.error('MeTube DepthCarousel:', error); this.props.restore(); }
  render() { return this.state.failed ? null : this.props.children; }
}

class OrbitBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error) { console.error('MeTube ArtworkOrbitRail:', error); this.props.restore(); }
  render() { return this.state.failed ? null : this.props.children; }
}

const ORBIT_CONFIG = {
  wide: { radiusX: 680, radiusY: 190, itemSize: 92, duration: 54, rotation: -4, depth: 0.6 },
  medium: { radiusX: 520, radiusY: 190, itemSize: 96, duration: 56, rotation: -5, depth: 0.56 },
  compact: { radiusX: 260, radiusY: 150, itemSize: 86, duration: 58, rotation: -6, depth: 0.5 }
};

function OrbitGallery({ items, onOpen, onReady }) {
  const stage = useRef(null);
  const [width, setWidth] = useState(0);
  const [armed, setArmed] = useState(false);
  const [modalOpen, setModalOpen] = useState(() => Boolean(document.querySelector('dialog[open]')));
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => {
      const next = el.getBoundingClientRect().width || el.clientWidth || 0;
      const size = next >= 960 ? 'wide' : next >= 560 ? 'medium' : 'compact';
      el.closest('.artwork-orbit')?.setAttribute('data-orbit-size', size);
      setWidth(next);
    };
    measure();
    let observer = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(measure);
      observer.observe(el);
    } else {
      window.addEventListener('resize', measure);
    }
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure); };
  }, []);
  useEffect(() => {
    if (armed) return;
    const target = stage.current?.closest('.artwork-orbit') || stage.current;
    if (!target) return;
    if (typeof IntersectionObserver === 'undefined') { setArmed(true); return; }
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      setArmed(true);
    }, { rootMargin: '900px 0px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, [armed]);
  useEffect(() => {
    if (!armed || !width) return;
    const frame = requestAnimationFrame(() => onReady?.());
    return () => cancelAnimationFrame(frame);
  }, [armed, width, onReady]);
  useEffect(() => {
    const sync = () => setModalOpen(Boolean(document.querySelector('dialog[open]')));
    const observer = typeof MutationObserver !== 'undefined'
      ? new MutationObserver(sync)
      : null;
    observer?.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
    document.addEventListener('toggle', sync, true);
    document.addEventListener('close', sync, true);
    return () => {
      observer?.disconnect();
      document.removeEventListener('toggle', sync, true);
      document.removeEventListener('close', sync, true);
    };
  }, []);
  const size = width >= 960 ? 'wide' : width >= 560 ? 'medium' : 'compact';
  useEffect(() => {
    if (!armed) return;
    const root = stage.current?.querySelector('.orbit-container');
    if (!root) return;
    let active = 0;
    const all = () => [...root.querySelectorAll('[data-orbit-item]')];
    const setActive = index => {
      const items = all();
      if (!items.length) return;
      active = (index + items.length) % items.length;
      items.forEach((item, i) => {
        const wanted = String(i === active ? 0 : -1);
        if (item.getAttribute('tabindex') !== wanted) item.setAttribute('tabindex', wanted);
      });
    };
    setActive(0);
    const onKey = event => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const current = event.target instanceof Element ? event.target.closest('[data-orbit-item]') : null;
      if (!current) return;
      const items = all();
      const index = items.indexOf(current);
      if (index < 0) return;
      let next;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = index - 1;
      else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = index + 1;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = items.length - 1;
      else return;
      event.preventDefault();
      event.stopPropagation();
      setActive(next);
      items[(next + items.length) % items.length]?.focus();
    };
    const onFocusIn = event => {
      const index = all().indexOf(event.target instanceof Element ? event.target.closest('[data-orbit-item]') : null);
      if (index >= 0) setActive(index);
    };
    const observer = new MutationObserver(() => setActive(active));
    observer.observe(root, { subtree: true, childList: true, attributeFilter: ['tabindex'] });
    root.addEventListener('keydown', onKey);
    root.addEventListener('focusin', onFocusIn);
    return () => {
      observer.disconnect();
      root.removeEventListener('keydown', onKey);
      root.removeEventListener('focusin', onFocusIn);
    };
  }, [armed, size]);
  const images = useMemo(() => items.map(item => ({ src: item.src, alt: item.alt, sourceIndex: item.sourceIndex })), [items]);
  const config = ORBIT_CONFIG[size];
  return <div className="artwork-orbit-inner" ref={stage}>
    {armed && width > 0 && <ArtworkOrbitRail
      images={images}
      shape="ellipse"
      baseWidth={1400}
      {...config}
      itemRadius={14}
      shadow={0.45}
      hoverScale={1.14}
      hoverSpeed={0.28}
      paused={modalOpen}
      onItemClick={onOpen}
      className="metube-artwork-orbit"
      centerContent={<div className="artwork-orbit-center" aria-hidden="true"><span>CLANNAD</span><strong>{items.length} 张画面</strong><small>拖动轨道 · 点开存原图</small></div>}
    />}
  </div>;
}

const DEPTH_PRELOAD_MARGIN = 900;

function mount(scope) {
  scope.querySelectorAll('.depth-browser').forEach(host => {
    if (roots.has(host)) return;
    let observer = null, detach = null, canceled = false;
    const cleanup = () => {
      canceled = true;
      observer?.disconnect(); observer = null;
      detach?.(); detach = null;
      roots.delete(host);
    };
    const activate = () => {
      observer?.disconnect(); observer = null;
      if (canceled) return;
      const slot = host.querySelector('.depth-island'), source = host.querySelector('.depth-source');
      const cards = [...source.children].filter(el => el.matches('.video-card,.artwork-card'));
      if (!cards.length) { cleanup(); return; }
      const kind = host.dataset.depthKind;
      const items = cards.map(card => {
        const image = card.querySelector('img');
        return { image: image.src, alt: image.alt || card.querySelector('h3,strong')?.textContent || '' };
      });
      const additions = [];
      cards.forEach(card => {
        if (kind === 'video') {
          const context = document.createElement('div'); context.className = 'depth-video-context';
          const duration = card.querySelector('.cover-duration');
          if (duration) context.append(duration.cloneNode(true));
          const progress = card.querySelector('.cover-progress');
          if (progress) context.append(progress.cloneNode(true));
          const play = document.createElement('a'); play.className = 'button primary depth-open-video';
          play.href = card.querySelector('a.cover').getAttribute('href'); play.textContent = '▷ 播放这段视频';
          context.append(play); card.append(context); additions.push(context);
        } else {
          const open = document.createElement('span'); open.className = 'depth-open-image'; open.textContent = '查看完整图片 ↗'; card.append(open); additions.push(open);
        }
      });
      const restore = () => {
        host.classList.remove('is-depth-ready', 'is-depth-grid');
        cards.forEach(card => { card.hidden = false; card.classList.remove('depth-selected-card'); });
      };
      const selectNative = (index, grid) => {
        host.classList.add('is-depth-ready'); host.classList.toggle('is-depth-grid', grid);
        cards.forEach((card, i) => { card.hidden = !grid && i !== index; card.classList.toggle('depth-selected-card', !grid && i === index); });
      };
      const decorate = () => {
        if (kind !== 'video') return;
        host.querySelectorAll('.depth-carousel__card').forEach((slide, i) => {
          const preview = cards[i].querySelector('a.cover')?.dataset.previewSrc;
          if (preview) slide.dataset.previewSrc = preview; else delete slide.dataset.previewSrc;
          slide.dataset.durationLabel = cards[i].querySelector('.cover-duration')?.textContent || '--:--';
          const progress = cards[i].querySelector('.cover-progress');
          slide.dataset.hasProgress = String(!!progress && Number(progress.value) > 0);
          slide.style.setProperty('--depth-progress', `${progress ? Number(progress.value) : 0}%`);
        });
      };
      const mutations = new MutationObserver(decorate);
      mutations.observe(source, { childList: true, characterData: true, subtree: true });
      const root = createRoot(slot);
      detach = () => { mutations.disconnect(); root.unmount(); additions.forEach(el => el.remove()); restore(); };
      try {
        flushSync(() => root.render(<DepthBoundary restore={restore}><MediaDepth host={host} items={items} kind={kind} selectNative={selectNative} decorate={decorate} /></DepthBoundary>));
      } catch (error) { detach(); detach = null; cleanup(); console.error('MeTube DepthCarousel mount:', error); }
    };
    roots.set(host, cleanup);
    const rect = host.getBoundingClientRect();
    const viewport = window.innerHeight || document.documentElement.clientHeight || 0;
    const near = rect.top < viewport + DEPTH_PRELOAD_MARGIN && rect.bottom > -DEPTH_PRELOAD_MARGIN;
    if (typeof IntersectionObserver === 'undefined' || near) {
      activate();
    } else {
      observer = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        activate();
      }, { rootMargin: `${DEPTH_PRELOAD_MARGIN}px 0px` });
      observer.observe(host);
    }
  });
}

function unmount(scope) {
  for (const [host, cleanup] of roots) {
    if (host === scope || scope.contains(host)) { cleanup(); roots.delete(host); }
  }
}

function mountOrbit(scope) {
  scope.querySelectorAll('[data-orbit-gallery]').forEach(host => {
    if (orbitRoots.has(host)) return;
    const section = host.closest('.artwork-section') || scope;
    const cards = [...section.querySelectorAll('.artwork-card')];
    const items = cards.map((card, cardIndex) => {
      const image = card.querySelector('img');
      const title = card.querySelector('.artwork-card-copy strong')?.textContent?.trim();
      const rawIdx = Number(card.dataset.index);
      const sourceIndex = Number.isInteger(rawIdx) && rawIdx >= 0 ? rawIdx : cardIndex;
      return image && image.src
        ? { src: image.currentSrc || image.src, cardIndex, sourceIndex, alt: `打开画面：${title ? `${title} · ` : ''}${image.alt || 'CLANNAD 画面'}` }
        : null;
    }).filter(Boolean);
    if (items.length < 3) return;
    const slot = host.querySelector('.orbit-island') || host;
    const root = createRoot(slot);
    const restore = () => host.classList.remove('is-orbit-ready');
    const cleanup = () => { root.unmount(); restore(); };
    const open = index => {
      const meta = items[index];
      const item = host.querySelector(`[data-orbit-item="${index}"]`);
      item?.focus({ preventScroll: true });
      const rect = item?.getBoundingClientRect();
      const origin = rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : undefined;
      const targetIndex = meta?.sourceIndex ?? index;
      const targetCard = cards[meta?.cardIndex ?? index];
      if (window.meTubeArtwork?.open) window.meTubeArtwork.open(targetIndex, item, origin);
      else targetCard?.click();
    };
    const ready = () => host.classList.add('is-orbit-ready');
    orbitRoots.set(host, cleanup);
    try {
      flushSync(() => root.render(<OrbitBoundary restore={restore}><OrbitGallery items={items} onOpen={open} onReady={ready} /></OrbitBoundary>));
    } catch (error) { cleanup(); orbitRoots.delete(host); console.error('MeTube ArtworkOrbitRail mount:', error); }
  });
}

function unmountOrbit(scope) {
  for (const [host, cleanup] of orbitRoots) {
    if (host === scope || scope.contains(host)) { cleanup(); orbitRoots.delete(host); }
  }
}

window.meTubeDepth = { mount, unmount };
window.meTubeOrbit = { mount: mountOrbit, unmount: unmountOrbit };
