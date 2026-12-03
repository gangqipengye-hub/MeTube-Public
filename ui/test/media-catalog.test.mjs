import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const c = require('../../src/main/webapp/static/js/media-catalog-core.js');
const q = require('../../src/main/webapp/static/js/media-catalog-query.js');
const ui = require('../../src/main/webapp/static/js/media-catalog.js');
const stamp = 123456;
const doc = (entries = [], views = []) => ({ ...c.emptyDocument(), entries, views });
const entry = (id, changes = {}) => ({ ...c.emptyEntry(id), updated: stamp, ...changes });
const filt = changes => ({ ...c.blankFilter(), ...changes });
const view = (id, name, filter = filt({})) => ({ id, name, filter });
const error = code => e => e.code === code;
function memory() {
  const data = new Map();
  return {
    data, getItem: key => data.has(key) ? data.get(key) : null,
    setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key)
  };
}
const v = (id, changes = {}) => ({ id, title: `片段 ${id}`, username: '测试作者', categoryName: '学习', description: '本地测试', playCount: id, fileSize: id * 1024, favorite: false, watchLater: false, hasCover: true, progress: 0, ...changes });
const ids = rows => rows.map(row => row.item.id);
const pageData = (page, count, total = count) => ({ page, size: q.PAGE_SIZE, total, items: Array.from({ length: count }, (_, i) => v((page - 1) * q.PAGE_SIZE + i + 1)) });

