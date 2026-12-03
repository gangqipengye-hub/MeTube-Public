package cn.yingku;

import cn.yingku.controller.ApiController;
import cn.yingku.entity.Category;
import cn.yingku.entity.User;
import cn.yingku.entity.UserProfile;
import cn.yingku.entity.Video;
import cn.yingku.exception.AppException;
import cn.yingku.mapper.LibraryMapper;
import cn.yingku.service.impl.LibraryServiceImpl;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.bind.annotation.RequestMapping;

import java.io.InputStream;
import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Following, the admin follower baseline and co-creation all resolve to one owner:
 * the follower rows, the user_profile baseline and the video_creator order.
 */
class FollowBehaviorTests {
 private Configuration configuration() throws Exception {
  Configuration c = new Configuration();
  try (InputStream mapper = getClass().getClassLoader().getResourceAsStream("mapper/LibraryMapper.xml")) {
   assertNotNull(mapper);
   new XMLMapperBuilder(mapper, c, "mapper/LibraryMapper.xml", c.getSqlFragments()).parse();
  }
  return c;
 }
 private String sql(String id, Map<String, Object> params) throws Exception {
  BoundSql query = configuration().getMappedStatement("cn.yingku.mapper.LibraryMapper." + id).getBoundSql(params);
  return query.getSql().replaceAll("\\s+", " ").trim();
 }

 @Test void followerCountsAreTheAdminBaselinePlusTheRealFollowRows() throws Exception {
  String users = sql("users", Map.of());
  assertTrue(users.contains("COALESCE(p.follower_boost,0) follower_boost"), users);
  assertTrue(users.contains("COALESCE(p.follower_boost,0)+(SELECT COUNT(*) FROM `follow` f WHERE f.followee_id=u.id) follower_count"), users);
  assertTrue(users.contains("LEFT JOIN user_profile p ON p.user_id=u.id"), users);

  Map<String, Object> byId = Map.of("id", 2L);
  assertEquals("SELECT COALESCE((SELECT follower_boost FROM user_profile WHERE user_id=?),0)", sql("followerBoost", byId));
  Map<String, Object> boost = new HashMap<>();
  boost.put("id", 2L);
  boost.put("count", 12000);
  assertTrue(sql("saveFollowerBoost", boost).contains("INSERT INTO user_profile(user_id,follower_boost) VALUES(?,?) ON DUPLICATE KEY UPDATE follower_boost=VALUES(follower_boost)"), sql("saveFollowerBoost", boost));
  assertTrue(sql("followerCount", byId).contains("FROM `follow` WHERE followee_id=?"));
  assertTrue(sql("followingCount", byId).contains("FROM `follow` WHERE follower_id=?"));
 }

 @Test void followRowsStayUniqueAndBothSidesCanReadThem() throws Exception {
  Map<String, Object> pair = new HashMap<>();
  pair.put("follower", 7L);
  pair.put("followee", 2L);
  assertTrue(sql("follow", pair).contains("INSERT IGNORE INTO `follow`(follower_id,followee_id) VALUES(?,?)"), sql("follow", pair));
  assertEquals("DELETE FROM `follow` WHERE follower_id=? AND followee_id=?", sql("unfollow", pair));
  assertEquals("SELECT COUNT(*) FROM `follow` WHERE follower_id=? AND followee_id=?", sql("follows", pair));
 }

 @Test void theFollowingFeedAndCreatorPageReadTheSameCreatorRows() throws Exception {
  Map<String, Object> following = new HashMap<>();
  following.put("uid", 7L);
  following.put("scope", "following");
  following.put("keyword", "");
  following.put("offset", 0);
  following.put("limit", 12);
  String feed = sql("videos", following);
  assertTrue(feed.contains("EXISTS(SELECT 1 FROM video_creator vcf JOIN `follow` fl ON fl.followee_id=vcf.user_id WHERE vcf.video_id=v.id AND fl.follower_id=?)"), feed);

  Map<String, Object> author = new HashMap<>(following);
  author.put("scope", "user");
  author.put("authorId", 2L);
  String page = sql("videos", author);
  assertTrue(page.contains("(v.user_id=? OR EXISTS(SELECT 1 FROM video_creator vcu WHERE vcu.video_id=v.id AND vcu.user_id=?))"), page);
  assertEquals(1, countOccurrences(page, "v.user_id=?"), "the creator scope binds the author id to the owner");
  assertEquals(1, countOccurrences(page, "vcu.user_id=?"), "and to the co-creator row");
 }

