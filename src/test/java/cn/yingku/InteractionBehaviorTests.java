package cn.yingku;

import cn.yingku.controller.ApiController;
import cn.yingku.entity.Comment;
import cn.yingku.entity.Danmaku;
import cn.yingku.entity.User;
import cn.yingku.entity.Video;
import cn.yingku.exception.AppException;
import cn.yingku.mapper.LibraryMapper;
import cn.yingku.service.impl.LibraryServiceImpl;
import cn.yingku.utils.Passwords;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;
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
 * Danmaku, comments and coins are validated in the service, counted in the mapper and mounted on the
 * video they belong to — never on the client that asks for them.
 */
class InteractionBehaviorTests {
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

 @Test void theWatchPagePayloadCountsEveryInteractionOfTheVideoItReturns() throws Exception {
  Map<String, Object> params = new HashMap<>();
  params.put("id", 12L);
  params.put("uid", 7L);
  String video = sql("video", params);
  assertTrue(video.contains("(SELECT COUNT(*) FROM danmaku d WHERE d.video_id=v.id) danmaku_count"), video);
  assertTrue(video.contains("(SELECT COUNT(*) FROM `comment` cm WHERE cm.video_id=v.id) comment_count"), video);
  assertTrue(video.contains("(SELECT COALESCE(SUM(cn.amount),0) FROM coin cn WHERE cn.video_id=v.id) coin_count"), video);
  assertTrue(video.contains("COALESCE((SELECT cn2.amount FROM coin cn2 WHERE cn2.video_id=v.id AND cn2.user_id=?),0) my_coin"), video);
  // The grid stays lean on purpose: those four subqueries are only worth their cost on the watch page.
  assertFalse(sql("videos", params).contains("FROM danmaku d"), sql("videos", params));
 }

 @Test void danmakuStayOnOneVideoAndTheSenderIsMeasuredOverOneMinute() throws Exception {
  Map<String, Object> byVideo = new HashMap<>();
  byVideo.put("videoId", 12L);
  String list = sql("danmaku", byVideo);
  assertTrue(list.contains("FROM danmaku WHERE video_id=? ORDER BY offset_ms,id LIMIT 4000"), list);
  Map<String, Object> write = new HashMap<>();
  write.put("videoId", 12L);
  write.put("userId", 7L);
  write.put("offsetMs", 4200L);
  write.put("mode", 1);
  write.put("color", "#7AD3FF");
  write.put("content", "前方高能");
  assertTrue(sql("insertDanmaku", write).contains("INSERT INTO danmaku(video_id,user_id,offset_ms,mode,color,content) VALUES(?,?,?,?,?,?)"), sql("insertDanmaku", write));
  Map<String, Object> byId = new HashMap<>();
  byId.put("id", 21L);
  assertEquals("SELECT * FROM danmaku WHERE id=?", sql("danmakuById", byId));
  assertEquals("DELETE FROM danmaku WHERE id=?", sql("deleteDanmaku", byId));
  Map<String, Object> byUser = new HashMap<>();
  byUser.put("uid", 7L);
  String recent = sql("danmakuRecentCount", byUser);
  assertTrue(recent.contains("FROM danmaku WHERE user_id=? AND create_time>DATE_SUB(CURRENT_TIMESTAMP,INTERVAL 60 SECOND)"), recent);
 }