test('identity accepts only canonical positive safe integers', () => {
  assert.equal(c.identity(1), '1');
  assert.equal(c.identity('9007199254740991'), '9007199254740991');
  for (const value of [0, -1, 1.5, true, null, undefined, '', '01', ' 1', '1e2', '9007199254740992', {}, []]) assert.throws(() => c.identity(value), error('IDENTITY'));
});
test('entry rejects unknown fields, noncanonical IDs and invalid rating or status', () => {
  assert.throws(() => c.entry({ ...entry(1), owner: 9 }), error('FIELDS'));
  assert.throws(() => c.entry({ ...entry(1), id: '01' }), error('IDENTITY'));
  assert.throws(() => c.entry(entry(1, { rating: 6 })), error('RATING'));
  assert.throws(() => c.entry(entry(1, { rating: '5' })), error('RATING'));
  assert.throws(() => c.entry(entry(1, { status: 'done' })), error('STATUS'));
  assert.throws(() => c.entry(entry(1, { updated: -1 })), error('UPDATED'));
});
test('tags deduplicate NFKC and case variants, preserve first spelling', () => {
  assert.deepEqual(c.tags([' 学习 ', '学习', 'ＡＩ', 'ai', 'AI', '科普']), ['学习', 'ＡＩ', '科普']);
  assert.throws(() => c.tags(['a,b']), error('TAG'));
  assert.throws(() => c.tags(['a\nb']), error('TEXT'));
  assert.throws(() => c.tags(Array(13).fill('a')), error('TAGS'));
});
test('notes normalize line endings and reject control characters without interpreting markup', () => {
  assert.equal(c.entry(entry(1, { note: ' <img onerror=alert(1)>\r\n文字 ' })).note, '<img onerror=alert(1)>\n文字');
  assert.throws(() => c.entry(entry(1, { note: '\u0000' })), error('TEXT'));
  assert.throws(() => c.entry(entry(1, { note: 'a'.repeat(c.LIMITS.note + 1) })), error('TEXT'));
});
test('document canonicalizes meaningful records and sorts by numeric ID', () => {
  assert.deepEqual(c.document(doc([entry(12, { tags: ['x'] }), entry(2, { rating: 5 }), entry(1)])).entries.map(x => x.id), ['2', '12']);
  assert.throws(() => c.document(doc([entry(1), entry(1)])), error('DUPLICATE_ENTRY'));
  assert.throws(() => c.document({ ...doc(), version: 2 }), error('FORMAT'));
  assert.throws(() => c.document({ ...doc(), entries: {} }), error('ENTRY_LIMIT'));
});
test('bounded parsing rejects malformed documents, foreign fields and oversized UTF-8', () => {
  assert.deepEqual(c.parseDocument('\uFEFF' + c.serialize(doc())), doc());
  assert.throws(() => c.parseDocument('{'), error('JSON'));
  assert.throws(() => c.parseDocument('null'), error('FIELDS'));
  assert.throws(() => c.parseDocument('中'.repeat(350000)), error('BYTE_LIMIT'));
  assert.throws(() => c.parseDocument(JSON.stringify({ ...doc(), owner: 1 })), error('FIELDS'));
});
test('document limits reject oversized populated documents atomically', () => {
  const rows = Array.from({ length: 1500 }, (_, i) => entry(i + 1, { note: '字'.repeat(400), rating: 1 }));
  assert.throws(() => c.document(doc(rows)), error('BYTE_LIMIT'));
  assert.throws(() => c.document(doc(Array.from({ length: 1501 }, (_, i) => entry(i + 1)))), error('ENTRY_LIMIT'));
});
test('upsert preserves unrelated fields, removes empty entries and never mutates input', () => {
  const first = doc([entry(1, { tags: ['x'], rating: 4 }), entry(2, { rating: 5 })]);
  const before = JSON.stringify(first);
  const changed = c.upsert(first, 1, { rating: 3 }, 999);
  assert.deepEqual(changed.entries[0], entry(1, { tags: ['x'], rating: 3, updated: 999 }));
  assert.equal(JSON.stringify(first), before);
  assert.deepEqual(c.upsert(changed, 1, { tags: [], rating: 0 }, 1000).entries.map(e => e.id), ['2']);
  assert.throws(() => c.upsert(first, 1, { id: 3 }, 1000), error('FIELDS'));
});
test('no-op edits preserve timestamp and document identity semantics', () => {
  const first = doc([entry(1, { rating: 3 })]);
  assert.deepEqual(c.upsert(first, 1, { rating: 3 }, 1000), first);
  assert.deepEqual(c.upsert(doc(), 1, {}, 1000), doc());
});
test('bulk edit deduplicates targets and preserves nonselected items', () => {
  const first = doc([entry(1, { tags: ['a'], note: 'keep' }), entry(2, { rating: 3 })]);
  const second = c.bulk(first, [1, '1', 3], { kind: 'addTag', value: 'B' }, 999);
  assert.deepEqual(second.entries.map(e => [e.id, e.tags]), [['1', ['a', 'B']], ['2', []], ['3', ['B']]]);
  assert.equal(second.entries[0].note, 'keep');
  assert.equal(second.entries[1].updated, stamp);
  assert.deepEqual(c.bulk(second, [1, 3], { kind: 'removeTag', value: 'b' }, 1000).entries.map(e => e.id), ['1', '2']);
});
test('bulk capacity failure never partially changes input', () => {
  const before = doc([entry(1, { tags: Array.from({ length: 12 }, (_, i) => `tag${i}`) }), entry(2, { rating: 5 })]);
  const text = JSON.stringify(before);
  assert.throws(() => c.bulk(before, [2, 1], { kind: 'addTag', value: 'extra' }, 999), error('TAGS'));
  assert.equal(JSON.stringify(before), text);
  assert.throws(() => c.bulk(before, [], { kind: 'clear', value: null }, 999), error('SELECTION'));
  assert.throws(() => c.bulk(before, Array.from({ length: 201 }, (_, i) => i + 1), { kind: 'clear', value: null }, 999), error('SELECTION'));
});
test('bulk rating/status/clear only affect personal metadata', () => {
  const first = c.bulk(doc(), [1, 2], { kind: 'rating', value: 5 }, 999);
  const second = c.bulk(first, [2], { kind: 'status', value: 'finished' }, 1000);
  assert.equal(second.entries[1].status, 'finished');
  assert.deepEqual(c.bulk(second, [2], { kind: 'clear', value: null }, 1001).entries.map(e => e.id), ['1']);
});
test('saved view enforces filter schema, unique names and limits', () => {
  const first = c.putView(doc(), view('view0001', '科普'));
  assert.throws(() => c.putView(first, view('view0002', ' 科普 ')), error('DUPLICATE_VIEW'));
  assert.throws(() => c.putView(first, view('bad', '新视图')), error('VIEW_ID'));
  assert.throws(() => c.putView(first, view('view0002', '新视图', { ...filt({}), extra: 'x' })), error('FIELDS'));
  assert.deepEqual(c.removeView(first, 'view0001'), doc());
  const full = doc([], Array.from({ length: 32 }, (_, i) => view(`view${String(i).padStart(4, '0')}`, String(i))));
  assert.throws(() => c.putView(full, view('view0033', 'new')), error('VIEW_LIMIT'));
});
test('tag rename merges collisions and updates saved tag filters', () => {
  const before = doc([entry(1, { tags: ['AI', '人工智能'] }), entry(2, { tags: ['ai'] })], [view('view0001', 'AI', filt({ tags: ['AI', '人工智能'] }))]);
  const after = c.renameTag(before, 'ai', '人工智能', 999);
  assert.deepEqual(after.entries.map(e => e.tags), [['人工智能'], ['人工智能']]);
  assert.deepEqual(after.views[0].filter.tags, ['人工智能']);
  assert.deepEqual(c.tagInventory(after), [{ name: '人工智能', count: 2 }]);
  assert.equal(before.entries[0].tags.length, 2);
});
test('merge previews conflicts and does not discard existing records or duplicate views', () => {
  const left = doc([entry(1, { rating: 1 }), entry(2, { tags: ['same'] })], [view('view0001', 'A')]);
  const right = doc([entry(1, { rating: 5 }), entry(2, { tags: ['same'] }), entry(3, { status: 'finished' })], [view('view0002', 'Ａ'), view('view0003', 'B')]);
  const keep = c.merge(left, right);
  assert.deepEqual(keep.summary, { added: 1, identical: 1, conflicts: 1, replaced: 0, viewsAdded: 1, viewsSkipped: 1 });
  assert.equal(keep.document.entries[0].rating, 1);
  assert.equal(c.merge(left, right, 'replace').document.entries[0].rating, 5);
  assert.equal(left.entries.length, 2);
});
test('store isolates accounts and never creates a key for empty no-op commits', () => {
  const storage = memory(), a = c.store(storage, 1), b = c.store(storage, 2);
  a.commit(a.read(), doc()); assert.equal(storage.data.size, 0);
  const snap = a.commit(a.read(), doc([entry(1, { rating: 5 })]));
  assert.equal(snap.document.entries.length, 1);
  assert.deepEqual(b.read().document, doc());
  assert.equal(storage.data.size, 1);
});
test('optimistic storage conflict refuses stale updates', () => {
  const storage = memory(), a = c.store(storage, 1), b = c.store(storage, 1);
  const stale = b.read(); a.commit(a.read(), doc([entry(1, { rating: 5 })]));
  assert.throws(() => b.commit(stale, doc([entry(1, { rating: 1 })])), error('CONFLICT'));
  assert.equal(b.read().document.entries[0].rating, 5);
});
test('storage write failure does not report or mutate a successful snapshot', () => {
  const storage = memory(), a = c.store(storage, 1), before = a.read();
  storage.setItem = () => { throw Error('quota'); };
  assert.throws(() => a.commit(before, doc([entry(1, { rating: 5 })])), error('STORAGE_WRITE'));
  assert.deepEqual(a.read(), before);
});
test('corrupt storage can be backed up and reset only with matching observed bytes', () => {
  const storage = memory(), a = c.store(storage, 1);
  storage.setItem(a.key, '{bad');
  assert.throws(() => a.read(), error('JSON'));
  assert.equal(a.recoveryText(), '{bad');
  storage.setItem(a.key, '{different');
  assert.throws(() => a.resetCorrupt('{bad'), error('CONFLICT'));
  assert.deepEqual(a.resetCorrupt('{different').document, doc());
  const valid = a.commit(a.read(), doc([entry(1, { rating: 3 })]));
  assert.throws(() => a.resetCorrupt(valid.revision), error('NOT_CORRUPT'));
});
test('query tokenizer supports quoted phrases, exclusion, fields and escaped quotes', () => {
  assert.deepEqual(q.tokenize('title:"计算机 网络" -tag:旧 rating:>=4 favorite:yes "A\\\"B"'), [
    { field: 'title', value: '计算机 网络', negate: false }, { field: 'tag', value: '旧', negate: true }, { field: 'rating', value: '>=4', negate: false }, { field: 'favorite', value: 'yes', negate: false }, { field: null, value: 'a"b', negate: false }
  ]);
  assert.deepEqual(q.tokenize(''), []);
});
test('invalid or malformed search terms fail without evaluating code', () => {
  for (const [value, code] of [['foo:bar','QUERY_FIELD'], ['title:"abc','QUERY_QUOTE'], ['"a"b','QUERY_QUOTE'], ['"a\\x"','QUERY_ESCAPE'], ['rating:8','QUERY_RATING'], ['later:maybe','QUERY_BOOLEAN'], ['status:done','QUERY_STATUS'], ['-','QUERY_EMPTY'], ['tag:','QUERY_EMPTY']]) assert.throws(() => q.tokenize(value), error(code));
  assert.throws(() => q.tokenize(Array(25).fill('a').join(' ')), error('QUERY_TERMS'));
});
test('query matches actual server data with account-local metadata', () => {
  const media = [v(1, { title: '计算机 网络', favorite: true }), v(2, { title: '计算机 网络', favorite: false }), v(3, { title: '电影' })];
  const meta = doc([entry(1, { tags: ['学习'], rating: 5, status: 'watching' }), entry(2, { tags: ['学习'], rating: 3, status: 'finished' })]);
  assert.deepEqual(ids(q.query(media, meta, filt({ query: 'title:"计算机 网络" tag:学习 rating:>=4 -status:finished favorite:yes' }))), ['1']);
  assert.deepEqual(ids(q.query(media, meta, filt({ query: '-tag:学习' }))), ['3']);
});
test('tags any/all, unannotated filter and unknown metadata are handled', () => {
  const media = [v(1), v(2), v(3)];
  const meta = doc([entry(1, { tags: ['A','B'] }), entry(2, { tags: ['Ｂ'] }), entry(99, { rating: 5 })]);
  assert.deepEqual(ids(q.query(media, meta, filt({ tags: ['a','b'] }))), ['1']);
  assert.deepEqual(ids(q.query(media, meta, filt({ tags: ['a','b'], match: 'any' }))), ['1','2']);
  assert.deepEqual(ids(q.query(media, meta, filt({ status: 'none', annotatedOnly: true }))), ['1','2']);
  assert.deepEqual(ids(q.query(media, meta, filt({ minRating: 1 }))), []);
});
test('stable sorts, projection round-trip and duplicate ID elimination', () => {
  const media = [v(1, { title: 'Z' }), v(2, { title: 'A' }), v(3, { title: 'C' }), v(1)];
  const meta = doc([entry(1, { rating: 4 }), entry(2, { rating: 4 })]);
  assert.deepEqual(ids(q.query(media, meta, filt({ sort: 'rating', direction: 'desc' }))), ['1','2','3']);
  assert.deepEqual(ids(q.query(media, meta, filt({ sort: 'title', direction: 'asc' }))), ['2','3','1']);
  assert.deepEqual(ids(q.query(media.map(q.video), meta, filt({ query: 'author:测试作者 cover:yes', sort: 'plays' }))), ['3','2','1']);
});
test('facet counts reflect filtered rows, not hidden or nonexistent media', () => {
  const rows = q.query([v(1), v(2), v(3)], doc([entry(1, { tags: ['A'], rating: 5 }), entry(2, { tags: ['a'], rating: 4, status: 'paused' })]), filt({ minRating: 4 }));
  const f = q.facets(rows);
  assert.equal(f.count, 2); assert.equal(f.statuses.paused, 1); assert.equal(f.ratings[5], 1);
  assert.deepEqual(f.tags, [{ name: 'A', count: 2 }]);
});
test('server projection excludes internal file fields and rejects unsafe identity', () => {
  const result = q.video(v(1, { filePath: 'PRIVATE', contentSha256: 'SECRET', creatorNames: '公开作者' }));
  assert.equal(result.author, '公开作者'); assert.equal('filePath' in result, false); assert.equal('contentSha256' in result, false);
  assert.throws(() => q.video(v('1/../../')), error('IDENTITY'));
});
test('pagination validates actual contract and constructs fixed same-origin relative paths', () => {
  assert.equal(q.requestPath('all', 2), '/videos?scope=all&sort=latest&page=2&size=60');
  assert.throws(() => q.requestPath('https://other', 1), error('PAGE'));
  assert.throws(() => q.requestPath('all', 21), error('PAGE'));
  assert.throws(() => q.validatePage({ ...pageData(1, 2), size: 10 }, 1), error('VIDEO_RESPONSE'));
  assert.throws(() => q.validatePage(pageData(2, 2), 1), error('VIDEO_RESPONSE'));
});
test('bounded scan combines pages and explicitly reports complete snapshot', async () => {
  const calls = [], progress = [];
  const result = await q.scan({ scope: 'favorites', request: async (url, signal) => { calls.push(url); return calls.length === 1 ? pageData(1, 60, 61) : pageData(2, 1, 61); }, onProgress: value => progress.push(value) });
  assert.equal(calls.length, 2); assert.equal(result.items.length, 61); assert.equal(result.complete, true); assert.equal(result.capped, false);
  assert.deepEqual(progress.map(p => p.count), [60, 61]);
});
test('capped scan never claims a full library', async () => {
  const result = await q.scan({ maxPages: 2, request: async url => pageData(Number(new URL(url, 'https://fixture.invalid').searchParams.get('page')), 60, 1000) });
  assert.equal(result.items.length, 120); assert.equal(result.complete, false); assert.equal(result.capped, true);
});
test('duplicate or changing pages invalidate completeness', async () => {
  let count = 0;
  const result = await q.scan({ request: async () => ++count === 1 ? pageData(1, 60, 61) : { page: 2, size: 60, total: 62, items: [v(60), v(61)] } });
  assert.equal(result.changed, true); assert.equal(result.complete, false); assert.equal(result.items.length, 61);
});
test('abort before start causes no request; abort during request discards response', async () => {
  const a = new AbortController(); a.abort(); let calls = 0;
  await assert.rejects(q.scan({ signal: a.signal, request: async () => { calls++; } }), error('CANCELED'));
  assert.equal(calls, 0);
  const b = new AbortController();
  await assert.rejects(q.scan({ signal: b.signal, request: async () => { b.abort(); return pageData(1, 1); } }), error('CANCELED'));
});
test('account/route generation invalidation refuses a stale network response', async () => {
  let active = true;
  await assert.rejects(q.scan({ current: () => active, request: async () => { active = false; return pageData(1, 1); } }), error('CANCELED'));
});
test('UI helper formats sizes and elapsed time without exposing raw storage paths', () => {
  assert.equal(ui.formatSize(1024 ** 2), '1.0 MiB');
  assert.equal(ui.formatTime(3661), '01:01:01');
  assert.equal(ui.formatTime(59), '00:59');
});
