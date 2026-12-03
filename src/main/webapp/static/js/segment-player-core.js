/* Original local segment practice model and event-driven playback controller. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && root.document) root.meTubeSegmentCore = api;
})(typeof window === 'undefined' ? null : window, function () {
  'use strict';
  const MAX_TIME = 7 * 86400000, MIN_SPAN = 500, MAX_SEGMENTS = 100, MAX_BYTES = 128 * 1024;
  const FORMAT = 'metube-segments', VERSION = 1;
  const encoder = new TextEncoder();
  function fail(code) { const err = new Error(code); err.code = code; throw err; }
  function time(value) { if (!Number.isSafeInteger(value) || value < 0 || value > MAX_TIME) fail('TIME'); return value; }
  function seconds(value) { if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) fail('TIME'); return time(Math.round(value * 1000)); }
  function parseTime(raw) {
    if (typeof raw !== 'string') fail('TIME');
    const m = /^(?:(\d{1,3}):)?([0-5]?\d):([0-5]\d)(?:\.(\d{1,3}))?$/.exec(raw.trim());
    if (!m) fail('TIME');
    return time((Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000 + Number((m[4] || '').padEnd(3, '0')));
  }
  function formatTime(value) {
    const ms = time(value);
    return `${String(Math.floor(ms / 3600000)).padStart(2,'0')}:${String(Math.floor(ms / 60000) % 60).padStart(2,'0')}:${String(Math.floor(ms / 1000) % 60).padStart(2,'0')}.${String(ms % 1000).padStart(3,'0')}`;
  }
  function id(value) {
    if (!['number', 'string'].includes(typeof value) || !/^[1-9][0-9]{0,15}$/.test(String(value)) || !Number.isSafeInteger(Number(value))) fail('IDENTITY');
    return String(value);
  }
  function segmentId(value) { if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(value)) fail('SEGMENT_ID'); return value; }
  function exact(value, fields) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value)) || Object.keys(value).length !== fields.length || fields.some(k => !Object.hasOwn(value, k))) fail('FIELDS');
  }
  function range(start, end, duration) {
    const a = time(start), b = time(end);
    if (b - a < MIN_SPAN) fail('RANGE');
    if (duration !== undefined && duration !== null) {
      if (!Number.isFinite(duration) || duration <= 0) fail('MEDIA_NOT_READY');
      if (b / 1000 > duration + 0.000001) fail('OUTSIDE_MEDIA');
    }
    return { start: a, end: b };
  }
  function repeats(value) { if (!Number.isSafeInteger(value) || value < 1 || value > 20) fail('REPEATS'); return value; }
  function segment(value) {
    exact(value, ['id', 'title', 'start', 'end', 'repeats']);
    if (typeof value.title !== 'string') fail('TITLE');
    const title = value.title.trim();
    if (!title || title.length > 100 || /[\x00-\x1f\x7f]/.test(title)) fail('TITLE');
    return { id: segmentId(value.id), title, ...range(value.start, value.end), repeats: repeats(value.repeats) };
  }
  function segments(value) {
    if (!Array.isArray(value) || value.length > MAX_SEGMENTS) fail('LIMIT');
    const seen = new Set();
    return value.map(item => {
      const clean = segment(item);
      if (seen.has(clean.id)) fail('DUPLICATE');
      seen.add(clean.id); return clean;
    });
  }
  function serialize(items) {
    const raw = JSON.stringify({ format: FORMAT, version: VERSION, items: segments(items) });
    if (encoder.encode(raw).length > MAX_BYTES) fail('BYTE_LIMIT');
    return raw;
  }
  function parse(raw) {
    if (typeof raw !== 'string' || raw.length > MAX_BYTES || encoder.encode(raw).length > MAX_BYTES) fail('BYTE_LIMIT');
    let value;
    try { value = JSON.parse(raw.replace(/^\uFEFF/, '')); } catch { fail('JSON'); }
    exact(value, ['format', 'version', 'items']);
    if (value.format !== FORMAT || value.version !== VERSION) fail('FORMAT');
    return segments(value.items);
  }
  function saveItem(items, item) {
    const current = segments(items), clean = segment(item);
    const index = current.findIndex(v => v.id === clean.id);
    if (index < 0) current.push(clean); else current[index] = clean;
    return segments(current);
  }
  function removeItem(items, key) {
    const current = segments(items); segmentId(key);
    if (!current.some(v => v.id === key)) fail('NOT_FOUND');
    return current.filter(v => v.id !== key);
  }
  function move(items, key, direction) {
    const current = segments(items); segmentId(key);
    if (![-1, 1].includes(direction)) fail('DIRECTION');
    const index = current.findIndex(v => v.id === key), next = index + direction;
    if (index < 0) fail('NOT_FOUND');
    if (next >= 0 && next < current.length) [current[index], current[next]] = [current[next], current[index]];
    return current;
  }
  function planMerge(items, incoming, makeId) {
    const current = segments(items), keys = new Set(current.map(v => JSON.stringify([v.title, v.start, v.end, v.repeats]))), ids = new Set(current.map(v => v.id));
    let added = 0, duplicate = 0;
    for (const v of segments(incoming)) {
      const key = JSON.stringify([v.title, v.start, v.end, v.repeats]);
      if (keys.has(key)) { duplicate++; continue; }
      const next = ids.has(v.id) ? segment({ ...v, id: makeId() }) : v;
      if (ids.has(next.id)) fail('DUPLICATE');
      ids.add(next.id); keys.add(key); current.push(next); added++;
    }
    return { items: segments(current), added, duplicate };
  }
  function store(storage, owner, media) {
    const key = `metube-segments:v1:${id(owner)}:${id(media)}`;
    function raw() { try { return storage.getItem(key); } catch { fail('STORAGE'); } }
    function read() { const value = raw(); return { revision: value, items: value === null ? [] : parse(value) }; }
    function commit(snapshot, items) {
      if (!snapshot || raw() !== snapshot.revision) fail('CONFLICT');
      const encoded = serialize(items);
      try { storage.setItem(key, encoded); } catch { fail('STORAGE'); }
      if (raw() !== encoded) fail('CONFLICT');
      return { revision: encoded, items: parse(encoded) };
    }
    return { key, read, commit };
  }
  // Explicitly initiated controller. No RAF or timer while inactive/paused/hidden.
  // The native media element remains the source of truth; this does not change loop,
  // playback rate, mute, autoplay, or player event handlers owned by other modules.
  function controller({ player, document, onChange = () => {}, setTimer = setTimeout, clearTimer = clearTimeout }) {
    let state = { mode: 'idle', queue: [], index: 0, pass: 0, reason: '' };
    let disposed = false, seekingTo = null, timer = null, generation = 0;
    const registered = [];
    const on = (target, event, fn) => { target.addEventListener(event, fn); registered.push([target,event,fn]); };
    const emit = () => onChange(diagnostics());
    function diagnostics() {
      const item = state.queue[state.index];
      return { mode: state.mode, index: state.index, length: state.queue.length, pass: state.pass, repeats: item?.repeats || 0,
        start: item?.start ?? null, end: item?.end ?? null, title: item?.title ?? '', reason: state.reason, pendingSeek: seekingTo !== null, pendingTimer: timer !== null };
    }
    function clearPending() { if (timer !== null) clearTimer(timer); timer = null; }
    function stop(reason = 'stopped') {
      generation++; clearPending(); seekingTo = null;
      state = { mode: 'idle', queue: [], index: 0, pass: 0, reason }; emit();
    }
    function seek(target) {
      const value = target / 1000;
      if (Math.abs(player.currentTime - value) < 0.01 && !player.seeking) { seekingTo = null; return true; }
      seekingTo = value;
      try { player.currentTime = value; return true; }
      catch { stop('seek-failed'); return false; }
    }
    function guard() {
      if (disposed || state.mode === 'idle') return false;
      if (player.loop) { stop('native-loop'); return false; }
      if (document.hidden) { stop('hidden'); return false; }
      if (!Number.isFinite(player.duration) || player.duration <= 0) { stop('media-changed'); return false; }
      const item = state.queue[state.index];
      if (!item || item.end / 1000 > player.duration + 0.000001) { stop('media-changed'); return false; }
      return true;
    }
    function schedule() {
      clearPending();
      if (!guard() || player.paused || player.seeking || seekingTo !== null || player.readyState < 2 || !Number.isFinite(player.playbackRate) || player.playbackRate <= 0) return;
      const item = state.queue[state.index];
      // Native timeupdate is coarse; a single bounded wakeup reduces boundary delay.
      // Always re-read actual media time on wake; never advance by wall-clock alone.
      const wait = Math.max(25, Math.min(1000, (item.end / 1000 - player.currentTime) * 1000 / player.playbackRate));
      const token = generation;
      timer = setTimer(() => { timer = null; if (token === generation) tick(); }, wait);
    }
    function tick() {
      if (!guard() || player.seeking || seekingTo !== null || player.paused || player.readyState < 2) { clearPending(); return; }
      const item = state.queue[state.index], position = player.currentTime;
      if (!Number.isFinite(position)) { stop('media-changed'); return; }
      if (position + 0.15 < item.start / 1000) { stop('outside-segment'); return; }
      if (position >= item.end / 1000) {
        clearPending();
        if (state.mode === 'loop' || state.pass < item.repeats) {
          if (state.mode !== 'loop') state.pass++;
          else state.pass = Math.min(Number.MAX_SAFE_INTEGER, state.pass + 1);
          if (!seek(item.start)) return;
          emit(); schedule(); return;
        }
        if (state.index + 1 < state.queue.length) {
          state.index++; state.pass = 1;
          if (!seek(state.queue[state.index].start)) return;
          emit(); schedule(); return;
        }
        // Pause only on explicit completion of finite practice mode.
        stop('completed');
        try { player.pause(); } catch {}
        return;
      }
      schedule();
    }
    function begin(mode, queue) {
      if (disposed) fail('DISPOSED');
      if (document.hidden) fail('HIDDEN');
      if (player.loop) fail('NATIVE_LOOP');
      if (!Number.isFinite(player.duration) || player.duration <= 0 || player.readyState < 1) fail('MEDIA_NOT_READY');
      const clean = segments(queue);
      if (!clean.length) fail('EMPTY_QUEUE');
      for (const item of clean) range(item.start, item.end, player.duration);
      generation++; clearPending(); seekingTo = null;
      state = { mode, queue: clean, index: 0, pass: 1, reason: '' };
      if (!seek(clean[0].start)) return false;
      emit(); schedule();
      return true; // activation does not call play(): the user retains native playback control.
    }
    function startLoop(start, end) { return begin('loop', [{ id: 'loopitem', title: 'A–B', start, end, repeats: 1 }]); }
    function startQueue(queue) { return begin('queue', queue); }
    function onSeeking() {
      if (!guard()) return;
      clearPending();
      if (seekingTo !== null && Math.abs(player.currentTime - seekingTo) < 0.12) return;
      stop('manual-seek');
    }
    function onSeeked() {
      if (!guard()) return;
      if (seekingTo !== null && Math.abs(player.currentTime - seekingTo) < 0.15) { seekingTo = null; emit(); schedule(); }
      else if (seekingTo !== null) stop('manual-seek');
      else tick();
    }
    function onEnded() {
      if (!guard()) return;
      const item = state.queue[state.index];
      // A boundary at native duration may emit ended before timeupdate. Do not
      // auto-resume (which would compete with the host's next-video countdown).
      stop(player.currentTime >= item.end / 1000 - 0.15 ? 'native-ended' : 'media-changed');
    }
    on(player, 'timeupdate', tick); on(player, 'playing', tick); on(player, 'ratechange', tick);
    on(player, 'seeking', onSeeking); on(player, 'seeked', onSeeked);
    on(player, 'pause', clearPending); on(player, 'waiting', clearPending); on(player, 'stalled', clearPending);
    on(player, 'ended', onEnded);
    for (const event of ['emptied', 'error', 'abort', 'loadstart']) on(player, event, () => { if (state.mode !== 'idle') stop('media-changed'); });
    on(player, 'durationchange', () => { if (state.mode !== 'idle') guard(); });
    on(document, 'visibilitychange', () => { if (state.mode !== 'idle' && document.hidden) stop('hidden'); });
    function dispose() {
      if (disposed) return;
      disposed = true; generation++; clearPending(); seekingTo = null;
      state = { mode: 'idle', queue: [], index: 0, pass: 0, reason: 'disposed' };
      for (const [target, event, fn] of registered) target.removeEventListener(event, fn);
      registered.length = 0;
    }
    return { startLoop, startQueue, stop, diagnostics, dispose };
  }
  return Object.freeze({ MAX_TIME, MIN_SPAN, MAX_SEGMENTS, MAX_BYTES, FORMAT, VERSION, time, seconds, parseTime, formatTime, id, range, segment, segments, serialize, parse, saveItem, removeItem, move, planMerge, store, controller });
});
