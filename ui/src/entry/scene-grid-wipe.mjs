// MeTube scene-transition candidate. Driven by elapsed time, not frame count.
// A 22 x 22 logical canvas is sufficient; the consumer scales it with nearest-neighbor rendering.
const SIDE = 22;
const CELLS = SIDE * SIDE;
const COVER_MS = 340;
const REVEAL_MS = 340;
const TOTAL_MS = 1600;

function shuffledCells(random) {
 const cells = Array.from({length: CELLS}, (_, index) => index);
 for (let i = cells.length - 1; i > 0; i--) {
  const j = Math.min(i, Math.max(0, Math.floor(random() * (i + 1))));
  [cells[i], cells[j]] = [cells[j], cells[i]];
 }
 return cells;
}

/** Start one manual wipe. dispose() cancels without committing or invoking completion. */
export function startSceneGridWipe({canvas, onSwap, onFallback, onDone, getSwapState, isSwapReady, maxSwapWaitMs = 1200, random = Math.random,
 requestFrame = cb => requestAnimationFrame(cb), cancelFrame = id => cancelAnimationFrame(id),
 schedule = (cb, delay) => setTimeout(cb, delay), unschedule = id => clearTimeout(id),
 motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)'), visibility = globalThis.document}) {
 const resolveSwapState = getSwapState || (isSwapReady ? () => (isSwapReady() ? 'decoded' : 'pending') : () => 'decoded');
 let frame = null, timer = null, context = null, stopped = false, swapped = false, degraded = false;
 let started = null, coveredAt = null, revealedAt = null, covered = 0, revealed = 0;
 let coverOrder = null, revealOrder = null;
 function swap() { if (!swapped) { swapped = true; onSwap?.(); } }
 function degrade(reason) {
  if (!swapped) {
   swapped = true;
   degraded = true;
   onFallback?.(reason);
  }
 }
 function release() {
  if (frame !== null) cancelFrame(frame);
  if (timer !== null) unschedule(timer);
  frame = timer = null;
  motion?.removeEventListener?.('change', preferenceChanged);
  visibility?.removeEventListener?.('visibilitychange', preferenceChanged);
  if (context) context.clearRect(0, 0, SIDE, SIDE);
  context = coverOrder = revealOrder = null;
 }
 function dispose() { if (stopped) return; stopped = true; release(); }
 function finish() {
  if (stopped) return;
  stopped = true;
  release();
  const state = resolveSwapState();
  if (!degraded && state === 'decoded') swap();
  else if (!degraded && !swapped) degrade(state === 'failed' ? 'failed' : 'timeout');
  onDone?.();
 }
 function preferenceChanged() { if (motion?.matches || visibility?.hidden) finish(); }
 function cell(index, paint) {
  const x = index % SIDE, y = Math.floor(index / SIDE);
  if (paint) context.fillRect(x, y, 1, 1);
  else context.clearRect(x, y, 1, 1);
 }
 function tick(timestamp) {
  frame = null;
  if (stopped) return;
  if (motion?.matches || visibility?.hidden) { finish(); return; }
  if (started === null) started = timestamp;
  if (!swapped) {
   if (covered < CELLS) {
    const target = Math.min(CELLS, Math.floor(CELLS * Math.max(0, timestamp - started) / COVER_MS));
    while (covered < target) cell(coverOrder[covered++], true);
    if (covered === CELLS) coveredAt = timestamp;
   }
   if (covered === CELLS) {
    const state = resolveSwapState();
    if (state === 'decoded') {
     swap();
     revealedAt = timestamp;
    } else if (state === 'failed') {
     degrade('failed');
     revealedAt = timestamp;
    } else if ((timestamp - coveredAt) >= maxSwapWaitMs) {
     degrade('timeout');
     revealedAt = timestamp;
    }
   }
  } else {
   const target = Math.min(CELLS, Math.floor(CELLS * Math.max(0, timestamp - revealedAt) / REVEAL_MS));
   while (revealed < target) cell(revealOrder[revealed++], false);
   if (revealed === CELLS) {
    const waitMs = coveredAt === null ? 0 : Math.max(0, revealedAt - coveredAt);
    const remaining = TOTAL_MS + waitMs - (timestamp - started);
    if (remaining <= 0) finish();
    else timer = schedule(() => { timer = null; finish(); }, remaining);
    return;
   }
  }
  if (!stopped) frame = requestFrame(tick);
 }
 if (motion?.matches || visibility?.hidden) { finish(); return dispose; }
 try {
  canvas.width = SIDE; canvas.height = SIDE;
  context = canvas.getContext('2d');
 } catch { context = null; }
 if (!context) { finish(); return dispose; }
 context.fillStyle = '#fdf6e7';
 coverOrder = shuffledCells(random); revealOrder = shuffledCells(random);
 motion?.addEventListener?.('change', preferenceChanged);
 visibility?.addEventListener?.('visibilitychange', preferenceChanged);
 frame = requestFrame(tick);
 return dispose;
}