 @Test void commentsJoinTheirAuthorAndReplyTargetWithoutLeavingTheVideo() throws Exception {
  Map<String, Object> page = new HashMap<>();
  page.put("videoId", 12L);
  page.put("uid", 7L);
  page.put("offset", 0);
  page.put("limit", 20);
  String list = sql("comments", page);
  assertTrue(list.contains("FROM `comment` c JOIN `user` u ON u.id=c.user_id"), list);
  assertTrue(list.contains("LEFT JOIN `comment` p ON p.id=c.parent_id"), list);
  assertTrue(list.contains("LEFT JOIN `user` pu ON pu.id=p.user_id"), list);
  assertTrue(list.contains("(SELECT COUNT(*) FROM `comment` r WHERE r.parent_id=c.id) reply_count"), list);
  assertTrue(list.contains("(c.user_id=?) mine"), list);
  assertTrue(list.endsWith("WHERE c.video_id=? ORDER BY c.id DESC LIMIT ? OFFSET ?"), list);
  Map<String, Object> byId = new HashMap<>();
  byId.put("id", 31L);
  byId.put("uid", 7L);
  assertTrue(sql("commentById", byId).contains("WHERE c.id=?"), sql("commentById", byId));
  Map<String, Object> write = new HashMap<>();
  write.put("videoId", 12L);
  write.put("userId", 7L);
  write.put("parentId", 31L);
  write.put("content", "好片");
  assertTrue(sql("insertComment", write).contains("INSERT INTO `comment`(video_id,user_id,parent_id,content) VALUES(?,?,?,?)"), sql("insertComment", write));
  assertEquals("DELETE FROM `comment` WHERE id=?", sql("deleteComment", byId));
  assertTrue(sql("commentCount", page).contains("SELECT COUNT(*) FROM `comment` WHERE video_id=?"), sql("commentCount", page));
  Map<String, Object> byUser = new HashMap<>();
  byUser.put("uid", 7L);
  assertTrue(sql("commentRecentCount", byUser).contains("FROM `comment` WHERE user_id=? AND create_time>DATE_SUB(CURRENT_TIMESTAMP,INTERVAL 60 SECOND)"), sql("commentRecentCount", byUser));
 }

 @Test void oneCoinRowPerAccountReceivesTheVideoAndIsWithdrawnByTheSameAccount() throws Exception {
  Map<String, Object> params = new HashMap<>();
  params.put("uid", 7L);
  params.put("vid", 12L);
  params.put("amount", 2);
  String upsert = sql("coin", params);
  assertTrue(upsert.contains("INSERT INTO coin(video_id,user_id,amount) VALUES(?,?,?)"), upsert);
  assertTrue(upsert.contains("ON DUPLICATE KEY UPDATE amount=VALUES(amount)"), upsert);
  assertEquals("DELETE FROM coin WHERE user_id=? AND video_id=?", sql("cancelCoin", params));
 }

 @Test void postingDanmakuChecksContentStyleTimingColourAndPace() {
  List<String> writes = new ArrayList<>();
  LibraryServiceImpl service = danmakuService(writes, 0);
  assertEquals(21L, service.postDanmaku(12L, 7L, 4200L, 1, "#7ad3ff", " 前方高能 ").id);
  assertEquals(List.of("danmaku:前方高能|#7AD3FF|1|4200"), writes);
  assertEquals(400, assertThrows(AppException.class, () -> service.postDanmaku(12L, 7L, 0L, 1, "", "   ")).status);
  assertEquals(400, assertThrows(AppException.class, () -> service.postDanmaku(12L, 7L, 0L, 1, "", "　　")).status, "full-width spaces are whitespace too");
  assertEquals(400, assertThrows(AppException.class, () -> service.postDanmaku(12L, 7L, 0L, 1, "", "　 　")).status, "full-width and ascii padding together is still blank");
  assertEquals(400, assertThrows(AppException.class, () -> service.postDanmaku(12L, 7L, 0L, 1, "", "x".repeat(101))).status);
  assertEquals(400, assertThrows(AppException.class, () -> service.postDanmaku(12L, 7L, 0L, 5, "", "高能")).status);
  assertEquals(400, assertThrows(AppException.class, () -> service.postDanmaku(12L, 7L, -1L, 1, "", "高能")).status);
  assertEquals(400, assertThrows(AppException.class, () -> service.postDanmaku(12L, 7L, 31_536_000_001L, 1, "", "高能")).status);
  assertEquals(400, assertThrows(AppException.class, () -> service.postDanmaku(12L, 7L, 0L, 1, "#7ad3", "高能")).status);
  assertEquals(400, assertThrows(AppException.class, () -> service.postDanmaku(12L, 7L, 0L, 1, "红色", "高能")).status);
  assertEquals(List.of("danmaku:前方高能|#7AD3FF|1|4200"), writes, "a rejected danmaku never reaches the table");
  for (int mode : new int[] {1, 2, 3, 4}) service.postDanmaku(12L, 7L, 0L, mode, "", "高能");
  assertEquals(5, writes.size(), "the four styles the bar offers are the four the service accepts");
  assertEquals(429, assertThrows(AppException.class, () -> danmakuService(new ArrayList<>(), 10).postDanmaku(12L, 7L, 0L, 1, "", "高能")).status);
  assertEquals(404, assertThrows(AppException.class, () -> hiddenVideo().postDanmaku(12L, 7L, 0L, 1, "", "高能")).status);
 }

