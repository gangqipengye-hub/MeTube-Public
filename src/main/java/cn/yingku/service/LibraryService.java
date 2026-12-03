package cn.yingku.service;
import cn.yingku.entity.*;
import org.springframework.web.multipart.MultipartFile;
import java.util.*;
import java.io.IOException;
public interface LibraryService {
 Map<String,Object> searchMedia(long uid,String keyword,String kind,int page);
 boolean needsSetup();
 User register(String username,String password); User login(String username,String password); User user(long id); void password(long id,String oldPassword,String newPassword);
 List<Category> categories(); Category saveCategory(Long id,String name,String description); void deleteCategory(long id);
 Video upload(long uid,String title,String description,long category,String creatorIds,MultipartFile file,MultipartFile cover)throws IOException;
 Video importVideo(long uid,String title,long category,MultipartFile file)throws IOException;
 Map<String,Object> fingerprintReport(long uid,String mode,long after,int limit);
 Map<String,Object> backfillVideoFingerprint(long uid,long id)throws IOException;
 Map<String,Object> shareVideoStorage(long uid,long id,long canonicalId);
 Map<String,Object> cleanRetiredVideoStorage(long uid);
 Video updateVideo(long id,User actor,String title,String description,long category,String creatorIds,MultipartFile cover,boolean removeCover)throws IOException;
 Video video(long id,long uid); Map<String,Object> videos(long uid,String scope,String keyword,Long category,String sort,int page,int size,Long authorId);
 default Map<String,Object> videos(long uid,String scope,String keyword,Long category,String sort,int page,int size){return videos(uid,scope,keyword,category,sort,page,size,null);}
 default Map<String,Object> videos(long uid,String scope,String keyword,Long category,int page,int size){return videos(uid,scope,keyword,category,"latest",page,size,null);}
 void deleteVideo(long id,User user); void favorite(long uid,long vid,boolean value); void history(long uid,long vid,double progress,boolean play); void removeHistory(long uid,long vid); void clearHistory(long uid);
 void watchLater(long uid,long vid,boolean value);
 Map<String,Object> batchVideoAction(long uid,String action,List<Long> videoIds);
 List<Playlist> playlists(long uid); Playlist playlist(long id,long uid);
 Playlist createPlaylist(long uid,String name,String description); Playlist updatePlaylist(long id,long uid,String name,String description);
 void deletePlaylist(long id,long uid); void addPlaylistVideo(long id,long uid,long videoId); Map<String,Object> addPlaylistVideos(long id,long uid,List<Long> videoIds); void removePlaylistVideo(long id,long uid,long videoId);
 void reorderPlaylist(long id,long uid,List<Long> videoIds);
 List<Danmaku> danmaku(long vid); Danmaku postDanmaku(long vid,long uid,long offsetMs,int mode,String color,String content); void deleteDanmaku(long vid,long id,User actor);
 Map<String,Object> comments(long vid,long uid,int page,int size); Comment postComment(long vid,long uid,String content,Long parentId); void deleteComment(long vid,long id,User actor);
 Video coin(long vid,long uid,int amount); Video cancelCoin(long vid,long uid);
 List<Music> music(long uid); Music musicTrack(long id);
 Music uploadMusic(long uid,String title,String artist,MultipartFile file)throws IOException;
 void deleteMusic(long id,User actor);
 UserProfile userProfile(long id,long viewer); UserProfile follow(long follower,long target); UserProfile unfollow(long follower,long target);
 List<User> creators(long uid); void setFollowerBoost(long id,int count);
 Map<String,Object> stats(long uid); List<User> users(); void updateUser(long id,String role,boolean enabled,User actor); void deleteUser(long id,User actor);
}