 @Test void coCreatorsAreOrderedAndCountedOnBothSides() throws Exception {
  Map<String, Object> byUser = Map.of("uid", 7L);
  String creators = sql("creators", byUser);
  assertTrue(creators.contains("FROM `user` WHERE enabled=TRUE AND id<>? ORDER BY username,id LIMIT 200"), creators);
  Map<String, Object> count = Map.of("id", 2L);
  String videos = sql("userCreatorVideoCount", count);
  assertTrue(videos.contains("v.status='READY' AND (v.user_id=? OR EXISTS(SELECT 1 FROM video_creator vc WHERE vc.video_id=v.id AND vc.user_id=?))"), videos);
  Map<String, Object> write = new HashMap<>();
  write.put("videoId", 12L);
  write.put("userId", 2L);
  write.put("sortOrder", 2);
  assertTrue(sql("insertVideoCreator", write).contains("INSERT IGNORE INTO video_creator(video_id,user_id,sort_order) VALUES(?,?,?)"), sql("insertVideoCreator", write));
  assertEquals("DELETE FROM video_creator WHERE video_id=?", sql("deleteVideoCreators", Map.of("videoId", 12L)));
 }

 @Test void aProfileAddsTheBaselineAndMarksOnlyOtherPeoplesProfilesAsFollowable() {
  LibraryServiceImpl service = profileService();
  UserProfile p = service.userProfile(2L, 7L);
  assertEquals(103L, p.followers, "120 baseline followers plus three real followers");
  assertEquals(5L, p.followingCount);
  assertTrue(p.following);
  assertFalse(p.self);
  assertEquals(4L, p.videoCount);
  UserProfile self = service.userProfile(2L, 2L);
  assertTrue(self.self);
  assertFalse(self.following, "the profile never says you follow yourself");
  assertEquals(404, assertThrows(AppException.class, () -> service.userProfile(9L, 7L)).status);
  assertEquals(404, assertThrows(AppException.class, () -> service.userProfile(8L, 7L)).status, "a disabled account has no public profile");
 }

 @Test void followingYourselfIsRejectedBeforeAnyRowIsTouched() {
  List<String> writes = new ArrayList<>();
  LibraryServiceImpl service = new LibraryServiceImpl(mapper((method, args) -> {
   if (method.equals("follow")) {writes.add("follow:" + args[0] + "->" + args[1]);return 1;}
   if (method.equals("userById")) return user((Long) args[0]);
   throw new UnsupportedOperationException(method);
  }), null);
  assertEquals(400, assertThrows(AppException.class, () -> service.follow(7L, 7L)).status);
  assertEquals(400, assertThrows(AppException.class, () -> service.unfollow(7L, 7L)).status);
  assertEquals(404, assertThrows(AppException.class, () -> service.follow(7L, 8L)).status, "a disabled creator is not followable");
  assertTrue(writes.isEmpty(), "a refused follow never reaches the table");
 }

