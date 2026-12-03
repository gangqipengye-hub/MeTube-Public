/* MeTube local video notebook. Pure validation and persistence; no network. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && root.document) root.meTubeWatchNotesCore = api;
})(typeof window === 'undefined' ? null : window, function () {
  'use strict';
  const MAX_NOTES = 200;
  const MAX_TEXT = 1000;
  const MAX_TITLE = 100;
  const MAX_TAGS = 8;
  const MAX_TAG = 24;
  const MAX_BYTES = 512 * 1024;
  const MAX_TIME = 7 * 24 * 60 * 60 * 1000;
  const VERSION = 1;
  const FORMAT = 'metube-watch-notes';
  const encoder = new TextEncoder();
  const allowedColors = Object.freeze(['neutral', 'amber', 'teal', 'violet']);
  const fields = new Set(['id', 'start', 'end', 'title', 'text', 'tags', 'color']);
  const fail = (code) => { const e = new Error(code); e.code = code; throw e; };
  const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const size = value => encoder.encode(value).length;
  function exactKeys(value, allowed) {
    if (!record(value) || Object.keys(value).some(k => !allowed.has(k))) fail('INVALID_FIELDS');
  }
  function accountId(value) {
    // Do not coerce floats, booleans or scientific notation to identity keys.
    if (typeof value !== 'number' && typeof value !== 'string') fail('INVALID_IDENTITY');
    if (!/^[1-9][0-9]{0,15}$/.test(String(value)) || !Number.isSafeInteger(Number(value))) fail('INVALID_IDENTITY');
    return String(value);
  }
  function mediaIdentity(user, source, documentUrl) {
    try {
      const owner = accountId(user);
      const page = new URL(documentUrl);
      const media = new URL(source, page);
      if (!['http:', 'https:'].includes(page.protocol) || media.origin !== page.origin || media.username || media.password) return null;
      const base = page.pathname.replace(/(?:static\/index\.html)?\/?$/, '').replace(/\/$/, '');
      const prefix = base + '/api/videos/';
      if (!media.pathname.startsWith(prefix)) return null;
      const match = /^([1-9][0-9]{0,15})\/stream$/.exec(media.pathname.slice(prefix.length));
      return match ? { owner, media: accountId(match[1]) } : null;
    } catch { return null; }
  }
  function normalizeString(value, max, required = false) {
    if (typeof value !== 'string') fail('INVALID_TEXT');
    const clean = value.replace(/\r\n?/g, '\n').trim();
    if (clean.length > max || (required && !clean) || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(clean)) fail('INVALID_TEXT');
    return clean;
  }
  function timestamp(value) {
    if (!Number.isSafeInteger(value) || value < 0 || value > MAX_TIME) fail('INVALID_TIME');
    return value;
  }
  function parseTime(raw) {
    if (typeof raw !== 'string') fail('INVALID_TIME');
    // Explicit time format avoids locale and floating-point ambiguities.
    const m = /^(?:(\d{1,3}):)?([0-5]?\d):([0-5]\d)(?:\.(\d{1,3}))?$/.exec(raw.trim());
    if (!m) fail('INVALID_TIME');
    const ms = (Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000 + Number((m[4] || '').padEnd(3, '0'));
    return timestamp(ms);
  }
  function formatTime(value, millis = true) {
    const ms = timestamp(value);
    const h = Math.floor(ms / 3600000);
    const m = Math.floor(ms / 60000) % 60;
    const s = Math.floor(ms / 1000) % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}${millis ? '.' + String(ms % 1000).padStart(3, '0') : ''}`;
  }
  function fromSeconds(seconds) {
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) fail('INVALID_TIME');
    return timestamp(Math.round(seconds * 1000));
  }
  function normalizeTags(tags) {
    if (!Array.isArray(tags) || tags.length > MAX_TAGS) fail('INVALID_TAGS');
    const seen = new Set();
    const out = [];
    for (const tag of tags) {
      const clean = normalizeString(tag, MAX_TAG, true);
      if (/[\x00-\x1f\x7f,，]/.test(clean)) fail('INVALID_TAGS');
      const key = clean.toLowerCase();
      if (!seen.has(key)) { seen.add(key); out.push(clean); }
    }
    return out;
  }
  function normalizeNote(value) {
    exactKeys(value, fields);
    if (typeof value.id !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(value.id)) fail('INVALID_NOTE_ID');
    const start = timestamp(value.start);
    const end = value.end === null ? null : timestamp(value.end);
    if (end !== null && end <= start) fail('INVALID_RANGE');
    const title = normalizeString(value.title, MAX_TITLE, true);
    if (/[\x00-\x1f\x7f]/.test(title)) fail('INVALID_TEXT');
    const text = normalizeString(value.text, MAX_TEXT);
    const tags = normalizeTags(value.tags);
    if (!allowedColors.includes(value.color)) fail('INVALID_COLOR');
    return { id: value.id, start, end, title, text, tags, color: value.color };
  }
  function compare(a, b) {
    return a.start - b.start || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  }
  function normalizeNotes(notes) {
    if (!Array.isArray(notes) || notes.length > MAX_NOTES) fail('NOTE_LIMIT');
    const ids = new Set();
    const out = notes.map(note => {
      const clean = normalizeNote(note);
      if (ids.has(clean.id)) fail('DUPLICATE_ID');
      ids.add(clean.id);
      return clean;
    }).sort(compare);
    if (size(JSON.stringify(out)) > MAX_BYTES - 1024) fail('BYTE_LIMIT');
    return out;
  }
  function documentFromNotes(notes) {
    return { format: FORMAT, version: VERSION, notes: normalizeNotes(notes) };
  }
  function exportJson(notes) {
    const doc = documentFromNotes(notes);
    const pretty = JSON.stringify(doc, null, 2) + '\n';
    const text = size(pretty) <= MAX_BYTES ? pretty : JSON.stringify(doc) + '\n';
    if (size(text) > MAX_BYTES) fail('BYTE_LIMIT');
    return text;
  }
  function parseJson(text) {
    if (typeof text !== 'string' || size(text) > MAX_BYTES) fail('BYTE_LIMIT');
    let value;
    try { value = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { fail('INVALID_JSON'); }
    exactKeys(value, new Set(['format', 'version', 'notes']));
    if (value.format !== FORMAT || value.version !== VERSION) fail('UNSUPPORTED_FORMAT');
    return normalizeNotes(value.notes);
  }
  function chapterTitle(value) {
    // A chapter is plain text. Deliberately refuse cue markup and settings.
    const title = value.replace(/&amp;/g, '\u0001').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\u0001/g, '&');
    return normalizeString(title, MAX_TITLE, true);
  }
  function parseVtt(text, makeId) {
    if (typeof text !== 'string' || size(text) > MAX_BYTES) fail('BYTE_LIMIT');
    if (typeof makeId !== 'function') fail('INVALID_NOTE_ID');
    const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
    let cursor = 0;
    if (!/^WEBVTT(?:[ \t].*)?$/.test(lines[cursor++] || '')) fail('UNSUPPORTED_FORMAT');
    if (cursor < lines.length && lines[cursor++].trim() !== '') fail('UNSUPPORTED_FORMAT');
    const out = [];
    while (cursor < lines.length) {
      while (cursor < lines.length && !lines[cursor].trim()) cursor++;
      if (cursor >= lines.length) break;
      let timing = lines[cursor++];
      if (/^NOTE(?:\s|$)/.test(timing)) {
        while (cursor < lines.length && lines[cursor].trim()) cursor++;
        continue;
      }
      if (!timing.includes('-->')) {
        if (/^(?:STYLE|REGION)(?:\s|$)/.test(timing)) fail('UNSUPPORTED_FORMAT');
        timing = lines[cursor++] || '';
      }
      const m = /^(\d{2,3}:\d{2}:\d{2}\.\d{3}|\d{2}:\d{2}\.\d{3})[ \t]+-->[ \t]+(\d{2,3}:\d{2}:\d{2}\.\d{3}|\d{2}:\d{2}\.\d{3})$/.exec(timing);
      if (!m) fail('INVALID_VTT');
      const cue = [];
      while (cursor < lines.length && lines[cursor].trim()) {
        cue.push(lines[cursor++]);
        if (cue.length > 1) fail('INVALID_VTT');
      }
      if (cue.length !== 1 || /[<>\x00-\x1f]/.test(cue[0])) fail('INVALID_VTT');
      out.push(normalizeNote({ id: makeId(), start: parseTime(m[1]), end: parseTime(m[2]), title: chapterTitle(cue[0]), text: '', tags: [], color: 'neutral' }));
      if (out.length > MAX_NOTES) fail('NOTE_LIMIT');
    }
    return normalizeNotes(out);
  }
  function exportVtt(notes, durationMs) {
    const rows = normalizeNotes(notes);
    if (durationMs !== null && durationMs !== undefined) timestamp(durationMs);
    const cues = [];
    for (let i = 0; i < rows.length; i++) {
      const note = rows[i];
      const next = rows.slice(i + 1).find(other => other.start > note.start);
      const end = note.end ?? next?.start ?? durationMs;
      if (end == null || end <= note.start || (durationMs != null && end > durationMs)) fail('MISSING_CHAPTER_END');
      // Chapters need a non-overlapping interval. Do not silently trim notes.
      if (next && end > next.start || i > 0 && rows[i - 1].start === note.start) fail('OVERLAPPING_CHAPTERS');
      const title = note.title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      cues.push(`${formatTime(note.start)} --> ${formatTime(end)}\n${title}`);
    }
    return 'WEBVTT\n\n' + cues.join('\n\n') + (cues.length ? '\n' : '');
  }
  function filterNotes(notes, query, color = 'all') {
    const q = String(query || '').trim().toLowerCase();
    return normalizeNotes(notes).filter(n => (color === 'all' || n.color === color) && (!q || [n.title, n.text, ...n.tags, formatTime(n.start)].join(' ').toLowerCase().includes(q)));
  }
  function semanticKey(note) {
    const { start, end, title, text, tags, color } = note;
    return JSON.stringify([start, end, title, text, tags, color]);
  }
  function planMerge(existing, incoming, makeId) {
    const before = normalizeNotes(existing);
    const added = [];
    const ids = new Set(before.map(n => n.id));
    const keys = new Set(before.map(semanticKey));
    let duplicates = 0;
    for (const note of normalizeNotes(incoming)) {
      const key = semanticKey(note);
      if (keys.has(key)) { duplicates++; continue; }
      let id = note.id;
      if (ids.has(id)) {
        if (typeof makeId !== 'function') fail('DUPLICATE_ID');
        id = makeId();
        if (ids.has(id)) fail('DUPLICATE_ID');
      }
      const clean = normalizeNote({ ...note, id });
      added.push(clean);
      ids.add(id);
      keys.add(key);
    }
    return { notes: normalizeNotes([...before, ...added]), added: added.length, duplicates };
  }
  function editNotes(notes, operation) {
    const rows = normalizeNotes(notes);
    if (!record(operation)) fail('INVALID_OPERATION');
    if (operation.type === 'add') {
      return normalizeNotes([...rows, normalizeNote(operation.note)]);
    }
    if (operation.type === 'update') {
      const clean = normalizeNote(operation.note);
      if (!rows.some(n => n.id === clean.id)) fail('NOT_FOUND');
      return normalizeNotes(rows.map(n => n.id === clean.id ? clean : n));
    }
    if (operation.type === 'remove') {
      if (!rows.some(n => n.id === operation.id)) fail('NOT_FOUND');
      return rows.filter(n => n.id !== operation.id);
    }
    fail('INVALID_OPERATION');
  }
  function storageKey(owner, media) {
    return 'metube-watch-notes:v1:' + accountId(owner) + ':' + accountId(media);
  }
  function readSnapshot(raw) {
    if (raw == null) return { revision: 0, notes: [] };
    if (typeof raw !== 'string' || size(raw) > MAX_BYTES) fail('CORRUPT_STORAGE');
    try {
      const value = JSON.parse(raw);
      exactKeys(value, new Set(['version', 'revision', 'notes']));
      if (value.version !== VERSION || !Number.isSafeInteger(value.revision) || value.revision < 1) fail('CORRUPT_STORAGE');
      return { revision: value.revision, notes: normalizeNotes(value.notes) };
    } catch { fail('CORRUPT_STORAGE'); }
  }
  function createStore({ storage, owner, media }) {
    const key = storageKey(owner, media);
    function rawRead() {
      try { return storage.getItem(key); } catch { fail('STORAGE_UNAVAILABLE'); }
    }
    function read() { return readSnapshot(rawRead()); }
    function commit(expectedRevision, notes) {
      // Optimistic revision detects most stale tabs; localStorage has no CAS.
      const old = rawRead();
      const previous = readSnapshot(old);
      if (expectedRevision !== previous.revision) fail('STALE_REVISION');
      if (previous.revision >= Number.MAX_SAFE_INTEGER) fail('REVISION_LIMIT');
      const next = { version: VERSION, revision: previous.revision + 1, notes: normalizeNotes(notes) };
      const raw = JSON.stringify(next);
      if (size(raw) > MAX_BYTES) fail('BYTE_LIMIT');
      if (rawRead() !== old) fail('STALE_REVISION');
      try { storage.setItem(key, raw); } catch { fail('STORAGE_UNAVAILABLE'); }
      if (rawRead() !== raw) fail('STALE_REVISION');
      return { revision: next.revision, notes: next.notes };
    }
    return { key, read, commit };
  }
  function seekTarget(start, duration) {
    const ms = timestamp(start);
    if (!Number.isFinite(duration) || duration <= 0) fail('MEDIA_NOT_READY');
    if (ms / 1000 > duration) fail('OUTSIDE_MEDIA');
    return ms / 1000;
  }
  return Object.freeze({ VERSION, FORMAT, MAX_NOTES, MAX_TEXT, MAX_TITLE, MAX_TAGS, MAX_TAG, MAX_BYTES, MAX_TIME, allowedColors, accountId, mediaIdentity, parseTime, formatTime, fromSeconds, normalizeNote, normalizeNotes, exportJson, parseJson, parseVtt, exportVtt, filterNotes, planMerge, editNotes, storageKey, readSnapshot, createStore, seekTarget });
});
