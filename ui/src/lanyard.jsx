import { Component, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import ProfileBadgeRig, { INTRO_TILT } from './badge/ProfileBadgeRig';

const FACE_W = 1024;
const FACE_H = 1440;
const C = {
  bg: '#06070a',
  ink: '#f3eff6',
  muted: '#908c98',
  red: '#ff2b3d',
  cyan: '#47e0d0',
  line: 'rgba(160, 176, 198, .22)'
};

const roots = new Map();
let mountSequence = 0;

class BadgeBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error) { this.props.onError?.(error); }
  render() { return this.state.failed ? null : this.props.children; }
}

function webglAvailable() {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

function fontsReady() {
  if (!document.fonts?.ready) return Promise.resolve();
  return new Promise(resolve => {
    const timer = setTimeout(resolve, 800);
    document.fonts.ready.then(() => { clearTimeout(timer); resolve(); }, () => { clearTimeout(timer); resolve(); });
  });
}

function faceCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = FACE_W;
  canvas.height = FACE_H;
  return canvas;
}

function rounded(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function label(ctx, text, x, y, size, color = C.muted, options = {}) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.font = options.font || `500 ${size}px "Noto Sans SC", "Microsoft YaHei", sans-serif`;
  ctx.textAlign = options.align || 'left';
  ctx.textBaseline = options.baseline || 'alphabetic';
  if ('letterSpacing' in ctx) ctx.letterSpacing = options.spacing || '0px';
  ctx.fillText(text, x, y);
  ctx.restore();
}

function fitLabel(ctx, text, x, y, maxWidth, size, color, weight = 700) {
  let current = size;
  do {
    ctx.font = `${weight} ${current}px "Noto Sans SC", "Microsoft YaHei", sans-serif`;
    if (ctx.measureText(text).width <= maxWidth) break;
    current -= 4;
  } while (current > 26);
  label(ctx, text, x, y, current, color, { font: `${weight} ${current}px "Noto Sans SC", "Microsoft YaHei", sans-serif`, align: 'center' });
}

function fitLabelLeft(ctx, text, x, y, maxWidth, size, color) {
  let current = size;
  do {
    ctx.font = `600 ${current}px "Noto Sans SC", "Microsoft YaHei", sans-serif`;
    if (ctx.measureText(text).width <= maxWidth) break;
    current -= 2;
  } while (current > 20);
  label(ctx, text, x, y, current, color, { font: `600 ${current}px "Noto Sans SC", "Microsoft YaHei", sans-serif` });
}

