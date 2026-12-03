package cn.yingku.controller;
import cn.yingku.entity.*;
import cn.yingku.service.LibraryService;
import jakarta.servlet.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import java.util.*;
import java.io.IOException;

@RestController @RequestMapping("/api")
public class ApiController {
 private final LibraryService service;
 public ApiController(LibraryService s){service=s;}
 private User current(HttpServletRequest r){return (User)r.getAttribute("user");}
 public record Credentials(String username,String password){}
 public record PasswordChange(String oldPassword,String newPassword){}
 public record CategoryInput(String name,String description){}
 public record UserInput(String role,boolean enabled){}
 public record Progress(double progress,boolean play){}
 public record PlaylistInput(String name,String description){}
 public record PlaylistOrder(List<Long> ids){}
 public record BatchVideoAction(String action,List<Long> videoIds){}
 public record DanmakuInput(long offset,int mode,String color,String content){}
 public record CommentInput(String content,Long parentId){}
 public record CoinInput(int amount){}
 public record FollowerInput(int count){}
 private Map<String,Object> session(User u,HttpServletRequest r){
  r.changeSessionId();r.getSession().setAttribute("uid",u.id);r.getSession().setAttribute("version",u.authVersion);
  r.getSession().setAttribute("csrf",UUID.randomUUID().toString());return Map.of("user",u,"csrf",r.getSession().getAttribute("csrf"));
 }
 @GetMapping("/auth/me") public Map<String,Object> me(HttpServletRequest r){Map<String,Object> result=new HashMap<>();User user=current(r);result.put("user",user);result.put("csrf",r.getSession().getAttribute("csrf"));result.put("needsSetup",user==null&&service.needsSetup());result.put("cleanMode",cn.yingku.config.CleanPreview.enabled());return result;}
 @PostMapping("/auth/register") @ResponseStatus(org.springframework.http.HttpStatus.CREATED) public Map<String,Object> register(@RequestBody Credentials c,HttpServletRequest r){return session(service.register(c.username,c.password),r);}
 @PostMapping("/auth/login") public Map<String,Object> login(@RequestBody Credentials c,HttpServletRequest r){return session(service.login(c.username,c.password),r);}
 @PostMapping("/auth/logout") public Map<String,String> logout(HttpServletRequest r){r.getSession().invalidate();return Map.of("message","已退出登录");}
 @PutMapping("/auth/password") public Map<String,String> password(@RequestBody PasswordChange p,HttpServletRequest r){service.password(current(r).id,p.oldPassword,p.newPassword);r.getSession().invalidate();return Map.of("message","密码已修改，请重新登录");}
 @GetMapping("/search") public Map<String,Object> search(@RequestParam(defaultValue="")String keyword,@RequestParam(defaultValue="all")String kind,@RequestParam(defaultValue="1")int page,HttpServletRequest r){return service.searchMedia(current(r).id,keyword,kind,page);}
 @GetMapping("/categories") public List<Category> categories(){return service.categories();}
 @GetMapping("/videos") public Map<String,Object> videos(@RequestParam(defaultValue="all")String scope,@RequestParam(defaultValue="")String keyword,@RequestParam(required=false)Long categoryId,@RequestParam(defaultValue="latest")String sort,@RequestParam(defaultValue="1")int page,@RequestParam(defaultValue="12")int size,@RequestParam(required=false)Long authorId,HttpServletRequest r){return service.videos(current(r).id,scope,keyword,categoryId,sort,page,size,authorId);}
 @PostMapping("/videos") @ResponseStatus(org.springframework.http.HttpStatus.CREATED) public Video upload(@RequestParam String title,@RequestParam(defaultValue="")String description,@RequestParam long categoryId,@RequestParam(defaultValue="")String creatorIds,@RequestPart MultipartFile file,@RequestPart(required=false)MultipartFile cover,HttpServletRequest r)throws IOException{return service.upload(current(r).id,title,description,categoryId,creatorIds,file,cover);}
 @PostMapping("/videos/import") @ResponseStatus(org.springframework.http.HttpStatus.CREATED) public Video importVideo(@RequestParam String title,@RequestParam long categoryId,@RequestPart MultipartFile file,HttpServletRequest r)throws IOException{return service.importVideo(current(r).id,title,categoryId,file);}
 @GetMapping("/videos/fingerprints") public Map<String,Object> fingerprints(@RequestParam(defaultValue="missing")String mode,@RequestParam(defaultValue="0")long after,@RequestParam(defaultValue="50")int limit,HttpServletRequest r){return service.fingerprintReport(current(r).id,mode,after,limit);}
 @PostMapping("/videos/{id}/fingerprint") public Map<String,Object> backfillFingerprint(@PathVariable long id,HttpServletRequest r)throws IOException{return service.backfillVideoFingerprint(current(r).id,id);}
 public record ShareVideoInput(long canonicalId){}
 @PostMapping("/videos/{id}/share-storage") public Map<String,Object> shareStorage(@PathVariable long id,@RequestBody ShareVideoInput body,HttpServletRequest r){return service.shareVideoStorage(current(r).id,id,body.canonicalId());}
 @PostMapping("/videos/fingerprints/cleanup") public Map<String,Object> cleanupStorage(HttpServletRequest r){return service.cleanRetiredVideoStorage(current(r).id);}
 @PutMapping("/videos/{id}") public Video updateVideo(@PathVariable long id,@RequestParam String title,@RequestParam(defaultValue="")String description,@RequestParam long categoryId,@RequestParam(defaultValue="")String creatorIds,@RequestPart(required=false)MultipartFile cover,@RequestParam(defaultValue="false")boolean removeCover,HttpServletRequest r)throws IOException{return service.updateVideo(id,current(r),title,description,categoryId,creatorIds,cover,removeCover);}
 @GetMapping("/videos/{id}") public Video video(@PathVariable long id,HttpServletRequest r){return service.video(id,current(r).id);}
 @DeleteMapping("/videos/{id}") public Map<String,String> delete(@PathVariable long id,HttpServletRequest r){service.deleteVideo(id,current(r));return Map.of("message","视频已删除");}
 @PutMapping("/videos/{id}/favorite") public Map<String,String> favorite(@PathVariable long id,HttpServletRequest r){service.favorite(current(r).id,id,true);return Map.of("message","已加入收藏");}
 @DeleteMapping("/videos/{id}/favorite") public Map<String,String> unfavorite(@PathVariable long id,HttpServletRequest r){service.favorite(current(r).id,id,false);return Map.of("message","已取消收藏");}
 @PutMapping("/videos/{id}/watch-later") public Map<String,String> addWatchLater(@PathVariable long id,HttpServletRequest r){service.watchLater(current(r).id,id,true);return Map.of("message","已加入稍后观看");}
 @DeleteMapping("/videos/{id}/watch-later") public Map<String,String> removeWatchLater(@PathVariable long id,HttpServletRequest r){service.watchLater(current(r).id,id,false);return Map.of("message","已从稍后观看移除");}
 @PostMapping("/videos/batch-action") public Map<String,Object> batchVideoAction(@RequestBody BatchVideoAction body,HttpServletRequest r){return service.batchVideoAction(current(r).id,body.action(),body.videoIds());}
 @PutMapping("/videos/{id}/history") public Map<String,String> history(@PathVariable long id,@RequestBody Progress p,HttpServletRequest r){
  if(p.play){synchronized(r.getSession()){@SuppressWarnings("unchecked") Map<Long,Long> recent=(Map<Long,Long>)r.getSession().getAttribute("recentPlays");if(recent==null){recent=new HashMap<>();r.getSession().setAttribute("recentPlays",recent);}long now=System.currentTimeMillis();recent.entrySet().removeIf(e->now-e.getValue()>1800000);boolean count=!recent.containsKey(id);service.history(current(r).id,id,p.progress,count);if(count)recent.put(id,now);}}
  else service.history(current(r).id,id,p.progress,false);
  return Map.of("message","进度已保存");
 }
 @DeleteMapping("/videos/{id}/history") public Map<String,String> removeHistory(@PathVariable long id,HttpServletRequest r){service.removeHistory(current(r).id,id);return Map.of("message","这条观看记录已移除");}
 @DeleteMapping("/history") public Map<String,String> clearHistory(HttpServletRequest r){service.clearHistory(current(r).id);return Map.of("message","播放历史已清空");}
 @GetMapping("/videos/{id}/danmaku") public List<Danmaku> danmaku(@PathVariable long id){return service.danmaku(id);}
 @PostMapping("/videos/{id}/danmaku") @ResponseStatus(org.springframework.http.HttpStatus.CREATED) public Danmaku postDanmaku(@PathVariable long id,@RequestBody DanmakuInput d,HttpServletRequest r){return service.postDanmaku(id,current(r).id,d.offset(),d.mode(),d.color(),d.content());}
 @DeleteMapping("/videos/{id}/danmaku/{danmakuId}") public Map<String,String> deleteDanmaku(@PathVariable long id,@PathVariable long danmakuId,HttpServletRequest r){service.deleteDanmaku(id,danmakuId,current(r));return Map.of("message","弹幕已删除");}
 @GetMapping("/videos/{id}/comments") public Map<String,Object> comments(@PathVariable long id,@RequestParam(defaultValue="1")int page,@RequestParam(defaultValue="20")int size,HttpServletRequest r){return service.comments(id,current(r).id,page,size);}
 @PostMapping("/videos/{id}/comments") @ResponseStatus(org.springframework.http.HttpStatus.CREATED) public Comment postComment(@PathVariable long id,@RequestBody CommentInput c,HttpServletRequest r){return service.postComment(id,current(r).id,c.content(),c.parentId());}
 @DeleteMapping("/videos/{id}/comments/{commentId}") public Map<String,String> deleteComment(@PathVariable long id,@PathVariable long commentId,HttpServletRequest r){service.deleteComment(id,commentId,current(r));return Map.of("message","评论已删除");}
 @PostMapping("/videos/{id}/coins") public Video coin(@PathVariable long id,@RequestBody CoinInput c,HttpServletRequest r){return service.coin(id,current(r).id,c.amount());}
 @DeleteMapping("/videos/{id}/coins") public Video cancelCoin(@PathVariable long id,HttpServletRequest r){return service.cancelCoin(id,current(r).id);}
 @GetMapping("/playlists") public List<Playlist> playlists(HttpServletRequest r){return service.playlists(current(r).id);}
 @PostMapping("/playlists") @ResponseStatus(org.springframework.http.HttpStatus.CREATED) public Playlist createPlaylist(@RequestBody PlaylistInput p,HttpServletRequest r){return service.createPlaylist(current(r).id,p.name(),p.description());}
 @GetMapping("/playlists/{id}") public Playlist playlist(@PathVariable long id,HttpServletRequest r){return service.playlist(id,current(r).id);}
 @PutMapping("/playlists/{id}") public Playlist updatePlaylist(@PathVariable long id,@RequestBody PlaylistInput p,HttpServletRequest r){return service.updatePlaylist(id,current(r).id,p.name(),p.description());}
 @DeleteMapping("/playlists/{id}") public Map<String,String> deletePlaylist(@PathVariable long id,HttpServletRequest r){service.deletePlaylist(id,current(r).id);return Map.of("message","播放列表已删除");}
 @PutMapping("/playlists/{id}/videos/{videoId}") public Map<String,String> addPlaylistVideo(@PathVariable long id,@PathVariable long videoId,HttpServletRequest r){service.addPlaylistVideo(id,current(r).id,videoId);return Map.of("message","已加入播放列表");}
 @PutMapping("/playlists/{id}/videos") public Map<String,Object> addPlaylistVideos(@PathVariable long id,@RequestBody PlaylistOrder body,HttpServletRequest r){return service.addPlaylistVideos(id,current(r).id,body.ids());}
 @DeleteMapping("/playlists/{id}/videos/{videoId}") public Map<String,String> removePlaylistVideo(@PathVariable long id,@PathVariable long videoId,HttpServletRequest r){service.removePlaylistVideo(id,current(r).id,videoId);return Map.of("message","已从播放列表移除");}
 @PutMapping("/playlists/{id}/order") public Map<String,String> reorderPlaylist(@PathVariable long id,@RequestBody PlaylistOrder order,HttpServletRequest r){service.reorderPlaylist(id,current(r).id,order.ids());return Map.of("message","播放顺序已更新");}
 @GetMapping("/users") public List<User> creators(HttpServletRequest r){return service.creators(current(r).id);}
 @GetMapping("/users/{id}") public UserProfile userProfile(@PathVariable long id,HttpServletRequest r){return service.userProfile(id,current(r).id);}
 @PostMapping("/users/{id}/follow") public UserProfile follow(@PathVariable long id,HttpServletRequest r){return service.follow(current(r).id,id);}
 @DeleteMapping("/users/{id}/follow") public UserProfile unfollow(@PathVariable long id,HttpServletRequest r){return service.unfollow(current(r).id,id);}
 @GetMapping("/stats") public Map<String,Object> stats(HttpServletRequest r){Map<String,Object> s=new HashMap<>(service.stats(current(r).id));if(!current(r).role.equals("ADMIN"))s.remove("users");return s;}
 @GetMapping("/admin/users") public List<User> users(){return service.users();}
 @PutMapping("/admin/users/{id}") public Map<String,String> updateUser(@PathVariable long id,@RequestBody UserInput u,HttpServletRequest r){service.updateUser(id,u.role,u.enabled,current(r));return Map.of("message","用户已更新");}
 @PutMapping("/admin/users/{id}/followers") public Map<String,String> followerBoost(@PathVariable long id,@RequestBody FollowerInput f){service.setFollowerBoost(id,f.count());return Map.of("message","粉丝数量已更新");}
 @DeleteMapping("/admin/users/{id}") public Map<String,String> deleteUser(@PathVariable long id,HttpServletRequest r){service.deleteUser(id,current(r));return Map.of("message","用户已删除");}
 @PostMapping("/admin/categories") public Category addCategory(@RequestBody CategoryInput c){return service.saveCategory(null,c.name,c.description);}
 @PutMapping("/admin/categories/{id}") public Category editCategory(@PathVariable long id,@RequestBody CategoryInput c){return service.saveCategory(id,c.name,c.description);}
 @DeleteMapping("/admin/categories/{id}") public Map<String,String> deleteCategory(@PathVariable long id){service.deleteCategory(id);return Map.of("message","分类已删除");}
}
