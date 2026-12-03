package cn.yingku.controller;

import cn.yingku.entity.User;
import cn.yingku.exception.AppException;
import cn.yingku.personal.PersonalJdbc.Rejected;
import cn.yingku.workspace.PersonalSearch;
import cn.yingku.workspace.PersonalSearchStore;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.bind.annotation.*;
import javax.sql.DataSource;
import java.sql.SQLException;

/** POST is read-only, but keeps private terms out of the request URI and uses existing CSRF checks. */
@RestController @RequestMapping("/api/personal-search")
public final class PersonalSearchController {
    private final PersonalSearchStore store;
    public PersonalSearchController(DataSource source){store=new PersonalSearchStore(source);}
    @PostMapping public PersonalSearch.Page search(@RequestBody PersonalSearch.Input input,
        HttpServletRequest request,HttpServletResponse response){
        response.setHeader("Cache-Control","private, no-store");
        if(!(request.getAttribute("user") instanceof User user)||user.id==null||!user.enabled)
            throw new AppException(401,"请先登录");
        try{return store.search(user.id,input);}
        catch(Rejected e){throw new AppException(e.status,e.getMessage());}
        catch(SQLException e){throw new AppException(503,"私人检索暂不可用，请检查数据库迁移");}
    }
}
