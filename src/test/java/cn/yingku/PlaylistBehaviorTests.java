package cn.yingku;

import cn.yingku.entity.Playlist;
import cn.yingku.entity.Video;
import cn.yingku.exception.AppException;
import cn.yingku.mapper.LibraryMapper;
import cn.yingku.service.impl.LibraryServiceImpl;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;

import java.io.InputStream;
import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class PlaylistBehaviorTests {
 private Configuration configuration() throws Exception {
  Configuration c=new Configuration();
  try(InputStream mapper=getClass().getClassLoader().getResourceAsStream("mapper/LibraryMapper.xml")){
   assertNotNull(mapper);
   new XMLMapperBuilder(mapper,c,"mapper/LibraryMapper.xml",c.getSqlFragments()).parse();
  }
  return c;
 }
 private String sql(String id,Map<String,Object> params)throws Exception {
  BoundSql query=configuration().getMappedStatement("cn.yingku.mapper.LibraryMapper."+id).getBoundSql(params);
  return query.getSql().replaceAll("\\s+"," ").trim();
 }

 @Test void playlistsCarryCoverCountAndStableOrder()throws Exception {
  Map<String,Object> params=new HashMap<>();params.put("uid",7L);
  String list=sql("playlists",params);
  assertTrue(list.contains("FROM playlist p WHERE p.user_id=?"),list);
  assertTrue(list.contains("ORDER BY pi.sort_order,pi.id LIMIT 1"),list);
  assertTrue(list.contains("ORDER BY p.update_time DESC,p.id DESC"),list);
  Map<String,Object> detail=new HashMap<>();detail.put("id",3L);detail.put("uid",7L);
  assertTrue(sql("playlist",detail).contains("WHERE p.id=? AND p.user_id=?"),sql("playlist",detail));
  assertTrue(sql("playlistVideos",detail).contains("ORDER BY pi.sort_order,pi.id"),sql("playlistVideos",detail));
 }

 @Test void appendingUsesMaxOrderAndIgnoresDuplicateAdds()throws Exception {
  Map<String,Object> params=new HashMap<>();params.put("playlistId",3L);params.put("videoId",9L);
  String append=sql("addPlaylistItem",params);
  assertTrue(append.contains("COALESCE(MAX(sort_order),0)+1"),append);
  assertTrue(append.contains("ON DUPLICATE KEY UPDATE"),append);
 }

 @Test void namesAreTrimmedLimitedAndUniquePerUser() {
  List<String> inserted=new ArrayList<>();
  LibraryMapper mapper=mapper((method,args)->{
   if(method.equals("playlistByName"))return null;
   if(method.equals("insertPlaylist")){Playlist p=(Playlist)args[0];p.id=5L;inserted.add(p.name+"|"+p.description);return null;}
   if(method.equals("playlist")){Playlist p=new Playlist();p.id=(Long)args[0];p.name="周末重温";return p;}
   if(method.equals("updatePlaylist"))return 1;
   throw new UnsupportedOperationException(method);
  });
  LibraryServiceImpl service=new LibraryServiceImpl(mapper,null);
  Playlist created=service.createPlaylist(7L," 周末重温 "," ");
  assertEquals("周末重温",created.name);
  assertEquals(List.of("周末重温|"),inserted);
  assertEquals(400,assertThrows(AppException.class,()->service.createPlaylist(7L,"x".repeat(61),"")).status);
  assertEquals(400,assertThrows(AppException.class,()->service.createPlaylist(7L,"合集","x".repeat(501))).status);

  LibraryMapper duplicate=mapper((method,args)->{
   if(method.equals("playlistByName")){Playlist p=new Playlist();p.id=9L;return p;}
   if(method.equals("playlist")){Playlist p=new Playlist();p.id=(Long)args[0];return p;}
   if(method.equals("updatePlaylist"))return 1;
   throw new UnsupportedOperationException(method);
  });
  LibraryServiceImpl competing=new LibraryServiceImpl(duplicate,null);
  assertEquals(409,assertThrows(AppException.class,()->competing.createPlaylist(7L,"周末重温","")).status);
  assertEquals(409,assertThrows(AppException.class,()->competing.updatePlaylist(5L,7L,"周末重温","")).status);
  assertDoesNotThrow(()->competing.updatePlaylist(9L,7L,"周末重温",""));
 }

 @Test void addingVideosChecksPlaylistOwnershipAndVideoExistence() {
  List<String> writes=new ArrayList<>();
  LibraryMapper mapper=mapper((method,args)->{
   if(method.equals("playlist")){if((long)args[0]==404L)return null;Playlist p=new Playlist();p.id=(Long)args[0];return p;}
   if(method.equals("video")){if((long)args[0]==999L)return null;Video v=new Video();v.id=(Long)args[0];return v;}
   if(method.equals("addPlaylistItem")){writes.add("add:"+args[0]+":"+args[1]);return 1;}
   if(method.equals("touchPlaylist")){writes.add("touch:"+args[0]);return null;}
   throw new UnsupportedOperationException(method);
  });
  LibraryServiceImpl service=new LibraryServiceImpl(mapper,null);
  assertEquals(404,assertThrows(AppException.class,()->service.addPlaylistVideo(404L,7L,12L)).status);
  assertEquals(404,assertThrows(AppException.class,()->service.addPlaylistVideo(3L,7L,999L)).status);
  service.addPlaylistVideo(3L,7L,12L);
  assertEquals(List.of("add:3:12","touch:3"),writes);
 }

 @Test void removingChecksThatTheVideoIsActuallyQueued() {
  LibraryMapper missing=mapper((method,args)->{
   if(method.equals("playlist")){Playlist p=new Playlist();p.id=(Long)args[0];return p;}
   if(method.equals("removePlaylistItem"))return 0;
   throw new UnsupportedOperationException(method);
  });
  assertEquals(404,assertThrows(AppException.class,()->new LibraryServiceImpl(missing,null).removePlaylistVideo(3L,7L,12L)).status);

  List<String> writes=new ArrayList<>();
  LibraryMapper present=mapper((method,args)->{
   if(method.equals("playlist")){Playlist p=new Playlist();p.id=(Long)args[0];return p;}
   if(method.equals("removePlaylistItem"))return 1;
   if(method.equals("touchPlaylist")){writes.add("touch:"+args[0]);return null;}
   throw new UnsupportedOperationException(method);
  });
  new LibraryServiceImpl(present,null).removePlaylistVideo(3L,7L,12L);
  assertEquals(List.of("touch:3"),writes);
 }

 @Test void reorderingAcceptsOnlyTheExactQueueAndRewritesPositions() {
  List<String> moves=new ArrayList<>();
  LibraryMapper mapper=mapper((method,args)->{
   if(method.equals("playlist")){Playlist p=new Playlist();p.id=(Long)args[0];return p;}
   if(method.equals("playlistVideoIds"))return List.of(5L,6L);
   if(method.equals("movePlaylistItem")){moves.add(args[1]+"@"+args[2]);return 1;}
   if(method.equals("touchPlaylist"))return null;
   throw new UnsupportedOperationException(method);
  });
  LibraryServiceImpl service=new LibraryServiceImpl(mapper,null);
  service.reorderPlaylist(3L,7L,List.of(6L,5L));
  assertEquals(List.of("6@1","5@2"),moves);
  assertEquals(400,assertThrows(AppException.class,()->service.reorderPlaylist(3L,7L,List.of(5L))).status);
  assertEquals(400,assertThrows(AppException.class,()->service.reorderPlaylist(3L,7L,List.of(5L,5L))).status);
  assertEquals(400,assertThrows(AppException.class,()->service.reorderPlaylist(3L,7L,List.of(5L,8L))).status);
  assertEquals(400,assertThrows(AppException.class,()->service.reorderPlaylist(3L,7L,null)).status);
 }

 @Test void deletingAnotherUsersPlaylistIsNotFound() {
  LibraryMapper mapper=mapper((method,args)->{
   if(method.equals("deletePlaylist"))return 0;
   throw new UnsupportedOperationException(method);
  });
  LibraryServiceImpl service=new LibraryServiceImpl(mapper,null);
  assertEquals(404,assertThrows(AppException.class,()->service.deletePlaylist(3L,7L)).status);
 }

 private interface Stub { Object call(String method,Object[] args)throws Throwable; }
 private LibraryMapper mapper(Stub stub){
  return (LibraryMapper)Proxy.newProxyInstance(getClass().getClassLoader(),new Class<?>[]{LibraryMapper.class},
   (proxy,method,args)->stub.call(method.getName(),args));
 }
}
