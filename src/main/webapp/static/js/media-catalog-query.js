/* Bounded local search over explicitly fetched video records; never writes server state. */
(function (root, factory) {
  'use strict';
  const core = typeof module === 'object' && module.exports ? require('./media-catalog-core.js') : root.meTubeCatalogCore;
  const api = factory(core);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && root.document) root.meTubeCatalogQuery = api;
})(typeof window === 'undefined' ? null : window, function (core) {
  'use strict';
  const PAGE_SIZE = 60;
  const MAX_PAGES = 20;
  const MAX_ITEMS = PAGE_SIZE * MAX_PAGES;
  const fail = core.fail;
  const normalized = core.fold;
  const fields = new Set(['title', 'author', 'category', 'tag', 'note', 'status', 'rating', 'favorite', 'later', 'cover']);
  const truth = new Map([['yes', true], ['true', true], ['1', true], ['no', false], ['false', false], ['0', false]]);
  // Query grammar: whitespace-separated terms, optional leading -, optional field:,
  // quotes and escaped quote/backslash. All terms are ANDed, no implicit regex.
  function tokenize(raw) {
    const query = core.text(raw, core.LIMITS.query);
    const terms = [];
    let cursor = 0;
    function readValue() {
      let value = '';
      if (query[cursor] === '"') {
        cursor++;
        let closed = false;
        while (cursor < query.length) {
          const ch = query[cursor++];
          if (ch === '"') { closed = true; break; }
          if (ch === '\\') {
            const next = query[cursor++];
            if (next !== '"' && next !== '\\') fail('QUERY_ESCAPE');
            value += next;
          } else value += ch;
        }
        if (!closed || (cursor < query.length && !/\s/.test(query[cursor]))) fail('QUERY_QUOTE');
      } else {
        while (cursor < query.length && !/\s/.test(query[cursor])) {
          const ch = query[cursor++];
          if (ch === '"') fail('QUERY_QUOTE');
          value += ch;
        }
      }
      if (!value.trim()) fail('QUERY_EMPTY');
      return value;
    }
    while (cursor < query.length) {
      while (/\s/.test(query[cursor] || '') && cursor < query.length) cursor++;
      if (cursor >= query.length) break;
      let negate = false;
      if (query[cursor] === '-') { negate = true; cursor++; }
      let field = null;
      const prefix = /^([a-zA-Z]+):/.exec(query.slice(cursor));
      if (prefix) {
        field = prefix[1].toLowerCase();
        if (!fields.has(field)) fail('QUERY_FIELD');
        cursor += prefix[0].length;
      }
      const value = normalized(readValue());
      if (!value) fail('QUERY_EMPTY');
      if (field === 'status' && !core.STATES.includes(value)) fail('QUERY_STATUS');
      if (field === 'rating' && !/^(?:>=|<=|=|>|<)?[0-5]$/.test(value)) fail('QUERY_RATING');
      if (['favorite', 'later', 'cover'].includes(field) && !truth.has(value)) fail('QUERY_BOOLEAN');
      terms.push({ field, value, negate });
      if (terms.length > 24) fail('QUERY_TERMS');
    }
    return terms;
  }
  // Preserve only a small display projection; never persist file paths, usernames, or server data.
  function video(value) {
    if (!value || typeof value !== 'object') fail('VIDEO_RESPONSE');
    const id = core.identity(value.id);
    const str = (v, max) => typeof v === 'string' ? v.slice(0, max) : '';
    const num = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0;
    return { id, title: str(value.title, 240) || '未命名视频', author: str(value.creatorNames || value.username, 240),
      category: str(value.categoryName, 120), description: str(value.description, 1200), plays: num(value.playCount),
      size: num(value.fileSize), progress: num(value.progress), favorite: value.favorite === true,
      later: value.watchLater === true, cover: value.hasCover === true };
  }
  function ratingMatch(rating, value) {
    const match = /^(>=|<=|=|>|<)?([0-5])$/.exec(value);
    const expected = Number(match[2]);
    switch (match[1]) {
      case '>=': return rating >= expected;
      case '<=': return rating <= expected;
      case '>': return rating > expected;
      case '<': return rating < expected;
      default: return rating === expected;
    }
  }
  function matchesTerm(item, meta, term) {
    const contains = v => normalized(v).includes(term.value);
    let match;
    switch (term.field) {
      case 'title': match = contains(item.title); break;
      case 'author': match = contains(item.author); break;
      case 'category': match = contains(item.category); break;
      case 'tag': match = meta.tags.some(t => normalized(t) === term.value); break;
      case 'note': match = contains(meta.note); break;
      case 'status': match = meta.status === term.value; break;
      case 'rating': match = ratingMatch(meta.rating, term.value); break;
      case 'favorite': match = item.favorite === truth.get(term.value); break;
      case 'later': match = item.later === truth.get(term.value); break;
      case 'cover': match = item.cover === truth.get(term.value); break;
      default: match = [item.title, item.author, item.category, item.description, meta.note, ...meta.tags].some(contains);
    }
    return term.negate ? !match : match;
  }
  function query(videos, catalog, rawFilter) {
    if (!Array.isArray(videos) || videos.length > MAX_ITEMS) fail('VIDEO_LIMIT');
    const f = core.filter(rawFilter), terms = tokenize(f.query), meta = core.entryMap(catalog);
    const ids = new Set();
    const selected = f.tags.map(normalized);
    const rows = [];
    for (const [index, raw] of videos.entries()) {
      const item = video(raw);
      // The public query API also accepts an already normalized display projection.
      if (typeof raw.author === 'string') item.author = raw.author.slice(0, 240);
      if (typeof raw.category === 'string') item.category = raw.category.slice(0, 120);
      if (typeof raw.plays === 'number' && Number.isFinite(raw.plays) && raw.plays >= 0) item.plays = raw.plays;
      if (typeof raw.size === 'number' && Number.isFinite(raw.size) && raw.size >= 0) item.size = raw.size;
      if (typeof raw.later === 'boolean') item.later = raw.later;
      if (typeof raw.cover === 'boolean') item.cover = raw.cover;
      if (ids.has(item.id)) continue;
      ids.add(item.id);
      const info = meta.get(item.id) || core.emptyEntry(item.id);
      if (f.annotatedOnly && !core.meaningful(info)) continue;
      if (f.status !== 'any' && info.status !== f.status) continue;
      if (info.rating < f.minRating) continue;
      const actual = new Set(info.tags.map(normalized));
      if (selected.length && !(f.match === 'all' ? selected.every(t => actual.has(t)) : selected.some(t => actual.has(t)))) continue;
      if (!terms.every(term => matchesTerm(item, info, term))) continue;
      rows.push({ item, meta: info, index });
    }
    if (f.sort !== 'server') {
      const compare = (a, b) => {
        switch (f.sort) {
          case 'title': return a.item.title.localeCompare(b.item.title, 'zh-CN', { numeric: true, sensitivity: 'base' });
          case 'rating': return a.meta.rating - b.meta.rating;
          case 'updated': return a.meta.updated - b.meta.updated;
          case 'plays': return a.item.plays - b.item.plays;
          case 'size': return a.item.size - b.item.size;
          default: return 0;
        }
      };
      const direction = f.direction === 'asc' ? 1 : -1;
      rows.sort((a, b) => direction * compare(a, b) || a.index - b.index);
    }
    return rows.map(({ item, meta }) => ({ item, meta }));
  }
  function facets(rows) {
    const statuses = Object.fromEntries(core.STATES.map(s => [s, 0])), ratings = [0, 0, 0, 0, 0, 0];
    const tagMap = new Map();
    for (const { meta } of rows) {
      statuses[meta.status]++;
      ratings[meta.rating]++;
      for (const tag of meta.tags) {
        const key = normalized(tag), row = tagMap.get(key) || { name: tag, count: 0 };
        row.count++; tagMap.set(key, row);
      }
    }
    return { count: rows.length, statuses, ratings, tags: [...tagMap.values()].sort((a, b) => b.count - a.count || normalized(a.name).localeCompare(normalized(b.name))) };
  }
  function validatePage(value, page) {
    if (!value || typeof value !== 'object' || !Array.isArray(value.items) || value.items.length > PAGE_SIZE || value.page !== page || value.size !== PAGE_SIZE || !Number.isSafeInteger(value.total) || value.total < 0) fail('VIDEO_RESPONSE');
    return { items: value.items.map(video), total: value.total };
  }
  function requestPath(scope, page) {
    if (!core.SCOPES.includes(scope) || !Number.isSafeInteger(page) || page < 1 || page > MAX_PAGES) fail('PAGE');
    return `/videos?${new URLSearchParams({ scope, sort: 'latest', page: String(page), size: String(PAGE_SIZE) })}`;
  }
  async function scan({ request, scope = 'all', signal, current = () => true, onProgress = () => {}, maxPages = MAX_PAGES }) {
    if (typeof request !== 'function' || !Number.isSafeInteger(maxPages) || maxPages < 1 || maxPages > MAX_PAGES) fail('PAGE');
    const guard = () => { if (signal?.aborted || !current()) fail('CANCELED'); };
    const rows = new Map();
    let total = 0, initialTotal = null, pages = 0, changed = false, exhausted = false;
    for (let page = 1; page <= maxPages; page++) {
      guard();
      const raw = await request(requestPath(scope, page), signal);
      guard();
      const data = validatePage(raw, page);
      total = data.total;
      if (initialTotal === null) initialTotal = total; else if (total !== initialTotal) changed = true;
      for (const item of data.items) {
        if (rows.has(item.id)) changed = true;
        rows.set(item.id, item);
      }
      pages = page;
      if (page * PAGE_SIZE >= total || data.items.length < PAGE_SIZE) exhausted = true;
      // A short interior page or duplicate ID is a changing, not an authoritative, snapshot.
      if (data.items.length < PAGE_SIZE && page * PAGE_SIZE < total) changed = true;
      onProgress({ count: rows.size, total, pages, changed });
      if (exhausted) break;
    }
    guard();
    return { items: [...rows.values()], total, pages, changed, complete: exhausted && !changed && rows.size === total, capped: !exhausted };
  }
  return Object.freeze({ PAGE_SIZE, MAX_PAGES, MAX_ITEMS, tokenize, video, query, facets, requestPath, scan, validatePage });
});
