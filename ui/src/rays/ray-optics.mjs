/**
 * Independent analytical volumetric light field optics and parameter normalization.
 * Uses angular beam fan, radial distance falloff, harmonic beam modulation, and mist scattering.
 */

import { clamp, sanitizeFinite, sanitizePositive } from './ray-budget.mjs';

export const RAY_ORIGINS = {
  'top-left': { anchor: [0, -0.2], dir: [0, 1] },
  'top-center': { anchor: [0.5, -0.2], dir: [0, 1] },
  'top-right': { anchor: [1, -0.2], dir: [0, 1] },
  left: { anchor: [-0.2, 0.5], dir: [1, 0] },
  right: { anchor: [1.2, 0.5], dir: [-1, 0] },
  'bottom-left': { anchor: [0, 1.2], dir: [0, -1] },
  'bottom-center': { anchor: [0.5, 1.2], dir: [0, -1] },
  'bottom-right': { anchor: [1, 1.2], dir: [0, -1] }
};

export function parseRayColor(value) {
  const text = String(value || '').trim();
  const hex = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text);
  if (hex) {
    const full = hex[1].length === 3 ? hex[1].replace(/./g, d => d + d) : hex[1];
    return [0, 2, 4].map(i => Number.parseInt(full.slice(i, i + 2), 16) / 255);
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(text);
  if (rgb) {
    return [rgb[1], rgb[2], rgb[3]].map(c => clamp(sanitizeFinite(c, 255) / 255, 0, 1));
  }
  return [1, 1, 1];
}

export function normalizeLightFieldConfig(raw = {}) {
  const originKey = Object.hasOwn(RAY_ORIGINS, raw.raysOrigin) ? raw.raysOrigin : 'top-center';
  return {
    originKey,
    origin: RAY_ORIGINS[originKey],
    color: parseRayColor(raw.raysColor ?? '#ffffff'),
    speed: Math.max(0, sanitizeFinite(raw.raysSpeed, 1)),
    spread: sanitizePositive(raw.lightSpread, 0.5, 0.005),
    length: sanitizePositive(raw.rayLength, 3, 0.05),
    density: clamp(sanitizeFinite(raw.rayDensity, 1), 0.1, 6),
    tiltRad: (clamp(sanitizeFinite(raw.tilt, 0), -90, 90) * Math.PI) / 180,
    sharpness: clamp(sanitizeFinite(raw.raySharpness, 0.35), 0, 1),
    glow: Math.max(0, sanitizeFinite(raw.glow, 0.6)),
    haze: clamp(sanitizeFinite(raw.haze, 0.25), 0, 1),
    atmosphere: clamp(sanitizeFinite(raw.atmosphere, 1), 0, 1),
    intensity: Math.max(0, sanitizeFinite(raw.intensity, 1)),
    pulsating: Boolean(raw.pulsating),
    fade: sanitizePositive(raw.fadeDistance, 1, 0.05),
    saturation: Math.max(0, sanitizeFinite(raw.saturation, 1)),
    followMouse: raw.followMouse !== false,
    mouseInfluence: clamp(sanitizeFinite(raw.mouseInfluence, 0.1), 0, 1),
    cursorShadow: Boolean(raw.cursorShadow),
    clickPulse: Boolean(raw.clickPulse),
    noiseAmount: clamp(sanitizeFinite(raw.noiseAmount, 0), 0, 1),
    distortion: sanitizeFinite(raw.distortion, 0),
    intro: raw.intro !== false,
    lightMode: Boolean(raw.lightMode),
    opacity: clamp(sanitizeFinite(raw.opacity, 1), 0, 1),
    maxDevicePixelRatio: clamp(sanitizePositive(raw.maxDevicePixelRatio, 2, 0.25), 0.5, 3)
  };
}

/**
 * Produces a stable string signature of visual props so unrelated parent React renders
 * do not unnecessarily re-extend the 3800ms active window (B18).
 */
export function computeConfigWakeSignature(cfg) {
  return [
    cfg.originKey,
    cfg.color.map(c => c.toFixed(3)).join(','),
    cfg.speed.toFixed(3),
    cfg.spread.toFixed(3),
    cfg.length.toFixed(3),
    cfg.density.toFixed(3),
    cfg.tiltRad.toFixed(4),
    cfg.sharpness.toFixed(3),
    cfg.glow.toFixed(3),
    cfg.haze.toFixed(3),
    cfg.atmosphere.toFixed(3),
    cfg.intensity.toFixed(3),
    cfg.pulsating ? 1 : 0,
    cfg.fade.toFixed(3),
    cfg.saturation.toFixed(3),
    cfg.followMouse ? 1 : 0,
    cfg.mouseInfluence.toFixed(3),
    cfg.cursorShadow ? 1 : 0,
    cfg.clickPulse ? 1 : 0,
    cfg.noiseAmount.toFixed(3),
    cfg.distortion.toFixed(3),
    cfg.intro ? 1 : 0,
    cfg.lightMode ? 1 : 0,
    cfg.opacity.toFixed(3),
    cfg.maxDevicePixelRatio.toFixed(3)
  ].join('|');
}

