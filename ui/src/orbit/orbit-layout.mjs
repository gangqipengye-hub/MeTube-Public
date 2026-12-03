export const ORBIT_SAMPLES = 720;
const FRONT_GROW = 0.3;
const BACK_SHRINK = 0.45;
const BACK_DIM = 0.55;
const INTRO_SPREAD_SEC = 1.3;
const INTRO_FADE_SEC = 0.45;

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function sanitizeFinite(value, fallback) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

export function sanitizePositive(value, fallback, min = 1e-3) {
  const num = sanitizeFinite(value, fallback);
  return num >= min ? num : fallback;
}

export function wrapUnit(value) {
  if (!Number.isFinite(value)) return 0;
  return ((value % 1) + 1) % 1;
}

export function wrapSignedUnit(value) {
  if (!Number.isFinite(value)) return 0;
  return value - Math.round(value);
}

export function easeOutQuint(t) {
  const x = clamp(t, 0, 1);
  return 1 - Math.pow(1 - x, 5);
}

export function easeInOutCubic(t) {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function normalizeOrbitConfig(raw = {}) {
  const baseWidth = sanitizePositive(raw.baseWidth, 1400, 1);
  const radiusX = sanitizePositive(raw.radiusX, 680, 1);
  const radiusY = sanitizePositive(raw.radiusY, 190, 1);
  const itemSize = sanitizePositive(raw.itemSize, 92, 1);
  const hoverScale = sanitizePositive(raw.hoverScale, 1.08, 0.1);
  const depth = clamp(sanitizeFinite(raw.depth, 0.5), 0, 1);
  const rotation = sanitizeFinite(raw.rotation, -4);
  const duration = sanitizePositive(raw.duration, 54, 0);
  const hoverSpeed = clamp(sanitizeFinite(raw.hoverSpeed, 0.28), 0, 1);
  const shadow = clamp(sanitizeFinite(raw.shadow, 0.45), 0, 1);
  return {
    baseWidth,
    radiusX,
    radiusY,
    itemSize,
    hoverScale,
    depth,
    rotation,
    duration,
    hoverSpeed,
    shadow,
    direction: raw.direction === 'reverse' ? -1 : 1,
    fill: raw.fill ?? true,
    paused: Boolean(raw.paused),
    draggable: raw.draggable ?? true,
    clickToFront: raw.clickToFront ?? true,
    intro: raw.intro ?? true
  };
}

export function estimateOrbitAspect({ radiusX, radiusY, itemSize }) {
  const rx = sanitizePositive(radiusX, 680, 1);
  const ry = sanitizePositive(radiusY, 190, 1);
  const sz = sanitizePositive(itemSize, 92, 1);
  const w = rx * 2 + sz * 1.6;
  const h = ry * 2 + sz * 1.6;
  return w > 0 && h > 0 ? w / h : 1;
}

/**
 * Generates an equal-arc-length lookup table on a rotated ellipse using composite
 * trapezoidal quadrature + monotonic binary search, without requiring SVG DOM APIs.
 */
export function buildEllipseOrbitLut(rawConfig = {}) {
  const cfg = normalizeOrbitConfig(rawConfig);
  const n = ORBIT_SAMPLES;
  const cumLen = new Float64Array(n + 1);
  const dAlpha = (Math.PI * 2) / n;

  const speedAt = alpha => Math.hypot(cfg.radiusX * Math.sin(alpha), cfg.radiusY * Math.cos(alpha));
  let prevSpeed = speedAt(0);
  for (let i = 1; i <= n; i++) {
    const curSpeed = speedAt(i * dAlpha);
    cumLen[i] = cumLen[i - 1] + 0.5 * (prevSpeed + curSpeed) * dAlpha;
    prevSpeed = curSpeed;
  }
  const perimeter = Math.max(1e-6, cumLen[n]);

  const points = new Float64Array(n * 2);
  const origin = cfg.baseWidth / 2;
  const rad = (cfg.rotation * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);

  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  let frontSample = 0;

  for (let i = 0; i < n; i++) {
    const targetLen = (i / n) * perimeter;
    let lo = 0;
    let hi = n;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (cumLen[mid] <= targetLen) lo = mid;
      else hi = mid;
    }
    const seg = Math.max(1e-9, cumLen[lo + 1] - cumLen[lo]);
    const frac = clamp((targetLen - cumLen[lo]) / seg, 0, 1);
    const alpha = (lo + frac) * dAlpha;

    // Trace from left (-rx, 0) downward through front bottom (+ry) to match gallery orientation.
    const lx = -cfg.radiusX * Math.cos(alpha);
    const ly = cfg.radiusY * Math.sin(alpha);
    const x = origin + lx * cosR - ly * sinR;
    const y = origin + lx * sinR + ly * cosR;

    points[i * 2] = x;
    points[i * 2 + 1] = y;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (y > points[frontSample * 2 + 1] + 1e-6) frontSample = i;
  }

  const margin = (cfg.itemSize / 2) * (1 + cfg.depth * FRONT_GROW) * Math.max(1, cfg.hoverScale) + 2;
  const bbox = [x0 - margin, y0 - margin, x1 + margin, y1 + margin];
  const bboxW = Math.max(1, bbox[2] - bbox[0]);
  const bboxH = Math.max(1, bbox[3] - bbox[1]);

  return {
    points,
    samples: n,
    perimeter,
    origin,
    frontPhase: frontSample / n,
    yMid: (y0 + y1) / 2,
    yHalf: Math.max(1e-3, (y1 - y0) / 2),
    bbox,
    cx: (bbox[0] + bbox[2]) / 2,
    cy: (bbox[1] + bbox[3]) / 2,
    aspect: bboxW / bboxH
  };
}