 @Test void deletingDanmakuStaysInsideItsVideoAndWithItsOwnerOrAnAdmin() {
  List<String> writes = new ArrayList<>();
  LibraryMapper mapper = mapper((method, args) -> {
   if (method.equals("danmakuById")) {
    Danmaku d = new Danmaku();
    d.id = (Long) args[0];
    d.videoId = 12L;
    d.userId = 7L;
    return d;
   }
   if (method.equals("deleteDanmaku")) {writes.add("delete:" + args[0]);return 1;}
   throw new UnsupportedOperationException(method);
  });
  LibraryServiceImpl service = new LibraryServiceImpl(mapper, null);
  service.deleteDanmaku(12L, 21L, actor(7L, "USER"));
  assertEquals(List.of("delete:21"), writes);
  assertEquals(403, assertThrows(AppException.class, () -> service.deleteDanmaku(12L, 21L, actor(8L, "USER"))).status);
  assertEquals(404, assertThrows(AppException.class, () -> service.deleteDanmaku(99L, 21L, actor(7L, "USER"))).status, "another video's danmaku is not there to delete");
  service.deleteDanmaku(12L, 22L, actor(8L, "ADMIN"));
  assertEquals(List.of("delete:21", "delete:22"), writes, "a moderator may clear spam from a video");

  LibraryMapper gone = mapper((method, args) -> null);
  assertEquals(404, assertThrows(AppException.class, () -> new LibraryServiceImpl(gone, null).deleteDanmaku(12L, 21L, actor(7L, "USER"))).status);
 }

 @Test void commentPagesAreBoundedAndRepliesHaveToBelongToTheSameVideo() {
  List<String> writes = new ArrayList<>();
  LibraryServiceImpl service = commentService(writes, 0);
  Map<String, Object> first = service.comments(12L, 7L, 1, 20);
  assertEquals(List.of("page:12:0:20"), writes);
  assertEquals(3L, first.get("total"));
  assertEquals(1, first.get("page"));
  assertEquals(20, first.get("size"));
  assertEquals(0, ((List<?>) first.get("items")).size());
  writes.clear();
  for (int[] bad : List.of(new int[] {0, 20}, new int[] {1_000_001, 20}, new int[] {1, 0}, new int[] {1, 51}))
   assertEquals(400, assertThrows(AppException.class, () -> service.comments(12L, 7L, bad[0], bad[1])).status, "page " + bad[0] + " size " + bad[1]);
  assertTrue(writes.isEmpty(), "a page that is refused does not ask the database");

  assertEquals(41L, service.postComment(12L, 7L, " 好片 ", 31L).id);
  assertEquals(List.of("read:31", "comment:好片|31", "read:41"), writes);
  writes.clear();
  assertEquals(400, assertThrows(AppException.class, () -> service.postComment(12L, 7L, "  ", null)).status);
  assertEquals(400, assertThrows(AppException.class, () -> service.postComment(12L, 7L, "　　 ", null)).status, "a comment of full-width spaces says nothing either");
  assertEquals(400, assertThrows(AppException.class, () -> service.postComment(12L, 7L, "x".repeat(501), null)).status);
  assertEquals(404, assertThrows(AppException.class, () -> service.postComment(12L, 7L, "好片", 32L)).status, "a reply has to point at this video");
  assertEquals(404, assertThrows(AppException.class, () -> service.postComment(12L, 7L, "好片", 999L)).status);
  assertEquals(List.of("read:32", "read:999"), writes, "nothing is written while the reply is being checked");
  assertEquals(429, assertThrows(AppException.class, () -> commentService(new ArrayList<>(), 3).postComment(12L, 7L, "好片", null)).status);
  assertEquals(404, assertThrows(AppException.class, () -> hiddenVideo().comments(12L, 7L, 1, 20)).status);
 }

