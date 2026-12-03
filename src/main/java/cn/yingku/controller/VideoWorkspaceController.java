package cn.yingku.controller;

import cn.yingku.entity.User;
import cn.yingku.exception.AppException;
import cn.yingku.personal.PersonalJdbc.Rejected;
import cn.yingku.workspace.VideoWorkspace;
import cn.yingku.workspace.VideoWorkspaceStore;
import cn.yingku.workspace.WorkspaceTransfer;
import cn.yingku.workspace.VideoWorkspace.*;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.bind.annotation.*;
import javax.sql.DataSource;
import java.sql.SQLException;

@RestController @RequestMapping("/api/video-workspace")
public final class VideoWorkspaceController {
    private final VideoWorkspaceStore store;
    public VideoWorkspaceController(DataSource source) { store = new VideoWorkspaceStore(source); }
    @FunctionalInterface private interface Action<T> { T run(long owner) throws SQLException; }
    private <T> T handle(HttpServletRequest request, HttpServletResponse response, Action<T> action) {
        response.setHeader("Cache-Control", "private, no-store");
        if (!(request.getAttribute("user") instanceof User user) || user.id == null || !user.enabled)
            throw new AppException(401, "请先登录");
        try { return action.run(user.id); }
        catch (Rejected e) { throw new AppException(e.status, e.getMessage()); }
        catch (SQLException e) { throw new AppException(503, "视频工作台暂不可用，请确认迁移已执行"); }
    }
    public record SearchInput(String query,String tag,String status,Integer minRating,Boolean notesOnly,Long before,Integer limit) {}
    @PostMapping("/search") public Page list(@RequestBody SearchInput input,
        HttpServletRequest request, HttpServletResponse response) {
        return handle(request,response,owner -> {
            if(input==null||input.minRating()==null||input.notesOnly()==null||input.before()==null||input.limit()==null)
                throw new Rejected(400,"缺少检索参数");
            return store.list(owner,VideoWorkspace.search(input.query(),input.tag(),input.status(),input.minRating(),input.notesOnly(),input.before(),input.limit()));
        });
    }
    @GetMapping("/{id}") public Item get(@PathVariable long id, HttpServletRequest request, HttpServletResponse response) {
        return handle(request, response, owner -> store.get(owner, id));
    }
    @PutMapping("/{id}") public Item save(@PathVariable long id, @RequestBody Draft draft,
        HttpServletRequest request, HttpServletResponse response) {
        return handle(request, response, owner -> store.save(owner, id, draft));
    }
    @PostMapping("/batch-status") public BatchResult batch(@RequestBody Batch batch,
        HttpServletRequest request, HttpServletResponse response) {
        return handle(request, response, owner -> store.batchStatus(owner, batch));
    }
    @PostMapping("/transfer/preview") public WorkspaceTransfer.Preview previewTransfer(@RequestBody WorkspaceTransfer.Input input,
        HttpServletRequest request,HttpServletResponse response){
        return handle(request,response,owner->store.previewTransfer(owner,input));
    }
    @PostMapping("/transfer/commit") public WorkspaceTransfer.Result commitTransfer(@RequestBody WorkspaceTransfer.Input input,
        HttpServletRequest request,HttpServletResponse response){
        return handle(request,response,owner->store.commitTransfer(owner,input));
    }

}