 @Test void followAndUnfollowReturnTheFreshProfileOfTheCreator() {
  List<String> writes = new ArrayList<>();
  boolean[] follows = {false};
  LibraryServiceImpl service = new LibraryServiceImpl(mapper((method, args) -> {
   if (method.equals("follow")) {writes.add("follow:" + args[0] + "->" + args[1]);follows[0] = true;return 1;}
   if (method.equals("unfollow")) {writes.add("unfollow:" + args[0] + "->" + args[1]);follows[0] = false;return 1;}
   if (method.equals("userById")) return user((Long) args[0]);
   if (method.equals("followerBoost")) return 0;
   if (method.equals("followerCount")) return 1L;
   if (method.equals("followingCount")) return 0L;
   if (method.equals("follows")) return follows[0] ? 1 : 0;
   if (method.equals("userCreatorVideoCount")) return 2L;
   throw new UnsupportedOperationException(method);
  }), null);
  UserProfile followed = service.follow(7L, 2L);
  assertEquals(List.of("follow:7->2"), writes);
  assertTrue(followed.following);
  assertEquals(1L, followed.followers);
  UserProfile left = service.unfollow(7L, 2L);
  assertEquals(List.of("follow:7->2", "unfollow:7->2"), writes);
  assertFalse(left.following, "after withdrawing, the fresh profile no longer says you follow");
 }

 @Test void theAdminBaselineIsBoundedAndWritesOnlyOneProfileRow() {
  List<String> writes = new ArrayList<>();
  LibraryServiceImpl service = new LibraryServiceImpl(mapper((method, args) -> {
   if (method.equals("userById")) return user((Long) args[0]);
   if (method.equals("saveFollowerBoost")) {writes.add("boost:" + args[0] + "=" + args[1]);return null;}
   throw new UnsupportedOperationException(method);
  }), null);
  service.setFollowerBoost(2L, 0);
  service.setFollowerBoost(2L, 100_000_000);
  assertEquals(List.of("boost:2=0", "boost:2=100000000"), writes);
  for (int count : new int[] {-1, 100_000_001, Integer.MAX_VALUE})
   assertEquals(400, assertThrows(AppException.class, () -> service.setFollowerBoost(2L, count)).status, count + " is outside the baseline range");
  assertEquals(List.of("boost:2=0", "boost:2=100000000"), writes, "a refused baseline never reaches the table");
  LibraryServiceImpl missing = new LibraryServiceImpl(mapper((method, args) -> null), null);
  assertEquals(404, assertThrows(AppException.class, () -> missing.setFollowerBoost(9L, 10)).status);
 }

 @Test void creatorsAreListedWithoutTheViewerAndWithoutDisabledAccounts() {
  List<Long> read = new ArrayList<>();
  LibraryServiceImpl service = new LibraryServiceImpl(mapper((method, args) -> {
   if (method.equals("creators")) {read.add((Long) args[0]);return List.of();}
   throw new UnsupportedOperationException(method);
  }), null);
  service.creators(7L);
  assertEquals(List.of(7L), read);
 }

 @Test void editingAVideoStoresTheOwnerFirstThenTheCoCreatorsInOrder() throws Exception {
  List<String> writes = new ArrayList<>();
  LibraryServiceImpl service = creatorService(writes);
  TransactionSynchronizationManager.initSynchronization();
  try {
   service.updateVideo(12L, actor(7L, "USER"), "标题", "简介", 3L, "2,3,2,7", null, false);
  } finally {
   TransactionSynchronizationManager.clearSynchronization();
  }
  assertEquals(List.of("clear", "creator:12:7:1", "creator:12:2:2", "creator:12:3:3"), writes, "the owner keeps order 1 and duplicate/own ids are skipped");
 }

 @Test void coCreatorInputIsBoundedAndEveryIdMustBeARealAccount() throws Exception {
  List<String> writes = new ArrayList<>();
  LibraryServiceImpl service = creatorService(writes);
  TransactionSynchronizationManager.initSynchronization();
  try {
   for (String raw : List.of("x", "0", "-2"))
    assertEquals(400, assertThrows(AppException.class, () -> service.updateVideo(12L, actor(7L, "USER"), "标题", "", 3L, raw, null, false)).status, raw);
   assertEquals(400, assertThrows(AppException.class, () -> service.updateVideo(12L, actor(7L, "USER"), "标题", "", 3L, "2,3,4,5,6", null, false)).status, "more than four co-creators is refused");
   assertEquals(400, assertThrows(AppException.class, () -> service.updateVideo(12L, actor(7L, "USER"), "标题", "", 3L, "9", null, false)).status, "an unknown account is not a co-creator");
  } finally {
   TransactionSynchronizationManager.clearSynchronization();
  }
  for (String write : writes)
   assertTrue(write.equals("clear") || write.equals("creator:12:7:1"), "a refused list leaves only the owner row: " + write);
 }

