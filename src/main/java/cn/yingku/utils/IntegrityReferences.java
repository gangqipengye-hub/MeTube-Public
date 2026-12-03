package cn.yingku.utils;

import javax.sql.DataSource;
import java.sql.*;
import java.util.ArrayList;
import java.util.List;

/** Read all reference classes from one bounded, read-only database snapshot. */
public final class IntegrityReferences {
    private IntegrityReferences() {}
    private static final String VIDEOS = "SELECT file_path, cover_path, file_size, content_sha256 FROM video ORDER BY id";
    private static final String MUSIC = "SELECT file_path, file_size FROM music ORDER BY id";
    private static final String RETIRED = "SELECT file_path, file_size, content_sha256 FROM video_storage_retired ORDER BY id";

    private static final class Collector {
        final List<LibraryIntegrity.Reference> rows = new ArrayList<>();
        final int limit;
        boolean complete = true, limitReached;
        Collector(int limit) { this.limit = limit; }
        boolean add(LibraryIntegrity.Reference row) {
            if (rows.size() == limit) { complete = false; limitReached = true; return false; }
            rows.add(row); return true;
        }
    }
    public static LibraryIntegrity.References read(DataSource source, int limit) {
        if (limit < 1 || limit > 100_000) throw new IllegalArgumentException("Invalid reference limit");
        Collector collector = new Collector(limit);
        try (Connection connection = source.getConnection()) {
            connection.setReadOnly(true);
            connection.setTransactionIsolation(Connection.TRANSACTION_REPEATABLE_READ);
            connection.setAutoCommit(false);
            try {
                query(connection, VIDEOS, collector, LibraryIntegrity.Kind.VIDEO, false);
                if (collector.complete) query(connection, MUSIC, collector, LibraryIntegrity.Kind.MUSIC, false);
                if (collector.complete) query(connection, RETIRED, collector, LibraryIntegrity.Kind.VIDEO, true);
            } finally {
                connection.rollback();
            }
        } catch (SQLException | RuntimeException failure) {
            // Driver messages may contain credentials, SQL, and paths. Never propagate them.
            collector.complete = false;
        }
        return new LibraryIntegrity.References(collector.rows, collector.complete, collector.limitReached);
    }
    private static void query(Connection connection, String sql, Collector collector,
                              LibraryIntegrity.Kind kind, boolean retired) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement(sql)) {
            statement.setQueryTimeout(3);
            statement.setMaxRows(collector.limit + 1);
            try (ResultSet result = statement.executeQuery()) {
                while (result.next()) {
                    long bytes = result.getLong("file_size");
                    Long expected = result.wasNull() ? null : bytes;
                    String hash = kind == LibraryIntegrity.Kind.VIDEO ? result.getString("content_sha256") : null;
                    if (!collector.add(new LibraryIntegrity.Reference(kind, result.getString("file_path"), expected, hash, retired))) break;
                    if (kind == LibraryIntegrity.Kind.VIDEO && !retired) {
                        String cover = result.getString("cover_path");
                        if (cover != null && !collector.add(new LibraryIntegrity.Reference(LibraryIntegrity.Kind.COVER, cover, null, null, false))) break;
                    }
                }
            }
        }
    }
}
