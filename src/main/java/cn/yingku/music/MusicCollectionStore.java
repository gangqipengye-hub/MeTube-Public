package cn.yingku.music;

import javax.sql.DataSource;
import java.sql.*;
import java.util.*;
import static cn.yingku.music.MusicCollections.*;

/** Dedicated bounded JDBC repository, no runtime dependencies beyond existing DataSource. */
public final class MusicCollectionStore {
    private final DataSource source;
    public MusicCollectionStore(DataSource source) { this.source = Objects.requireNonNull(source); }

    @FunctionalInterface private interface Work<T> { T run(Connection c) throws SQLException; }

    private <T> T transaction(boolean readOnly, Work<T> work) throws SQLException {
        try (Connection c = source.getConnection()) {
            try {
                // A consistent snapshot for detail reads; write transactions lock an owner row.
                c.setReadOnly(readOnly);
                c.setTransactionIsolation(Connection.TRANSACTION_REPEATABLE_READ);
                c.setAutoCommit(false);
                T result = work.run(c);
                c.commit();
                return result;
            } catch (SQLException | RuntimeException failure) {
                try { c.rollback(); } catch (SQLException rollback) { failure.addSuppressed(rollback); }
                throw failure;
            }
            // The existing Hikari DataSource resets borrowed state on close. Never call
            // setAutoCommit(true) after a failed rollback: that could commit partial writes.
        }
    }

    private static PreparedStatement prepare(Connection c, String sql, Object... args) throws SQLException {
        PreparedStatement ps = c.prepareStatement(sql);
        try {
            ps.setQueryTimeout(5);
            for (int i = 0; i < args.length; i++) ps.setObject(i + 1, args[i]);
            return ps;
        } catch (SQLException | RuntimeException failure) { ps.close(); throw failure; }
    }

    private static void lockOwner(Connection c, long owner) throws SQLException {
        // Serialize all writes from an account, including quota enforcement. Locking reads observe current rows.
        try (var ps = prepare(c, "SELECT id FROM `user` WHERE id=? AND enabled=TRUE FOR UPDATE", owner);
             var rs = ps.executeQuery()) {
            if (!rs.next()) throw new Rejected(401, "请重新登录");
        }
    }

    public List<Summary> list(long owner) throws SQLException {
        id(owner);
        return transaction(true, c -> {
            var result = new ArrayList<Summary>();
            String sql = "SELECT p.id,p.name,p.description,p.revision,COUNT(i.music_id) AS item_count " +
                "FROM music_collection p LEFT JOIN music_collection_item i ON i.collection_id=p.id " +
                "WHERE p.owner_id=? GROUP BY p.id,p.name,p.description,p.revision,p.updated_at " +
                "ORDER BY p.updated_at DESC,p.id DESC LIMIT 101";
            try (var ps = prepare(c, sql, owner); var rs = ps.executeQuery()) {
                while (rs.next()) result.add(new Summary(id(rs.getLong(1)), rs.getString(2),
                    rs.getString(3), id(rs.getLong(4)), rs.getInt(5)));
            }
            if (result.size() > MAX_COLLECTIONS) throw new SQLException("Collection quota exceeded in database");
            return List.copyOf(result);
        });
    }

    private static Detail detail(Connection c, long owner, long collection, boolean lock) throws SQLException {
        String name, description;
        long revision;
        try (var ps = prepare(c, "SELECT name,description,revision FROM music_collection WHERE id=? AND owner_id=?" +
                (lock ? " FOR UPDATE" : ""), collection, owner); var rs = ps.executeQuery()) {
            if (!rs.next()) throw missing();
            name = rs.getString(1); description = rs.getString(2); revision = id(rs.getLong(3));
        }
        var tracks = new ArrayList<Track>();
        // Lock existing item/music rows in write transactions so cascading deletion cannot race the edit.
        String sql = "SELECT m.id,m.title,m.artist,u.username,m.file_size FROM music_collection_item i " +
            "JOIN music m ON m.id=i.music_id JOIN `user` u ON u.id=m.user_id " +
            "WHERE i.collection_id=? ORDER BY i.position LIMIT 501" + (lock ? " FOR UPDATE" : "");
        try (var ps = prepare(c, sql, collection); var rs = ps.executeQuery()) {
            while (rs.next()) tracks.add(new Track(id(rs.getLong(1)), rs.getString(2), rs.getString(3), rs.getString(4), rs.getLong(5)));
        }
        if (tracks.size() > MAX_TRACKS) throw new SQLException("Item quota exceeded in database");
        return new Detail(collection, name, description, revision, tracks);
    }

