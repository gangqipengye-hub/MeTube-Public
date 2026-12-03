package cn.yingku.controller;

import cn.yingku.anime.AnimeWatchStore;
import cn.yingku.anime.AnimeWatchPlan.*;
import cn.yingku.personal.PersonalJdbc.Rejected;
import cn.yingku.entity.User;
import cn.yingku.exception.AppException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.bind.annotation.*;
import javax.sql.DataSource;
import java.sql.SQLException;
import java.util.Map;

@RestController @RequestMapping("/api/anime-watch-plans")
public final class AnimeWatchPlanController {
    private final AnimeWatchStore store;
    public AnimeWatchPlanController(DataSource source) { store = new AnimeWatchStore(source); }
    @FunctionalInterface private interface Action<T> { T call(long owner) throws SQLException; }
    private <T> T handle(HttpServletRequest req, HttpServletResponse res, Action<T> action) {
        res.setHeader("Cache-Control", "private, no-store");
        if (!(req.getAttribute("user") instanceof User user) || !user.enabled || user.id == null)
            throw new AppException(401, "请先登录");
        try { return action.call(user.id); }
        catch (Rejected e) { throw new AppException(e.status, e.getMessage()); }
        catch (SQLException e) { throw new AppException(503, "追番计划暂不可用，请确认数据库迁移并重试"); }
    }
    @GetMapping public Library list(HttpServletRequest req, HttpServletResponse res) {
        return handle(req, res, store::list);
    }
    @GetMapping("/{id}") public Detail detail(@PathVariable long id, HttpServletRequest req, HttpServletResponse res) {
        return handle(req, res, owner -> store.get(owner, id));
    }
    @PutMapping("/{id}") public Plan update(@PathVariable long id, @RequestBody Edit edit, HttpServletRequest req, HttpServletResponse res) {
        return handle(req, res, owner -> store.update(owner, id, edit));
    }
    @PostMapping("/batch") public Map<String,Integer> batch(@RequestBody Batch batch, HttpServletRequest req, HttpServletResponse res) {
        return handle(req, res, owner -> Map.of("updated", store.batch(owner, batch)));
    }
}
