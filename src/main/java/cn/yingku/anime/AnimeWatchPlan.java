package cn.yingku.anime;

import cn.yingku.personal.PersonalJdbc.Rejected;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.*;
import static cn.yingku.personal.PersonalJdbc.*;

/** User-authored plans are distinct from playback progress; no source URLs or credentials. */
public final class AnimeWatchPlan {
    public static final int MAX_SERIES = 1000, MAX_EPISODES = 2000, MAX_BATCH = 50;
    public static final Set<String> STATUSES = Set.of("none", "planned", "watching", "paused", "finished", "dropped");
    private AnimeWatchPlan() {}

    public record Plan(long revision, String status, int rating, int priority, String targetDate, String note) {}
    public record Summary(long id, String title, String ruleName, Plan plan, int episodeCount, int manualCount) {}
    public record Library(List<Summary> items, boolean truncated) {
        public Library { items = List.copyOf(items); }
    }
    public record Episode(long id, String name, String road, int index, double position, double duration) {
        public boolean automaticallyFinished() { return duration > 0 && position >= duration * 0.9; }
    }
    public record Detail(long id, String title, Plan plan, List<Episode> episodes, List<Long> markedIds) {
        public Detail {
            episodes = List.copyOf(episodes);
            markedIds = List.copyOf(markedIds);
        }
    }
    public record Edit(Long revision, String status, Integer rating, Integer priority, String targetDate, String note,
                       List<Long> previousMarkedIds, List<Long> markedIds) {}
    public record BatchItem(Long id, Long revision) {}
    public record Batch(List<BatchItem> items, String status) {}
    public record NormalEdit(Plan plan, List<Long> previous, List<Long> marks) {}
    public record NormalBatch(List<BatchItem> items, String status) {}

    public static Plan empty() { return new Plan(0, "none", 0, 0, null, ""); }

    public static String status(String value) {
        if (value == null || !STATUSES.contains(value)) throw new Rejected(400, "观看状态无效");
        return value;
    }

    private static int bounded(Integer number, int max) {
        if (number == null || number < 0 || number > max) throw new Rejected(400, "评分或优先级无效");
        return number;
    }

    public static String date(String value) {
        if (value == null || value.isEmpty()) return null;
        if (!value.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) throw new Rejected(400, "计划日期无效");
        try {
            LocalDate date = LocalDate.parse(value);
            if (date.getYear() < 1900 || date.getYear() > 9999) throw new DateTimeParseException("Range", value, 0);
            return date.toString();
        } catch (DateTimeParseException failure) { throw new Rejected(400, "计划日期无效"); }
    }

    public static List<Long> marks(List<Long> raw) {
        if (raw == null || raw.size() > MAX_EPISODES) throw new Rejected(400, "观看标记数量无效");
        var sorted = new TreeSet<Long>();
        for (Long value : raw) {
            if (value == null || !sorted.add(id(value))) throw new Rejected(400, "存在无效或重复剧集标记");
        }
        return List.copyOf(sorted);
    }

    public static NormalEdit normalize(Edit raw) {
        if (raw == null || raw.revision() == null) throw new Rejected(400, "缺少编辑版本");
        Plan plan = new Plan(revision(raw.revision()), status(raw.status()), bounded(raw.rating(), 5),
            bounded(raw.priority(), 3), date(raw.targetDate()), text(raw.note(), 2000, false, true));
        return new NormalEdit(plan, marks(raw.previousMarkedIds()), marks(raw.markedIds()));
    }

    public static NormalBatch normalize(Batch raw) {
        if (raw == null || raw.items() == null || raw.items().isEmpty() || raw.items().size() > MAX_BATCH)
            throw new Rejected(400, "批量操作需选择 1–50 部番剧");
        var ordered = new TreeMap<Long, BatchItem>();
        for (BatchItem item : raw.items()) {
            if (item == null || item.id() == null || item.revision() == null)
                throw new Rejected(400, "批量项目无效");
            id(item.id()); revision(item.revision());
            if (ordered.put(item.id(), item) != null) throw new Rejected(400, "批量项目重复");
        }
        return new NormalBatch(List.copyOf(ordered.values()), status(raw.status()));
    }

    public static void requireRevision(Plan actual, long expected) {
        if (actual.revision() != expected) throw conflict();
    }

    public static void requireCurrent(Detail actual, NormalEdit edit) {
        requireRevision(actual.plan(), edit.plan().revision());
        if (!marks(actual.markedIds()).equals(edit.previous())) throw conflict();
        Set<Long> valid = new HashSet<>();
        for (Episode ep : actual.episodes()) valid.add(ep.id());
        if (!valid.containsAll(edit.marks())) throw new Rejected(409, "剧集已经变化，请刷新后重试");
    }

    public static Rejected conflict() { return new Rejected(409, "追番计划已变化，请重新读取后编辑"); }

    public static Plan next(Plan value) {
        long old = revision(value.revision());
        if (old >= MAX_ID - 1) throw conflict();
        return new Plan(old + 1, value.status(), value.rating(), value.priority(), value.targetDate(), value.note());
    }

    public static Plan withStatus(Plan value, String status) {
        return new Plan(value.revision(), status(status), value.rating(), value.priority(), value.targetDate(), value.note());
    }

    public static double seconds(double value) {
        return Double.isFinite(value) && value >= 0 ? Math.min(value, 1_000_000_000) : 0;
    }
}