    public Detail get(long owner, long collection) throws SQLException {
        id(owner); id(collection);
        return transaction(true, c -> detail(c, owner, collection, false));
    }

    private static void requireTracks(Connection c, List<Long> tracks) throws SQLException {
        if (tracks.isEmpty()) return;
        // Bound list to 500 via domain validation. Placeholders only; no data is interpolated.
        String placeholders = String.join(",", Collections.nCopies(tracks.size(), "?"));
        var seen = new HashSet<Long>();
        try (var ps = prepare(c, "SELECT id FROM music WHERE id IN (" + placeholders + ") ORDER BY id FOR UPDATE", tracks.toArray());
             var rs = ps.executeQuery()) {
            while (rs.next()) seen.add(rs.getLong(1));
        }
        if (seen.size() != tracks.size() || !seen.containsAll(tracks))
            throw new Rejected(409, "部分音乐已不存在，请重新读取曲库");
    }

    private static void replaceItems(Connection c, long collection, List<Long> tracks) throws SQLException {
        try (var ps = prepare(c, "DELETE FROM music_collection_item WHERE collection_id=?", collection)) {
            ps.executeUpdate();
        }
        if (tracks.isEmpty()) return;
        try (var ps = prepare(c, "INSERT INTO music_collection_item(collection_id,music_id,position) VALUES(?,?,?)")) {
            for (int i = 0; i < tracks.size(); i++) {
                ps.setLong(1, collection); ps.setLong(2, tracks.get(i)); ps.setInt(3, i);
                ps.addBatch();
            }
            int[] counts = ps.executeBatch();
            if (counts.length != tracks.size()) throw new SQLException("Incomplete item batch");
            for (int count : counts) if (count != 1 && count != Statement.SUCCESS_NO_INFO)
                throw new SQLException("Item insert failed");
        }
    }

    public Detail create(long owner, Input raw) throws SQLException {
        id(owner); Input value = normalize(raw);
        return transaction(false, c -> {
            lockOwner(c, owner);
            try (var ps = prepare(c, "SELECT id FROM music_collection WHERE owner_id=? LIMIT 100 FOR UPDATE", owner);
                 var rs = ps.executeQuery()) {
                int count = 0;
                while (rs.next()) count++;
                if (count >= MAX_COLLECTIONS) throw new Rejected(409, "最多创建 100 个歌单");
            }
            requireTracks(c, value.trackIds());
            long collection;
            try (var ps = c.prepareStatement("INSERT INTO music_collection(owner_id,name,description) VALUES(?,?,?)", Statement.RETURN_GENERATED_KEYS)) {
                ps.setQueryTimeout(5); ps.setLong(1, owner); ps.setString(2, value.name()); ps.setString(3, value.description());
                if (ps.executeUpdate() != 1) throw new SQLException("Collection insert failed");
                try (var keys = ps.getGeneratedKeys()) {
                    if (!keys.next()) throw new SQLException("Missing generated key");
                    collection = id(keys.getLong(1));
                }
            }
            replaceItems(c, collection, value.trackIds());
            return detail(c, owner, collection, true);
        });
    }

    public Detail update(long owner, long collection, Edit raw) throws SQLException {
        id(owner); id(collection); Edit value = normalize(raw);
        return transaction(false, c -> {
            lockOwner(c, owner);
            Detail actual = detail(c, owner, collection, true);
            requireCurrent(actual, value.revision(), value.previousTrackIds());
            requireTracks(c, value.trackIds());
            long revision = nextRevision(actual.revision());
            try (var ps = prepare(c, "UPDATE music_collection SET name=?,description=?,revision=?,updated_at=CURRENT_TIMESTAMP(6) WHERE id=? AND owner_id=? AND revision=?",
                    value.name(), value.description(), revision, collection, owner, actual.revision())) {
                if (ps.executeUpdate() != 1) throw new Rejected(409, "歌单已变化，请重新读取");
            }
            replaceItems(c, collection, value.trackIds());
            return detail(c, owner, collection, true);
        });
    }

    public void delete(long owner, long collection, Delete raw) throws SQLException {
        id(owner); id(collection); Delete value = normalize(raw);
        transaction(false, c -> {
            lockOwner(c, owner);
            Detail actual = detail(c, owner, collection, true);
            requireCurrent(actual, value.revision(), value.previousTrackIds());
            try (var ps = prepare(c, "DELETE FROM music_collection WHERE id=? AND owner_id=? AND revision=?", collection, owner, actual.revision())) {
                if (ps.executeUpdate() != 1) throw new Rejected(409, "歌单已变化，请重新读取");
            }
            return null;
        });
    }
}
