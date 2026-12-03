package cn.yingku.personal;

import javax.sql.DataSource;
import java.sql.*;
import java.util.Objects;

/** Account-scoped JDBC operations. Existing Hikari pool resets connection state on return. */
public final class PersonalJdbc {
    public static final long MAX_ID = 9_007_199_254_740_991L;
    private final DataSource source;

    public PersonalJdbc(DataSource source) {
        this.source = Objects.requireNonNull(source);
    }

    public static final class Rejected extends RuntimeException {
        public final int status;
        public Rejected(int status, String message) {
            super(message);
            this.status = status;
        }
    }

    public static long id(long value) {
        if (value <= 0 || value > MAX_ID) throw new Rejected(400, "编号无效");
        return value;
    }

    public static long revision(long value) {
        if (value < 0 || value >= MAX_ID) throw new Rejected(400, "版本无效");
        return value;
    }

    @FunctionalInterface public interface Work<T> {
        T run(Connection connection) throws SQLException;
    }

    public <T> T transaction(boolean readOnly, Work<T> work) throws SQLException {
        try (Connection c = source.getConnection()) {
            try {
                c.setReadOnly(readOnly);
                c.setTransactionIsolation(Connection.TRANSACTION_REPEATABLE_READ);
                c.setAutoCommit(false);
                T value = work.run(c);
                c.commit();
                return value;
            } catch (SQLException | RuntimeException failure) {
                try { c.rollback(); }
                catch (SQLException rollback) { failure.addSuppressed(rollback); }
                throw failure;
            }
        }
    }

    public static PreparedStatement prepare(Connection c, String sql, Object... values) throws SQLException {
        PreparedStatement p = c.prepareStatement(sql);
        try {
            p.setQueryTimeout(5);
            for (int i = 0; i < values.length; i++) p.setObject(i + 1, values[i]);
            return p;
        } catch (SQLException | RuntimeException failure) {
            try { p.close(); }
            catch (SQLException close) { failure.addSuppressed(close); }
            throw failure;
        }
    }

    /** Serializes this owner's writes and refuses a removed or disabled account. */
    public static void lockOwner(Connection c, long owner) throws SQLException {
        id(owner);
        try (var p = prepare(c, "SELECT id FROM `user` WHERE id=? AND enabled=TRUE FOR UPDATE", owner);
             var rows = p.executeQuery()) {
            if (!rows.next()) throw new Rejected(401, "请重新登录");
        }
    }

    public static void affectedOne(PreparedStatement p) throws SQLException {
        if (p.executeUpdate() != 1) throw new SQLException("Unexpected affected row count");
    }

    public static String text(String raw, int max, boolean required, boolean multiline) {
        if (raw == null) throw new Rejected(400, "文本不能为空值");
        String value = raw.replace("\r\n", "\n").replace('\r', '\n').strip();
        if (value.length() > max || (required && value.isEmpty()))
            throw new Rejected(400, "文本长度不符合要求");
        for (int i = 0; i < value.length(); i++) {
            char ch = value.charAt(i);
            if ((Character.isISOControl(ch) && !(multiline && (ch == '\n' || ch == '\t'))) ||
                (Character.isHighSurrogate(ch) && (i + 1 == value.length() || !Character.isLowSurrogate(value.charAt(++i)))) ||
                Character.isLowSurrogate(ch)) throw new Rejected(400, "文本包含非法字符");
        }
        return value;
    }
}
