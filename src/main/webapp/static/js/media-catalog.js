/* Original native DOM integration for MeTube personal catalog. */
(function (global, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./media-catalog-core.js'), require('./media-catalog-query.js'));
  else global.meTubeMediaCatalog = factory(global.meTubeCatalogCore, global.meTubeCatalogQuery);
})(typeof window === 'undefined' ? null : window, function (core, query) {
  'use strict';
  const statusNames = { none: '未设置', planned: '计划观看', watching: '观看中', finished: '已看完', paused: '暂缓' };
  const scopeNames = { all: '全部视频', favorites: '收藏', watchlater: '稍后观看', uploads: '我的上传', history: '历史', following: '关注动态' };
  const sortNames = { server: '原列表顺序', title: '标题', rating: '个人评分', updated: '标记更新时间', plays: '播放次数', size: '文件大小' };
  const errorNames = { CONFLICT: '其他窗口已修改个人目录。请重新读取后再编辑。', STORAGE_WRITE: '浏览器存储写入失败。请导出备份并检查剩余空间。', STORAGE_READ: '浏览器存储不可用。', BYTE_LIMIT: '超过个人目录容量或导入文件过大。', ENTRY_LIMIT: '最多保存 1500 个视频的个人标记。', VIEW_LIMIT: '最多保存 32 个筛选视图。', TAGS: '每个视频最多 12 个标签。', TAG: '标签不能为空、过长或包含逗号。', TEXT: '文本为空、过长或包含不允许的字符。', QUERY_FIELD: '未知搜索字段。请查看搜索语法。', QUERY_QUOTE: '引号不完整或引号后缺少空格。', QUERY_ESCAPE: '引号内只支持转义引号与反斜杠。', QUERY_RATING: '评分条件应为 0–5，例如 rating:>=4。', QUERY_BOOLEAN: '布尔字段使用 yes 或 no。', QUERY_STATUS: '未知观看状态。', QUERY_EMPTY: '搜索条件不能为空。', DUPLICATE_VIEW: '筛选视图名称已存在。', DUPLICATE_ENTRY: '导入文件存在重复的视频 ID。', JSON: '文件不是有效 JSON。', FORMAT: '不是受支持的 MeTube 个人目录格式。', VIDEO_RESPONSE: '视频列表响应格式异常。', CANCELED: '已停止读取。', SELECTION: '请先选择视频，每批最多 200 项。' };
  const PAGE_DISPLAY = 24;
  const routeScopes = { library: 'all', favorites: 'favorites', watchlater: 'watchlater', uploads: 'uploads', history: 'history', following: 'following' };
  let active = null;
  function unmount() { if (active) { const previous = active; active = null; previous.dispose(); } }
  function message(error) { return errorNames[error?.code] || '操作未完成。请检查输入、文件或本地服务后重试。'; }
  function formatSize(size) { if (!size) return '大小未知'; const unit = size >= 1024 ** 3 ? [1024 ** 3, 'GiB'] : size >= 1024 ** 2 ? [1024 ** 2, 'MiB'] : [1024, 'KiB']; return `${(size / unit[0]).toFixed(1)} ${unit[1]}`; }
  function formatTime(seconds) { const value = Math.floor(seconds); return `${Math.floor(value / 3600) ? String(Math.floor(value / 3600)).padStart(2, '0') + ':' : ''}${String(Math.floor(value / 60) % 60).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`; }
  function mount(options) {
    unmount();
    const { root, userId, route, request, current = () => true } = options;
    if (!root || !current() || !core || !query) return () => {};
    const isWatch = route === 'watch';
    const anchor = isWatch ? root.querySelector('.watch-info') : root.querySelector('.library-toolbar');
    if ((!isWatch && !Object.hasOwn(routeScopes, route)) || !anchor) return () => {};
    const doc = root.ownerDocument, win = doc.defaultView;
    let storage;
    try { storage = options.storage || win.localStorage; } catch { return () => {}; }
    let repository, watch;
    try { repository = core.store(storage, userId); if (isWatch) watch = query.video(options.video); } catch { return () => {}; }
    let disposed = false, snapshot = null, filter = { ...core.blankFilter(), scope: routeScopes[route] || 'all' };
    let scanResult = null, scanToken = 0, scanController = null, fileToken = 0, page = 1, editing = null, pendingImport = null;
    let selected = new Set(), rows = [], downloadUrls = new Map();
    const listeners = new win.AbortController();
    const isLive = () => !disposed && root.isConnected && current() && panel.isConnected;
    const element = (name, className = '', content) => {
      const node = doc.createElement(name);
      if (className) node.className = className;
      if (content !== undefined) node.textContent = String(content);
      return node;
    };
    function button(label, handler, extra = '') {
      const node = element('button', `mc-button ${extra}`.trim(), label);
      node.type = 'button';
      if (handler) node.addEventListener('click', () => { if (isLive()) { try { handler(); } catch (error) { report(message(error), true); } } });
      return node;
    }
    function input(type, max, value = '') {
      const node = element('input', 'mc-input');
      node.type = type;
      if (max) node.maxLength = max;
      node.value = value;
      return node;
    }
    function select(values, labels) {
      const node = element('select', 'mc-input');
      for (const value of values) {
        const option = element('option', '', labels[value] ?? String(value));
        option.value = String(value);
        node.append(option);
      }
      return node;
    }
    function field(label, control) {
      const wrap = element('label', 'mc-field');
      control.setAttribute('aria-label', label);
      wrap.append(element('span', '', label), control);
      return wrap;
    }
    function checkbox(label) {
      const box = input('checkbox');
      box.setAttribute('aria-label', label);
      const wrapper = element('label', 'mc-check');
      wrapper.append(box, element('span', '', label));
      return { box, wrapper };
    }
    function formAction(form, handler) {
      form.addEventListener('submit', event => { event.preventDefault(); if (isLive()) { try { handler(); } catch (error) { report(message(error), true); } } });
    }
    const panel = element('section', 'mc-panel');
    panel.setAttribute('aria-label', isWatch ? '视频个人标记' : '智能媒体目录');
    const disclosure = element('details', 'mc-disclosure');
    const summary = element('summary', 'mc-summary', isWatch ? '个人标签、评分与备注' : '智能媒体目录');
    const body = element('div', 'mc-body');
    disclosure.append(summary, body);
    panel.append(disclosure);
    const notice = element('p', 'mc-muted', '个人标记保存在当前浏览器，按账号和视频 ID 区分，不修改服务器收藏、历史或媒体。备份仅用于同一个媒体库和账号；重新初始化库后请不要直接恢复旧 ID。');
    const feedback = element('p', 'mc-feedback');
    feedback.setAttribute('role', 'status');
    feedback.setAttribute('aria-live', 'polite');
    const recovery = element('div', 'mc-recovery');
    recovery.hidden = true;
    const content = element('div', 'mc-content');
    body.append(notice, feedback, recovery, content);
    anchor.after(panel);
    function report(text, error = false) {
      if (!isLive()) return;
      feedback.textContent = text;
      feedback.classList.toggle('mc-error', error);
    }
    function getSnapshot() {
      try { snapshot = repository.read(); recovery.hidden = true; content.hidden = false; return true; }
      catch (error) {
        snapshot = null; content.hidden = true; recovery.hidden = false;
        recovery.replaceChildren(element('p', '', '个人目录无法读取。不会自动清空原始数据。可下载原始备份后重试。'));
        recovery.append(button('重试读取', () => { if (getSnapshot()) { report('已重新读取。'); renderAll(); } }),
          button('下载原始备份', () => download('metube-catalog-recovery.json', repository.recoveryText())));
        if (!['STORAGE_READ', 'STORAGE_WRITE'].includes(error.code)) {
          let corruptRaw;
          try { corruptRaw = repository.recoveryText(); } catch { return false; }
          const confirm = checkbox('我已备份原始文件，并确认清除损坏的个人标记');
          const reset = button('清除损坏数据', () => {
            if (!confirm.box.checked) return report('请先确认。', true);
            snapshot = repository.resetCorrupt(corruptRaw); recovery.hidden = true; content.hidden = false; report('已清除损坏的个人目录。'); renderAll();
          }, 'mc-danger');
          recovery.append(confirm.wrapper, reset);
        }
        report(message(error), true); return false;
      }
    }
    function persist(candidate, success) {
      if (!snapshot) return false;
      try { snapshot = repository.commit(snapshot, candidate); }
      catch (error) { report(message(error), true); return false; }
      report(success); return true;
    }
    function download(name, value) {
      const blob = new win.Blob([value], { type: 'application/json;charset=utf-8' });
      const url = win.URL.createObjectURL(blob);
      const a = element('a'); a.href = url; a.download = name;
      doc.body.append(a); a.click(); a.remove();
      const timer = win.setTimeout(() => { if (downloadUrls.delete(url)) win.URL.revokeObjectURL(url); }, 2000);
      downloadUrls.set(url, timer);
    }
    const editor = element('form', 'mc-editor'); editor.hidden = true;
    const editorHeading = element('h3', '', '编辑个人标记');
    const tagsInput = input('text', 400), ratingInput = select([0, 1, 2, 3, 4, 5], { 0: '未评分', 1: '1 / 5', 2: '2 / 5', 3: '3 / 5', 4: '4 / 5', 5: '5 / 5' });
    const statusInput = select(core.STATES, statusNames);
    const noteInput = element('textarea', 'mc-input'); noteInput.maxLength = core.LIMITS.note; noteInput.rows = 3;
    const editorFields = element('div', 'mc-form-grid');
    editorFields.append(field('标签（逗号分隔）', tagsInput), field('个人评分', ratingInput), field('观看状态', statusInput), field('备注', noteInput));
    const editorButtons = element('div', 'mc-actions');
    const save = button('保存标记', null, 'mc-primary'); save.type = 'submit';
    editorButtons.append(save, button('取消', () => closeEditor(true)));
    const clearConfirm = checkbox('确认清除这个视频的个人标记');
    const clear = button('清除标记', () => {
      if (!editing || !clearConfirm.box.checked) return report('请先确认清除。', true);
      if (editing.revision !== snapshot.revision) return report(errorNames.CONFLICT, true);
      const item = editing.item;
      const candidate = core.bulk(snapshot.document, [item.id], { kind: 'clear', value: null }, Date.now());
      if (persist(candidate, '个人标记已清除，原视频未修改。')) { closeEditor(false); renderAll(); }
    }, 'mc-danger');
    editorButtons.append(clearConfirm.wrapper, clear);
    editor.append(editorHeading, editorFields, editorButtons);
    const watchCard = element('div', 'mc-watch-card');
    const filterForm = element('form', 'mc-filters');
    const search = input('search', core.LIMITS.query); search.placeholder = 'tag:学习 rating:>=4 -status:finished';
    const filterTags = input('text', 400); filterTags.placeholder = '学习, 科普';
    const tagMatch = select(['all', 'any'], { all: '包含全部标签', any: '包含任一标签' });
    const filterStatus = select(['any', ...core.STATES], { any: '全部状态', ...statusNames });
    const minRating = select([0, 1, 2, 3, 4, 5], { 0: '全部评分', 1: '至少 1 分', 2: '至少 2 分', 3: '至少 3 分', 4: '至少 4 分', 5: '5 分' });
    const sort = select(core.SORTS, sortNames), direction = select(['desc', 'asc'], { desc: '降序', asc: '升序' });
    const scope = select(core.SCOPES, scopeNames);
    const annotated = checkbox('仅有个人标记');
    const fields = element('div', 'mc-form-grid');
    fields.append(field('范围', scope), field('高级搜索', search), field('标签', filterTags), field('标签匹配方式', tagMatch), field('观看状态', filterStatus), field('最低评分', minRating), field('排序', sort), field('方向', direction), annotated.wrapper);
    const load = button('读取媒体列表', () => void runScan());
    const cancel = button('停止读取', () => stopScan('已停止读取；保留上一次完整结果。'));
    cancel.disabled = true;
    const apply = button('应用筛选', null, 'mc-primary'); apply.type = 'submit';
    const reset = button('重置筛选', () => { filter = { ...core.blankFilter(), scope: filter.scope }; syncFilter(); page = 1; selected.clear(); renderResults(); });
    const filterActions = element('div', 'mc-actions'); filterActions.append(load, cancel, apply, reset);
    const help = element('details', 'mc-help'); help.append(element('summary', '', '高级搜索语法'), element('p', '', '关键词之间为 AND；双引号可包含空格；减号排除。例如：title:"计算机 网络" tag:学习 rating:>=4 -status:finished。字段：title、author、category、tag、note、status、rating、favorite、later、cover。布尔值用 yes/no；状态用 planned、watching、finished、paused、none。'));
    filterForm.append(fields, filterActions, help);
    const viewsSection = element('section', 'mc-subsection');
    const viewsTitle = element('h3', '', '智能收藏夹 / 保存筛选');
    const viewList = element('div', 'mc-views');
    const viewForm = element('form', 'mc-actions');
    const viewName = input('text', core.LIMITS.viewName); viewName.placeholder = '例如：学习资料';
    const saveView = button('保存当前筛选', null); saveView.type = 'submit';
    viewForm.append(field('名称', viewName), saveView);
    viewsSection.append(viewsTitle, viewList, viewForm);
    const tagSection = element('details', 'mc-subsection'); tagSection.append(element('summary', '', '标签管理'));
    const tagList = element('div', 'mc-tag-list');
    const renameForm = element('form', 'mc-actions');
    const oldTag = select([], {}), newTag = input('text', core.LIMITS.tag);
    const renameButton = button('合并 / 重命名', null); renameButton.type = 'submit';
    renameForm.append(field('原标签', oldTag), field('新名称', newTag), renameButton); tagSection.append(tagList, renameForm);
    const resultArea = element('section', 'mc-results');
    const resultStatus = element('p', 'mc-muted', '点击“读取媒体列表”后再进行高级筛选。每次最多读取 1200 个视频。');
    resultStatus.setAttribute('role', 'status');
    const stats = element('div', 'mc-stats');
    const results = element('div', 'mc-rows');
    const pagination = element('div', 'mc-actions');
    const bulkForm = element('form', 'mc-bulk');
    const selectionLabel = element('p', 'mc-muted', '未选择视频');
    const selectPage = button('选择本页', () => {
      const ids = rows.slice((page - 1) * PAGE_DISPLAY, page * PAGE_DISPLAY).map(r => r.item.id);
      if (new Set([...selected, ...ids]).size > 200) return report('每批最多 200 个视频。', true);
      for (const id of ids) selected.add(id); renderResults();
    });
    const deselect = button('清空选择', () => { selected.clear(); renderResults(); });
    const operation = select(['addTag', 'removeTag', 'rating', 'status', 'clear'], { addTag: '添加标签', removeTag: '移除标签', rating: '设置评分', status: '设置观看状态', clear: '清除个人标记' });
    const bulkTag = input('text', core.LIMITS.tag);
    const bulkRating = select([0, 1, 2, 3, 4, 5], {});
    const bulkStatus = select(core.STATES, statusNames);
    const bulkTagField = field('标签', bulkTag), bulkRatingField = field('评分', bulkRating), bulkStatusField = field('状态', bulkStatus);
    const bulkConfirm = checkbox('确认清除所选个人标记，不删除视频');
    const bulkApply = button('执行批量修改', null, 'mc-primary'); bulkApply.type = 'submit';
    bulkForm.append(selectionLabel, selectPage, deselect, field('批量操作', operation), bulkTagField, bulkRatingField, bulkStatusField, bulkConfirm.wrapper, bulkApply);
    function updateBulkControls() {
      bulkTagField.hidden = !['addTag', 'removeTag'].includes(operation.value);
      bulkRatingField.hidden = operation.value !== 'rating';
      bulkStatusField.hidden = operation.value !== 'status';
      bulkConfirm.wrapper.hidden = operation.value !== 'clear'; bulkConfirm.box.checked = false;
    }
    operation.addEventListener('change', updateBulkControls); updateBulkControls();
    resultArea.append(resultStatus, stats, bulkForm, results, pagination);
    const transfer = element('details', 'mc-subsection'); transfer.append(element('summary', '', '备份与恢复个人目录'));
    const transferButtons = element('div', 'mc-actions');
    const file = input('file'); file.accept = '.json,application/json';
    const importArea = element('div', 'mc-import'); importArea.hidden = true;
    const importStatus = element('p', 'mc-muted');
    const policy = select(['keep', 'replace'], { keep: '保留当前冲突记录', replace: '用导入文件替换冲突记录' });
    const importConfirm = checkbox('我确认备份属于同一媒体库和账号，理解视频 ID 不会自动匹配其他库');
    const importApply = button('确认合并', () => {
      if (!pendingImport || !importConfirm.box.checked) return report('请确认备份归属。', true);
      if (pendingImport.revision !== snapshot.revision) return report('导入预览已过期，请重新选择文件。', true);
      const preview = core.merge(snapshot.document, pendingImport.document, policy.value);
      if (persist(preview.document, '个人目录已合并。')) { clearImport(); closeEditor(false); renderAll(); }
    }, 'mc-primary');
    importArea.append(importStatus, field('冲突策略', policy), importConfirm.wrapper, importApply, button('取消导入', clearImport));
    transferButtons.append(button('导出 JSON', () => download('metube-catalog.json', core.serialize(snapshot.document))), field('选择 JSON 备份', file), button('重新读取本地标记', () => { clearImport(); closeEditor(false); if (getSnapshot()) { renderAll(); report('已重新读取本地标记。'); } }));
    transfer.append(transferButtons, importArea);
    if (isWatch) content.append(watchCard, editor, transfer);
    else content.append(filterForm, viewsSection, tagSection, editor, resultArea, transfer);
    function clearImport() { fileToken++; pendingImport = null; importArea.hidden = true; file.value = ''; importConfirm.box.checked = false; }
    function previewImport() {
      if (!pendingImport || !snapshot) return;
      const { summary } = core.merge(snapshot.document, pendingImport.document, policy.value);
      importStatus.textContent = `新增标记 ${summary.added} · 相同 ${summary.identical} · 冲突 ${summary.conflicts} · 将替换 ${summary.replaced} · 新视图 ${summary.viewsAdded} · 跳过视图 ${summary.viewsSkipped}`;
    }
    policy.addEventListener('change', () => { try { previewImport(); } catch (e) { clearImport(); report(message(e), true); } });
    file.addEventListener('change', async () => {
      const chosen = file.files?.[0]; pendingImport = null; importArea.hidden = true;
      const token = ++fileToken;
      if (!chosen) return;
      try {
        if (chosen.size > core.LIMITS.bytes) core.fail('BYTE_LIMIT');
        const raw = await chosen.text();
        if (!isLive() || token !== fileToken) return;
        const incoming = core.parseDocument(raw);
        for (const view of incoming.views) query.tokenize(view.filter.query);
        pendingImport = { document: incoming, revision: snapshot.revision }; importArea.hidden = false; importConfirm.box.checked = false; policy.value = 'keep'; previewImport();
      } catch (error) { if (isLive() && token === fileToken) { clearImport(); report(message(error), true); } }
    });
    function openEditor(item, trigger) {
      if (!snapshot) return;
      const info = snapshot.document.entries.find(row => row.id === item.id) || core.emptyEntry(item.id);
      editing = { item, trigger, revision: snapshot.revision };
      editorHeading.textContent = `编辑：${item.title}`;
      tagsInput.value = info.tags.join(', '); ratingInput.value = String(info.rating); statusInput.value = info.status; noteInput.value = info.note;
      clearConfirm.box.checked = false; editor.hidden = false; tagsInput.focus();
    }
    function closeEditor(focus) {
      const trigger = editing?.trigger;
      editing = null; editor.hidden = true; noteInput.value = ''; tagsInput.value = ''; clearConfirm.box.checked = false;
      if (focus && trigger?.isConnected) trigger.focus();
    }
    const splitTags = raw => raw.split(/[,，]/).map(t => t.trim()).filter(Boolean);
    formAction(editor, () => {
      if (!editing) return;
      if (editing.revision !== snapshot.revision) return report(errorNames.CONFLICT, true);
      const { item } = editing;
      const candidate = core.upsert(snapshot.document, item.id, { tags: splitTags(tagsInput.value), rating: Number(ratingInput.value), status: statusInput.value, note: noteInput.value }, Date.now());
      if (persist(candidate, '个人标记已保存。')) { closeEditor(false); renderAll(); }
    });
    function readFilter() {
      const next = core.filter({ query: search.value, tags: splitTags(filterTags.value), match: tagMatch.value, status: filterStatus.value, minRating: Number(minRating.value), annotatedOnly: annotated.box.checked, sort: sort.value, direction: direction.value, scope: scope.value });
      query.tokenize(next.query);
      return next;
    }
    function syncFilter() {
      search.value = filter.query; filterTags.value = filter.tags.join(', '); tagMatch.value = filter.match; filterStatus.value = filter.status; minRating.value = String(filter.minRating); annotated.box.checked = filter.annotatedOnly; sort.value = filter.sort; direction.value = filter.direction; scope.value = filter.scope;
    }
    function applyFilter(next) {
      if (next.scope !== filter.scope) { stopScan(); scanResult = null; selected.clear(); }
      filter = next; page = 1; selected.clear(); syncFilter(); renderResults();
    }
    formAction(filterForm, () => { applyFilter(readFilter()); report('已应用筛选。'); });
    formAction(viewForm, () => {
      const currentFilter = readFilter();
      const id = win.crypto?.randomUUID?.().replace(/-/g, '') || `view_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      const name = viewName.value;
      if (persist(core.putView(snapshot.document, { id, name, filter: currentFilter }), '已保存筛选。')) { viewName.value = ''; renderViews(); }
    });
    formAction(renameForm, () => {
      if (!oldTag.value) return report('没有可重命名的标签。', true);
      if (persist(core.renameTag(snapshot.document, oldTag.value, newTag.value, Date.now()), '标签和已保存筛选的标签字段已更新；搜索语句中的 tag: 条件需手动检查。')) { newTag.value = ''; closeEditor(false); renderAll(); }
    });
    formAction(bulkForm, () => {
      if (!selected.size) return report('请先选择视频。', true);
      const kind = operation.value;
      if (kind === 'clear' && !bulkConfirm.box.checked) return report('请确认清除。', true);
      const value = ['addTag', 'removeTag'].includes(kind) ? bulkTag.value : kind === 'rating' ? Number(bulkRating.value) : kind === 'status' ? bulkStatus.value : null;
      if (persist(core.bulk(snapshot.document, [...selected], { kind, value }, Date.now()), `已更新 ${selected.size} 个视频的个人标记。`)) { selected.clear(); closeEditor(false); updateBulkControls(); renderAll(); }
    });
    function stopScan(text) {
      scanToken++; scanController?.abort(); scanController = null; load.disabled = false; cancel.disabled = true;
      if (text) report(text);
    }
    async function runScan() {
      if (!snapshot || typeof request !== 'function') return;
      let requested;
      try { requested = readFilter(); } catch (error) { report(message(error), true); return; }
      applyFilter(requested); stopScan();
      const token = scanToken;
      const controller = new AbortController(); scanController = controller;
      load.disabled = true; cancel.disabled = false;
      report('正在读取本地视频列表…');
      const valid = () => isLive() && token === scanToken && !controller.signal.aborted;
      try {
        const result = await query.scan({ request, scope: requested.scope, signal: controller.signal, current: valid, onProgress(info) { if (valid()) report(`已读取 ${info.count} / ${info.total} 个视频（第 ${info.pages} 批）`); } });
        if (!valid()) return;
        scanResult = result; selected.clear(); page = 1; renderResults();
        report(result.complete ? `读取完成：${result.items.length} 个视频。` : '已读取有限快照，媒体库可能更大或读取期间发生变化。请按需刷新。');
      } catch (error) { if (valid()) report(message(error), true); }
      finally { if (valid()) { scanController = null; load.disabled = false; cancel.disabled = true; } }
    }
    function renderViews() {
      viewList.replaceChildren();
      if (!snapshot.document.views.length) { viewList.append(element('p', 'mc-muted', '还没有保存的筛选。')); return; }
      for (const view of snapshot.document.views) {
        const item = element('div', 'mc-view');
        const remove = button('移除', () => {
          if (persist(core.removeView(snapshot.document, view.id), '已移除保存的筛选，视频不受影响。')) renderViews();
        });
        remove.setAttribute('aria-label', `移除筛选 ${view.name}`);
        item.append(button(view.name, () => { applyFilter(view.filter); report('已载入保存的筛选。若范围不同，请读取列表。'); }), remove); viewList.append(item);
      }
    }
    function renderTags() {
      const inventory = core.tagInventory(snapshot.document);
      tagList.replaceChildren(); oldTag.replaceChildren();
      if (!inventory.length) tagList.append(element('p', 'mc-muted', '暂无标签。'));
      for (const item of inventory) {
        const option = element('option', '', item.name); option.value = item.name; oldTag.append(option);
        tagList.append(button(`${item.name} · ${item.count}`, () => { applyFilter({ ...filter, tags: [item.name] }); }));
      }
      renameButton.disabled = !inventory.length;
    }
    function badges(info) {
      const box = element('div', 'mc-badges');
      if (info.rating) box.append(element('span', 'mc-rating', `${info.rating}/5`));
      if (info.status !== 'none') box.append(element('span', 'mc-state', statusNames[info.status]));
      for (const name of info.tags) box.append(element('span', 'mc-tag', name));
      if (!core.meaningful(info)) box.append(element('span', 'mc-muted', '尚未添加标记'));
      return box;
    }
    function renderWatch() {
      const info = snapshot.document.entries.find(row => row.id === watch.id) || core.emptyEntry(watch.id);
      watchCard.replaceChildren(badges(info));
      if (info.note) watchCard.append(element('p', 'mc-note', info.note));
      const edit = button('编辑个人标记', () => openEditor(watch, edit)); watchCard.append(edit);
    }
    function renderResults() {
      if (isWatch || !snapshot) return;
      results.replaceChildren(); pagination.replaceChildren(); stats.replaceChildren();
      if (!scanResult) { rows = []; selected.clear(); resultStatus.textContent = '尚未读取当前范围的视频列表。点击“读取媒体列表”。'; bulkForm.hidden = true; return; }
      try { rows = query.query(scanResult.items, snapshot.document, filter); }
      catch (error) { rows = []; selected.clear(); bulkForm.hidden = true; resultStatus.textContent = message(error); return; }
      const filteredIds = new Set(rows.map(r => r.item.id));
      selected = new Set([...selected].filter(id => filteredIds.has(id)));
      const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_DISPLAY)); page = Math.min(Math.max(1, page), totalPages);
      resultStatus.textContent = `${scopeNames[filter.scope]} · ${rows.length} 个匹配 / ${scanResult.items.length} 个已读取 · ${scanResult.complete ? '当前快照完整' : '有限快照，结果非全库'}`;
      const summary = query.facets(rows);
      for (const state of core.STATES) if (summary.statuses[state]) stats.append(element('span', 'mc-stat', `${statusNames[state]} ${summary.statuses[state]}`));
      if (!rows.length) results.append(element('p', 'mc-muted', '当前已读取范围没有匹配的视频。'));
      bulkForm.hidden = !rows.length; selectionLabel.textContent = `已选择 ${selected.size} / 200 个视频`;
      bulkApply.disabled = !selected.size;
      for (const { item, meta } of rows.slice((page - 1) * PAGE_DISPLAY, page * PAGE_DISPLAY)) {
        const row = element('article', 'mc-row');
        const choice = input('checkbox'); choice.checked = selected.has(item.id); choice.setAttribute('aria-label', `选择 ${item.title}`);
        choice.addEventListener('change', () => {
          if (choice.checked && selected.size >= 200) { choice.checked = false; report('每批最多 200 个视频。', true); return; }
          if (choice.checked) selected.add(item.id); else selected.delete(item.id);
          selectionLabel.textContent = `已选择 ${selected.size} / 200 个视频`; bulkApply.disabled = !selected.size;
        });
        const text = element('div', 'mc-row-copy');
        const link = element('a', 'mc-title', item.title); link.href = `#watch/${item.id}`;
        text.append(link, element('p', 'mc-muted', [item.author, item.category, formatSize(item.size), `${item.plays} 次播放`, item.progress ? `看到 ${formatTime(item.progress)}` : ''].filter(Boolean).join(' · ')), badges(meta));
        if (meta.note) text.append(element('p', 'mc-note', meta.note));
        const edit = button('编辑', () => openEditor(item, edit)); edit.setAttribute('aria-label', `编辑 ${item.title}`);
        row.append(choice, text, edit); results.append(row);
      }
      if (totalPages > 1) {
        const prev = button('上一页', () => { page--; renderResults(); }), next = button('下一页', () => { page++; renderResults(); });
        prev.disabled = page <= 1; next.disabled = page >= totalPages;
        pagination.append(prev, element('span', 'mc-muted', `第 ${page} / ${totalPages} 页`), next);
      }
    }
    function renderAll() { if (!snapshot) return; if (isWatch) renderWatch(); else { renderViews(); renderTags(); renderResults(); } }
    function storageChanged(event) {
      if (event.key !== null && event.key !== repository.key) return;
      if (!isLive()) return;
      if (editing || pendingImport) { report(errorNames.CONFLICT, true); return; }
      if (getSnapshot()) { renderAll(); report('已同步其他窗口中的个人目录变更。'); }
    }
    win.addEventListener('storage', storageChanged, { signal: listeners.signal });
    syncFilter(); if (getSnapshot()) renderAll();
    function dispose() {
      if (disposed) return;
      disposed = true; scanToken++; fileToken++; scanController?.abort(); listeners.abort();
      for (const [url, timer] of downloadUrls) { win.clearTimeout(timer); win.URL.revokeObjectURL(url); }
      downloadUrls.clear(); pendingImport = null; editing = null; snapshot = null; scanResult = null; selected.clear(); rows = [];
      panel.remove();
    }
    active = { dispose };
    return () => { if (active?.dispose === dispose) unmount(); else dispose(); };
  }
  return { mount, unmount, formatSize, formatTime };
});
