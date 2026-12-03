package cn.yingku;

import cn.yingku.controller.ApiController;
import cn.yingku.entity.User;
import cn.yingku.entity.Video;
import cn.yingku.exception.AppException;
import cn.yingku.mapper.LibraryMapper;
import cn.yingku.service.LibraryService;
import cn.yingku.service.impl.LibraryServiceImpl;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

import java.io.InputStream;
import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;

class LibraryBehaviorTests {
 private String listSql(String scope,String sort) throws Exception {
  Configuration configuration=new Configuration();
  try(InputStream mapper=getClass().getClassLoader().getResourceAsStream("mapper/LibraryMapper.xml")){
   assertNotNull(mapper);
   new XMLMapperBuilder(mapper,configuration,"mapper/LibraryMapper.xml",configuration.getSqlFragments()).parse();
  }
  Map<String,Object> filter=new HashMap<>();
  filter.put("uid",7L);filter.put("scope",scope);filter.put("sort",sort);
  filter.put("keyword","");filter.put("categoryId",null);filter.put("limit",12);filter.put("offset",12);
  BoundSql query=configuration.getMappedStatement("cn.yingku.mapper.LibraryMapper.videos").getBoundSql(filter);
  return query.getSql().replaceAll("\\s+"," ").trim();
 }

 private String statementSql(String id,Map<String,Object> params) throws Exception {
  Configuration configuration=new Configuration();
  try(InputStream mapper=getClass().getClassLoader().getResourceAsStream("mapper/LibraryMapper.xml")){
   assertNotNull(mapper);
   new XMLMapperBuilder(mapper,configuration,"mapper/LibraryMapper.xml",configuration.getSqlFragments()).parse();
  }
  return configuration.getMappedStatement("cn.yingku.mapper.LibraryMapper."+id).getBoundSql(params).getSql().replaceAll("\\s+"," ").trim();
 }

 @Test void sortingHappensBeforePaginationAndHistoryUsesLastWatchTime() throws Exception {
  String history=listSql("history","latest");
  assertTrue(history.contains("AND h.user_id=?"),history);
  assertTrue(history.contains("ORDER BY h.last_play_time DESC,v.id DESC LIMIT ? OFFSET ?"),history);
  assertTrue(listSql("all","popular").contains("ORDER BY v.play_count DESC,v.id DESC LIMIT ? OFFSET ?"));
  assertTrue(listSql("favorites","title").contains("ORDER BY v.title ASC,v.id DESC LIMIT ? OFFSET ?"));
  assertTrue(listSql("uploads","latest").contains("ORDER BY v.upload_time DESC,v.id DESC LIMIT ? OFFSET ?"));
 }

 @Test void videoSortIsValidatedAndPassedToDatabaseWithPageOffset() {
  AtomicReference<Map<String,Object>> observed=new AtomicReference<>();
  LibraryMapper mapper=(LibraryMapper)Proxy.newProxyInstance(getClass().getClassLoader(),new Class<?>[]{LibraryMapper.class},(proxy,method,args)->{
   if(method.getName().equals("videos")){observed.set(new HashMap<>((Map<String,Object>)args[0]));return List.of();}
   if(method.getName().equals("videoCount"))return 0L;
   throw new UnsupportedOperationException(method.getName());
  });
  LibraryServiceImpl service=new LibraryServiceImpl(mapper,null);
  Map<String,Object> page=service.videos(7L,"all","test",null,"popular",2,12);
  assertEquals(2,page.get("page"));
  assertEquals("popular",observed.get().get("sort"));
  assertEquals(12,observed.get().get("offset"));
  assertThrows(AppException.class,()->service.videos(7L,"all","",null,"play_count DESC",1,12));
 }

