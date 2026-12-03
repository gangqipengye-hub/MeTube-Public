/**
 * Pure geometry and backdrop coordinate mapping helpers for LocalGlassSurface.
 * Independent local implementation with zero third-party source overlap.
 */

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

/**
 * Signed distance from point (px, py) centered at (0, 0) to a rounded rectangle
 * of size width x height with corner radius radius. Negative inside, 0 on boundary.
 */
export function signedDistanceRoundedRect(px, py, width, height, radius = 0) {
  const w = Math.max(0, sanitizeFinite(width, 0));
  const h = Math.max(0, sanitizeFinite(height, 0));
  const hx = w * 0.5;
  const hy = h * 0.5;
  const r = clamp(sanitizeFinite(radius, 0), 0, Math.min(hx, hy));
  const qx = Math.abs(px) - Math.max(0, hx - r);
  const qy = Math.abs(py) - Math.max(0, hy - r);
  const outDist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inDist = Math.min(Math.max(qx, qy), 0);
  return outDist + inDist - r;
}

/**
 * Analytical unit inward normal for a rounded rectangle centered at (0, 0).
 */
export function inwardEdgeNormal(px, py, width, height, radius = 0) {
  const w = Math.max(0, sanitizeFinite(width, 0));
  const h = Math.max(0, sanitizeFinite(height, 0));
  if (w <= 0 || h <= 0) return { x: 0, y: 0 };
  const hx = w * 0.5;
  const hy = h * 0.5;
  const r = clamp(sanitizeFinite(radius, 0), 0, Math.min(hx, hy));
  const ax = Math.abs(px);
  const ay = Math.abs(py);
  const sx = px < 0 ? -1 : 1;
  const sy = py < 0 ? -1 : 1;
  const qx = ax - Math.max(0, hx - r);
  const qy = ay - Math.max(0, hy - r);

  let ox = 0;
  let oy = 0;
  if (qx > 0 && qy > 0) {
    const len = Math.hypot(qx, qy) || 1;
    ox = sx * (qx / len);
    oy = sy * (qy / len);
  } else if (qx > qy) {
    ox = px === 0 ? 0 : sx;
  } else if (qy > qx) {
    oy = py === 0 ? 0 : sy;
  } else if (ax > 0 || ay > 0) {
    const inv = 1 / Math.SQRT2;
    ox = sx * inv;
    oy = sy * inv;
  }
  return { x: ox === 0 ? 0 : -ox, y: oy === 0 ? 0 : -oy };
}

/**
 * Smoothstep inward attenuation E(t) = 1 - (3t^2 - 2t^3), where t in [0, 1]
 * measures normalized distance from the rounded-rect boundary toward the interior.
 */
export function inwardRimAttenuation(signedDist, rimWidthPx) {
  if (!Number.isFinite(signedDist) || signedDist > 0) return 0;
  const rim = Math.max(1e-3, sanitizePositive(rimWidthPx, 1, 1e-3));
  const t = clamp(-signedDist / rim, 0, 1);
  return 1 - (3 * t * t - 2 * t * t * t);
}

const VALID_CHANNELS = new Set(['R', 'G', 'B', 'A']);
const VALID_RENDERERS = new Set(['auto', 'svg', 'webgl', 'css']);
const VALID_OBJECT_FIT = new Set(['cover', 'contain', 'fill', 'none', 'scale-down']);

export function normalizeGlassConfig(raw = {}) {
  const xChannel = VALID_CHANNELS.has(raw.xChannel) ? raw.xChannel : 'R';
  const yChannel = VALID_CHANNELS.has(raw.yChannel) ? raw.yChannel : 'B';
  const renderer = VALID_RENDERERS.has(raw.renderer) ? raw.renderer : 'auto';
  return {
    borderRadius: clamp(sanitizeFinite(raw.borderRadius, 20), 0, 1000),
    borderWidth: clamp(sanitizeFinite(raw.borderWidth, 0.075), 0.005, 0.45),
    brightness: clamp(sanitizeFinite(raw.brightness, 38), 0, 100),
    opacity: clamp(sanitizeFinite(raw.opacity, 0.34), 0, 1),
    blur: clamp(sanitizeFinite(raw.blur, 2), 0, 48),
    displace: clamp(sanitizeFinite(raw.displace, 0.25), 0, 8),
    backgroundOpacity: clamp(sanitizeFinite(raw.backgroundOpacity, 0), 0, 1),
    saturation: clamp(sanitizeFinite(raw.saturation, 1.18), 0, 3),
    distortionScale: clamp(sanitizeFinite(raw.distortionScale, -60), -400, 400),
    redOffset: clamp(sanitizeFinite(raw.redOffset, 0), -40, 40),
    greenOffset: clamp(sanitizeFinite(raw.greenOffset, 0), -40, 40),
    blueOffset: clamp(sanitizeFinite(raw.blueOffset, 0), -40, 40),
    xChannel,
    yChannel,
    mixBlendMode: typeof raw.mixBlendMode === 'string' && raw.mixBlendMode.trim() ? raw.mixBlendMode.trim() : 'normal',
    renderer,
    refraction: Boolean(raw.refraction),
    maxPixelBudget: sanitizePositive(raw.maxPixelBudget, 400000, 1024),
    maxDpr: clamp(sanitizePositive(raw.maxDpr, 2, 0.25), 0.25, 4)
  };
}

