package cn.yingku.controller;

import cn.yingku.music.MusicHistoryStore;
import cn.yingku.music.MusicHistory.*;
import cn.yingku.personal.PersonalJdbc.Rejected;
import cn.yingku.entity.User;
import cn.yingku.exception.AppException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.bind.annotation.*;
import javax.sql.DataSource;
import java.sql.SQLException;
import java.util.Map;

@RestController @RequestMapping("/api/music-history")
public final class MusicHistoryController {
    private final MusicHistoryStore store;
    public MusicHistoryController(DataSource source){store=new MusicHistoryStore(source);}
    @FunctionalInterface private interface Action<T>{T call(long owner)throws SQLException;}
    private <T>T handle(HttpServletRequest req,HttpServletResponse res,Action<T> action){
        res.setHeader("Cache-Control","private, no-store");
        if(!(req.getAttribute("user") instanceof User user)||!user.enabled||user.id==null)throw new AppException(401,"请先登录");
        try{return action.call(user.id);}
        catch(Rejected e){throw new AppException(e.status,e.getMessage());}
        catch(SQLException e){throw new AppException(503,"音乐历史暂不可用，请确认数据库迁移并重试");}
    }
    @GetMapping public History get(HttpServletRequest req,HttpServletResponse res){return handle(req,res,store::get);}
    @PutMapping("/setting") public Setting configure(@RequestBody SettingEdit edit,HttpServletRequest req,HttpServletResponse res){return handle(req,res,owner->store.configure(owner,edit));}
    @PostMapping("/clear") public Setting clear(@RequestBody Clear input,HttpServletRequest req,HttpServletResponse res){return handle(req,res,owner->store.clear(owner,input));}
    @PostMapping("/start") public Map<String,Boolean> start(@RequestBody Start input,HttpServletRequest req,HttpServletResponse res){return handle(req,res,owner->Map.of("accepted",store.start(owner,input)));}
    @PutMapping("/{id}") public Map<String,Boolean> checkpoint(@PathVariable long id,@RequestBody Checkpoint input,HttpServletRequest req,HttpServletResponse res){return handle(req,res,owner->Map.of("accepted",store.checkpoint(owner,id,input)));}
}
