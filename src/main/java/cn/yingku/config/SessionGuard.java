package cn.yingku.config;
import cn.yingku.service.LibraryService;
import cn.yingku.exception.AppException;
import cn.yingku.entity.User;
import jakarta.servlet.http.*;
import org.springframework.web.servlet.HandlerInterceptor;
import java.util.*;
public class SessionGuard implements HandlerInterceptor {
 private final LibraryService service;
 public SessionGuard(LibraryService s){service=s;}
 @Override public boolean preHandle(HttpServletRequest req,HttpServletResponse res,Object handler){
  String path=req.getRequestURI().substring(req.getContextPath().length());
  HttpSession session=req.getSession(true);
  if(session.getAttribute("csrf")==null)session.setAttribute("csrf",UUID.randomUUID().toString());
  if(!Set.of("GET","HEAD","OPTIONS").contains(req.getMethod())&&!session.getAttribute("csrf").equals(req.getHeader("X-CSRF-Token")))throw new AppException(403,"页面已过期，请刷新后重试");
  User user=null;Long uid=(Long)session.getAttribute("uid");
  if(uid!=null){user=service.user(uid);if(user==null||!user.enabled||!Objects.equals(session.getAttribute("version"),user.authVersion)){session.removeAttribute("uid");user=null;}}
  req.setAttribute("user",user);
  if(Set.of("/api/auth/me","/api/auth/login","/api/auth/register").contains(path))return true;
  if(user==null)throw new AppException(401,"请先登录");
  if(path.startsWith("/api/admin/")&&!user.role.equals("ADMIN"))throw new AppException(403,"需要管理员权限");
  return true;
 }
}
