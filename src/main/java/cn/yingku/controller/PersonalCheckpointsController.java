package cn.yingku.controller;

import cn.yingku.personal.PersonalCheckpoint;
import cn.yingku.personal.PersonalCheckpoint.*;
import cn.yingku.personal.PersonalCheckpointStore;
import cn.yingku.personal.PersonalJdbc.Rejected;
import cn.yingku.entity.User;
import cn.yingku.exception.AppException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.bind.annotation.*;
import javax.sql.DataSource;
import java.io.IOException;
import java.sql.SQLException;
import java.util.*;

/** Private snapshots only; no server-side restoration and no arbitrary storage key or path API. */
@RestController @RequestMapping("/api/personal-checkpoints")
public final class PersonalCheckpointsController {
    private final PersonalCheckpointStore store;
    public PersonalCheckpointsController(DataSource source) { store = new PersonalCheckpointStore(source); }
    @FunctionalInterface private interface Action<T> { T call(long owner) throws SQLException, IOException; }
    private <T> T handle(HttpServletRequest req, HttpServletResponse res, Action<T> action) {
        res.setHeader("Cache-Control", "private, no-store");
        if (!(req.getAttribute("user") instanceof User user) || !user.enabled || user.id == null)
            throw new AppException(401, "请先登录");
        try { return action.call(user.id); }
        catch (Rejected e) { throw new AppException(e.status, e.getMessage()); }
        catch (IOException e) { throw new AppException(400, "检查点读取失败"); }
        catch (SQLException e) { throw new AppException(503, "检查点暂不可用，请确认数据库迁移并重试"); }
    }
    @GetMapping public List<Summary> list(HttpServletRequest req, HttpServletResponse res) {
        return handle(req, res, store::list);
    }
    @GetMapping("/{id}") public Detail get(@PathVariable long id, HttpServletRequest req, HttpServletResponse res) {
        return handle(req, res, owner -> store.get(owner, id));
    }
    @PostMapping(consumes="application/json") public Summary create(@RequestHeader("X-MeTube-Checkpoint-Label") String encodedLabel,
            @RequestHeader("X-MeTube-Checkpoint-Sha256") String sha256,
            HttpServletRequest req, HttpServletResponse res) {
        return handle(req, res, owner -> {
            // Read at most MAX_BYTES + 1 before binding or interpreting the untrusted body.
            Upload upload = PersonalCheckpoint.read(PersonalCheckpoint.decodeLabel(encodedLabel), sha256, req.getInputStream(), req.getContentLengthLong());
            return store.create(owner, upload);
        });
    }
    public record Delete(String sha256) {}
    @DeleteMapping("/{id}") public Map<String,String> delete(@PathVariable long id, @RequestBody Delete body,
            HttpServletRequest req, HttpServletResponse res) {
        return handle(req, res, owner -> {
            if (body == null) throw new Rejected(400, "缺少校验值");
            store.delete(owner, id, body.sha256());
            return Map.of("message", "检查点已删除，本地数据未修改");
        });
    }
}
