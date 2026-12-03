package cn.yingku.workspace;

import cn.yingku.personal.PersonalJdbc.Rejected;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.*;
import static cn.yingku.personal.PersonalJdbc.*;

/** Pure, bounded domain contract shared by all workspace operations. */
public final class VideoWorkspace {
    private VideoWorkspace() {}
    public static final int MAX_VIDEOS = 2000;
    public static final int MAX_NOTES = 200;
    public static final int MAX_TIME = 604_800_000;
    public static final int MAX_BYTES = 512 * 1024;
    public static final int MAX_BATCH = 25;
    public static final int MAX_PAGE = 50;
    public static final Set<String> STATUSES = Set.of("none", "planned", "watching", "finished", "paused");
    public static final Set<String> COLORS = Set.of("neutral", "amber", "teal", "violet");

    public record Note(String id, Integer start, Integer end, String title, String text,
                       List<String> tags, String color) {}
    public record Draft(Long revision, Integer rating, String status, String summary,
                        List<String> tags, List<Note> notes) {}
    public record Item(long videoId, String title, long revision, int rating, String status,
                       String summary, List<String> tags, List<Note> notes) {
        public Item { tags = List.copyOf(tags); notes = List.copyOf(notes); }
    }
    public record Result(long videoId, String title, long revision, int rating, String status,
                         String summary, int noteCount) {}
    public record Page(List<Result> items, Long nextBefore) {
        public Page { items = List.copyOf(items); }
    }
    public record Search(String query, String tag, String status, int minRating, boolean notesOnly,
                         long before, int limit) {}
    public record Target(Long videoId, Long revision) {}
    public record Batch(List<Target> targets, String status) {}
    public record BatchResult(List<Target> updated) {
        public BatchResult { updated = List.copyOf(updated); }
    }
    public record Tag(String key, String name) {}

    static Rejected bad(String message) { return new Rejected(400, message); }
    static Rejected conflict() { return new Rejected(409, "视频工作台已变化，请重新读取后编辑"); }
    public static long version(Long value) {
        if (value == null) throw bad("缺少版本");
        return revision(value);
    }
    public static int rating(Integer value) {
        if (value == null || value < 0 || value > 5) throw bad("评分须为0至5");
        return value;
    }
    public static String status(String value) {
        if (value == null || !STATUSES.contains(value)) throw bad("观看状态无效");
        return value;
    }
    public static String tagKey(String name) {
        String key = Normalizer.normalize(name, Normalizer.Form.NFKC).toLowerCase(Locale.ROOT).strip();
        // The normalized key can expand considerably relative to the display value.
        if (key.isEmpty() || key.length() > 96) throw bad("标签标准化后长度无效");
        return key;
    }
    public static List<String> tags(List<String> raw, int count, int length) {
        if (raw == null || raw.size() > count) throw bad("标签数量超限");
        Map<String,String> unique = new TreeMap<>();
        for (String value : raw) {
            String name = text(value, length, true, false);
            if (name.contains(",") || name.contains("，")) throw bad("标签不能包含逗号");
            String key = tagKey(name);
            if (unique.putIfAbsent(key, name) != null) throw bad("标签重复");
        }
        return List.copyOf(unique.values());
    }
    static int time(Integer value) {
        if (value == null || value < 0 || value > MAX_TIME) throw bad("笔记时间超限");
        return value;
    }
    public static Note note(Note value) {
        if (value == null || value.id() == null || !value.id().matches("[A-Za-z0-9_-]{8,64}"))
            throw bad("笔记编号无效");
        int start = time(value.start());
        Integer end = value.end();
        if (end != null && time(end) <= start) throw bad("区间结束须晚于起点");
        if (value.color() == null || !COLORS.contains(value.color())) throw bad("笔记颜色无效");
        return new Note(value.id(), start, end, text(value.title(), 100, true, false),
            text(value.text(), 1000, false, true), tags(value.tags(), 8, 24), value.color());
    }
    static int utf8(String value) { return value.getBytes(StandardCharsets.UTF_8).length; }
    public static Draft draft(Draft raw) {
        if (raw == null) throw bad("缺少工作台内容");
        if (raw.notes() == null || raw.notes().size() > MAX_NOTES) throw bad("笔记最多200条");
        var result = new ArrayList<Note>();
        var ids = new HashSet<String>();
        long bytes = 0;
        String summary = text(raw.summary(), 2000, false, true);
        List<String> tags = tags(raw.tags(), 12, 32);
        bytes += utf8(summary) + tags.stream().mapToInt(VideoWorkspace::utf8).sum();
        for (Note input : raw.notes()) {
            Note value = note(input);
            if (!ids.add(value.id())) throw bad("笔记编号重复");
            bytes += 128L + utf8(value.title()) + utf8(value.text()) + utf8(value.id());
            for (String t : value.tags()) bytes += utf8(t) + 8L;
            if (bytes > MAX_BYTES) throw bad("工作台文本容量超限");
            result.add(value);
        }
        result.sort(Comparator.comparingInt((Note n) -> n.start()).thenComparing(Note::id));
        return new Draft(version(raw.revision()), rating(raw.rating()), status(raw.status()), summary,
            tags, List.copyOf(result));
    }
    public static Search search(String query, String tag, String state, int minRating, boolean notesOnly,
                                long before, int limit) {
        String q = text(query, 120, false, false);
        String t = text(tag, 32, false, false);
        if (!t.isEmpty()) t = tagKey(tags(List.of(t), 1, 32).get(0));
        if (!"any".equals(state)) status(state);
        if (before < 0 || before > MAX_ID || limit < 1 || limit > MAX_PAGE) throw bad("分页参数无效");
        return new Search(q, t, state, rating(minRating), notesOnly, before, limit);
    }
    public static String literalLike(String value) {
        return "%" + value.replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%";
    }
    public static Batch batch(Batch raw) {
        if (raw == null || raw.targets() == null || raw.targets().isEmpty() || raw.targets().size() > MAX_BATCH)
            throw bad("每次请选择1至25个视频");
        var result = new TreeMap<Long,Target>();
        for (Target t : raw.targets()) {
            if (t == null || t.videoId() == null) throw bad("视频编号无效");
            long id = id(t.videoId());
            if (result.putIfAbsent(id, new Target(id, version(t.revision()))) != null) throw bad("视频重复");
        }
        return new Batch(List.copyOf(result.values()), status(raw.status()));
    }
}