function drawBase(ctx, accent) {
  const bg = ctx.createLinearGradient(0, 0, FACE_W, FACE_H);
  bg.addColorStop(0, '#040509');
  bg.addColorStop(0.55, '#080a10');
  bg.addColorStop(1, '#0b0710');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, FACE_W, FACE_H);

  const redGlow = ctx.createRadialGradient(120, 60, 0, 120, 60, 680);
  redGlow.addColorStop(0, 'rgba(255, 43, 61, .22)');
  redGlow.addColorStop(1, 'rgba(255, 43, 61, 0)');
  ctx.fillStyle = redGlow;
  ctx.fillRect(0, 0, FACE_W, FACE_H);

  const cyanGlow = ctx.createRadialGradient(FACE_W - 60, FACE_H - 120, 0, FACE_W - 60, FACE_H - 120, 760);
  cyanGlow.addColorStop(0, 'rgba(71, 224, 208, .16)');
  cyanGlow.addColorStop(1, 'rgba(71, 224, 208, 0)');
  ctx.fillStyle = cyanGlow;
  ctx.fillRect(0, 0, FACE_W, FACE_H);

  ctx.strokeStyle = 'rgba(71, 224, 208, .07)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= FACE_W; x += 64) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, FACE_H); ctx.stroke(); }
  for (let y = 0; y <= FACE_H; y += 64) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(FACE_W, y); ctx.stroke(); }

  ctx.save();
  ctx.globalAlpha = 0.12;
  ctx.translate(180, 0);
  ctx.rotate(-0.32);
  ctx.fillStyle = C.red;
  ctx.fillRect(0, -220, 46, FACE_H + 500);
  ctx.fillStyle = C.cyan;
  ctx.fillRect(88, -220, 14, FACE_H + 500);
  ctx.fillRect(128, -220, 5, FACE_H + 500);
  ctx.restore();

  ctx.fillStyle = 'rgba(255, 255, 255, .016)';
  for (let y = 0; y < FACE_H; y += 6) ctx.fillRect(0, y, FACE_W, 1);

  ctx.strokeStyle = 'rgba(150, 164, 184, .3)';
  ctx.lineWidth = 2;
  ctx.strokeRect(38, 38, FACE_W - 76, FACE_H - 76);

  ctx.strokeStyle = accent;
  ctx.lineWidth = 5;
  const corners = [[38, 38, 1, 1], [FACE_W - 38, 38, -1, 1], [38, FACE_H - 38, 1, -1], [FACE_W - 38, FACE_H - 38, -1, -1]];
  for (const [x, y, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(x + dx * 82, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + dy * 82);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(6, 7, 10, .72)';
  rounded(ctx, 72, 68, 390, 98, 8);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 43, 61, .4)';
  ctx.lineWidth = 2;
  rounded(ctx, 72, 68, 390, 98, 8);
  ctx.stroke();
  ctx.fillStyle = C.red;
  rounded(ctx, 72, 68, 12, 98, 4);
  ctx.fill();
  label(ctx, 'METUBE', 112, 122, 48, C.ink, { font: '400 48px "Titan One", "Noto Sans SC", sans-serif', spacing: '2px' });
  label(ctx, '本地媒体库', 114, 150, 19, C.muted, { font: '500 19px "Noto Sans SC", sans-serif', spacing: '3px' });

  label(ctx, '账号卡', FACE_W - 72, 112, 26, C.cyan, { font: '600 26px "Noto Sans SC", sans-serif', align: 'right', spacing: '3px' });
  label(ctx, '仅本机可见', FACE_W - 72, 146, 19, C.muted, { font: '500 19px "Noto Sans SC", sans-serif', align: 'right', spacing: '2px' });

  ctx.strokeStyle = C.line;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(72, 206);
  ctx.lineTo(FACE_W - 72, 206);
  ctx.stroke();
}

function drawBarcode(ctx, x, y, width, height) {
  ctx.save();
  let cursor = x;
  let seed = 17;
  while (cursor < x + width) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    const bar = 2 + (seed % 4);
    ctx.fillStyle = 'rgba(243, 239, 246, .55)';
    ctx.fillRect(cursor, y, bar, height);
    cursor += bar + 4 + (seed % 3);
  }
  ctx.restore();
}

