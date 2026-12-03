/**
 * Pure SDF glass optics field computation and deterministic RGBA PNG encoder.
 * Generates independent displacement fields and unified shader/filter parameters.
 */

import {
  clamp,
  inwardEdgeNormal,
  inwardRimAttenuation,
  normalizeGlassConfig,
  sanitizeFinite,
  signedDistanceRoundedRect
} from './glass-geometry.mjs';

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function adler32(bytes) {
  let a = 1;
  let b = 0;
  const MOD = 65521;
  for (let i = 0; i < bytes.length; i += 1) {
    a = (a + bytes[i]) % MOD;
    b = (b + a) % MOD;
  }
  return ((b << 16) | a) >>> 0;
}

function writeU32BE(buf, offset, value) {
  buf[offset] = (value >>> 24) & 0xff;
  buf[offset + 1] = (value >>> 16) & 0xff;
  buf[offset + 2] = (value >>> 8) & 0xff;
  buf[offset + 3] = value & 0xff;
}

function makePngChunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  writeU32BE(out, 0, data.length);
  for (let i = 0; i < 4; i += 1) {
    out[4 + i] = type.charCodeAt(i);
  }
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  writeU32BE(out, 8 + data.length, crc);
  return out;
}

function encodeBase64(bytes) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const step = 0x4000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + step, bytes.length)));
  }
  return btoa(binary);
}

/**
 * Encodes an RGBA pixel buffer (length === width * height * 4) into a deterministic
 * PNG Data URL using stored zlib deflate blocks (zero external dependencies).
 */
export function encodeRgbaPngDataUrl(width, height, rgba) {
  const w = Math.max(1, Math.floor(sanitizeFinite(width, 1)));
  const h = Math.max(1, Math.floor(sanitizeFinite(height, 1)));
  const expected = w * h * 4;
  if (!(rgba instanceof Uint8Array || rgba instanceof Uint8ClampedArray) || rgba.length !== expected) {
    throw new RangeError(`Expected RGBA length ${expected}, got ${rgba?.length}`);
  }

  const rowBytes = w * 4 + 1;
  const rawScanlines = new Uint8Array(rowBytes * h);
  for (let y = 0; y < h; y += 1) {
    const dstStart = y * rowBytes;
    const srcStart = y * w * 4;
    rawScanlines[dstStart] = 0;
    rawScanlines.set(rgba.subarray(srcStart, srcStart + w * 4), dstStart + 1);
  }

  const maxBlock = 65535;
  const blockCount = Math.max(1, Math.ceil(rawScanlines.length / maxBlock));
  const zlibOut = new Uint8Array(2 + rawScanlines.length + blockCount * 5 + 4);
  zlibOut[0] = 0x78;
  zlibOut[1] = 0x01;
  let zPos = 2;
  for (let i = 0; i < rawScanlines.length || i === 0; i += maxBlock) {
    const end = Math.min(rawScanlines.length, i + maxBlock);
    const len = end - i;
    const isFinal = end >= rawScanlines.length ? 1 : 0;
    zlibOut[zPos] = isFinal;
    zlibOut[zPos + 1] = len & 0xff;
    zlibOut[zPos + 2] = (len >>> 8) & 0xff;
    zlibOut[zPos + 3] = (~len) & 0xff;
    zlibOut[zPos + 4] = ((~len) >>> 8) & 0xff;
    zlibOut.set(rawScanlines.subarray(i, end), zPos + 5);
    zPos += 5 + len;
    if (len === 0) break;
  }
  writeU32BE(zlibOut, zPos, adler32(rawScanlines));

  const ihdr = new Uint8Array(13);
  writeU32BE(ihdr, 0, w);
  writeU32BE(ihdr, 4, h);
  ihdr[8] = 8;
  ihdr[9] = 6;

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdrChunk = makePngChunk('IHDR', ihdr);
  const idatChunk = makePngChunk('IDAT', zlibOut);
  const iendChunk = makePngChunk('IEND', new Uint8Array(0));

  const png = new Uint8Array(sig.length + ihdrChunk.length + idatChunk.length + iendChunk.length);
  let p = 0;
  png.set(sig, p); p += sig.length;
  png.set(ihdrChunk, p); p += ihdrChunk.length;
  png.set(idatChunk, p); p += idatChunk.length;
  png.set(iendChunk, p);

  return `data:image/png;base64,${encodeBase64(png)}`;
}

/**
 * Computes optical uniforms shared across SVG displacement and WebGL2 glass shaders.
 */
