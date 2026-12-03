package cn.yingku.personal;

import javax.sql.DataSource;
import java.sql.*;
import java.util.*;
import static cn.yingku.personal.PersonalJdbc.*;
import static cn.yingku.personal.PersonalCheckpoint.*;

/** Immutable checkpoint storage. Never overwrites an existing payload, never restores the live database. */
public final class PersonalCheckpointStore {
    private final PersonalJdbc jdbc;
    private static final String SUMMARY = "id,label,content_sha256,payload_size,created_at";
    public PersonalCheckpointStore(DataSource source) { jdbc = new PersonalJdbc(source); }

    private static Summary summary(ResultSet rows) throws SQLException {
        int size = rows.getInt(4);
        if (size <= 0 || size > MAX_BYTES) throw new SQLException("Invalid stored checkpoint size");
        return new Summary(id(rows.getLong(1)), rows.getString(2), digest(rows.getString(3)), size, rows.getString(5));
    }

    public List<Summary> list(long owner) throws SQLException {
        id(owner);
        return jdbc.transaction(true, c -> {
            var values = new ArrayList<Summary>();
            try (var p = prepare(c, "SELECT " + SUMMARY + " FROM personal_checkpoint WHERE owner_id=? ORDER BY id DESC LIMIT 6", owner);
                 var rows = p.executeQuery()) {
                while (rows.next()) values.add(summary(rows));
            }
            if (values.size() > MAX_CHECKPOINTS) throw new SQLException("Stored quota exceeded");
            return List.copyOf(values);
        });
    }

    private static Summary find(Connection c, long owner, long checkpoint, boolean lock) throws SQLException {
        try (var p = prepare(c, "SELECT " + SUMMARY + " FROM personal_checkpoint WHERE owner_id=? AND id=?" + (lock ? " FOR UPDATE" : ""), owner, checkpoint);
             var rows = p.executeQuery()) {
            if (!rows.next()) throw new Rejected(404, "检查点不存在");
            return summary(rows);
        }
    }

    public Detail get(long owner, long checkpoint) throws SQLException {
        id(owner); id(checkpoint);
        return jdbc.transaction(true, c -> {
            Summary actual = find(c, owner, checkpoint, false);
            // SQL size predicate prevents a corrupted row from causing an unbounded allocation.
            try (var p = prepare(c, "SELECT payload FROM personal_checkpoint WHERE owner_id=? AND id=? AND OCTET_LENGTH(payload)<=?", owner, checkpoint, MAX_BYTES);
                 var rows = p.executeQuery()) {
                if (!rows.next()) throw new Rejected(409, "检查点校验不一致，拒绝恢复");
                return checked(actual, rows.getBytes(1));
            }
        });
    }

    public Summary create(long owner, Upload raw) throws SQLException {
        id(owner);
        Upload upload = validate(raw);
        return jdbc.transaction(false, c -> {
            lockOwner(c, owner);
            try (var p = prepare(c, "SELECT id FROM personal_checkpoint WHERE owner_id=? LIMIT 5 FOR UPDATE", owner);
                 var rows = p.executeQuery()) {
                int count = 0;
                while (rows.next()) count++;
                if (count >= MAX_CHECKPOINTS) throw new Rejected(409, "最多保留五个检查点，请先手动处理旧检查点");
            }
            byte[] payload = upload.payload();
            long checkpoint;
            try (var p = c.prepareStatement("INSERT INTO personal_checkpoint(owner_id,label,content_sha256,payload,payload_size) VALUES(?,?,?,?,?)", Statement.RETURN_GENERATED_KEYS)) {
                p.setQueryTimeout(5);
                p.setLong(1, owner); p.setString(2, upload.label()); p.setString(3, upload.sha256());
                p.setBytes(4, payload); p.setInt(5, payload.length);
                affectedOne(p);
                try (var keys = p.getGeneratedKeys()) {
                    if (!keys.next()) throw new SQLException("Checkpoint ID unavailable");
                    checkpoint = id(keys.getLong(1));
                }
            }
            return find(c, owner, checkpoint, true);
        });
    }

    public void delete(long owner, long checkpoint, String sha) throws SQLException {
        id(owner); id(checkpoint); digest(sha);
        jdbc.transaction(false, c -> {
            lockOwner(c, owner);
            Summary actual = find(c, owner, checkpoint, true);
            if (!sha.equals(actual.sha256())) throw new Rejected(409, "检查点已变化，请重新读取");
            try (var p = prepare(c, "DELETE FROM personal_checkpoint WHERE owner_id=? AND id=? AND content_sha256=?", owner, checkpoint, sha)) {
                affectedOne(p);
            }
            return null;
        });
    }
}