 @Test void onlyTheOwnerOrAnAdminMayEditTheCreatorList() throws Exception {
  List<String> writes = new ArrayList<>();
  LibraryServiceImpl service = creatorService(writes);
  assertEquals(403, assertThrows(AppException.class, () -> service.updateVideo(12L, actor(8L, "USER"), "标题", "", 3L, "2", null, false)).status);
  assertEquals(0, writes.size());
 }

 @Test void theFollowRoutesRideOnTheApiTheyValidateAgainst() throws Exception {
  assertEquals("/api", ApiController.class.getAnnotation(RequestMapping.class).value()[0]);
  Map<String, String> mounted = new HashMap<>();
  for (var handler : ApiController.class.getDeclaredMethods()) for (var annotation : handler.getAnnotations()) {
   String verb = annotation.annotationType().getSimpleName();
   if (!Set.of("GetMapping", "PostMapping", "PutMapping", "DeleteMapping").contains(verb)) continue;
   for (String path : (String[]) annotation.annotationType().getMethod("value").invoke(annotation))
    mounted.put(verb.replace("Mapping", "").toUpperCase() + " /api" + path, handler.getName());
  }
  Map<String, String> expected = new LinkedHashMap<>();
  expected.put("GET /api/users", "creators");
  expected.put("GET /api/users/{id}", "userProfile");
  expected.put("POST /api/users/{id}/follow", "follow");
  expected.put("DELETE /api/users/{id}/follow", "unfollow");
  expected.put("PUT /api/admin/users/{id}/followers", "followerBoost");
  for (Map.Entry<String, String> route : expected.entrySet())
   assertEquals(route.getValue(), mounted.get(route.getKey()), route.getKey() + " is not mounted");
 }

 private LibraryServiceImpl profileService() {
  return new LibraryServiceImpl(mapper((method, args) -> switch (method) {
   case "userById" -> user((Long) args[0]);
   case "followerBoost" -> 100;
   case "followerCount" -> 3L;
   case "followingCount" -> 5L;
   case "follows" -> 1;
   case "userCreatorVideoCount" -> 4L;
   default -> throw new UnsupportedOperationException(method);
  }), null);
 }
 private LibraryServiceImpl creatorService(List<String> writes) {
  return new LibraryServiceImpl(mapper((method, args) -> switch (method) {
   case "video" -> {
    Video v = new Video();
    v.id = (Long) args[0];
    v.userId = 7L;
    yield v;
   }
   case "category" -> {
    Category c = new Category();
    c.id = (Long) args[0];
    yield c;
   }
   case "updateVideo" -> 1;
   case "deleteVideoCreators" -> {writes.add("clear");yield 1;}
   case "insertVideoCreator" -> {writes.add("creator:" + args[0] + ":" + args[1] + ":" + args[2]);yield 1;}
   case "userById" -> user((Long) args[0]);
   default -> throw new UnsupportedOperationException(method);
  }), null);
 }
 private User user(long id) {
  if (id == 9L) return null;
  User u = new User();
  u.id = id;
  u.username = "user" + id;
  u.role = "USER";
  u.enabled = id != 8L;
  return u;
 }
 private User actor(long id, String role) {
  User u = new User();
  u.id = id;
  u.role = role;
  return u;
 }
 private int countOccurrences(String text, String needle) {
  int count = 0, at = 0;
  while ((at = text.indexOf(needle, at)) >= 0) {count++;at += needle.length();}
  return count;
 }
 private interface Stub { Object call(String method, Object[] args) throws Throwable; }
 private LibraryMapper mapper(Stub stub) {
  return (LibraryMapper) Proxy.newProxyInstance(getClass().getClassLoader(), new Class<?>[] {LibraryMapper.class},
   (proxy, method, args) -> stub.call(method.getName(), args));
 }
}