function buildFront(data) {
  const canvas = faceCanvas();
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  drawBase(ctx, C.cyan);

  const initial = String(data.initial || 'M').slice(0, 1).toUpperCase();
  const name = String(data.username || 'MeTube');
  const role = data.role === 'ADMIN' ? '管理员' : '普通用户';
  const joined = String(data.created || '').slice(0, 10) || '本机账号';
  const passId = `MT-${String(data.id ?? '0000').padStart(4, '0')}`;

  label(ctx, '账号信息', 72, 268, 22, C.cyan, { font: '500 22px "Noto Sans SC", sans-serif', spacing: '3px' });

  const cx = FACE_W / 2;
  ctx.save();
  ctx.shadowColor = 'rgba(71, 224, 208, .45)';
  ctx.shadowBlur = 42;
  ctx.fillStyle = 'rgba(71, 224, 208, .08)';
  ctx.beginPath();
  ctx.arc(cx, 486, 138, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = C.cyan;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, 486, 138, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 43, 61, .55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, 486, 118, -1.1, 0.6);
  ctx.stroke();
  label(ctx, initial, cx, 486, 132, C.ink, { font: '400 132px "Titan One", "Noto Sans SC", sans-serif', align: 'center', baseline: 'middle' });

  fitLabel(ctx, name, cx, 742, 800, 64, C.ink);
  label(ctx, role, cx, 800, 26, C.cyan, { align: 'center', spacing: '2px' });

  ctx.strokeStyle = C.line;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(160, 852);
  ctx.lineTo(FACE_W - 160, 852);
  ctx.stroke();

  label(ctx, '用户名', 168, 922, 20, C.muted, { font: '500 20px "Noto Sans SC", sans-serif', spacing: '2px' });
  fitLabelLeft(ctx, name, 168, 970, 620, 38, C.ink);
  label(ctx, '加入时间', 168, 1052, 20, C.muted, { font: '500 20px "Noto Sans SC", sans-serif', spacing: '2px' });
  label(ctx, joined, 168, 1098, 34, C.ink, { font: '400 34px "Titan One", "Noto Sans SC", sans-serif' });
  label(ctx, '账号编号', 600, 1052, 20, C.muted, { font: '500 20px "Noto Sans SC", sans-serif', spacing: '2px' });
  label(ctx, passId, 600, 1098, 34, C.ink, { font: '400 34px "Titan One", "Noto Sans SC", sans-serif' });

  ctx.fillStyle = 'rgba(71, 224, 208, .05)';
  rounded(ctx, 72, 1196, FACE_W - 144, 86, 8);
  ctx.fill();
  drawBarcode(ctx, 100, 1216, 360, 46);
  label(ctx, '上传、收藏、看过', FACE_W - 104, 1240, 19, C.ink, { font: '500 19px "Noto Sans SC", sans-serif', align: 'right', spacing: '1px' });
  label(ctx, '都记在这个账号里', FACE_W - 104, 1266, 17, C.muted, { font: '500 17px "Noto Sans SC", sans-serif', align: 'right', spacing: '1px' });

  label(ctx, '轻点或拨动，翻到背面', cx, 1352, 20, C.muted, { align: 'center', spacing: '1px' });

  ctx.fillStyle = C.red;
  ctx.fillRect(72, FACE_H - 46, 150, 4);
  ctx.fillStyle = C.cyan;
  ctx.fillRect(232, FACE_H - 46, 60, 4);
  return canvas.toDataURL('image/jpeg', 0.92);
}

function buildBack(data) {
  const canvas = faceCanvas();
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  drawBase(ctx, C.red);

  label(ctx, '收藏统计', 72, 278, 40, C.ink, { font: '700 40px "Noto Sans SC", sans-serif', spacing: '3px' });
  label(ctx, '这个账号的上传、收藏和观看记录', 72, 322, 22, C.muted);
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(72, 364);
  ctx.lineTo(FACE_W - 72, 364);
  ctx.stroke();

  const stats = [
    ['上传的视频', data.stats?.uploads ?? 0],
    ['收藏的视频', data.stats?.favorites ?? 0],
    ['看过的视频', data.stats?.history ?? 0],
    ['播放列表', data.stats?.playlists ?? 0]
  ];
  const positions = [[96, 470], [560, 470], [96, 810], [560, 810]];
  stats.forEach(([title, value], index) => {
    const [x, y] = positions[index];
    ctx.fillStyle = 'rgba(255, 255, 255, .025)';
    rounded(ctx, x, y - 62, 368, 260, 10);
    ctx.fill();
    ctx.strokeStyle = index % 2 ? 'rgba(255, 43, 61, .38)' : 'rgba(71, 224, 208, .38)';
    ctx.lineWidth = 2;
    rounded(ctx, x, y - 62, 368, 260, 10);
    ctx.stroke();
    ctx.fillStyle = index % 2 ? C.red : C.cyan;
    ctx.fillRect(x + 24, y - 62, 48, 3);
    label(ctx, String(Math.max(0, Number(value) || 0)), x + 28, y + 104, 108, C.ink, { font: '400 108px "Titan One", "Noto Sans SC", sans-serif' });
    label(ctx, title, x + 30, y + 158, 30, C.ink);
  });

  label(ctx, `属于 ${String(data.username || 'MeTube')}，数据来自当前账号`, 72, 1130, 22, C.muted);
  drawBarcode(ctx, 72, 1176, 420, 40);
  label(ctx, 'MeTube 本地媒体库', FACE_W - 72, 1206, 18, C.cyan, { font: '500 18px "Noto Sans SC", sans-serif', align: 'right', spacing: '2px' });
  label(ctx, '轻点或拨动，翻回正面', FACE_W / 2, 1352, 20, C.muted, { align: 'center' });

  ctx.fillStyle = C.cyan;
  ctx.fillRect(72, FACE_H - 46, 150, 4);
  ctx.fillStyle = C.red;
  ctx.fillRect(232, FACE_H - 46, 60, 4);
  return canvas.toDataURL('image/jpeg', 0.92);
}