/**
 * Computes pixel-space emitter position and unit beam direction after tilt and mouse aim.
 */
export function computeSourceAndAim({
  width,
  height,
  origin = RAY_ORIGINS['top-center'],
  tiltRad = 0,
  aimX = 0.5,
  aimY = 0.5,
  followMouse = true,
  mouseInfluence = 0.1
} = {}) {
  const w = Math.max(1, sanitizeFinite(width, 1));
  const h = Math.max(1, sanitizeFinite(height, 1));
  const sourceX = origin.anchor[0] * w;
  const sourceY = origin.anchor[1] * h;

  const cos = Math.cos(tiltRad);
  const sin = Math.sin(tiltRad);
  let dirX = origin.dir[0] * cos - origin.dir[1] * sin;
  let dirY = origin.dir[0] * sin + origin.dir[1] * cos;

  if (followMouse && mouseInfluence > 0) {
    const mx = aimX * w - sourceX;
    const my = aimY * h - sourceY;
    const ml = Math.hypot(mx, my) || 1;
    const bx = dirX + (mx / ml - dirX) * mouseInfluence;
    const by = dirY + (my / ml - dirY) * mouseInfluence;
    const bl = Math.hypot(bx, by) || 1;
    dirX = bx / bl;
    dirY = by / bl;
  }

  return { sourceX, sourceY, dirX, dirY };
}

/**
 * Pure reference evaluator matching the WebGL analytical volumetric optical model:
 * I(r, theta, t) = I0 * A(r) * F(theta) * B(theta, t) + H(r, theta, t).
 */
export function evaluateLightFieldSample(px, py, cfg, { width = 1000, height = 600, time = 0, aimX = 0.5, aimY = 0.5 } = {}) {
  const { sourceX, sourceY, dirX, dirY } = computeSourceAndAim({
    width,
    height,
    origin: cfg.origin,
    tiltRad: cfg.tiltRad,
    aimX,
    aimY,
    followMouse: cfg.followMouse,
    mouseInfluence: cfg.mouseInfluence
  });
  const dx = px - sourceX;
  const dy = py - sourceY;
  const r = Math.hypot(dx, dy);
  const ux = r > 1e-4 ? dx / r : dirX;
  const uy = r > 1e-4 ? dy / r : dirY;
  const cosTheta = clamp(ux * dirX + uy * dirY, -1, 1);
  const theta = Math.atan2(ux * dirY - uy * dirX, cosTheta);
  const reach = Math.max(width, height, 1);
  const depth = r / reach;

  // A(r): radial falloff
  const lenFall = clamp(1 - r / (reach * cfg.length), 0, 1);
  const fadeFall = clamp(1 - r / (reach * cfg.fade), 0.45, 1);
  const aTerm = lenFall * fadeFall * (0.4 + 0.6 * Math.exp(-depth * 1.15));

  // F(theta): angular fan envelope
  const lobe = Math.pow(Math.max(cosTheta, 0), 1 / Math.max(cfg.spread, 0.05));

  // B(theta, t): harmonic optical ribbons
  const bFreqA = theta * 19.5 * cfg.density + time * 1.35;
  const bFreqB = -theta * 11.2 * cfg.density + time * 0.95;
  const wave = clamp(0.62 + 0.22 * Math.sin(bFreqA) + 0.16 * Math.cos(bFreqB), 0.05, 1);
  const ribbon = Math.pow(wave, 1 + cfg.sharpness * 1.1);

  // H(r, theta, t): radial emitter corona & ambient haze
  const corona = Math.exp(-depth * depth * 7.5) * 0.8 + Math.exp(-depth * 2.8) * 0.24;
  const hazeTerm = (cfg.glow * corona + cfg.haze * Math.exp(-depth * 1.65) * 0.35 + cfg.atmosphere * 0.12 * Math.exp(-depth * 0.9))
    * Math.max(0, (cosTheta + 0.35) / 1.35);

  const scalar = clamp((cfg.intensity * aTerm * lobe * ribbon + hazeTerm) * cfg.opacity, 0, 1.5);
  return scalar;
}
