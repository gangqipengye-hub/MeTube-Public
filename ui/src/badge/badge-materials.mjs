/**
 * Procedural PBR materials, studio lighting PMREM, surface normal textures, and
 * generation-isolated face/strap texture loading for ProfileBadgeRig.
 */

import * as THREE from 'three';

export const FINISH_PRESETS = {
  glossy: { roughness: 0.42, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06, foil: 0, anisotropy: 0 },
  matte: { roughness: 0.85, metalness: 0, clearcoat: 0, clearcoatRoughness: 0.6, foil: 0, anisotropy: 0 },
  holographic: { roughness: 0.3, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04, foil: 1, anisotropy: 0 },
  metallic: { roughness: 0.36, metalness: 0.75, clearcoat: 0.5, clearcoatRoughness: 0.18, foil: 0, anisotropy: 0.7 }
};

export const METAL_PRESETS = {
  silver: { color: '#d9dce2', roughness: 0.16 },
  gold: { color: '#e4b965', roughness: 0.2 },
  graphite: { color: '#4d4f55', roughness: 0.28 }
};

export const FACE_TEX_WIDTH = 1024;

function seededPrng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function parseCssColor(value, fallback = [1, 1, 1]) {
  const s = String(value || '').trim();
  const hex = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (hex) {
    const full = hex[1].length === 3 ? hex[1].replace(/./g, c => c + c) : hex[1];
    return [0, 2, 4].map(i => Number.parseInt(full.slice(i, i + 2), 16) / 255);
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(s);
  if (rgb) {
    return [0, 1, 2].map(i => Math.min(1, Math.max(0, (Number(rgb[i + 1]) || 0) / 255)));
  }
  return fallback;
}

const luminance = rgb => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
const toRgba = (rgb, a = 1) =>
  `rgba(${Math.round(rgb[0] * 255)}, ${Math.round(rgb[1] * 255)}, ${Math.round(rgb[2] * 255)}, ${a})`;

export function buildBadgeEnvironment(renderer) {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0.035, 0.035, 0.04);
  const panelGeom = new THREE.PlaneGeometry(1, 1);
  const panelMats = [];
  const addPanel = (intensity, position, scale, rotationZ = 0) => {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(intensity, intensity, intensity),
      side: THREE.DoubleSide
    });
    panelMats.push(mat);
    const mesh = new THREE.Mesh(panelGeom, mat);
    mesh.position.set(...position);
    mesh.scale.set(scale[0], scale[1], 1);
    mesh.lookAt(0, 0, 0);
    if (rotationZ) mesh.rotateZ(rotationZ);
    envScene.add(mesh);
  };
  let pmrem = null;
  try {
    addPanel(2.6, [0, 4.5, 8], [9, 4]);
    addPanel(6, [-5.5, 0.5, 7], [0.9, 14]);
    addPanel(4, [5, -0.5, 8], [0.6, 14]);
    addPanel(3.5, [0, -1, 9], [24, 0.35], Math.PI / 3);
    addPanel(2.5, [1, 2.5, 9], [24, 0.2], Math.PI / 3);
    addPanel(1.4, [0, 6, -6], [12, 4]);
    addPanel(0.5, [0, -7, 1], [16, 6]);
    addPanel(0.9, [8, 0, -2], [4, 10]);
    pmrem = new THREE.PMREMGenerator(renderer);
    return pmrem.fromScene(envScene, 0.035);
  } finally {
    try { pmrem?.dispose?.(); } catch {}
    try { panelGeom.dispose(); } catch {}
    panelMats.forEach(m => { try { m.dispose(); } catch {} });
  }
}

