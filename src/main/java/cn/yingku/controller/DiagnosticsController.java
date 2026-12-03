package cn.yingku.controller;

import cn.yingku.config.CleanPreview;
import cn.yingku.entity.User;
import cn.yingku.exception.AppException;
import cn.yingku.utils.MediaStorage;
import cn.yingku.utils.RuntimeDiagnostics;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.bind.annotation.*;
import javax.sql.DataSource;

/** Local administrative aggregates, protected by SessionGuard and checked again here. */
@RestController @RequestMapping("/api/admin")
public class DiagnosticsController {
 private final DataSource source;
 private final MediaStorage storage;
 public DiagnosticsController(DataSource source,MediaStorage storage){this.source=source;this.storage=storage;}
 @GetMapping("/diagnostics")
 public RuntimeDiagnostics.Report diagnostics(HttpServletRequest request,HttpServletResponse response){
  response.setHeader("Cache-Control","no-store");
  if(!(request.getAttribute("user") instanceof User user)||!user.enabled)throw new AppException(401,"请先登录");
  if(!"ADMIN".equals(user.role))throw new AppException(403,"需要管理员权限");
  return RuntimeDiagnostics.inspect(source,CleanPreview.enabled(),storage.directoriesAppearWritable());
 }
}
