export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

export function sanitizeNumber(value, fallback) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

export function sanitizePositive(value, fallback, min = 0) {
  const num = sanitizeNumber(value, fallback);
  return num >= min ? num : fallback;
}

export function normalizeIndex(rawIndex, count, loop = true) {
  const n = Math.max(0, Math.floor(sanitizeNumber(count, 0)));
  if (n === 0) return 0;
  const idx = sanitizeNumber(rawIndex, 0);
  if (!loop) return Math.round(clamp(idx, 0, n - 1));
  const rounded = Math.round(idx);
  return ((rounded % n) + n) % n;
}

export function wrapContinuousPos(pos, count, loop = true) {
  const n = Math.max(0, Math.floor(sanitizeNumber(count, 0)));
  if (n <= 1) return 0;
  const p = sanitizeNumber(pos, 0);
  return loop ? ((p % n) + n) % n : clamp(p, 0, n - 1);
}

export function shortestSignedDistance(index, pos, count, loop = true) {
  const n = Math.max(0, Math.floor(sanitizeNumber(count, 0)));
  if (n === 0) return 0;
  let d = index - sanitizeNumber(pos, 0);
  if (loop && n > 1) {
    d = ((d % n) + n) % n;
    if (d > n / 2) d -= n;
  }
  return d;
}

export function resolveTargetPosition(currentPos, rawIndex, count, loop = true) {
  const n = Math.max(0, Math.floor(sanitizeNumber(count, 0)));
  if (n === 0) return { index: 0, targetPos: 0 };
  const index = normalizeIndex(rawIndex, n, loop);
  const pos = sanitizeNumber(currentPos, 0);
  if (!loop || n === 1) {
    return { index, targetPos: index };
  }
  const delta = shortestSignedDistance(index, pos, n, true);
  return { index, targetPos: pos + delta };
}

export function computeResponsiveScale(containerWidth, cardWidth, spread) {
  const w = sanitizeNumber(containerWidth, 0);
  if (w <= 0) return 1;
  const cw = sanitizePositive(cardWidth, 300, 1);
  const sp = sanitizeNumber(spread, 90);
  const needed = Math.max(1, cw + Math.abs(sp) * 2 + 120);
  return clamp(w / needed, 0.4, 1);
}

export function normalizeCarouselConfig(raw = {}) {
  const count = Math.max(0, Math.floor(sanitizeNumber(raw.count, 0)));
  return {
    count,
    depth: sanitizeNumber(raw.depth, 220),
    spread: sanitizeNumber(raw.spread, 90),
    tilt: sanitizeNumber(raw.tilt, 22),
    tiltDirection: raw.tiltDirection === 'left' ? 'left' : 'right',
    visibleCards: sanitizePositive(raw.visibleCards, 4, 1),
    falloff: clamp(sanitizeNumber(raw.falloff, 0.2), 0, 1),
    blur: sanitizePositive(raw.blur, 6, 0),
    duration: sanitizePositive(raw.duration, 700, 0),
    autoplayDelay: sanitizePositive(raw.autoplayDelay, 3200, 600),
    loop: Boolean(raw.loop ?? true),
    cardWidth: sanitizePositive(raw.cardWidth, 300, 1),
    cardHeight: sanitizePositive(raw.cardHeight, 380, 1)
  };
}

export function computeCardLayout(index, pos, rawCfg, scale = 1) {
  const cfg = normalizeCarouselConfig(rawCfg);
  const sc = sanitizePositive(scale, 1, 0.1);
  const d = shortestSignedDistance(index, pos, cfg.count, cfg.loop);
  const dir = cfg.tiltDirection === 'left' ? -1 : 1;
  const back = Math.max(0, d);
  const az = Math.abs(d);
  const shown = az <= cfg.visibleCards + 0.5;

  const tz = -cfg.depth * d;
  const tx = dir * cfg.spread * d;
  const ry = dir * cfg.tilt * clamp(d, 0, 1);

  let opacity = d < 0 ? Math.max(0, 1 + d) : 1;
  if (!shown) opacity = 0;

  const brightness = Math.max(0.15, 1 - back * cfg.falloff);
  const blurPx = cfg.blur > 0
    ? Math.min(cfg.blur, (back / Math.max(1, cfg.visibleCards)) * cfg.blur)
    : 0;
  const zIndex = Math.round(2000 - d * 20);
  const interactive = shown && opacity > 0.05;
  const tintOpacity = clamp(back * cfg.falloff * 1.25, 0, 0.86);

  return {
    d,
    scale: sc,
    tx,
    tz,
    ry,
    opacity,
    brightness,
    blurPx,
    zIndex,
    shown,
    interactive,
    tintOpacity,
    styles: {
      transform: `translate(-50%, -50%) scale(${sc}) translateX(${tx.toFixed(2)}px) translateZ(${tz.toFixed(2)}px) rotateY(${ry.toFixed(3)}deg)`,
      opacity: opacity.toFixed(3),
      filter: `brightness(${brightness.toFixed(3)}) blur(${blurPx.toFixed(2)}px)`,
      zIndex: String(zIndex),
      pointerEvents: interactive ? 'auto' : 'none',
      tintOpacity: tintOpacity.toFixed(3)
    }
  };
}