function buildFaces(data) {
  return { front: buildFront(data), back: buildBack(data) };
}

function payloadKey(data = {}) {
  const s = data.stats || {};
  return `${data.id ?? ''}|${data.username ?? ''}|${data.role ?? ''}|${data.created ?? ''}|${s.uploads ?? 0}|${s.favorites ?? 0}|${s.history ?? 0}|${s.playlists ?? 0}`;
}

function buildSummary(data = {}) {
  const name = String(data.username || 'MeTube');
  const role = data.role === 'ADMIN' ? '管理员' : '普通用户';
  const s = data.stats || {};
  return `账号 ${name}（${role}），上传 ${Math.max(0, Number(s.uploads) || 0)}，收藏 ${Math.max(0, Number(s.favorites) || 0)}，看过 ${Math.max(0, Number(s.history) || 0)}，列表 ${Math.max(0, Number(s.playlists) || 0)}`;
}

function disposeRecord(host, record, nextState = 'disposed') {
  if (!record || record.state === 'disposed' || record.state === 'cancelled') return;
  record.state = nextState;
  record.settleTakeover?.(false);
  if (roots.get(host) === record) {
    roots.delete(host);
  }
  try { record.root?.unmount(); } catch {}
  record.root = null;
  if (host && record.ownsDom) {
    try { host.innerHTML = ''; } catch {}
  }
}

const failed = (error, host, record, options) => {
  if (!record || record.state === 'failed' || record.state === 'cancelled' || record.state === 'disposed') return;
  record.state = 'failed';
  record.settleTakeover?.(false);
  // L-R02: only clear DOM and notify fallback if this exact record still owns the host.
  queueMicrotask(() => {
    try { record.root?.unmount(); } catch {}
    record.root = null;
    if (roots.get(host) !== record) return;
    roots.delete(host);
    if (host.isConnected) host.innerHTML = '';
    options?.onFallback?.(error);
  });
};

