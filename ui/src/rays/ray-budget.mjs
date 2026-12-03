/**
 * Strict DPR and pixel-budget sizing for CinematicLightField.
 * Guarantees final integer canvas dimensions never exceed 400,000 pixels.
 */

export const PIXEL_BUDGET = 400_000;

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
 * Computes bounded canvas dimensions (width * height <= maxPixelBudget)
 * alongside effective DPR and sampling scale matching lighting density.
 */
export function computeRayBudget({
  width,
  height,
  devicePixelRatio = 1,
  maxDevicePixelRatio = 2,
  density = 1,
  sharpness = 0.35,
  noiseAmount = 0,
  maxPixelBudget = PIXEL_BUDGET,
  maxDimension = 4096
} = {}) {
  const cssWidth = clamp(sanitizeFinite(width, 0), 0, sanitizePositive(maxDimension, 4096, 1));
  const cssHeight = clamp(sanitizeFinite(height, 0), 0, sanitizePositive(maxDimension, 4096, 1));
  const budget = Math.max(1, Math.floor(sanitizePositive(maxPixelBudget, PIXEL_BUDGET, 1)));

  if (cssWidth < 1 || cssHeight < 1) {
    return {
      cssWidth: 0,
      cssHeight: 0,
      pixelWidth: 0,
      pixelHeight: 0,
      pixelCount: 0,
      effectiveDpr: 0,
      samplingScale: 0
    };
  }

  const dpr = sanitizePositive(devicePixelRatio, 1, 0.25);
  const maxRatio = clamp(sanitizePositive(maxDevicePixelRatio, 2, 0.25), 0.25, 3);
  const safeDensity = clamp(sanitizeFinite(density, 1), 0.1, 6);
  const safeSharpness = clamp(sanitizeFinite(sharpness, 0.35), 0, 1);
  const safeNoise = clamp(sanitizeFinite(noiseAmount, 0), 0, 1);

  const detail = safeDensity * (0.35 + 0.65 * safeSharpness);
  const samplingScale = Math.max(clamp(0.35 + 0.3 * detail, 0.5, 2), safeNoise > 0 ? 1 : 0);
  const budgetRatio = Math.sqrt(budget / (cssWidth * cssHeight));
  const effectiveDpr = Math.min(dpr, maxRatio, samplingScale, budgetRatio);

  let pixelWidth = Math.max(1, Math.floor(cssWidth * effectiveDpr));
  let pixelHeight = Math.max(1, Math.floor(cssHeight * effectiveDpr));

  if (pixelWidth * pixelHeight > budget) {
    const shrink = Math.sqrt(budget / (pixelWidth * pixelHeight));
    pixelWidth = Math.max(1, Math.floor(pixelWidth * shrink));
    pixelHeight = Math.max(1, Math.floor(pixelHeight * shrink));
  }
  while (pixelWidth * pixelHeight > budget && Math.max(pixelWidth, pixelHeight) > 1) {
    if (pixelWidth >= pixelHeight) pixelWidth -= 1;
    else pixelHeight -= 1;
  }

  return {
    cssWidth,
    cssHeight,
    pixelWidth,
    pixelHeight,
    pixelCount: pixelWidth * pixelHeight,
    effectiveDpr: pixelWidth / cssWidth,
    samplingScale
  };
}