/**
 * Computes effective DPR and pixel dimensions bounded by maxDpr and maxPixelBudget.
 */
export function computeGlassBudget({
  width,
  height,
  devicePixelRatio = 1,
  maxDpr = 2,
  maxPixelBudget = 400000
} = {}) {
  const w = Math.max(0, sanitizeFinite(width, 0));
  const h = Math.max(0, sanitizeFinite(height, 0));
  if (w < 1 || h < 1) {
    return { width: 0, height: 0, dpr: 0, pixelWidth: 0, pixelHeight: 0, pixelCount: 0 };
  }
  const budget = sanitizePositive(maxPixelBudget, 400000, 1024);
  const cappedDpr = Math.min(
    sanitizePositive(devicePixelRatio, 1, 0.25),
    sanitizePositive(maxDpr, 2, 0.25)
  );
  const budgetDpr = Math.sqrt(budget / (w * h));
  const dpr = Math.min(cappedDpr, budgetDpr);
  const pixelWidth = Math.max(1, Math.floor(w * dpr));
  const pixelHeight = Math.max(1, Math.floor(h * dpr));
  return {
    width: w,
    height: h,
    dpr,
    pixelWidth,
    pixelHeight,
    pixelCount: pixelWidth * pixelHeight
  };
}

function parsePositionAxis(token, fallback) {
  if (!token) return fallback;
  const lower = token.toLowerCase();
  if (lower === 'left' || lower === 'top') return 0;
  if (lower === 'right' || lower === 'bottom') return 1;
  if (lower === 'center') return 0.5;
  if (lower.endsWith('%')) {
    const pct = Number.parseFloat(lower);
    return Number.isFinite(pct) ? clamp(pct / 100, -2, 3) : fallback;
  }
  return fallback;
}

export function parseObjectPosition(raw) {
  if (Array.isArray(raw) && raw.length >= 2) {
    return [sanitizeFinite(raw[0], 0.5), sanitizeFinite(raw[1], 0.5)];
  }
  if (typeof raw !== 'string' || !raw.trim()) return [0.5, 0.5];
  const tokens = raw.trim().split(/\s+/).slice(0, 2);
  if (tokens.length === 1) {
    const t = tokens[0].toLowerCase();
    if (t === 'top' || t === 'bottom') return [0.5, parsePositionAxis(t, 0.5)];
    return [parsePositionAxis(t, 0.5), 0.5];
  }
  return [parsePositionAxis(tokens[0], 0.5), parsePositionAxis(tokens[1], 0.5)];
}

/**
 * Computes drawn image box under CSS object-fit/object-position and returns both
 * top-down DOM UV mapping and WebGL FLIP_Y texture UV scale/offset transforms.
 */
export function computeBackdropMapping({
  surfaceRect,
  backdropRect,
  naturalWidth = 0,
  naturalHeight = 0,
  objectFit = 'cover',
  objectPosition = '50% 50%'
} = {}) {
  const sw = Math.max(1, sanitizeFinite(surfaceRect?.width, 0));
  const sh = Math.max(1, sanitizeFinite(surfaceRect?.height, 0));
  const sLeft = sanitizeFinite(surfaceRect?.left, 0);
  const sTop = sanitizeFinite(surfaceRect?.top, 0);

  const bw = Math.max(1, sanitizeFinite(backdropRect?.width, sw));
  const bh = Math.max(1, sanitizeFinite(backdropRect?.height, sh));
  const bLeft = sanitizeFinite(backdropRect?.left, sLeft);
  const bTop = sanitizeFinite(backdropRect?.top, sTop);

  const fit = VALID_OBJECT_FIT.has(objectFit) ? objectFit : 'cover';
  const [posX, posY] = parseObjectPosition(objectPosition);
  const nw = sanitizeFinite(naturalWidth, 0);
  const nh = sanitizeFinite(naturalHeight, 0);

  let drawnW = bw;
  let drawnH = bh;
  if (nw > 0 && nh > 0 && fit !== 'fill') {
    let scale = 1;
    if (fit === 'cover') scale = Math.max(bw / nw, bh / nh);
    else if (fit === 'contain') scale = Math.min(bw / nw, bh / nh);
    else if (fit === 'scale-down') scale = Math.min(1, bw / nw, bh / nh);
    drawnW = Math.max(1, nw * scale);
    drawnH = Math.max(1, nh * scale);
  }

  const drawnLeft = bLeft + (bw - drawnW) * posX;
  const drawnTop = bTop + (bh - drawnH) * posY;

  const scaleX = sw / drawnW;
  const scaleY = sh / drawnH;
  const offsetX = (sLeft - drawnLeft) / drawnW;
  const offsetY = (sTop - drawnTop) / drawnH;

  return {
    drawnRect: { left: drawnLeft, top: drawnTop, width: drawnW, height: drawnH },
    uvTopDown: { offsetX, offsetY, scaleX, scaleY },
    uvWebglFlipY: {
      offsetX,
      offsetY: 1 - offsetY - scaleY,
      scaleX,
      scaleY
    }
  };
}
