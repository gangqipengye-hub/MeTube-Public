package cn.yingku.controller;

import cn.yingku.clips.ClipCollectionStore;
import cn.yingku.clips.ClipCollections.*;
import cn.yingku.entity.User;
import cn.yingku.exception.AppException;
import cn.yingku.personal.PersonalJdbc.Rejected;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.bind.annotation.*;
import javax.sql.DataSource;
import java.sql.SQLException;
import java.util.List;
import java.util.Map;

@RestController @RequestMapping("/api/clip-collections")
public final class ClipCollectionsController {
    private final ClipCollectionStore store;
    public ClipCollectionsController(DataSource source){store=new ClipCollectionStore(source);}
    @FunctionalInterface private interface Action<T>{T run(long owner)throws SQLException;}
    private <T>T handle(HttpServletRequest request,HttpServletResponse response,Action<T> action){
        response.setHeader("Cache-Control","private, no-store");
        if(!(request.getAttribute("user") instanceof User user)||!user.enabled||user.id==null)throw new AppException(401,"请先登录");
        try{return action.run(user.id);}catch(Rejected e){throw new AppException(e.status,e.getMessage());}catch(SQLException e){throw new AppException(503,"片段合集暂不可用，请检查数据库迁移");}
    }
    @GetMapping public List<Summary> list(HttpServletRequest request,HttpServletResponse response){return handle(request,response,store::list);}
    @PostMapping public Detail create(@RequestBody Input input,HttpServletRequest request,HttpServletResponse response){return handle(request,response,owner->store.create(owner,input));}
    @GetMapping("/{id}") public Detail get(@PathVariable long id,HttpServletRequest request,HttpServletResponse response){return handle(request,response,owner->store.get(owner,id));}
    @PutMapping("/{id}") public Detail edit(@PathVariable long id,@RequestBody Edit edit,HttpServletRequest request,HttpServletResponse response){return handle(request,response,owner->store.update(owner,id,edit));}
    @DeleteMapping("/{id}") public Map<String,Boolean> delete(@PathVariable long id,@RequestBody Delete value,HttpServletRequest request,HttpServletResponse response){return handle(request,response,owner->{store.delete(owner,id,value);return Map.of("deleted",true);});}
}