 @Test void deletingCommentsFollowsTheSameOwnershipRule() {
  List<String> writes = new ArrayList<>();
  LibraryMapper mapper = mapper((method, args) -> {
   if (method.equals("commentById")) {
    Comment c = new Comment();
    c.id = (Long) args[0];
    c.videoId = 12L;
    c.userId = 7L;
    return c;
   }
   if (method.equals("deleteComment")) {writes.add("delete:" + args[0]);return 1;}
   throw new UnsupportedOperationException(method);
  });
  LibraryServiceImpl service = new LibraryServiceImpl(mapper, null);
  service.deleteComment(12L, 41L, actor(7L, "USER"));
  assertEquals(List.of("delete:41"), writes);
  assertEquals(403, assertThrows(AppException.class, () -> service.deleteComment(12L, 41L, actor(8L, "USER"))).status);
  assertEquals(404, assertThrows(AppException.class, () -> service.deleteComment(99L, 41L, actor(7L, "USER"))).status);
  service.deleteComment(12L, 42L, actor(8L, "ADMIN"));
  assertEquals(List.of("delete:41", "delete:42"), writes);
 }

 @Test void coinsAreOneOrTwoAndWithdrawingNeedsAnExistingGift() {
  List<String> writes = new ArrayList<>();
  boolean[] gifted = {false};
  LibraryServiceImpl service = new LibraryServiceImpl(mapper((method, args) -> {
   if (method.equals("video")) {Video v = new Video();v.id = (Long) args[0];return v;}
   if (method.equals("coin")) {writes.add("coin:" + args[0] + "@" + args[1] + "x" + args[2]);gifted[0] = true;return 1;}
   if (method.equals("cancelCoin")) {if (!gifted[0]) return 0;writes.add("cancel:" + args[0] + "@" + args[1]);gifted[0] = false;return 1;}
   throw new UnsupportedOperationException(method);
  }), null);
  service.coin(12L, 7L, 2);
  assertEquals(List.of("coin:7@12x2"), writes);
  for (int amount : List.of(0, 3, -1, 1_000_000))
   assertEquals(400, assertThrows(AppException.class, () -> service.coin(12L, 7L, amount)).status, amount + " coins at a time");
  assertEquals(List.of("coin:7@12x2"), writes, "a rejected amount never reaches the table");
  assertEquals(12L, service.coin(12L, 7L, 1).id, "the refreshed video carries the new total");
  assertEquals(12L, service.cancelCoin(12L, 7L).id);
  assertEquals(List.of("coin:7@12x2", "coin:7@12x1", "cancel:7@12"), writes);
  assertEquals(404, assertThrows(AppException.class, () -> service.cancelCoin(12L, 7L)).status, "withdrawing twice is not a refund");
 }

 @Test void theEightInteractionRoutesRideOnTheVideoTheyValidateAgainst() throws Exception {
  assertEquals("/api", ApiController.class.getAnnotation(RequestMapping.class).value()[0]);
  Map<String, String> mounted = new HashMap<>();
  for (var handler : ApiController.class.getDeclaredMethods()) for (var annotation : handler.getAnnotations()) {
   String verb = annotation.annotationType().getSimpleName();
   if (!Set.of("GetMapping", "PostMapping", "PutMapping", "DeleteMapping").contains(verb)) continue;
   for (String path : (String[]) annotation.annotationType().getMethod("value").invoke(annotation))
    mounted.put(verb.replace("Mapping", "").toUpperCase() + " /api" + path, handler.getName());
  }
  Map<String, String> expected = new LinkedHashMap<>();
  expected.put("GET /api/videos/{id}/danmaku", "danmaku");
  expected.put("POST /api/videos/{id}/danmaku", "postDanmaku");
  expected.put("DELETE /api/videos/{id}/danmaku/{danmakuId}", "deleteDanmaku");
  expected.put("GET /api/videos/{id}/comments", "comments");
  expected.put("POST /api/videos/{id}/comments", "postComment");
  expected.put("DELETE /api/videos/{id}/comments/{commentId}", "deleteComment");
  expected.put("POST /api/videos/{id}/coins", "coin");
  expected.put("DELETE /api/videos/{id}/coins", "cancelCoin");
  for (Map.Entry<String, String> route : expected.entrySet())
   assertEquals(route.getValue(), mounted.get(route.getKey()), route.getKey() + " is not mounted on the video it validates");
 }

