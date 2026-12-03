package cn.yingku.music;

import java.util.*;

/** Transport-neutral domain validation. All identifiers use the JavaScript safe-integer range. */
public final class MusicCollections {
    public static final int MAX_COLLECTIONS = 100;
    public static final int MAX_TRACKS = 500;
    public static final long MAX_ID = 9_007_199_254_740_991L;
    private MusicCollections() {}

    public static final class Rejected extends RuntimeException {
        public final int status;
        public Rejected(int status, String message) { super(message); this.status = status; }
    }

    public record Input(String name, String description, List<Long> trackIds) {}
    public record Edit(Long revision, List<Long> previousTrackIds, String name,
                       String description, List<Long> trackIds) {}
    public record Delete(Long revision, List<Long> previousTrackIds) {}
    public record Summary(long id, String name, String description, long revision, int count) {}
    // Never expose original filesystem names, owners, storage locations or credentials.
    public record Track(long id, String title, String artist, String username, long fileSize) {}
    public record Detail(long id, String name, String description, long revision, List<Track> tracks) {
        public Detail { tracks = List.copyOf(tracks); }
        public List<Long> trackIds() { return tracks.stream().map(Track::id).toList(); }
    }

    public static long id(Long value) {
        if (value == null || value <= 0 || value > MAX_ID) throw bad("编号无效");
        return value;
    }

    private static String text(String value, int max, boolean required) {
        String result = value == null ? "" : value.strip();
        if ((required && result.isEmpty()) || result.length() > max)
            throw bad("名称或简介长度不正确");
        if (result.codePoints().anyMatch(c -> Character.isISOControl(c) && c != '\n' && c != '\t'))
            throw bad("文本包含不支持的控制字符");
        return result;
    }

    public static List<Long> ids(List<Long> raw) {
        if (raw == null || raw.size() > MAX_TRACKS) throw bad("每个歌单最多 500 首音乐");
        LinkedHashSet<Long> unique = new LinkedHashSet<>();
        for (Long value : raw) if (!unique.add(id(value))) throw bad("歌单存在重复音轨");
        return List.copyOf(unique);
    }

    public static Input normalize(Input value) {
        if (value == null) throw bad("缺少歌单数据");
        String name = text(value.name(), 80, true);
        if (name.contains("\n") || name.contains("\t")) throw bad("名称必须为单行");
        return new Input(name, text(value.description(), 500, false), ids(value.trackIds()));
    }

    public static Edit normalize(Edit edit) {
        if (edit == null) throw bad("缺少修改数据");
        Input next = normalize(new Input(edit.name(), edit.description(), edit.trackIds()));
        return new Edit(id(edit.revision()), ids(edit.previousTrackIds()), next.name(), next.description(), next.trackIds());
    }

    public static Delete normalize(Delete delete) {
        if (delete == null) throw bad("缺少删除确认数据");
        return new Delete(id(delete.revision()), ids(delete.previousTrackIds()));
    }

    // Track deletion by existing media management cascades item rows without advancing revision.
    // Comparing the exact previous ordered membership as well catches that external change.
    public static void requireCurrent(Detail actual, long revision, List<Long> previous) {
        if (actual.revision() != revision || !actual.trackIds().equals(previous))
            throw new Rejected(409, "歌单已变化，请重新读取后编辑");
    }

    public static long nextRevision(long current) {
        if (current >= MAX_ID) throw new Rejected(409, "版本已达到上限");
        return current + 1;
    }

    public static Rejected bad(String message) { return new Rejected(400, message); }
    public static Rejected missing() { return new Rejected(404, "歌单不存在"); }
}
