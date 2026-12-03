/* MeTube personal catalog. Original implementation; no dependency, network, or database writes. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && root.document) root.meTubeCatalogCore = api;
})(typeof window === 'undefined' ? null : window, function () {
  'use strict';
  const VERSION = 1;
  const FORMAT = 'metube-personal-catalog';
  const LIMITS = Object.freeze({ entries: 1500, views: 32, tags: 12, tag: 32, note: 400, viewName: 48, bytes: 900 * 1024, query: 200 });
  const STATES = Object.freeze(['none', 'planned', 'watching', 'finished', 'paused']);
  const SORTS = Object.freeze(['server', 'title', 'rating', 'updated', 'plays', 'size']);
  const SCOPES = Object.freeze(['all', 'favorites', 'watchlater', 'uploads', 'history', 'following']);
  const encoder = new TextEncoder();
  const own = (object, key) => Object.hasOwn(object, key);
  const isRecord = value => !!value && typeof value === 'object' && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
  const copy = value => JSON.parse(JSON.stringify(value));
  function fail(code) { const error = new Error(code); error.code = code; throw error; }
  function keys(value, allowed, required = allowed) {
    if (!isRecord(value) || Object.keys(value).some(key => !allowed.includes(key)) || required.some(key => !own(value, key))) fail('FIELDS');
    return value;
  }
  function integer(value, min, max, code = 'NUMBER') {
    if (!Number.isSafeInteger(value) || value < min || value > max) fail(code);
    return value;
  }
  function identity(value) {
    if (!['string', 'number'].includes(typeof value) || !/^[1-9][0-9]{0,15}$/.test(String(value))) fail('IDENTITY');
    return String(integer(Number(value), 1, Number.MAX_SAFE_INTEGER, 'IDENTITY'));
  }
  function text(value, max, { required = false, multiline = false } = {}) {
    if (typeof value !== 'string') fail('TEXT');
    const normalized = value.replace(/\r\n?/g, '\n').trim();
    const forbidden = multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/ : /[\x00-\x1f\x7f]/;
    if (normalized.length > max || (required && !normalized) || forbidden.test(normalized)) fail('TEXT');
    return normalized;
  }
  const fold = value => String(value).normalize('NFKC').toLowerCase().trim();
  function tag(value) {
    const normalized = text(value, LIMITS.tag, { required: true });
    if (/[，,]/.test(normalized) || !fold(normalized)) fail('TAG');
    return normalized;
  }
  function tags(value) {
    if (!Array.isArray(value) || value.length > LIMITS.tags) fail('TAGS');
    const seen = new Set();
    return value.map(tag).filter(item => {
      const key = fold(item);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  function enumValue(value, allowed, code) {
    if (!allowed.includes(value)) fail(code);
    return value;
  }
  function emptyEntry(id) {
    return { id: identity(id), tags: [], rating: 0, status: 'none', note: '', updated: 0 };
  }
  function entry(value) {
    keys(value, ['id', 'tags', 'rating', 'status', 'note', 'updated']);
    return {
      id: identity(value.id), tags: tags(value.tags), rating: integer(value.rating, 0, 5, 'RATING'),
      status: enumValue(value.status, STATES, 'STATUS'), note: text(value.note, LIMITS.note, { multiline: true }),
      updated: integer(value.updated, 0, Number.MAX_SAFE_INTEGER, 'UPDATED')
    };
  }
  const meaningful = item => !!(item.tags.length || item.rating || item.status !== 'none' || item.note);
  function blankFilter() {
    return { query: '', tags: [], match: 'all', status: 'any', minRating: 0, annotatedOnly: false, sort: 'server', direction: 'desc', scope: 'all' };
  }
  function filter(value) {
    keys(value, Object.keys(blankFilter()));
    if (typeof value.annotatedOnly !== 'boolean') fail('FILTER');
    return {
      query: text(value.query, LIMITS.query), tags: tags(value.tags), match: enumValue(value.match, ['all', 'any'], 'FILTER'),
      status: enumValue(value.status, ['any', ...STATES], 'FILTER'), minRating: integer(value.minRating, 0, 5, 'RATING'),
      annotatedOnly: value.annotatedOnly, sort: enumValue(value.sort, SORTS, 'FILTER'), direction: enumValue(value.direction, ['asc', 'desc'], 'FILTER'),
      scope: enumValue(value.scope, SCOPES, 'FILTER')
    };
  }
  function viewId(value) {
    if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(value)) fail('VIEW_ID');
    return value;
  }
  function view(value) {
    keys(value, ['id', 'name', 'filter']);
    return { id: viewId(value.id), name: text(value.name, LIMITS.viewName, { required: true }), filter: filter(value.filter) };
  }
  function boundedJson(value) {
    const json = JSON.stringify(value);
    if (encoder.encode(json).length > LIMITS.bytes) fail('BYTE_LIMIT');
    return json;
  }
  function document(value) {
    keys(value, ['format', 'version', 'entries', 'views']);
    if (value.format !== FORMAT || value.version !== VERSION) fail('FORMAT');
    if (!Array.isArray(value.entries) || value.entries.length > LIMITS.entries) fail('ENTRY_LIMIT');
    if (!Array.isArray(value.views) || value.views.length > LIMITS.views) fail('VIEW_LIMIT');
    const ids = new Set();
    const entries = value.entries.map(item => {
      const clean = entry(item);
      if (ids.has(clean.id)) fail('DUPLICATE_ENTRY');
      ids.add(clean.id);
      return clean;
    }).filter(meaningful).sort((a, b) => Number(a.id) - Number(b.id));
    const viewIds = new Set(), names = new Set();
    const views = value.views.map(item => {
      const clean = view(item), name = fold(clean.name);
      if (viewIds.has(clean.id) || names.has(name)) fail('DUPLICATE_VIEW');
      viewIds.add(clean.id); names.add(name);
      return clean;
    });
    const result = { format: FORMAT, version: VERSION, entries, views };
    boundedJson(result);
    return result;
  }
  function emptyDocument() { return { format: FORMAT, version: VERSION, entries: [], views: [] }; }
  function parseDocument(raw) {
    if (typeof raw !== 'string' || raw.length > LIMITS.bytes || encoder.encode(raw).length > LIMITS.bytes) fail('BYTE_LIMIT');
    let parsed;
    try { parsed = JSON.parse(raw.replace(/^\uFEFF/, '')); } catch { fail('JSON'); }
    return document(parsed);
  }
  function serialize(value) { return boundedJson(document(value)); }
  function entryMap(value) { return new Map(document(value).entries.map(item => [item.id, item])); }
  function upsert(value, id, changes, now) {
    const doc = document(value), key = identity(id);
    keys(changes, ['tags', 'rating', 'status', 'note'], []);
    const previous = doc.entries.find(item => item.id === key) || emptyEntry(key);
    const candidate = entry({ ...previous, ...changes, updated: integer(now, 1, Number.MAX_SAFE_INTEGER, 'UPDATED') });
    if (JSON.stringify({ ...previous, updated: 0 }) === JSON.stringify({ ...candidate, updated: 0 })) return doc;
    doc.entries = doc.entries.filter(item => item.id !== key);
    if (meaningful(candidate)) doc.entries.push(candidate);
    return document(doc);
  }
  function bulk(value, rawIds, operation, now) {
    const doc = document(value);
    if (!Array.isArray(rawIds) || !rawIds.length || rawIds.length > 200) fail('SELECTION');
    keys(operation, ['kind', 'value']);
    const ids = new Set(rawIds.map(identity));
    const kind = enumValue(operation.kind, ['addTag', 'removeTag', 'rating', 'status', 'clear'], 'OPERATION');
    const itemValue = kind === 'addTag' || kind === 'removeTag' ? tag(operation.value) : kind === 'rating' ? integer(operation.value, 0, 5, 'RATING') : kind === 'status' ? enumValue(operation.value, STATES, 'STATUS') : null;
    const timestamp = integer(now, 1, Number.MAX_SAFE_INTEGER, 'UPDATED');
    const map = new Map(doc.entries.map(item => [item.id, item]));
    for (const id of ids) {
      if (kind === 'clear') { map.delete(id); continue; }
      const before = map.get(id) || emptyEntry(id);
      let next = { ...before };
      if (kind === 'addTag' && !before.tags.some(item => fold(item) === fold(itemValue))) next.tags = tags([...before.tags, itemValue]);
      if (kind === 'removeTag') next.tags = before.tags.filter(item => fold(item) !== fold(itemValue));
      if (kind === 'rating') next.rating = itemValue;
      if (kind === 'status') next.status = itemValue;
      if (JSON.stringify(before) !== JSON.stringify(next)) next.updated = timestamp;
      if (meaningful(next)) map.set(id, entry(next)); else map.delete(id);
    }
    return document({ ...doc, entries: [...map.values()] });
  }
  function putView(value, item) {
    const doc = document(value), next = view(item);
    const index = doc.views.findIndex(row => row.id === next.id);
    if (index < 0) doc.views.push(next); else doc.views[index] = next;
    return document(doc);
  }
  function removeView(value, id) {
    const doc = document(value);
    return document({ ...doc, views: doc.views.filter(row => row.id !== viewId(id)) });
  }
  function renameTag(value, oldName, newName, now) {
    const doc = document(value), old = fold(tag(oldName)), nextName = tag(newName);
    const stamp = integer(now, 1, Number.MAX_SAFE_INTEGER, 'UPDATED');
    for (const item of doc.entries) {
      if (!item.tags.some(t => fold(t) === old)) continue;
      item.tags = tags(item.tags.map(t => fold(t) === old ? nextName : t));
      item.updated = stamp;
    }
    for (const item of doc.views) item.filter.tags = tags(item.filter.tags.map(t => fold(t) === old ? nextName : t));
    return document(doc);
  }
  function tagInventory(value) {
    const result = new Map();
    for (const row of document(value).entries) {
      for (const name of row.tags) {
        const key = fold(name), item = result.get(key) || { name, count: 0 };
        item.count++;
        result.set(key, item);
      }
    }
    return [...result.values()].sort((a, b) => b.count - a.count || fold(a.name).localeCompare(fold(b.name)));
  }
  function merge(current, incoming, policy = 'keep') {
    const left = document(current), right = document(incoming);
    enumValue(policy, ['keep', 'replace'], 'MERGE_POLICY');
    const map = new Map(left.entries.map(row => [row.id, row]));
    const views = [...left.views];
    const summary = { added: 0, identical: 0, conflicts: 0, replaced: 0, viewsAdded: 0, viewsSkipped: 0 };
    for (const item of right.entries) {
      const prev = map.get(item.id);
      if (!prev) { map.set(item.id, item); summary.added++; }
      else if (JSON.stringify(prev) === JSON.stringify(item)) summary.identical++;
      else {
        summary.conflicts++;
        if (policy === 'replace') { map.set(item.id, item); summary.replaced++; }
      }
    }
    for (const item of right.views) {
      if (views.some(v => v.id === item.id || fold(v.name) === fold(item.name))) { summary.viewsSkipped++; continue; }
      views.push(item); summary.viewsAdded++;
    }
    return { document: document({ ...left, entries: [...map.values()], views }), summary };
  }
  function store(storage, owner) {
    const key = `metube-catalog:v1:${identity(owner)}`;
    function readRaw() {
      try { return storage.getItem(key); } catch { fail('STORAGE_READ'); }
    }
    function read() {
      const raw = readRaw();
      return { revision: raw, document: raw === null ? emptyDocument() : parseDocument(raw) };
    }
    function commit(snapshot, candidate) {
      if (!isRecord(snapshot) || !own(snapshot, 'revision')) fail('SNAPSHOT');
      const clean = document(candidate), raw = serialize(clean);
      if (readRaw() !== snapshot.revision) fail('CONFLICT');
      if (snapshot.revision === raw || (snapshot.revision === null && raw === serialize(emptyDocument()))) return { revision: snapshot.revision, document: clean };
      try { storage.setItem(key, raw); } catch { fail('STORAGE_WRITE'); }
      if (readRaw() !== raw) fail('CONFLICT');
      return { revision: raw, document: clean };
    }
    // Explicit raw backup is available even when the document is malformed.
    function recoveryText() {
      const raw = readRaw();
      if (raw === null) return '';
      if (raw.length > LIMITS.bytes * 4) fail('BYTE_LIMIT');
      return raw;
    }
    function resetCorrupt(expectedRaw) {
      if (typeof expectedRaw !== 'string' || readRaw() !== expectedRaw) fail('CONFLICT');
      try { parseDocument(expectedRaw); } catch {
        try { storage.removeItem(key); } catch { fail('STORAGE_WRITE'); }
        return read();
      }
      fail('NOT_CORRUPT');
    }
    return { key, read, commit, recoveryText, resetCorrupt };
  }
  return Object.freeze({ VERSION, FORMAT, LIMITS, STATES, SORTS, SCOPES, identity, fold, tag, tags, text, entry, emptyEntry, meaningful,
    blankFilter, filter, view, document, emptyDocument, parseDocument, serialize, entryMap, upsert, bulk, putView, removeView, renameTag, tagInventory, merge, store, copy, fail });
});
