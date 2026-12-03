import test from 'node:test';
import assert from 'node:assert/strict';

import { createBadgeInteraction } from '../src/badge/badge-interaction.mjs';

function makeMockCanvas() {
  const listeners = new Map();
  const captured = new Set();
  return {
    style: { cursor: '' },
    listeners,
    captured,
    addEventListener(name, fn) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(fn);
    },
    removeEventListener(name, fn) {
      listeners.get(name)?.delete(fn);
    },
    setPointerCapture(id) { captured.add(id); },
    hasPointerCapture(id) { return captured.has(id); },
    releasePointerCapture(id) { captured.delete(id); },
    emit(name, ev) {
      for (const fn of listeners.get(name) || []) fn(ev);
    }
  };
}

test('badge interaction distinguishes short click flip from drag and releases capture on pointercancel', () => {
  const canvas = makeMockCanvas();
  let t = 100;
  let flips = 0;
  let grabsStarted = 0;
  let grabsEnded = 0;
  let moves = 0;

  const ctrl = createBadgeInteraction({
    canvas,
    now: () => t,
    pickHit: () => ({ point: { x: 0, y: 0, z: 0 }, distance: 5 }),
    projectTarget: e => ({ x: e.clientX * 0.01, y: 0, z: 0 }),
    onGrabStart: () => { grabsStarted += 1; },
    onGrabMove: () => { moves += 1; },
    onGrabEnd: () => { grabsEnded += 1; },
    onFlip: () => { flips += 1; }
  });

  // Short click -> flip
  canvas.emit('pointerdown', { button: 0, pointerId: 1, clientX: 200, clientY: 200, pointerType: 'mouse' });
  assert.equal(ctrl.isGrabbing(), true);
  assert.equal(canvas.captured.has(1), true);
  t += 120;
  canvas.emit('pointerup', { type: 'pointerup', pointerId: 1, clientX: 202, clientY: 201, pointerType: 'mouse' });
  assert.equal(ctrl.isGrabbing(), false);
  assert.equal(canvas.captured.has(1), false);
  assert.equal(flips, 1);

  // Drag (>6px) + pointercancel -> does NOT flip and releases capture
  canvas.emit('pointerdown', { button: 0, pointerId: 2, clientX: 200, clientY: 200, pointerType: 'mouse' });
  canvas.emit('pointermove', { clientX: 240, clientY: 200, pointerType: 'mouse' });
  assert.equal(moves, 1);
  canvas.emit('pointercancel', { type: 'pointercancel', pointerId: 2, pointerType: 'mouse' });
  assert.equal(ctrl.isGrabbing(), false);
  assert.equal(canvas.captured.has(2), false);
  assert.equal(flips, 1, 'pointercancel never triggers click flip');
  assert.equal(grabsStarted, 2);
  assert.equal(grabsEnded, 2);

  // Forced cancelGrab clears pointer capture during dynamic reduced-motion switch
  canvas.emit('pointerdown', { button: 0, pointerId: 3, clientX: 200, clientY: 200, pointerType: 'mouse' });
  assert.equal(ctrl.cancelGrab(), true);
  assert.equal(ctrl.isGrabbing(), false);
  assert.equal(canvas.captured.has(3), false);

  ctrl.dispose();
});