 @Test void failedFirstPlayCanBeCountedOnRetry() {
  AtomicInteger requests=new AtomicInteger();
  List<Boolean> counted=new ArrayList<>();
  LibraryService service=(LibraryService)Proxy.newProxyInstance(getClass().getClassLoader(),new Class<?>[]{LibraryService.class},(proxy,method,args)->{
   if(method.getName().equals("history")){
    counted.add((Boolean)args[3]);
    if(requests.getAndIncrement()==0)throw new AppException(503,"暂时无法保存");
    return null;
   }
   throw new UnsupportedOperationException(method.getName());
  });
  MockHttpServletRequest request=new MockHttpServletRequest();
  User user=new User();user.id=7L;request.setAttribute("user",user);request.getSession();
  ApiController api=new ApiController(service);
  assertThrows(AppException.class,()->api.history(12L,new ApiController.Progress(3.0,true),request));
  api.history(12L,new ApiController.Progress(3.0,true),request);
  api.history(12L,new ApiController.Progress(5.0,true),request);
  assertEquals(List.of(true,true,false),counted);
 }

 @Test void watchLaterListIsUserScopedAndOrderedBeforePagination() throws Exception {
  String sql=listSql("watchlater","latest");
  assertTrue(sql.contains("wl.video_id=v.id AND wl.user_id=?"),sql);
  assertTrue(sql.contains("AND wl.user_id=?"),sql);
  assertTrue(sql.contains("ORDER BY wl.create_time DESC,wl.id DESC LIMIT ? OFFSET ?"),sql);
  assertTrue(listSql("watchlater","title").contains("ORDER BY v.title ASC,v.id DESC LIMIT ? OFFSET ?"));
 }

 @Test void watchLaterWritesUseCurrentUserAndRejectMissingVideos() {
  List<String> writes=new ArrayList<>();
  LibraryMapper mapper=(LibraryMapper)Proxy.newProxyInstance(getClass().getClassLoader(),new Class<?>[]{LibraryMapper.class},(proxy,method,args)->{
   if(method.getName().equals("video")){if((long)args[0]==404L)return null;Video video=new Video();video.id=(Long)args[0];return video;}
   if(method.getName().equals("addWatchLater")){writes.add("add:"+args[0]+":"+args[1]);return 1;}
   if(method.getName().equals("removeWatchLater")){writes.add("remove:"+args[0]+":"+args[1]);return null;}
   throw new UnsupportedOperationException(method.getName());
  });
  LibraryServiceImpl service=new LibraryServiceImpl(mapper,null);
  service.watchLater(7L,12L,true);service.watchLater(7L,12L,false);
  assertEquals(List.of("add:7:12","remove:7:12"),writes);
  assertThrows(AppException.class,()->service.watchLater(7L,404L,true));
  assertEquals(2,writes.size());
 }

 @Test void removingOneHistoryRowOnlyTouchesTheCurrentAccount() throws Exception {
  Map<String,Object> params=new HashMap<>();params.put("uid",7L);params.put("vid",12L);
  assertEquals("DELETE FROM play_history WHERE user_id=? AND video_id=?",statementSql("removeHistory",params));
  assertEquals("DELETE FROM play_history WHERE user_id=?",statementSql("clearHistory",Map.of("uid",7L)));
 }

 @Test void historyRemovalChecksTheVideoBeforeDeletingAndNeverCountsAPlay() {
  List<String> writes=new ArrayList<>();
  LibraryMapper mapper=(LibraryMapper)Proxy.newProxyInstance(getClass().getClassLoader(),new Class<?>[]{LibraryMapper.class},(proxy,method,args)->{
   if(method.getName().equals("video")){if((long)args[0]==404L)return null;Video video=new Video();video.id=(Long)args[0];return video;}
   if(method.getName().equals("removeHistory")){writes.add("remove:"+args[0]+":"+args[1]);return 1;}
   if(method.getName().equals("play")){writes.add("play:"+args[0]);return null;}
   throw new UnsupportedOperationException(method.getName());
  });
  LibraryServiceImpl service=new LibraryServiceImpl(mapper,null);
  service.removeHistory(7L,12L);
  assertEquals(List.of("remove:7:12"),writes);
  assertThrows(AppException.class,()->service.removeHistory(7L,404L));
  assertEquals(1,writes.size());
 }
}
