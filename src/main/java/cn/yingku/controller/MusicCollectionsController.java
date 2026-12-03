package cn.yingku.controller;

import cn.yingku.entity.User;
import cn.yingku.exception.AppException;
import cn.yingku.music.MusicCollectionStore;
import cn.yingku.music.MusicCollections.*;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.bind.annotation.*;
import javax.sql.DataSource;
import java.sql.SQLException;
import java.util.List;
import java.util.Map;

/** SessionGuard already checks session version and CSRF for mutations. Never accepts an owner ID. */
@RestController
@RequestMapping("/api/music-collections")
public final class MusicCollectionsController {
    private final MusicCollectionStore store;
    public MusicCollectionsController(DataSource dataSource) { store = new MusicCollectionStore(dataSource); }

    @FunctionalInterface private interface Action<T> { T run(long owner) throws SQLException; }
    private <T> T handle(HttpServletRequest request, HttpServletResponse response, Action<T> action) {
        response.setHeader("Cache-Control", "private, no-store");
        if (!(request.getAttribute("user") instanceof User user) || !user.enabled || user.id == null)
            throw new AppException(401, "请先登录");
        try { return action.run(user.id); }
        catch (Rejected rejected) { throw new AppException(rejected.status, rejected.getMessage()); }
        catch (SQLException failure) {
            // No SQL, filesystem paths or driver details are sent to the client.
            throw new AppException(503, "暂时无法处理歌单，请确认数据库迁移已完成并重试");
        }
    }

    @GetMapping public List<Summary> list(HttpServletRequest req, HttpServletResponse res) {
        return handle(req, res, store::list);
    }
    @GetMapping("/{id}") public Detail detail(@PathVariable long id, HttpServletRequest req, HttpServletResponse res) {
        return handle(req, res, owner -> store.get(owner, id));
    }
    @PostMapping public Detail create(@RequestBody Input input, HttpServletRequest req, HttpServletResponse res) {
        return handle(req, res, owner -> store.create(owner, input));
    }
    @PutMapping("/{id}") public Detail update(@PathVariable long id, @RequestBody Edit edit, HttpServletRequest req, HttpServletResponse res) {
        return handle(req, res, owner -> store.update(owner, id, edit));
    }
    @DeleteMapping("/{id}") public Map<String, String> delete(@PathVariable long id, @RequestBody Delete input, HttpServletRequest req, HttpServletResponse res) {
        return handle(req, res, owner -> { store.delete(owner, id, input); return Map.of("message", "歌单已删除，音频文件保持不变"); });
    }
}