 private User actor(long id, String role) {
  User u = new User();
  u.id = id;
  u.role = role;
  return u;
 }
 private LibraryServiceImpl danmakuService(List<String> writes, long recent) {
  return new LibraryServiceImpl(mapper((method, args) -> {
   if (method.equals("video")) {Video v = new Video();v.id = (Long) args[0];return v;}
   if (method.equals("danmakuRecentCount")) return recent;
   if (method.equals("insertDanmaku")) {
    Danmaku d = (Danmaku) args[0];
    d.id = 21L;
    writes.add("danmaku:" + d.content + "|" + d.color + "|" + d.mode + "|" + d.offsetMs);
    return null;
   }
   if (method.equals("danmakuById")) {Danmaku d = new Danmaku();d.id = (Long) args[0];d.videoId = 12L;return d;}
   throw new UnsupportedOperationException(method);
  }), null);
 }
 private LibraryServiceImpl commentService(List<String> writes, long recent) {
  return new LibraryServiceImpl(mapper((method, args) -> {
   if (method.equals("video")) {Video v = new Video();v.id = (Long) args[0];return v;}
   if (method.equals("comments")) {
    Map<?, ?> filter = (Map<?, ?>) args[0];
    writes.add("page:" + filter.get("videoId") + ":" + filter.get("offset") + ":" + filter.get("limit"));
    return List.of();
   }
   if (method.equals("commentCount")) return 3L;
   if (method.equals("commentById")) {
    long id = (Long) args[0];
    writes.add("read:" + id);
    if (id == 999L) return null;
    Comment c = new Comment();
    c.id = id;
    c.videoId = id == 32L ? 99L : 12L;
    c.userId = 7L;
    return c;
   }
   if (method.equals("commentRecentCount")) return recent;
   if (method.equals("insertComment")) {
    Comment c = (Comment) args[0];
    c.id = 41L;
    writes.add("comment:" + c.content + "|" + c.parentId);
    return null;
   }
   throw new UnsupportedOperationException(method);
  }), null);
 }
 private LibraryServiceImpl hiddenVideo() {
  return new LibraryServiceImpl(mapper((method, args) -> {
   if (method.equals("video")) return null;
   throw new UnsupportedOperationException(method);
  }), null);
 }

 @Test void namesAreMatchedTheWayTheyWereStored() {
  List<String> looked = new ArrayList<>();
  Map<String, Object> filter = new HashMap<>();
  LibraryServiceImpl service = new LibraryServiceImpl(mapper((method, args) -> {
   if (method.equals("userByName")) {
    looked.add((String) args[0]);
    User u = new User();
    u.id = 7L; u.username = "yingku"; u.role = "USER"; u.enabled = true;
    u.password = Passwords.hash("Yingku@2026x");
    return u;
   }
   if (method.equals("videos")) { filter.putAll((Map<String, ?>) args[0]); return List.of(); }
   if (method.equals("videoCount")) return 0L;
   throw new UnsupportedOperationException(method);
  }), null);
  assertEquals("yingku", service.login("　yingku　", "Yingku@2026x").username, "padding around a typed name is not part of the name");
  service.videos(7L, "all", "　搜索词　", null, null, 1, 12);
  assertEquals("yingku", looked.get(0));
  assertEquals("搜索词", filter.get("keyword"), "a typed search word loses the same padding a login does");
 }

 private interface Stub { Object call(String method, Object[] args) throws Throwable; }
 private LibraryMapper mapper(Stub stub) {
  return (LibraryMapper) Proxy.newProxyInstance(getClass().getClassLoader(), new Class<?>[] {LibraryMapper.class},
   (proxy, method, args) -> stub.call(method.getName(), args));
 }
}
