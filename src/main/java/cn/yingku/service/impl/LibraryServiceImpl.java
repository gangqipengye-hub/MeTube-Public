package cn.yingku.service.impl;
import cn.yingku.entity.*;
import cn.yingku.mapper.LibraryMapper;
import cn.yingku.service.LibraryService;
import cn.yingku.exception.AppException;
import cn.yingku.utils.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.support.*;
import org.springframework.web.multipart.MultipartFile;
import java.util.*;
import java.io.IOException;

@Service
public class LibraryServiceImpl implements LibraryService {
 private final LibraryMapper mapper;private final MediaStorage storage;
 public LibraryServiceImpl(LibraryMapper m,MediaStorage s){mapper=m;storage=s;}
 private String text(String v,int max,String label){String t=v==null?"":v.strip();if(t.isEmpty()||t.length()>max)throw new AppException(400,label+"不能为空，且最多 "+max+" 个字符");return t;}
 private String description(String v){if(v!=null&&v.length()>2000)throw new AppException(400,"简介最多 2000 个字符");return v==null?"":v.trim();}
 private void checkPassword(String p){if(p==null||p.length()<8||p.length()>128)throw new AppException(400,"密码长度须为 8 至 128 个字符");}
 public boolean needsSetup(){return !mapper.hasUsers();}
 @Transactional(isolation=Isolation.READ_COMMITTED) public User register(String username,String password){
  String name=text(username,32,"用户名");if(!name.matches("[\\p{L}\\p{N}_-]{3,32}"))throw new AppException(400,"用户名须为 3 至 32 位中文、字母、数字、下划线或短横线");
  checkPassword(password);
  /* The account that arrives at an empty installation owns it: a fresh desktop package has no
     other way to reach the admin screens, and shipping a default admin would ship a default password. */
  User u=new User();u.username=name;u.password=Passwords.hash(password);
  // Serialize enrollment across sessions/processes until the registration transaction commits.
  if(!Objects.equals(mapper.lockRegistration(),1))throw new AppException(503,"账号初始化尚未就绪，请检查数据库迁移");
  boolean owner=!mapper.hasUsers();
  mapper.insertUser(u);
  if(owner)mapper.updateUser(u.id,"ADMIN",true);
  return mapper.userById(u.id);
 }
 public User login(String username,String password){User u=mapper.userByName(username==null?"":username.strip());if(u==null||password==null||password.length()>128||!Passwords.matches(password,u.password))throw new AppException(401,"用户名或密码不正确");if(!u.enabled)throw new AppException(403,"账号已停用");return u;}
 public User user(long id){return mapper.userById(id);}
 public void password(long id,String oldPassword,String newPassword){User u=user(id);if(oldPassword==null||!Passwords.matches(oldPassword,u.password))throw new AppException(400,"原密码不正确");checkPassword(newPassword);mapper.password(id,Passwords.hash(newPassword));}
 public List<Category> categories(){return mapper.categories();}
 public Category saveCategory(Long id,String name,String desc){Category c=new Category();c.id=id;c.name=text(name,40,"分类名称");c.description=description(desc);if(id==null)mapper.insertCategory(c);else{if(mapper.category(id)==null)throw new AppException(404,"分类不存在");mapper.updateCategory(c);}return c;}
 public void deleteCategory(long id){if(mapper.deleteCategory(id)==0)throw new AppException(404,"分类不存在");}
 @Transactional(rollbackFor=Exception.class,isolation=Isolation.READ_COMMITTED)
 public Video upload(long uid,String title,String desc,long category,String creatorIds,MultipartFile file,MultipartFile cover)throws IOException{
  return saveUpload(uid,title,desc,category,creatorIds,file,cover,false);
 }
 @Transactional(rollbackFor=Exception.class,isolation=Isolation.READ_COMMITTED)
 public Video importVideo(long uid,String title,long category,MultipartFile file)throws IOException{
  return saveUpload(uid,title,"",category,"",file,null,true);
 }
 public Map<String,Object> fingerprintReport(long uid,String mode,long after,int limit){
  if(!Set.of("missing","duplicates").contains(mode)||after<0||limit<1||limit>100)throw new AppException(400,"指纹列表参数不正确");
  var rows=mapper.fingerprintRows(uid,after,limit+1,"duplicates".equals(mode));
  boolean more=rows.size()>limit;var items=rows.subList(0,Math.min(rows.size(),limit));
  return Map.of("items",items,"hasMore",more,"nextAfter",items.isEmpty()?after:items.get(items.size()-1).id,"pendingCleanup",mapper.retiredVideoCount(uid));
 }
 @Transactional(rollbackFor=Exception.class,isolation=Isolation.READ_COMMITTED)
 public Map<String,Object> backfillVideoFingerprint(long uid,long id)throws IOException{
  Video v=mapper.ownedFingerprintVideo(uid,id);
  if(v==null)throw new AppException(404,"视频不存在");
  if(v.contentSha256!=null)return Map.of("id",id,"status","ALREADY_INDEXED");
  String hash;
  try{hash=storage.fingerprintVideo(v.filePath,v.fileSize);}
  catch(IOException|AppException e){throw new AppException(409,"媒体文件缺失、不可读或已变化；未写入指纹");}
  if(mapper.lockUploadOwner(uid)==null)throw new AppException(401,"账号已失效，请重新登录");
  Video latest=mapper.ownedFingerprintVideo(uid,id);
  if(latest==null||!Objects.equals(latest.filePath,v.filePath)||latest.fileSize!=v.fileSize)throw new AppException(409,"视频记录已变化，请重试");
  if(latest.contentSha256!=null){
   if(!latest.contentSha256.equals(hash))throw new AppException(409,"指纹已变化，请检查媒体文件");
   return Map.of("id",id,"status","ALREADY_INDEXED");
  }
  if(mapper.setVideoFingerprint(uid,id,v.filePath,v.fileSize,hash)!=1)throw new AppException(409,"视频记录已变化，请重试");
  return Map.of("id",id,"status","INDEXED");
 }
 private void lockVideoStorage(){
  if(!Objects.equals(mapper.lockVideoStorage(),1))throw new AppException(503,"媒体存储迁移尚未就绪");
 }
 @Transactional(rollbackFor=Exception.class,isolation=Isolation.READ_COMMITTED)
 public Map<String,Object> shareVideoStorage(long uid,long id,long canonicalId){
  if(id<=0||canonicalId<=0||id==canonicalId)throw new AppException(400,"请选择不同的重复视频");
  // Serialize all path switches/deletes across application processes, not just threads.
  lockVideoStorage();
  if(mapper.lockUploadOwner(uid)==null)throw new AppException(401,"账号已失效，请重新登录");
  Video source=mapper.ownedFingerprintVideo(uid,id),target=mapper.ownedFingerprintVideo(uid,canonicalId);
  if(source==null||target==null)throw new AppException(404,"视频不存在");
  if(source.contentSha256==null||!Objects.equals(source.contentSha256,target.contentSha256)||source.fileSize!=target.fileSize||!Objects.equals(source.fileType,target.fileType))
   throw new AppException(409,"视频指纹、大小或格式不一致");
  if(mapper.foreignPathReferences(source.filePath,uid)>0||mapper.foreignPathReferences(target.filePath,uid)>0)
   throw new AppException(409,"存在其他媒体引用，拒绝合并");
  if(source.filePath.equals(target.filePath))return Map.of("id",id,"status","ALREADY_SHARED","pendingCleanup",mapper.retiredVideoCount(uid));
  try{
   if(!source.contentSha256.equals(storage.fingerprintVideo(source.filePath,source.fileSize))||!target.contentSha256.equals(storage.fingerprintVideo(target.filePath,target.fileSize)))
    throw new IOException("Fingerprint mismatch");
  }catch(IOException|AppException e){throw new AppException(409,"媒体文件已变化或不可读，未修改引用");}
  if(mapper.switchVideoPath(uid,id,source.filePath,target.filePath,source.contentSha256)!=1)throw new AppException(409,"视频引用已变化，请重试");
  if(mapper.videoPathReferences(source.filePath)==0){
   var retired=new RetiredVideoFile();retired.ownerId=uid;retired.filePath=source.filePath;retired.fileSize=source.fileSize;retired.contentSha256=source.contentSha256;
   mapper.retireVideoPath(retired);
  }
  // No filesystem deletion before the reference transaction has durably committed.
  return Map.of("id",id,"status","SHARED","pendingCleanup",mapper.retiredVideoCount(uid));
 }
 @Transactional(rollbackFor=Exception.class,isolation=Isolation.READ_COMMITTED)
 public Map<String,Object> cleanRetiredVideoStorage(long uid){
  lockVideoStorage();
  if(mapper.lockUploadOwner(uid)==null)throw new AppException(401,"账号已失效，请重新登录");
  int removed=0,blocked=0;
  // Every ticket was created by a committed switch; no operation can revive an unreferenced path.
  for(var retired:mapper.retiredVideoPaths(uid,10)){
   if(mapper.videoPathReferences(retired.filePath)!=0){blocked++;continue;}
   try{
    storage.removeRetiredVideo(retired.filePath,retired.fileSize,retired.contentSha256);
    mapper.clearRetiredVideoPath(uid,retired.id);removed++;
   }catch(IOException|AppException e){blocked++;}
  }
  return Map.of("removed",removed,"blocked",blocked,"pendingCleanup",mapper.retiredVideoCount(uid));
 }
 private Video saveUpload(long uid,String title,String desc,long category,String creatorIds,MultipartFile file,MultipartFile cover,boolean skipDuplicate)throws IOException{
  String t=text(title,120,"视频标题"),d=description(desc);if(mapper.category(category)==null)throw new AppException(400,"请选择有效分类");
  var stored=storage.store(file,false);final List<String> paths=new ArrayList<>(List.of(stored.path()));
  TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){public void afterCompletion(int status){if(status!=STATUS_COMMITTED)paths.forEach(storage::delete);}});
  Video v=new Video();v.userId=uid;v.categoryId=category;v.title=t;v.description=d;v.fileName=stored.original();v.filePath=stored.path();v.fileType=stored.type();v.fileSize=stored.size();v.contentSha256=stored.sha256();
  // Hash during copy; lock only after I/O. Serialize new video inserts per owner.
  if(mapper.lockUploadOwner(uid)==null)throw new AppException(401,"账号已失效，请重新登录");
  if(skipDuplicate&&mapper.hasVideoContent(uid,stored.sha256()))throw new cn.yingku.exception.DuplicateVideoException();
  if(cover!=null&&!cover.isEmpty()){var c=storage.store(cover,true);paths.add(c.path());v.coverPath=c.path();}
  mapper.insertVideo(v);saveCreators(v.id,uid,creatorIds);return mapper.video(v.id,uid);
 }
 @Transactional(rollbackFor=Exception.class)
 public Video updateVideo(long id,User actor,String title,String desc,long category,String creatorIds,MultipartFile cover,boolean removeCover)throws IOException{
  Video current=video(id,actor.id);
  if(!current.userId.equals(actor.id)&&!"ADMIN".equals(actor.role))throw new AppException(403,"只能编辑自己的视频");
  String t=text(title,120,"视频标题"),d=description(desc);if(mapper.category(category)==null)throw new AppException(400,"请选择有效分类");
  String oldCover=current.coverPath,newCover=oldCover;final List<String> created=new ArrayList<>();
  if(cover!=null&&!cover.isEmpty()){var stored=storage.store(cover,true);newCover=stored.path();created.add(newCover);}
  else if(removeCover)newCover=null;
  final String finalCover=newCover;
  Video update=new Video();update.id=id;update.categoryId=category;update.title=t;update.description=d;update.coverPath=finalCover;
  TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){
   public void afterCommit(){if(oldCover!=null&&!oldCover.equals(finalCover))storage.delete(oldCover);}
   public void afterCompletion(int status){if(status!=STATUS_COMMITTED)created.forEach(storage::delete);}
  });
  mapper.updateVideo(update);saveCreators(id,current.userId,creatorIds);return mapper.video(id,actor.id);
 }
 private void saveCreators(long videoId,long ownerId,String raw){
  mapper.deleteVideoCreators(videoId);mapper.insertVideoCreator(videoId,ownerId,1);
  int order=2;for(long id:parseCreatorIds(raw,ownerId))mapper.insertVideoCreator(videoId,id,order++);
 }
 private List<Long> parseCreatorIds(String raw,long ownerId){
  if(raw==null||raw.isBlank())return List.of();
  if(raw.length()>200)throw new AppException(400,"共创者参数不正确");
  LinkedHashSet<Long> ids=new LinkedHashSet<>();
  for(String part:raw.split(",")){
   String value=part.strip();if(value.isEmpty())continue;
   long id;try{id=Long.parseLong(value);}catch(NumberFormatException e){throw new AppException(400,"共创者参数不正确");}
   if(id<=0)throw new AppException(400,"共创者参数不正确");
   if(id==ownerId)continue;
   if(ids.add(id)&&ids.size()>4)throw new AppException(400,"最多添加 4 位共创者");
  }
  for(long id:ids){User u=mapper.userById(id);if(u==null||!u.enabled)throw new AppException(400,"共创者不存在或已停用");}
  return new ArrayList<>(ids);
 }
 public Video video(long id,long uid){Video v=mapper.video(id,uid);if(v==null)throw new AppException(404,"视频不存在");return v;}
 public Map<String,Object> searchMedia(long uid,String keyword,String kind,int page){
  List<String> kinds=List.of("video","music","anime","playlist","category");
  if(kind==null||(!kind.equals("all")&&!kinds.contains(kind)))throw new AppException(400,"未知搜索类型");
  if(page<1||page>1000||(kind.equals("all")&&page!=1))throw new AppException(400,"分页参数不正确");
  String query=keyword==null?"":keyword.strip();
  if(query.length()>120)throw new AppException(400,"搜索关键词过长");
  List<Map<String,Object>> groups=new ArrayList<>();
  if(!query.isEmpty()){
   String escaped=query.replace("!","!!").replace("%","!%").replace("_","!_");
   int size=kind.equals("all")?8:24;
   for(String type:kind.equals("all")?kinds:List.of(kind)){
    List<MediaSearchHit> hits=mapper.searchMedia(Map.of("uid",uid,"kind",type,"keyword",escaped,"limit",size+1,"offset",(page-1)*size));
    groups.add(Map.of("kind",type,"items",List.copyOf(hits.subList(0,Math.min(size,hits.size()))),"hasMore",hits.size()>size));
   }
  }
  return Map.of("keyword",query,"kind",kind,"page",page,"groups",groups);
 }
 public Map<String,Object> videos(long uid,String scope,String keyword,Long category,String sort,int page,int size,Long authorId){
  if(!Set.of("all","uploads","favorites","history","watchlater","following","user").contains(scope))throw new AppException(400,"未知列表类型");
  if("user".equals(scope)){if(authorId==null)throw new AppException(400,"作者参数不正确");if(mapper.userById(authorId)==null)throw new AppException(404,"用户不存在");}
  if(page<1||page>1000000||size<1||size>60)throw new AppException(400,"分页参数不正确");
  if(keyword!=null&&keyword.length()>120)throw new AppException(400,"搜索关键词过长");
  String ordering=sort==null||sort.isBlank()?"latest":sort;
  if(!Set.of("latest","popular","title").contains(ordering))throw new AppException(400,"排序方式不正确");
  Map<String,Object> f=new HashMap<>();f.put("uid",uid);f.put("scope",scope);f.put("authorId",authorId);f.put("categoryId",category);f.put("sort",ordering);f.put("keyword",keyword==null?"":keyword.strip().replace("!","!!").replace("%","!%").replace("_","!_"));f.put("offset",(page-1)*size);f.put("limit",size);
  return Map.of("items",mapper.videos(f),"total",mapper.videoCount(f),"page",page,"size",size);
 }
 @Transactional(isolation=Isolation.READ_COMMITTED) public void deleteVideo(long id,User user){
  lockVideoStorage();
  Video v=video(id,user.id);if(!v.userId.equals(user.id)&&!user.role.equals("ADMIN"))throw new AppException(403,"只能删除自己的视频");
  if(mapper.deleteVideo(id)!=1)throw new AppException(404,"视频不存在");
  boolean last=mapper.videoPathReferences(v.filePath)==0;
  // Other shared video records remain playable. A path with no references cannot be reused by an import (UUID) or merge.
  TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){public void afterCommit(){if(last)storage.delete(v.filePath);storage.delete(v.coverPath);}});
 }
 public void favorite(long uid,long vid,boolean value){video(vid,uid);if(value)mapper.favorite(uid,vid);else mapper.unfavorite(uid,vid);}
 public void watchLater(long uid,long vid,boolean value){video(vid,uid);if(value)mapper.addWatchLater(uid,vid);else mapper.removeWatchLater(uid,vid);}
 private List<Long> normalizeVideoIds(List<Long> raw){
  if(raw==null||raw.isEmpty())throw new AppException(400,"请选择至少一个视频");
  LinkedHashSet<Long> unique=new LinkedHashSet<>();
  for(Long id:raw){
   if(id==null||id<=0)throw new AppException(400,"视频参数不正确");
   unique.add(id);
   if(unique.size()>100)throw new AppException(400,"单次最多操作 100 个视频");
  }
  return new ArrayList<>(unique);
 }
 private static final Set<String> BATCH_ACTIONS=Set.of("favorite","unfavorite","watch-later","unwatch-later","remove-history");
 @Transactional public Map<String,Object> batchVideoAction(long uid,String action,List<Long> videoIds){
  if(action==null||!BATCH_ACTIONS.contains(action))throw new AppException(400,"未知批量操作");
  List<Long> ids=normalizeVideoIds(videoIds);
  for(long vid:ids){
   video(vid,uid);
   switch(action){
    case "favorite"->mapper.favorite(uid,vid);
    case "unfavorite"->mapper.unfavorite(uid,vid);
    case "watch-later"->mapper.addWatchLater(uid,vid);
    case "unwatch-later"->mapper.removeWatchLater(uid,vid);
    case "remove-history"->mapper.removeHistory(uid,vid);
   }
  }
  return Map.of("action",action,"count",ids.size());
 }
 @Transactional public void history(long uid,long vid,double progress,boolean play){video(vid,uid);if(!Double.isFinite(progress)||progress<0||progress>31536000)throw new AppException(400,"播放进度不正确");mapper.history(uid,vid,progress);if(play)mapper.play(vid);}
 public void removeHistory(long uid,long vid){video(vid,uid);mapper.removeHistory(uid,vid);}
 public void clearHistory(long uid){mapper.clearHistory(uid);}
 private Playlist ownPlaylist(long id,long uid){Playlist p=mapper.playlist(id,uid);if(p==null)throw new AppException(404,"播放列表不存在");return p;}
 private String playlistDescription(String v){String t=v==null?"":v.trim();if(t.length()>500)throw new AppException(400,"播放列表简介最多 500 个字符");return t;}
 public List<Playlist> playlists(long uid){return mapper.playlists(uid);}
 public Playlist playlist(long id,long uid){Playlist p=ownPlaylist(id,uid);p.items=mapper.playlistVideos(id,uid);return p;}
 public Playlist createPlaylist(long uid,String name,String description){
  String n=text(name,60,"播放列表名称"),d=playlistDescription(description);
  if(mapper.playlistByName(uid,n)!=null)throw new AppException(409,"已有同名播放列表");
  Playlist p=new Playlist();p.userId=uid;p.name=n;p.description=d;mapper.insertPlaylist(p);return mapper.playlist(p.id,uid);
 }
 @Transactional public Playlist updatePlaylist(long id,long uid,String name,String description){
  ownPlaylist(id,uid);String n=text(name,60,"播放列表名称"),d=playlistDescription(description);
  Playlist same=mapper.playlistByName(uid,n);if(same!=null&&!same.id.equals(id))throw new AppException(409,"已有同名播放列表");
  Playlist p=new Playlist();p.id=id;p.name=n;p.description=d;mapper.updatePlaylist(p);return mapper.playlist(id,uid);
 }
 @Transactional public void deletePlaylist(long id,long uid){if(mapper.deletePlaylist(id,uid)==0)throw new AppException(404,"播放列表不存在");}
 public void addPlaylistVideo(long id,long uid,long videoId){ownPlaylist(id,uid);video(videoId,uid);mapper.addPlaylistItem(id,videoId);mapper.touchPlaylist(id);}
 @Transactional public Map<String,Object> addPlaylistVideos(long id,long uid,List<Long> videoIds){
  ownPlaylist(id,uid);
  List<Long> ids=normalizeVideoIds(videoIds);
  Set<Long> existing=new HashSet<>(mapper.playlistVideoIds(id));
  int added=0;
  for(long vid:ids){
   video(vid,uid);
   if(existing.add(vid)){mapper.addPlaylistItem(id,vid);added++;}
  }
  if(added>0)mapper.touchPlaylist(id);
  return Map.of("added",added,"total",existing.size(),"playlistId",id);
 }
 public void removePlaylistVideo(long id,long uid,long videoId){ownPlaylist(id,uid);if(mapper.removePlaylistItem(id,videoId)==0)throw new AppException(404,"该视频不在播放列表中");mapper.touchPlaylist(id);}
 @Transactional public void reorderPlaylist(long id,long uid,List<Long> videoIds){
  ownPlaylist(id,uid);List<Long> current=mapper.playlistVideoIds(id);
  if(videoIds==null||videoIds.size()!=current.size()||new HashSet<>(videoIds).size()!=videoIds.size()||!new HashSet<>(videoIds).equals(new HashSet<>(current)))throw new AppException(400,"排序列表与播放列表内容不一致");
  for(int i=0;i<videoIds.size();i++)mapper.movePlaylistItem(id,videoIds.get(i),i+1);
  mapper.touchPlaylist(id);
 }
 public List<Danmaku> danmaku(long vid){video(vid,0);return mapper.danmaku(vid);}
 private static final Set<Integer> DANMAKU_MODES=Set.of(1,2,3,4);
 @Transactional public Danmaku postDanmaku(long vid,long uid,long offsetMs,int mode,String color,String content){
  video(vid,uid);String text=content==null?"":content.strip();
  if(text.isEmpty()||text.length()>100)throw new AppException(400,"弹幕不能为空，且最多 100 个字符");
  if(!DANMAKU_MODES.contains(mode))throw new AppException(400,"弹幕样式只支持滚动、顶部固定、底部固定与高级");
  if(offsetMs<0||offsetMs>31536000000L)throw new AppException(400,"弹幕出现时间不正确");
  String tint=color==null||color.isBlank()?"":color.trim().toUpperCase();
  if(!tint.isEmpty()&&!tint.matches("#[0-9A-F]{6}"))throw new AppException(400,"弹幕颜色须为 #RRGGBB");
  if(mapper.danmakuRecentCount(uid)>=10)throw new AppException(429,"弹幕发送太快，请一分钟后再试");
  Danmaku d=new Danmaku();d.videoId=vid;d.userId=uid;d.offsetMs=offsetMs;d.mode=mode;d.color=tint;d.content=text;
  mapper.insertDanmaku(d);return mapper.danmakuById(d.id);
 }
 public void deleteDanmaku(long vid,long id,User actor){Danmaku d=mapper.danmakuById(id);if(d==null||!Objects.equals(d.videoId,vid))throw new AppException(404,"弹幕不存在或不属于本视频");if(!d.userId.equals(actor.id)&&!"ADMIN".equals(actor.role))throw new AppException(403,"只能删除自己的弹幕");mapper.deleteDanmaku(id);}
 public Map<String,Object> comments(long vid,long uid,int page,int size){
  video(vid,uid);if(page<1||page>1000000||size<1||size>50)throw new AppException(400,"评论分页参数不正确");
  Map<String,Object> f=new HashMap<>();f.put("videoId",vid);f.put("uid",uid);f.put("offset",(page-1)*size);f.put("limit",size);
  return Map.of("items",mapper.comments(f),"total",mapper.commentCount(vid),"page",page,"size",size);
 }
 @Transactional public Comment postComment(long vid,long uid,String content,Long parentId){
  video(vid,uid);String text=text(content,500,"评论内容");
  if(parentId!=null){Comment parent=mapper.commentById(parentId,uid);if(parent==null||!Objects.equals(parent.videoId,vid))throw new AppException(404,"要回复的评论不存在或不属于本视频");}
  if(mapper.commentRecentCount(uid)>=3)throw new AppException(429,"评论发送太快，请一分钟后再试");
  Comment c=new Comment();c.videoId=vid;c.userId=uid;c.parentId=parentId;c.content=text;
  mapper.insertComment(c);return mapper.commentById(c.id,uid);
 }
 public void deleteComment(long vid,long id,User actor){Comment c=mapper.commentById(id,actor.id);if(c==null||!Objects.equals(c.videoId,vid))throw new AppException(404,"评论不存在或不属于本视频");if(!c.userId.equals(actor.id)&&!"ADMIN".equals(actor.role))throw new AppException(403,"只能删除自己的评论");mapper.deleteComment(id);}
 public Video coin(long vid,long uid,int amount){video(vid,uid);if(amount!=1&&amount!=2)throw new AppException(400,"一次只能投 1 枚或 2 枚硬币");mapper.coin(uid,vid,amount);return video(vid,uid);}
 public Video cancelCoin(long vid,long uid){video(vid,uid);if(mapper.cancelCoin(uid,vid)==0)throw new AppException(404,"这个视频还没有投过币");return video(vid,uid);}
 public List<Music> music(long uid){return mapper.musicTracks(uid);}
 public Music musicTrack(long id){Music m=mapper.music(id,0);if(m==null)throw new AppException(404,"音乐不存在");return m;}
 @Transactional(rollbackFor=Exception.class)
 public Music uploadMusic(long uid,String title,String artist,MultipartFile file)throws IOException{
  String t=text(title,120,"音乐标题"),a=artist==null?"":artist.strip();
  if(a.length()>80)throw new AppException(400,"歌手名称最多 80 个字符");
  var stored=storage.storeAudio(file);
  TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){public void afterCompletion(int status){if(status!=STATUS_COMMITTED)storage.delete(stored.path());}});
  Music m=new Music();m.userId=uid;m.title=t;m.artist=a;m.fileName=stored.original();m.filePath=stored.path();m.fileType=stored.type();m.fileSize=stored.size();
  mapper.insertMusic(m);return mapper.music(m.id,uid);
 }
 @Transactional public void deleteMusic(long id,User actor){
  Music m=musicTrack(id);
  if(!m.userId.equals(actor.id)&&!"ADMIN".equals(actor.role))throw new AppException(403,"只能删除自己上传的音乐");
  mapper.deleteMusic(id);
  TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){public void afterCommit(){storage.delete(m.filePath);}});
 }
 public Map<String,Object> stats(long uid){Map<String,Object> s=new HashMap<>(mapper.stats(uid));try{var store=storage.fileStore();s.put("diskTotal",store.getTotalSpace());s.put("diskFree",store.getUsableSpace());}catch(Exception ignored){}return s;}
 public List<User> users(){return mapper.users();}
 public void updateUser(long id,String role,boolean enabled,User actor){if(id==actor.id)throw new AppException(400,"不能修改当前管理员的权限或状态");if(!Set.of("ADMIN","USER").contains(role))throw new AppException(400,"角色不正确");if(user(id)==null)throw new AppException(404,"用户不存在");mapper.updateUser(id,role,enabled);}
 public void deleteUser(long id,User actor){if(id==actor.id)throw new AppException(400,"不能删除当前管理员");if(mapper.userVideoCount(id)>0)throw new AppException(409,"请先处理该用户上传的视频");if(mapper.userMusicCount(id)>0)throw new AppException(409,"请先处理该用户上传的音乐");if(mapper.deleteUser(id)==0)throw new AppException(404,"用户不存在");}
 public UserProfile userProfile(long id,long viewer){
  User u=mapper.userById(id);if(u==null||!u.enabled)throw new AppException(404,"用户不存在");
  UserProfile p=new UserProfile();p.id=u.id;p.username=u.username;p.role=u.role;p.createTime=u.createTime;
  p.followerBoost=mapper.followerBoost(id);
  p.followers=p.followerBoost+mapper.followerCount(id);
  p.followingCount=mapper.followingCount(id);
  p.following=id!=viewer&&mapper.follows(viewer,id)>0;
  p.self=id==viewer;p.videoCount=mapper.userCreatorVideoCount(id);
  return p;
 }
 public UserProfile follow(long follower,long target){
  if(follower==target)throw new AppException(400,"不能关注自己");
  User u=mapper.userById(target);if(u==null||!u.enabled)throw new AppException(404,"用户不存在");
  mapper.follow(follower,target);return userProfile(target,follower);
 }
 public UserProfile unfollow(long follower,long target){
  if(follower==target)throw new AppException(400,"不能取消关注自己");
  User u=mapper.userById(target);if(u==null||!u.enabled)throw new AppException(404,"用户不存在");
  mapper.unfollow(follower,target);return userProfile(target,follower);
 }
 public List<User> creators(long uid){return mapper.creators(uid);}
 public void setFollowerBoost(long id,int count){
  if(count<0||count>100000000)throw new AppException(400,"粉丝数量须在 0 至 100000000 之间");
  if(mapper.userById(id)==null)throw new AppException(404,"用户不存在");
  mapper.saveFollowerBoost(id,count);
 }
}