function mount(host, data, options = {}) {
  if (!host || !host.isConnected) return Promise.resolve(false);

  const key = payloadKey(data);
  const existing = roots.get(host);
  if (existing) {
    // L-R01: Coalesce concurrent mount() calls on the same host with identical payload.
    if ((existing.state === 'pending' || existing.state === 'initializing') && existing.payloadKey === key && existing.promise) {
      return existing.promise;
    }
    if (existing.state === 'ready' && existing.payloadKey === key) {
      return Promise.resolve(true);
    }
    disposeRecord(host, existing, 'cancelled');
  }

  const generation = ++mountSequence;
  const controllerRef = createRef();
  let resolveTakeover = null;
  const takeoverPromise = new Promise(resolve => {
    resolveTakeover = resolve;
  });

  const record = {
    generation,
    payloadKey: key,
    state: 'pending',
    root: null,
    ownsDom: true,
    controllerRef,
    settleTakeover: value => {
      if (!resolveTakeover) return;
      const done = resolveTakeover;
      resolveTakeover = null;
      done(Boolean(value));
    },
    promise: null
  };

  const runMount = async () => {
    const isCurrent = () => roots.get(host) === record && (record.state === 'pending' || record.state === 'initializing') && host.isConnected;

    if (!webglAvailable()) {
      disposeRecord(host, record, 'disposed');
      return false;
    }

    await fontsReady();
    if (!isCurrent()) {
      disposeRecord(host, record, 'cancelled');
      return false;
    }

    let faces;
    try {
      faces = buildFaces(data || {});
    } catch (error) {
      console.warn('MeTube ProfileBadgeRig faces:', error);
      disposeRecord(host, record, 'failed');
      return false;
    }
    if (!faces.front || !faces.back || !isCurrent()) {
      disposeRecord(host, record, 'cancelled');
      return false;
    }

    record.state = 'initializing';
    const root = createRoot(host);
    record.root = root;
    let initError = null;

    try {
      flushSync(() => root.render(
        <BadgeBoundary onError={error => failed(error, host, record, options)}>
          <ProfileBadgeRig
            frontImage={faces.front}
            backImage={faces.back}
            imageFit="cover"
            cardColor="#0a0c12"
            orientation="portrait"
            finish="glossy"
            size={0.66}
            anchor="center"
            strapLength={0.52}
            strapColor="#10141c"
            strapWidth={0.62}
            metal="graphite"
            cornerRadius={0.22}
            gravity={1}
            damping={0.55}
            elasticity={0.55}
            breeze={0.25}
            interactive
            intro
            accountSummary={buildSummary(data)}
            controllerRef={controllerRef}
            onFirstFrameReady={() => record.settleTakeover(true)}
            onFallback={err => {
              initError = err;
              if (record.state === 'ready') {
                failed(err, host, record, options);
              } else {
                record.settleTakeover(false);
              }
            }}
          />
        </BadgeBoundary>
      ));
    } catch (error) {
      failed(error, host, record, options);
      return false;
    }

    const firstFrameOk = await Promise.race([
      takeoverPromise,
      new Promise(resolve => setTimeout(() => resolve(false), 6000))
    ]);

    if (!isCurrent() || !firstFrameOk) {
      if (roots.get(host) === record && record.state !== 'failed') {
        failed(initError || new Error('WebGL first frame unavailable'), host, record, options);
      }
      return false;
    }

    const canvas = host.querySelector('canvas.lanyard-canvas');
    if (!canvas) {
      failed(new Error('WebGL canvas unavailable'), host, record, options);
      return false;
    }

    record.state = 'ready';
    return true;
  };

  // Register BEFORE any await so concurrent mount() or unmount() sees the active record synchronously.
  roots.set(host, record);
  record.promise = runMount();
  return record.promise;
}

function unmount(host) {
  const record = roots.get(host);
  if (!record) {
    if (host) host.innerHTML = '';
    return;
  }
  disposeRecord(host, record, 'disposed');
}

function flip(host) {
  const target = host ? roots.get(host) : [...roots.values()][0];
  if (!target || target.state !== 'ready') return false;
  return Boolean(target.controllerRef?.current?.flip?.());
}

function getDiagnostics(host) {
  const target = host ? roots.get(host) : [...roots.values()][0];
  if (!target) {
    return {
      mounted: false,
      mountState: 'unmounted',
      generation: 0,
      state: 'unmounted',
      flipped: false,
      activeFrameCount: 0,
      drawCount: 0,
      skippedDrawCount: 0,
      substeps: 0,
      grabActive: false,
      contextLost: false
    };
  }
  const rigDiag = target.controllerRef?.current?.getDiagnostics?.() || {};
  return {
    mounted: target.state === 'ready' || target.state === 'initializing',
    mountState: target.state,
    generation: target.generation,
    state: rigDiag.state || target.state,
    flipped: Boolean(rigDiag.flipped),
    activeFrameCount: rigDiag.activeFrameCount || 0,
    drawCount: rigDiag.drawCount || 0,
    skippedDrawCount: rigDiag.skippedDrawCount || 0,
    substeps: rigDiag.substeps || 0,
    grabActive: Boolean(rigDiag.grabActive),
    contextLost: Boolean(rigDiag.contextLost)
  };
}

window.meTubeProfileLanyard = {
  mount,
  unmount,
  webglAvailable,
  introTilt: INTRO_TILT,
  flip,
  getDiagnostics
};