export function buildGrainNormalTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);
  const rand = seededPrng(7);
  const field = Float32Array.from({ length: size * size }, () => rand());
  const sampleH = (x, y) => {
    let sum = 0;
    for (let j = -1; j <= 1; j += 1) {
      for (let i = -1; i <= 1; i += 1) {
        sum += field[((y + j + size) % size) * size + ((x + i + size) % size)];
      }
    }
    return (sum / 9) * 1.6;
  };
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const nx = sampleH((x - 1 + size) % size, y) - sampleH((x + 1) % size, y);
      const ny = sampleH(x, (y - 1 + size) % size) - sampleH(x, (y + 1) % size);
      const len = Math.hypot(nx, ny, 1);
      const k = (y * size + x) * 4;
      img.data[k] = ((nx / len) * 0.5 + 0.5) * 255;
      img.data[k + 1] = ((ny / len) * 0.5 + 0.5) * 255;
      img.data[k + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      img.data[k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 7);
  return tex;
}

export function buildWeaveNormalTexture() {
  const size = 128;
  const threads = 8;
  const rand = seededPrng(19);
  const fiber = Float32Array.from({ length: size * size }, () => rand());
  const arch = f => Math.sqrt(Math.max(0, 1 - 4 * f * f));
  const sampleH = (x, y) => {
    const px = ((x % size) + size) % size;
    const py = ((y % size) + size) % size;
    const u = (px / size) * threads;
    const v = (py / size) * threads;
    const cu = Math.floor(u);
    const cv = Math.floor(v);
    const fu = u - cu - 0.5;
    const fv = v - cv - 0.5;
    const lift = (cu + cv) % 2 === 0;
    const warp = arch(fu) * (0.55 + 0.45 * Math.cos(fv * Math.PI * (lift ? 1 : 0.6)));
    const weft = arch(fv) * (0.55 + 0.45 * Math.cos(fu * Math.PI * (lift ? 0.6 : 1)));
    return (lift ? Math.max(warp, weft * 0.7) : Math.max(weft, warp * 0.7)) + fiber[py * size + px] * 0.08;
  };
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const nx = (sampleH(x - 1, y) - sampleH(x + 1, y)) * 1.6;
      const ny = (sampleH(x, y - 1) - sampleH(x, y + 1)) * 1.6;
      const len = Math.hypot(nx, ny, 1);
      const k = (y * size + x) * 4;
      data[k] = ((nx / len) * 0.5 + 0.5) * 255;
      data[k + 1] = ((ny / len) * 0.5 + 0.5) * 255;
      data[k + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      data[k + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export function paintFaceCanvas(canvas, image, color, fit) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  ctx.fillStyle = toRgba(color);
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (image) {
    const scale = (fit === 'contain' ? Math.min : Math.max)(canvas.width / image.width, canvas.height / image.height);
    const w = image.width * scale;
    const h = image.height * scale;
    ctx.drawImage(image, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
  }
  return true;
}

export function paintStrapCanvas(canvas, image, color) {
  const across = 192;
  const along = image ? Math.max(64, Math.round((image.width / image.height) * across)) : across * 2;
  canvas.width = across;
  canvas.height = along;
  const ctx = canvas.getContext('2d');
  if (!ctx) return along / across;
  ctx.fillStyle = toRgba(color);
  ctx.fillRect(0, 0, across, along);
  if (image) {
    ctx.save();
    ctx.translate(across, 0);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(image, 0, 0, along, across);
    ctx.restore();
    return along / across;
  }
  const ink = luminance(color) > 0.5 ? [0, 0, 0] : [1, 1, 1];
  ctx.fillStyle = toRgba(ink, 0.05);
  for (let y = 0; y < along; y += 4) ctx.fillRect(0, y, across, 1);
  ctx.fillStyle = toRgba(ink, 0.2);
  for (let y = 0; y < along; y += 14) {
    ctx.fillRect(across * 0.075, y, 2, 8);
    ctx.fillRect(across * 0.925 - 2, y, 2, 8);
  }
  return along / across;
}

export function loadImageAsset(url) {
  if (!url) return Promise.resolve({ ok: true, image: null });
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve({ ok: true, image: img });
    img.onerror = () => resolve({ ok: false, image: null });
    img.src = url;
  });
}

export function makeCanvasTexture(canvas, anisotropy) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}