export function sampleOrbitLut(lut, u) {
  const n = lut.samples;
  const scaled = wrapUnit(u) * n;
  const i0 = Math.floor(scaled) % n;
  const i1 = (i0 + 1) % n;
  const frac = scaled - Math.floor(scaled);
  const p = lut.points;
  return [
    p[i0 * 2] + (p[i1 * 2] - p[i0 * 2]) * frac,
    p[i0 * 2 + 1] + (p[i1 * 2 + 1] - p[i0 * 2 + 1]) * frac
  ];
}

export function computeContainerMetrics(width, height, lut, cfg) {
  const w = sanitizeFinite(width, 0);
  const h = sanitizeFinite(height, 0);
  if (w <= 0 || h <= 0 || !lut) {
    return { valid: false, width: 0, height: 0, scale: 0, itemPx: 0 };
  }
  const [bx0, by0, bx1, by1] = lut.bbox;
  const scale = Math.min(w / Math.max(1, bx1 - bx0), h / Math.max(1, by1 - by0));
  const safeScale = scale > 0 && Number.isFinite(scale) ? scale : 0;
  return {
    valid: safeScale > 0,
    width: w,
    height: h,
    scale: safeScale,
    itemPx: cfg.itemSize * safeScale
  };
}

export function itemArcOffset(index, count, cfg, perimeter) {
  if (cfg.fill) return index / Math.max(1, count);
  return (-index * cfg.itemSize * 1.3) / Math.max(1, perimeter);
}

export function computeDragSensitivity(lut, scale) {
  if (!lut || scale <= 0) return 0;
  const a = sampleOrbitLut(lut, lut.frontPhase - 3 / ORBIT_SAMPLES);
  const b = sampleOrbitLut(lut, lut.frontPhase + 3 / ORBIT_SAMPLES);
  const along = ((b[0] - a[0]) / (6 / ORBIT_SAMPLES)) * scale;
  const floor = lut.perimeter * scale * 0.35;
  return Math.abs(along) < floor ? Math.sign(along || 1) * floor : along;
}

export function projectOrbitItem({
  index,
  count,
  phase,
  lut,
  cfg,
  metrics,
  hoveredIndex = -1,
  introElapsedSec = null
}) {
  if (!metrics.valid || !lut) return null;
  let u = phase + itemArcOffset(index, count, cfg, lut.perimeter);
  const introRunning = introElapsedSec !== null && introElapsedSec >= 0 && introElapsedSec < INTRO_SPREAD_SEC;
  let appear = 1;
  if (introRunning) {
    const spread = easeOutQuint(clamp(introElapsedSec / INTRO_SPREAD_SEC, 0, 1));
    appear = clamp(introElapsedSec / INTRO_FADE_SEC, 0, 1);
    u = lut.frontPhase + wrapSignedUnit(u - lut.frontPhase) * spread;
  }

  const [x, y] = sampleOrbitLut(lut, u);
  const d = clamp((y - lut.yMid) / lut.yHalf, -1, 1);
  const w = (d + 1) / 2;

  let scale = 1 + cfg.depth * (FRONT_GROW * w - BACK_SHRINK * (1 - w));
  let opacity = 1 - cfg.depth * BACK_DIM * (1 - w);
  if (introRunning) {
    scale *= 0.7 + 0.3 * appear;
    opacity *= appear * appear * (3 - 2 * appear);
  }

  const half = metrics.itemPx / 2;
  const sx = (x - lut.cx) * metrics.scale + metrics.width / 2 - half;
  const sy = (y - lut.cy) * metrics.scale + metrics.height / 2 - half;
  let zIndex = cfg.depth > 0 ? (d <= 0 ? 10 + Math.round((d + 1) * 80) : 110 + Math.round(d * 80)) : 1;
  if (index === hoveredIndex) zIndex += 200;

  return {
    sx,
    sy,
    scale,
    opacity,
    zIndex,
    transform: `translate3d(${sx.toFixed(2)}px, ${sy.toFixed(2)}px, 0px) scale(${scale.toFixed(4)})`,
    opacityCss: opacity > 0.999 ? '' : opacity.toFixed(3),
    zIndexCss: String(zIndex)
  };
}
