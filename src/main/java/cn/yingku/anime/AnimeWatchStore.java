package cn.yingku.anime;

import cn.yingku.personal.PersonalJdbc;
import javax.sql.DataSource;
import java.sql.*;
import java.util.*;
import static cn.yingku.personal.PersonalJdbc.*;
import static cn.yingku.anime.AnimeWatchPlan.*;

/** Fixed queries over the existing account-owned anime library. No rule/network access. */
public final class AnimeWatchStore {
    private final PersonalJdbc jdbc;
    public AnimeWatchStore(DataSource source) { jdbc = new PersonalJdbc(source); }

    private static final String PLAN_COLUMNS = "p.revision,p.watch_status,p.rating,p.priority,p.target_date,p.note";
    private static final String SUMMARY_SQL = "SELECT s.id,s.title,r.name," + PLAN_COLUMNS +
        ",(SELECT COUNT(*) FROM anime_episode e WHERE e.series_id=s.id)," +
        "(SELECT COUNT(*) FROM anime_watch_mark m WHERE m.series_id=s.id) " +
        "FROM anime_series s JOIN anime_rule r ON r.id=s.rule_id " +
        "LEFT JOIN anime_watch_plan p ON p.series_id=s.id WHERE s.user_id=? " +
        "ORDER BY s.last_open_time DESC,s.id DESC LIMIT 1001";

    private static Plan readPlan(ResultSet r, int start) throws SQLException {
        long version = r.getLong(start);
        if (r.wasNull()) return empty();
        java.sql.Date date = r.getDate(start + 4);
        return new Plan(id(version), status(r.getString(start + 1)), r.getInt(start + 2), r.getInt(start + 3),
            date == null ? null : date.toLocalDate().toString(), r.getString(start + 5));
    }

    public Library list(long owner) throws SQLException {
        id(owner);
        return jdbc.transaction(true, c -> {
            var items = new ArrayList<Summary>();
            boolean truncated = false;
            try (var p = prepare(c, SUMMARY_SQL, owner); var rows = p.executeQuery()) {
                while (rows.next()) {
                    if (items.size() == MAX_SERIES) { truncated = true; break; }
                    items.add(new Summary(id(rows.getLong(1)), rows.getString(2), rows.getString(3),
                        readPlan(rows, 4), rows.getInt(10), rows.getInt(11)));
                }
            }
            return new Library(items, truncated);
        });
    }

    private record Series(long id, String title, Plan plan) {}

    private static Series series(Connection c, long owner, long series, boolean lock) throws SQLException {
        // Lock the existing parent before reading/inserting the optional plan. This also serializes deletes.
        String title;
        try (var p = prepare(c, "SELECT title FROM anime_series WHERE id=? AND user_id=?" + (lock ? " FOR UPDATE" : ""), series, owner);
             var rows = p.executeQuery()) {
            if (!rows.next()) throw new Rejected(404, "番剧不存在");
            title = rows.getString(1);
        }
        Plan plan = empty();
        try (var p = prepare(c, "SELECT " + PLAN_COLUMNS + " FROM anime_watch_plan p WHERE p.series_id=?" + (lock ? " FOR UPDATE" : ""), series);
             var rows = p.executeQuery()) {
            if (rows.next()) plan = readPlan(rows, 1);
        }
        return new Series(series, title, plan);
    }

    private static Detail detail(Connection c, long owner, long seriesId, boolean lock) throws SQLException {
        Series series = series(c, owner, seriesId, lock);
        var episodes = new ArrayList<Episode>();
        // The write path locks episode identity, but not the independent playback progress rows.
        String sql = lock ?
            "SELECT id,episode_name,road_name,episode_index,0,0 FROM anime_episode WHERE series_id=? ORDER BY episode_index,id LIMIT 2001 FOR UPDATE" :
            "SELECT e.id,e.episode_name,e.road_name,e.episode_index,COALESCE(p.position_sec,0),COALESCE(p.duration_sec,0) " +
            "FROM anime_episode e LEFT JOIN anime_progress p ON p.episode_id=e.id AND p.user_id=? " +
            "WHERE e.series_id=? ORDER BY e.episode_index,e.id LIMIT 2001";
        Object[] parameters = lock ? new Object[]{seriesId} : new Object[]{owner, seriesId};
        try (var p = prepare(c, sql, parameters); var rows = p.executeQuery()) {
            while (rows.next()) episodes.add(new Episode(id(rows.getLong(1)), rows.getString(2), rows.getString(3),
                rows.getInt(4), seconds(rows.getDouble(5)), seconds(rows.getDouble(6))));
        }
        if (episodes.size() > MAX_EPISODES) throw new Rejected(409, "剧集数量超过计划编辑上限");
        var marks = new ArrayList<Long>();
        try (var p = prepare(c, "SELECT episode_id FROM anime_watch_mark WHERE series_id=? ORDER BY episode_id LIMIT 2001" + (lock ? " FOR UPDATE" : ""), seriesId);
             var rows = p.executeQuery()) {
            while (rows.next()) marks.add(id(rows.getLong(1)));
        }
        if (marks.size() > MAX_EPISODES) throw new SQLException("Manual mark limit exceeded");
        return new Detail(series.id(), series.title(), series.plan(), episodes, marks);
    }

