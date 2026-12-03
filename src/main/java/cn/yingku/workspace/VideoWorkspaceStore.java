package cn.yingku.workspace;

import cn.yingku.personal.PersonalJdbc;
import javax.sql.DataSource;
import java.sql.*;
import java.util.*;
import static cn.yingku.personal.PersonalJdbc.*;
import static cn.yingku.workspace.VideoWorkspace.*;

/** Account-private relational workspace. Reads and writes use the same transaction helper. */
public final class VideoWorkspaceStore {
    private final PersonalJdbc jdbc;
    public VideoWorkspaceStore(DataSource source) { jdbc = new PersonalJdbc(source); }
    private record Header(long id, String title, long revision, int rating, String status, String summary) {}
    private static Header header(Connection c, long owner, long video, boolean lock) throws SQLException {
        // Parent video is shared under the same visibility contract as the existing authenticated video API.
        String title;
        try (var p = prepare(c, "SELECT title FROM video WHERE id=?" + (lock ? " FOR UPDATE" : ""), video);
             var r = p.executeQuery()) {
            if (!r.next()) throw new Rejected(404, "视频不存在");
            title = r.getString(1);
        }
        try (var p = prepare(c, "SELECT revision,rating,watch_status,summary FROM video_workspace " +
            "WHERE owner_id=? AND video_id=?" + (lock ? " FOR UPDATE" : ""), owner, video);
             var r = p.executeQuery()) {
            if (!r.next()) return new Header(video, title, 0, 0, "none", "");
            return new Header(video, title, id(r.getLong(1)), rating(r.getInt(2)), status(r.getString(3)), r.getString(4));
        }
    }
    private static Item detail(Connection c, long owner, Header h) throws SQLException {
        if (h.revision() == 0) return new Item(h.id(), h.title(), 0, 0, "none", "", List.of(), List.of());
        var tags = new ArrayList<String>();
        try (var p = prepare(c, "SELECT tag_name FROM video_workspace_tag WHERE owner_id=? AND video_id=? ORDER BY tag_key LIMIT 13", owner, h.id());
             var r = p.executeQuery()) {
            while (r.next()) tags.add(r.getString(1));
        }
        var noteTags = new HashMap<String,List<String>>();
        int tagCount = 0;
        try (var p = prepare(c, "SELECT note_id,tag_name FROM video_workspace_note_tag WHERE owner_id=? AND video_id=? ORDER BY note_id,tag_key LIMIT 1601", owner, h.id());
             var r = p.executeQuery()) {
            while (r.next()) {
                if (++tagCount > 1600) throw new SQLException("Workspace tag limit violated");
                noteTags.computeIfAbsent(r.getString(1), x -> new ArrayList<>()).add(r.getString(2));
            }
        }
        var notes = new ArrayList<Note>();
        try (var p = prepare(c, "SELECT note_id,start_ms,end_ms,title,body,color FROM video_workspace_note WHERE owner_id=? AND video_id=? ORDER BY start_ms,note_id LIMIT 201", owner, h.id());
             var r = p.executeQuery()) {
            while (r.next()) {
                String key = r.getString(1);
                int start = r.getInt(2);
                int end = r.getInt(3);
                Integer nullableEnd = r.wasNull() ? null : end;
                notes.add(new Note(key, start, nullableEnd, r.getString(4), r.getString(5),
                    noteTags.getOrDefault(key, List.of()), r.getString(6)));
            }
        }
        try {
            Draft d = draft(new Draft(h.revision(), h.rating(), h.status(), h.summary(), tags, notes));
            return new Item(h.id(), h.title(), h.revision(), d.rating(), d.status(), d.summary(), d.tags(), d.notes());
        } catch (Rejected corrupt) { throw new SQLException("Workspace data violates domain contract", corrupt); }
    }
    public Item get(long owner, long video) throws SQLException {
        id(owner); id(video);
        return jdbc.transaction(true, c -> detail(c, owner, header(c, owner, video, false)));
    }
    private static int count(Connection c, long owner) throws SQLException {
        try (var p = prepare(c, "SELECT COUNT(*) FROM video_workspace WHERE owner_id=?", owner);
             var r = p.executeQuery()) {
            if (!r.next()) throw new SQLException("Missing workspace count");
            return r.getInt(1);
        }
    }
    private static void checkVersion(Header h, long expected) {
        if (h.revision() != expected) throw conflict();
        // Keep one representable revision in reserve; no unsafe JS number on response.
        if (expected >= MAX_ID - 1) throw new Rejected(409, "版本已达上限");
    }
    private static void writeHeader(Connection c, long owner, Header h, Draft d) throws SQLException {
        long next = h.revision() + 1;
        if (h.revision() == 0) {
            if (count(c, owner) >= MAX_VIDEOS) throw new Rejected(409, "工作台视频数量已达上限");
            try (var p = prepare(c, "INSERT INTO video_workspace(owner_id,video_id,revision,rating,watch_status,summary) VALUES(?,?,?,?,?,?)",
                owner, h.id(), next, d.rating(), d.status(), d.summary())) { affectedOne(p); }
        } else {
            try (var p = prepare(c, "UPDATE video_workspace SET revision=?,rating=?,watch_status=?,summary=?,updated_at=CURRENT_TIMESTAMP(6) WHERE owner_id=? AND video_id=? AND revision=?",
                next, d.rating(), d.status(), d.summary(), owner, h.id(), h.revision())) { affectedOne(p); }
        }
    }
    private static void replaceChildren(Connection c, long owner, long video, Draft d) throws SQLException {
        // Delete only metadata belonging to this owner and video. Note tags cascade from note deletion.
        try (var p = prepare(c, "DELETE FROM video_workspace_tag WHERE owner_id=? AND video_id=?", owner, video)) { p.executeUpdate(); }
        try (var p = prepare(c, "DELETE FROM video_workspace_note WHERE owner_id=? AND video_id=?", owner, video)) { p.executeUpdate(); }
        for (String name : d.tags()) {
            try (var p = prepare(c, "INSERT INTO video_workspace_tag(owner_id,video_id,tag_key,tag_name) VALUES(?,?,?,?)", owner, video, tagKey(name), name)) { affectedOne(p); }
        }
        // Prepared batches avoid one network roundtrip per note. Validate driver counts, including SUCCESS_NO_INFO.
        if (!d.notes().isEmpty()) {
            try (var p = prepare(c, "INSERT INTO video_workspace_note(owner_id,video_id,note_id,start_ms,end_ms,title,body,color) VALUES(?,?,?,?,?,?,?,?)")) {
                for (Note n : d.notes()) {
                    bind(p, owner, video, n.id(), n.start(), n.end(), n.title(), n.text(), n.color());
                    p.addBatch();
                }
                verifyBatch(p.executeBatch(), d.notes().size());
            }
            int nTags = d.notes().stream().mapToInt(n -> n.tags().size()).sum();
            if (nTags > 0) try (var p = prepare(c, "INSERT INTO video_workspace_note_tag(owner_id,video_id,note_id,tag_key,tag_name) VALUES(?,?,?,?,?)")) {
                for (Note n : d.notes()) for (String t : n.tags()) {
                    bind(p, owner, video, n.id(), tagKey(t), t);
                    p.addBatch();
                }
                verifyBatch(p.executeBatch(), nTags);
            }
        }
    }
    private static void bind(PreparedStatement p, Object... values) throws SQLException {
        for (int i = 0; i < values.length; i++) p.setObject(i + 1, values[i]);
    }
    static void verifyBatch(int[] counts, int expected) throws SQLException {
        if (counts.length != expected) throw new SQLException("Incomplete workspace batch");
        for (int n : counts) if (n != 1 && n != Statement.SUCCESS_NO_INFO) throw new SQLException("Workspace batch failed");
    }
    public Item save(long owner, long video, Draft raw) throws SQLException {
        id(owner); id(video);
        Draft d = draft(raw);
        return jdbc.transaction(false, c -> {
            lockOwner(c, owner);
            Header h = header(c, owner, video, true);
            checkVersion(h, d.revision());
            writeHeader(c, owner, h, d);
            replaceChildren(c, owner, video, d);
            return new Item(video, h.title(), h.revision() + 1, d.rating(), d.status(), d.summary(), d.tags(), d.notes());
        });
    }
    /** Search all saved workspaces, not a client-side subset of a video page. No paths or other owners' notes. */
    public Page list(long owner, Search raw) throws SQLException {
        id(owner);
        if (raw == null) throw bad("缺少筛选参数");
        // Public search factory normalizes tag once; do not normalize again with the display length limit.
        if (raw.tag() == null || raw.tag().length() > 96) throw bad("标签无效");
        Search q = search(raw.query(), "", raw.status(), raw.minRating(), raw.notesOnly(), raw.before(), raw.limit());
        return jdbc.transaction(true, c -> {
            StringBuilder sql = new StringBuilder("SELECT w.video_id,v.title,w.revision,w.rating,w.watch_status,w.summary," +
                "(SELECT COUNT(*) FROM video_workspace_note n WHERE n.owner_id=w.owner_id AND n.video_id=w.video_id) " +
                "FROM video_workspace w JOIN video v ON v.id=w.video_id WHERE w.owner_id=?");
            var args = new ArrayList<Object>(); args.add(owner);
            if (q.before() > 0) { sql.append(" AND w.video_id<?"); args.add(q.before()); }
            if (!q.status().equals("any")) { sql.append(" AND w.watch_status=?"); args.add(q.status()); }
            if (q.minRating() > 0) { sql.append(" AND w.rating>=?"); args.add(q.minRating()); }
            if (!raw.tag().isEmpty()) {
                sql.append(" AND (EXISTS(SELECT 1 FROM video_workspace_tag t WHERE t.owner_id=w.owner_id AND t.video_id=w.video_id AND t.tag_key=?) OR " +
                    "EXISTS(SELECT 1 FROM video_workspace_note_tag nt WHERE nt.owner_id=w.owner_id AND nt.video_id=w.video_id AND nt.tag_key=?))");
                args.add(raw.tag()); args.add(raw.tag());
            }
            if (q.notesOnly()) sql.append(" AND EXISTS(SELECT 1 FROM video_workspace_note n WHERE n.owner_id=w.owner_id AND n.video_id=w.video_id)");
            if (!q.query().isEmpty()) {
                String like = literalLike(q.query());
                sql.append(" AND (v.title LIKE ? ESCAPE '!' OR w.summary LIKE ? ESCAPE '!' OR " +
                    "EXISTS(SELECT 1 FROM video_workspace_note n WHERE n.owner_id=w.owner_id AND n.video_id=w.video_id AND (n.title LIKE ? ESCAPE '!' OR n.body LIKE ? ESCAPE '!')))");
                for (int i = 0; i < 4; i++) args.add(like);
            }
            // Empty documents retain their version to prevent stale recreation; hide them in the default search.
            sql.append(" AND (w.rating<>0 OR w.watch_status<>'none' OR w.summary<>'' OR EXISTS(SELECT 1 FROM video_workspace_tag t WHERE t.owner_id=w.owner_id AND t.video_id=w.video_id) OR EXISTS(SELECT 1 FROM video_workspace_note n WHERE n.owner_id=w.owner_id AND n.video_id=w.video_id))");
            sql.append(" ORDER BY w.video_id DESC LIMIT ?"); args.add(q.limit() + 1);
            var results = new ArrayList<Result>(); Long next = null;
            try (var p = prepare(c, sql.toString(), args.toArray()); var r = p.executeQuery()) {
                while (r.next()) {
                    if (results.size() == q.limit()) { next = results.get(results.size() - 1).videoId(); break; }
                    results.add(new Result(id(r.getLong(1)), r.getString(2), id(r.getLong(3)), rating(r.getInt(4)), status(r.getString(5)), r.getString(6), r.getInt(7)));
                }
            }
            return new Page(results, next);
        });
    }
    /** All-or-nothing state changes of existing workspaces; sorted locks and full preflight. */
    public BatchResult batchStatus(long owner, Batch raw) throws SQLException {
        id(owner); Batch b = batch(raw);
        return jdbc.transaction(false, c -> {
            lockOwner(c, owner);
            var headers = new ArrayList<Header>();
            for (Target t : b.targets()) {
                Header h = header(c, owner, t.videoId(), true);
                checkVersion(h, t.revision());
                if (h.revision() == 0) throw new Rejected(409, "批量修改仅支持已保存的视频工作台");
                headers.add(h);
            }
            var updated = new ArrayList<Target>();
            for (Header h : headers) {
                try (var p = prepare(c, "UPDATE video_workspace SET watch_status=?,revision=?,updated_at=CURRENT_TIMESTAMP(6) WHERE owner_id=? AND video_id=? AND revision=?",
                    b.status(), h.revision() + 1, owner, h.id(), h.revision())) { affectedOne(p); }
                updated.add(new Target(h.id(), h.revision() + 1));
            }
            return new BatchResult(updated);
        });
    }
    private record TransferPlan(Header header, WorkspaceTransfer.Merge merge) {}
    private static List<TransferPlan> planTransfer(Connection c,long owner,WorkspaceTransfer.Input input,boolean commit)throws SQLException {
        var result=new ArrayList<TransferPlan>();
        for(WorkspaceTransfer.Row row:input.rows()){
            Header h=header(c,owner,row.videoId(),commit);
            if(commit)checkVersion(h,row.expectedRevision());
            Item actual=detail(c,owner,h);
            Draft before=new Draft(actual.revision(),actual.rating(),actual.status(),actual.summary(),actual.tags(),actual.notes());
            result.add(new TransferPlan(h,WorkspaceTransfer.merge(before,row.source())));
        }
        return result;
    }
    public WorkspaceTransfer.Preview previewTransfer(long owner,WorkspaceTransfer.Input raw)throws SQLException {
        id(owner);var input=WorkspaceTransfer.validate(raw,false);
        return jdbc.transaction(true,c->{
            var result=new ArrayList<WorkspaceTransfer.PreviewRow>();
            for(TransferPlan plan:planTransfer(c,owner,input,false)){
                Header h=plan.header();result.add(new WorkspaceTransfer.PreviewRow(h.id(),h.title(),h.revision(),plan.merge().changes()));
            }
            return new WorkspaceTransfer.Preview(result);
        });
    }
    public WorkspaceTransfer.Result commitTransfer(long owner,WorkspaceTransfer.Input raw)throws SQLException {
        id(owner);var input=WorkspaceTransfer.validate(raw,true);
        return jdbc.transaction(false,c->{
            lockOwner(c,owner);
            // Validate all destination versions and merged documents before writing a single row.
            var plans=planTransfer(c,owner,input,true);
            long created=plans.stream().filter(p->p.header().revision()==0&&p.merge().changes().changed()).count();
            if(created>0&&count(c,owner)+created>MAX_VIDEOS)throw new Rejected(409,"工作台视频数量已达上限");
            var result=new ArrayList<WorkspaceTransfer.Saved>();
            for(TransferPlan plan:plans){
                Header h=plan.header();boolean changed=plan.merge().changes().changed();
                if(changed){writeHeader(c,owner,h,plan.merge().draft());replaceChildren(c,owner,h.id(),plan.merge().draft());}
                result.add(new WorkspaceTransfer.Saved(h.id(),h.revision()+(changed?1:0),changed));
            }
            return new WorkspaceTransfer.Result(result);
        });
    }

}