export function computeGlassOpticalParams(rawConfig = {}, width = 320, height = 52) {
  const cfg = normalizeGlassConfig(rawConfig);
  const minDim = Math.max(1, Math.min(sanitizeFinite(width, 320), sanitizeFinite(height, 52)));
  const rimWidthPx = clamp(minDim * cfg.borderWidth * 1.45, 2, minDim * 0.48);
  const edgeRadiusPx = clamp(cfg.borderRadius, 0, minDim * 0.5);
  return {
    ...cfg,
    rimWidthPx,
    edgeRadiusPx,
    refractionStrength: Math.abs(cfg.distortionScale) / 60,
    refractionSign: cfg.distortionScale < 0 ? -1 : 1,
    sheenOpacity: clamp(0.08 + cfg.opacity * 0.24, 0, 0.6),
    tintLuminance: clamp(cfg.brightness / 100, 0, 1)
  };
}

/**
 * Computes local inward optical displacement vector (dx, dy) in [-1, 1]^2 at point (px, py)
 * relative to the rounded-rectangle surface center.
 */
export function sampleRefractionVector(px, py, width, height, radius, rimWidthPx) {
  const sd = signedDistanceRoundedRect(px, py, width, height, radius);
  if (sd > 0) return { dx: 0, dy: 0, attenuation: 0, sd };
  const attenuation = inwardRimAttenuation(sd, rimWidthPx);
  if (attenuation <= 0) return { dx: 0, dy: 0, attenuation: 0, sd };
  const normal = inwardEdgeNormal(px, py, width, height, radius);
  return {
    dx: normal.x * attenuation,
    dy: normal.y * attenuation,
    attenuation,
    sd
  };
}

/**
 * Builds an independent rounded-rect SDF displacement RGBA buffer (midpoint 128 = zero shift).
 * Downsamples smoothly when the box exceeds maxMapSize so CPU work stays O(1) ms.
 */
export function buildDisplacementField({
  width = 320,
  height = 52,
  borderRadius = 20,
  borderWidth = 0.075,
  maxMapWidth = 192,
  maxMapHeight = 96
} = {}) {
  const boxW = Math.max(2, sanitizeFinite(width, 320));
  const boxH = Math.max(2, sanitizeFinite(height, 52));
  const scale = Math.min(1, maxMapWidth / boxW, maxMapHeight / boxH);
  const mapW = clamp(Math.round(boxW * scale), 16, maxMapWidth);
  const mapH = clamp(Math.round(boxH * scale), 12, maxMapHeight);
  const opts = computeGlassOpticalParams({ borderRadius, borderWidth }, boxW, boxH);
  const rgba = new Uint8ClampedArray(mapW * mapH * 4);

  for (let y = 0; y < mapH; y += 1) {
    const py = ((y + 0.5) / mapH - 0.5) * boxH;
    for (let x = 0; x < mapW; x += 1) {
      const px = ((x + 0.5) / mapW - 0.5) * boxW;
      const sample = sampleRefractionVector(px, py, boxW, boxH, opts.edgeRadiusPx, opts.rimWidthPx);
      const r = clamp(Math.round(128 + 127 * sample.dx), 0, 255);
      const b = clamp(Math.round(128 + 127 * sample.dy), 0, 255);
      const g = clamp(Math.round(128 + 64 * (sample.dx + sample.dy)), 0, 255);
      const idx = (y * mapW + x) * 4;
      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = 255;
    }
  }

  return { width: mapW, height: mapH, rgba };
}

const MAX_CACHE_ENTRIES = 24;
const FIELD_URI_CACHE = new Map();

/**
 * Generates or retrieves a cached deterministic PNG Data URL for SVG <feDisplacementMap>.
 */
export function createDisplacementMapDataUrl(params = {}) {
  const boxW = Math.round(clamp(sanitizeFinite(params.width, 320), 2, 4096));
  const boxH = Math.round(clamp(sanitizeFinite(params.height, 52), 2, 4096));
  const radius = Math.round(clamp(sanitizeFinite(params.borderRadius, 20), 0, 1000) * 10) / 10;
  const bw = Math.round(clamp(sanitizeFinite(params.borderWidth, 0.075), 0.005, 0.45) * 1000) / 1000;
  const key = `${boxW}x${boxH}:${radius}:${bw}`;

  const cached = FIELD_URI_CACHE.get(key);
  if (cached) {
    FIELD_URI_CACHE.delete(key);
    FIELD_URI_CACHE.set(key, cached);
    return cached;
  }

  const field = buildDisplacementField({ width: boxW, height: boxH, borderRadius: radius, borderWidth: bw });
  const dataUrl = encodeRgbaPngDataUrl(field.width, field.height, field.rgba);
  if (FIELD_URI_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = FIELD_URI_CACHE.keys().next().value;
    FIELD_URI_CACHE.delete(oldestKey);
  }
  FIELD_URI_CACHE.set(key, dataUrl);
  return dataUrl;
}