    public Detail get(long owner, long seriesId) throws SQLException {
        id(owner); id(seriesId);
        return jdbc.transaction(true, c -> detail(c, owner, seriesId, false));
    }

    private static void writePlan(Connection c, long seriesId, Plan before) throws SQLException {
        Plan after = next(before);
        java.sql.Date date = after.targetDate() == null ? null : java.sql.Date.valueOf(after.targetDate());
        if (before.revision() == 0) {
            try (var p = prepare(c, "INSERT INTO anime_watch_plan(series_id,revision,watch_status,rating,priority,target_date,note) VALUES(?,?,?,?,?,?,?)",
                    seriesId, after.revision(), after.status(), after.rating(), after.priority(), date, after.note())) {
                affectedOne(p);
            }
        } else {
            try (var p = prepare(c, "UPDATE anime_watch_plan SET revision=?,watch_status=?,rating=?,priority=?,target_date=?,note=?,updated_at=CURRENT_TIMESTAMP(6) WHERE series_id=? AND revision=?",
                    after.revision(), after.status(), after.rating(), after.priority(), date, after.note(), seriesId, before.revision())) {
                if (p.executeUpdate() != 1) throw conflict();
            }
        }
    }

    private static void changeMarks(Connection c, long seriesId, List<Long> previous, List<Long> desired) throws SQLException {
        Set<Long> removed = new TreeSet<>(previous), added = new TreeSet<>(desired);
        removed.removeAll(desired); added.removeAll(previous);
        if (!removed.isEmpty()) {
            try (var p = prepare(c, "DELETE FROM anime_watch_mark WHERE series_id=? AND episode_id=?")) {
                for (long ep : removed) { p.setLong(1, seriesId); p.setLong(2, ep); p.addBatch(); }
                checkBatch(p.executeBatch(), removed.size());
            }
        }
        if (!added.isEmpty()) {
            try (var p = prepare(c, "INSERT INTO anime_watch_mark(series_id,episode_id) VALUES(?,?)")) {
                for (long ep : added) { p.setLong(1, seriesId); p.setLong(2, ep); p.addBatch(); }
                checkBatch(p.executeBatch(), added.size());
            }
        }
    }

    private static void checkBatch(int[] counts, int expected) throws SQLException {
        if (counts.length != expected) throw new SQLException("Incomplete mark batch");
        for (int count : counts) if (count != 1 && count != Statement.SUCCESS_NO_INFO)
            throw new SQLException("Mark batch failed");
    }

    public Plan update(long owner, long seriesId, Edit raw) throws SQLException {
        id(owner); id(seriesId);
        NormalEdit edit = normalize(raw);
        return jdbc.transaction(false, c -> {
            lockOwner(c, owner);
            Detail actual = detail(c, owner, seriesId, true);
            requireCurrent(actual, edit);
            writePlan(c, seriesId, edit.plan());
            changeMarks(c, seriesId, actual.markedIds(), edit.marks());
            return next(edit.plan());
        });
    }

    /** All-or-nothing batch status update; never changes ratings, notes or manual marks. */
    public int batch(long owner, Batch raw) throws SQLException {
        id(owner); NormalBatch batch = normalize(raw);
        return jdbc.transaction(false, c -> {
            lockOwner(c, owner);
            var plans = new ArrayList<Series>();
            for (BatchItem item : batch.items()) {
                Series actual = series(c, owner, item.id(), true);
                requireRevision(actual.plan(), item.revision());
                plans.add(actual);
            }
            for (Series actual : plans) writePlan(c, actual.id(), withStatus(actual.plan(), batch.status()));
            return plans.size();
        });
    }
}
