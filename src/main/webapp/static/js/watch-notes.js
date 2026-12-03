/* Local notebook UI; no inline HTML, network requests or animation loops. */
(function (root) {
  'use strict';
  const C = root.meTubeWatchNotesCore;
  if (!C || root.meTubeWatchNotes) return;
  const doc = root.document;
  const mounted = new WeakMap();
  const labels = { neutral: '默认', amber: '重点', teal: '参考', violet: '灵感' };
  const messages = {
    INVALID_TIME: '请输入 HH:MM:SS.mmm 或 MM:SS 格式的时间。',
    INVALID_RANGE: '结束时间必须晚于开始时间。',
    INVALID_TEXT: '请检查标题和笔记的长度与格式。',
    INVALID_TAGS: '最多 8 个标签，每个不超过 24 字符。',
    NOTE_LIMIT: '每部视频最多保存 200 条笔记。',
    BYTE_LIMIT: '文件或笔记总量超过容量限制。',
    INVALID_JSON: 'JSON 文件格式无效。',
    INVALID_VTT: '章节 VTT 格式无效，仅支持纯文本章节。',
    UNSUPPORTED_FORMAT: '不支持该文件格式或版本。',
    INVALID_FIELDS: '文件包含不支持的字段。',
    DUPLICATE_ID: '笔记标识重复，请检查导入文件。',
    INVALID_NOTE_ID: '笔记标识无效。',
    INVALID_COLOR: '笔记分类无效。',
    MISSING_CHAPTER_END: '请为最后一章设置结束时间或等待视频时长加载。',
    OVERLAPPING_CHAPTERS: '章节时间存在重叠，请调整后再导出 VTT。',
    STORAGE_UNAVAILABLE: '浏览器存储不可用或容量不足，本次修改未确认保存。',
    CORRUPT_STORAGE: '本地笔记数据无法读取，为保护原始数据已禁止修改。',
    STALE_REVISION: '另一个页面已修改笔记，请重新打开编辑内容后再保存。',
    REVISION_LIMIT: '本地版本已达到上限。',
    NOT_FOUND: '该笔记已被移除。',
    MEDIA_NOT_READY: '请先等待视频元数据加载。',
    OUTSIDE_MEDIA: '该时间点超出当前视频时长。'
  };
  function node(tag, cls, text) {
    const el = doc.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  }
  function button(text, cls = 'watch-notes-button') {
    const el = node('button', cls, text);
    el.type = 'button';
    return el;
  }
  function options(select, rows) {
    for (const [value, label] of rows) {
      const el = node('option', '', label);
      el.value = value;
      select.append(el);
    }
  }
  function field(label, control) {
    const wrap = node('label', 'watch-notes-field');
    wrap.append(node('span', '', label), control);
    return wrap;
  }
  function makeId() {
    const bytes = new Uint8Array(16);
    root.crypto.getRandomValues(bytes);
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  }
  function textInput(max, placeholder) {
    const input = node('input', 'watch-notes-input');
    input.type = 'text';
    input.maxLength = max;
    input.placeholder = placeholder;
    input.autocomplete = 'off';
    return input;
  }
  function mount({ player, root: container, userId }) {
    if (!player || !container || !player.isConnected || !container.contains(player) || player.id !== 'player') return () => {};
    const existing = mounted.get(player);
    if (existing) return existing;
    const identity = C.mediaIdentity(userId, player.getAttribute('src'), root.location.href);
    const anchor = container.querySelector('.resume-note');
    if (!identity || !anchor || !anchor.isConnected) return () => {};
    let store;
    try { store = C.createStore({ storage: root.localStorage, ...identity }); }
    catch { return () => {}; }
    let snapshot = { revision: 0, notes: [] };
    let disposed = false;
    let blocked = false;
    let editId = null;
    let editRevision = 0;
    let dirty = false;
    let importGeneration = 0;
    let pending = null;
    let deletingId = null;
    const removers = [];
    const urls = new Set();
    const timers = new Set();
    const listen = (target, event, handler) => {
      target.addEventListener(event, handler);
      removers.push(() => target.removeEventListener(event, handler));
    };
    const panel = node('details', 'watch-notes');
    const summary = node('summary', 'watch-notes-summary');
    const summaryTitle = node('strong', '', '观看笔记与章节');
    const summaryCount = node('span', 'watch-notes-count', '0 条');
    summary.append(summaryTitle, summaryCount);
    const content = node('div', 'watch-notes-content');
    const help = node('p', 'watch-notes-hint', '笔记仅保存在当前浏览器、当前账号和视频下，不会同步到服务器。换设备或清除浏览器数据前请导出 JSON。');
    const status = node('p', 'watch-notes-status');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    const toolbar = node('div', 'watch-notes-toolbar');
    const newBtn = button('新增笔记');
    const jsonBtn = button('导出 JSON');
    const vttBtn = button('导出章节 VTT');
    const importBtn = button('导入文件');
    const file = node('input');
    file.type = 'file';
    file.accept = '.json,.vtt,application/json,text/vtt';
    file.hidden = true;
    toolbar.append(newBtn, jsonBtn, vttBtn, importBtn, file);
    const editor = node('form', 'watch-notes-editor');
    editor.hidden = true;
    const editorHeading = node('h3', '', '新增笔记');
    const times = node('div', 'watch-notes-grid');
    const start = textInput(16, '00:00:00.000');
    const end = textInput(16, '可选结束时间');
    const startNow = button('使用当前时间');
    const endNow = button('使用当前时间');
    const startCell = node('div', 'watch-notes-time');
    const endCell = node('div', 'watch-notes-time');
    startCell.append(field('开始时间', start), startNow);
    endCell.append(field('结束时间（选填）', end), endNow);
    times.append(startCell, endCell);
    const title = textInput(C.MAX_TITLE, '一句话概括该片段');
    title.required = true;
    const noteText = node('textarea', 'watch-notes-input');
    noteText.rows = 4;
    noteText.maxLength = C.MAX_TEXT;
    noteText.placeholder = '记录内容、问题或想法';
    const tags = textInput(C.MAX_TAGS * (C.MAX_TAG + 1), '用逗号分隔');
    const color = node('select', 'watch-notes-input');
    options(color, C.allowedColors.map(c => [c, labels[c]]));
    const editActions = node('div', 'watch-notes-toolbar');
    const saveBtn = button('保存笔记', 'watch-notes-button watch-notes-primary');
    saveBtn.type = 'submit';
    const cancelBtn = button('取消编辑');
    editActions.append(saveBtn, cancelBtn);
    editor.append(editorHeading, times, field('标题', title), field('笔记', noteText), field('标签（选填）', tags), field('分类', color), editActions);
    const preview = node('div', 'watch-notes-preview');
    preview.hidden = true;
    const previewText = node('p');
    const applyBtn = button('确认合并导入', 'watch-notes-button watch-notes-primary');
    const dismissBtn = button('取消导入');
    preview.append(previewText, applyBtn, dismissBtn);
    const filters = node('div', 'watch-notes-grid watch-notes-filters');
    const query = textInput(100, '搜索标题、内容、标签或时间');
    query.type = 'search';
    const colorFilter = node('select', 'watch-notes-input');
    options(colorFilter, [['all', '全部分类'], ...C.allowedColors.map(c => [c, labels[c]])]);
    filters.append(field('搜索笔记', query), field('筛选分类', colorFilter));
    const list = node('ul', 'watch-notes-list');
    const empty = node('p', 'watch-notes-empty', '还没有笔记。播放到需要记录的位置，点击新增笔记。');
    content.append(help, toolbar, status, editor, preview, filters, empty, list);
    panel.append(summary, content);
    function say(text, error = false) {
      if (disposed) return;
      status.textContent = text;
      status.classList.toggle('is-error', error);
    }
    function report(e) { say(messages[e?.code] || '操作未完成，请重试。', true); }
    function syncButtons() {
      newBtn.disabled = blocked;
      importBtn.disabled = blocked || !editor.hidden;
      saveBtn.disabled = blocked;
      jsonBtn.disabled = blocked || snapshot.notes.length === 0;
      vttBtn.disabled = jsonBtn.disabled;
      summaryCount.textContent = `${snapshot.notes.length} 条`;
    }
    function read() {
      try {
        snapshot = store.read();
        blocked = false;
        return true;
      } catch (e) {
        blocked = true;
        report(e);
        return false;
      } finally { syncButtons(); }
    }
    function durationMs() {
      try { return C.fromSeconds(player.duration); } catch { return null; }
    }
    function capture(control) {
      try { control.value = C.formatTime(C.fromSeconds(player.currentTime)); dirty = true; }
      catch (e) { report(e); }
    }
    function hideEditor() {
      editor.hidden = true;
      editId = null;
      dirty = false;
      syncButtons();
    }
    function closePreview() {
      importGeneration++;
      pending = null;
      preview.hidden = true;
      file.value = '';
    }
    function openEditor(note) {
      if (blocked) return;
      if (!editor.hidden && dirty) { say('请先保存或取消当前编辑。', true); return; }
      closePreview();
      deletingId = null;
      editId = note?.id || null;
      editRevision = snapshot.revision;
      editorHeading.textContent = note ? '编辑笔记' : '新增笔记';
      start.value = note ? C.formatTime(note.start) : '00:00:00.000';
      if (!note) { try { start.value = C.formatTime(C.fromSeconds(player.currentTime)); } catch {} }
      end.value = note?.end != null ? C.formatTime(note.end) : '';
      title.value = note?.title || '';
      noteText.value = note?.text || '';
      tags.value = note?.tags.join(', ') || '';
      color.value = note?.color || 'neutral';
      dirty = false;
      editor.hidden = false;
      syncButtons();
      title.focus();
    }
    function mutate(expected, rows) {
      if (disposed || blocked) return false;
      try {
        snapshot = store.commit(expected, rows);
        render();
        return true;
      } catch (e) {
        if (e?.code === 'STALE_REVISION') { read(); render(); }
        report(e);
        return false;
      }
    }
    function render() {
      if (disposed) return;
      syncButtons();
      list.replaceChildren();
      const rows = C.filterNotes(snapshot.notes, query.value, colorFilter.value);
      empty.hidden = rows.length !== 0;
      empty.textContent = snapshot.notes.length ? '没有符合筛选条件的笔记。' : '还没有笔记。播放到需要记录的位置，点击新增笔记。';
      for (const note of rows) {
        const li = node('li', 'watch-notes-row');
        li.dataset.noteId = note.id;
        li.dataset.noteColor = note.color;
        const head = node('div', 'watch-notes-row-head');
        const seek = button(C.formatTime(note.start), 'watch-notes-time-button');
        seek.dataset.notesAction = 'seek';
        seek.setAttribute('aria-label', '跳转到 ' + C.formatTime(note.start));
        seek.disabled = !Number.isFinite(player.duration) || note.start / 1000 > player.duration;
        head.append(seek, node('strong', 'watch-notes-title', note.title));
        if (note.end !== null) head.append(node('span', 'watch-notes-range', '至 ' + C.formatTime(note.end)));
        li.append(head);
        if (note.text) li.append(node('p', 'watch-notes-body', note.text));
        if (note.tags.length) {
          const tagList = node('div', 'watch-notes-tags');
          for (const tag of note.tags) tagList.append(node('span', 'watch-notes-tag', tag));
          li.append(tagList);
        }
        const actions = node('div', 'watch-notes-toolbar');
        const edit = button('编辑');
        edit.dataset.notesAction = 'edit';
        edit.disabled = blocked;
        const remove = button(deletingId === note.id ? '确认删除' : '删除');
        remove.dataset.notesAction = deletingId === note.id ? 'confirm-delete' : 'delete';
        remove.disabled = blocked;
        actions.append(edit, remove);
        if (deletingId === note.id) {
          const undo = button('取消删除');
          undo.dataset.notesAction = 'cancel-delete';
          actions.append(undo);
        }
        li.append(actions);
        list.append(li);
      }
    }
    function download(name, content, type) {
      const url = root.URL.createObjectURL(new Blob([content], { type }));
      urls.add(url);
      const link = node('a');
      link.href = url;
      link.download = name;
      doc.body.append(link);
      try { link.click(); } finally { link.remove(); }
      const timer = root.setTimeout(() => {
        timers.delete(timer);
        root.URL.revokeObjectURL(url);
        urls.delete(url);
      }, 1500);
      timers.add(timer);
    }
    listen(newBtn, 'click', () => openEditor(null));
    listen(startNow, 'click', () => capture(start));
    listen(endNow, 'click', () => capture(end));
    listen(editor, 'input', () => { dirty = true; });
    listen(cancelBtn, 'click', () => { hideEditor(); newBtn.focus(); say('已取消编辑。'); });
    listen(editor, 'submit', event => {
      event.preventDefault();
      if (blocked) return;
      try {
        const note = C.normalizeNote({
          id: editId || makeId(), start: C.parseTime(start.value),
          end: end.value.trim() ? C.parseTime(end.value) : null,
          title: title.value, text: noteText.value,
          tags: tags.value.split(/[,，]/).map(t => t.trim()).filter(Boolean), color: color.value
        });
        const length = durationMs();
        if (length !== null && (note.start > length || note.end !== null && note.end > length)) {
          report({ code: 'OUTSIDE_MEDIA' }); return;
        }
        if (mutate(editRevision, C.editNotes(snapshot.notes, { type: editId ? 'update' : 'add', note }))) {
          hideEditor(); say('笔记已保存。'); newBtn.focus();
        }
      } catch (e) { report(e); }
    });
    listen(query, 'input', render);
    listen(colorFilter, 'change', render);
    listen(list, 'click', event => {
      const target = event.target.closest('button[data-notes-action]');
      if (!target || !list.contains(target) || target.disabled) return;
      const id = target.closest('[data-note-id]')?.dataset.noteId;
      const note = snapshot.notes.find(n => n.id === id);
      if (!note) return;
      try {
        switch (target.dataset.notesAction) {
          case 'seek': player.currentTime = C.seekTarget(note.start, player.duration); say('已跳转到笔记时间点。'); break;
          case 'edit': openEditor(note); break;
          case 'delete':
            if (!editor.hidden && dirty) { say('请先保存或取消当前编辑。', true); break; }
            deletingId = id; render();
            list.querySelector('[data-notes-action="confirm-delete"]')?.focus();
            break;
          case 'cancel-delete': deletingId = null; render(); newBtn.focus(); break;
          case 'confirm-delete':
            if (deletingId !== id || blocked) return;
            if (mutate(snapshot.revision, C.editNotes(snapshot.notes, { type: 'remove', id }))) {
              deletingId = null; render(); say('已删除该笔记。'); newBtn.focus();
            }
            break;
        }
      } catch (e) { report(e); }
    });
    listen(jsonBtn, 'click', () => {
      try { download('metube-notes.json', C.exportJson(snapshot.notes), 'application/json'); say('已请求导出 JSON。'); }
      catch (e) { report(e); }
    });
    listen(vttBtn, 'click', () => {
      try { download('metube-chapters.vtt', C.exportVtt(snapshot.notes, durationMs()), 'text/vtt'); say('已请求导出章节 VTT（不包含完整笔记和标签）。'); }
      catch (e) { report(e); }
    });
    listen(importBtn, 'click', () => { if (!blocked) { closePreview(); file.click(); } });
    listen(file, 'change', async () => {
      const selected = file.files?.[0];
      const generation = ++importGeneration;
      pending = null;
      preview.hidden = true;
      if (!selected || blocked) return;
      try {
        if (selected.size > C.MAX_BYTES) throw Object.assign(new Error(), { code: 'BYTE_LIMIT' });
        const text = await selected.text();
        if (disposed || generation !== importGeneration || !panel.isConnected) return;
        const incoming = /\.vtt$/i.test(selected.name) ? C.parseVtt(text, makeId) : C.parseJson(text);
        const plan = C.planMerge(snapshot.notes, incoming, makeId);
        pending = { revision: snapshot.revision, plan };
        previewText.textContent = `将新增 ${plan.added} 条，跳过 ${plan.duplicates} 条相同内容；现有笔记不会被覆盖。`;
        applyBtn.disabled = plan.added === 0;
        preview.hidden = false;
        dismissBtn.focus();
      } catch (e) { if (!disposed && generation === importGeneration) report(e); }
    });
    listen(dismissBtn, 'click', () => { closePreview(); importBtn.focus(); });
    listen(applyBtn, 'click', () => {
      if (!pending || blocked) return;
      if (mutate(pending.revision, pending.plan.notes)) { closePreview(); say('已合并导入。'); importBtn.focus(); }
    });
    listen(root, 'storage', event => {
      if (event.key !== null && event.key !== store.key) return;
      closePreview(); deletingId = null;
      read(); render();
      if (!editor.hidden) say('其他页面修改了本地笔记，当前编辑不能覆盖新版本。请取消后重新编辑。', true);
    });
    listen(player, 'loadedmetadata', render);
    listen(player, 'durationchange', render);
    function cleanup() {
      if (disposed) return;
      disposed = true;
      importGeneration++;
      for (const remove of removers.splice(0).reverse()) remove();
      for (const timer of timers) root.clearTimeout(timer);
      for (const url of urls) root.URL.revokeObjectURL(url);
      timers.clear(); urls.clear(); pending = null;
      panel.remove();
      mounted.delete(player);
    }
    try {
      anchor.after(panel);
      mounted.set(player, cleanup);
      read(); render();
      return cleanup;
    } catch (e) { cleanup(); return () => {}; }
  }
  root.meTubeWatchNotes = Object.freeze({ mount });
})(window);
