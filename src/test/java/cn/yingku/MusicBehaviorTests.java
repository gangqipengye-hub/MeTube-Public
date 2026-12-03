package cn.yingku;

import cn.yingku.controller.MusicController;
import cn.yingku.entity.Music;
import cn.yingku.entity.User;
import cn.yingku.exception.AppException;
import cn.yingku.mapper.LibraryMapper;
import cn.yingku.service.impl.LibraryServiceImpl;
import cn.yingku.utils.MediaStorage;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.multipart.MultipartFile;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.lang.reflect.Proxy;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Properties;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Music is one row on the library, one file on disk and one byte range on the wire:
 * the upload validates before it writes, the delete removes the file only after commit,
 * and the stream answers GET and HEAD without ever loading the whole track.
 */
class MusicBehaviorTests {
 @TempDir Path temp;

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
 private MediaStorage storage() throws Exception {
  Properties p = new Properties();
  p.setProperty("media.root", temp.toString());
  return new MediaStorage(p);
 }
 private byte[] mp3() {
  byte[] data = new byte[64];
  data[0] = 'I'; data[1] = 'D'; data[2] = '3';
  for (int i = 3; i < data.length; i++) data[i] = (byte) (i * 7);
  return data;
 }
 private MockMultipartFile audio(String name, byte[] data) {
  return new MockMultipartFile("file", name, "application/octet-stream", data);
 }

 @Test void theMusicListAndDetailJoinTheUploaderAndMarkOwnership() throws Exception {
  Map<String, Object> params = new HashMap<>();
  params.put("uid", 7L);
  String list = sql("musicTracks", params);
  assertTrue(list.contains("FROM music m JOIN `user` u ON u.id=m.user_id"), list);
  assertTrue(list.contains("(m.user_id=?) mine"), list);
  assertTrue(list.endsWith("ORDER BY m.upload_time DESC,m.id DESC LIMIT 500"), list);

  params.put("id", 51L);
  String detail = sql("music", params);
  assertTrue(detail.contains("(m.user_id=?) mine"), detail);
  assertTrue(detail.endsWith("WHERE m.id=?"), detail);

  Map<String, Object> write = new HashMap<>();
  write.put("userId", 7L);
  write.put("title", "夜曲");
  write.put("artist", "周杰伦");
  write.put("fileName", "夜曲.mp3");
  write.put("filePath", "music/00000000-0000-0000-0000-000000000000.mp3");
  write.put("fileSize", 64L);
  write.put("fileType", "audio/mpeg");
  assertEquals("INSERT INTO music(user_id,title,artist,file_name,file_path,file_size,file_type) VALUES(?,?,?,?,?,?,?)", sql("insertMusic", write));
  assertEquals("DELETE FROM music WHERE id=?", sql("deleteMusic", Map.of("id", 51L)));
  assertEquals("SELECT COUNT(*) FROM music WHERE user_id=?", sql("userMusicCount", Map.of("uid", 7L)));
 }

 @Test void audioMagicBytesDecideWhichTracksCanBeStored() throws Exception {
  MediaStorage media = storage();
  record Case(String name, byte[] head, String type) {}
  byte[] id3 = new byte[16]; id3[0] = 'I'; id3[1] = 'D'; id3[2] = '3';
  byte[] frame = new byte[16]; frame[0] = (byte) 0xff; frame[1] = (byte) 0xfb;
  byte[] flac = new byte[16]; flac[0] = 'f'; flac[1] = 'L'; flac[2] = 'a'; flac[3] = 'C';
  byte[] ogg = new byte[16]; ogg[0] = 'O'; ogg[1] = 'g'; ogg[2] = 'g'; ogg[3] = 'S';
  byte[] wav = new byte[16]; wav[0] = 'R'; wav[1] = 'I'; wav[2] = 'F'; wav[3] = 'F'; wav[8] = 'W'; wav[9] = 'A'; wav[10] = 'V'; wav[11] = 'E';
  byte[] m4a = new byte[16]; m4a[0] = 0; m4a[1] = 0; m4a[2] = 0; m4a[3] = 0x20; m4a[4] = 'f'; m4a[5] = 't'; m4a[6] = 'y'; m4a[7] = 'p';
  for (Case c : List.of(
   new Case("song.mp3", id3, "audio/mpeg"),
   new Case("radio.MP3", frame, "audio/mpeg"),
   new Case("track.flac", flac, "audio/flac"),
   new Case("voice.m4a", m4a, "audio/mp4"),
   new Case("loop.ogg", ogg, "audio/ogg"),
   new Case("bell.wav", wav, "audio/wav"))) {
   var stored = media.storeAudio(audio(c.name(), c.head()));
   assertEquals(c.type(), stored.type(), c.name());
   assertTrue(stored.path().startsWith("music/") && stored.path().endsWith("." + c.name().substring(c.name().lastIndexOf('.') + 1).toLowerCase(java.util.Locale.ROOT)), stored.path());
   assertArrayEquals(c.head(), Files.readAllBytes(media.resolve(stored.path())), c.name());
  }
  assertEquals(400, assertThrows(AppException.class, () -> media.storeAudio(audio("fake.mp3", ogg))).status, "an Ogg file wearing an MP3 name is not music");
  assertEquals(400, assertThrows(AppException.class, () -> media.storeAudio(audio("song.aac", id3))).status);
  assertEquals(400, assertThrows(AppException.class, () -> media.storeAudio(audio("song.mp3", new byte[0]))).status);
  var disguised = media.storeAudio(audio("../../曲目.mp3", id3));
  assertEquals("曲目.mp3", disguised.original(), "only the base name of the upload is kept");
  assertTrue(disguised.path().startsWith("music/"));
 }

 @Test void aTrackOverOneHundredMegabytesIsRefusedBeforeItsBodyIsRead() throws Exception {
  MediaStorage media = storage();
  MultipartFile huge = new MultipartFile() {
   public String getName() { return "file"; }
   public String getOriginalFilename() { return "huge.mp3"; }
   public String getContentType() { return "audio/mpeg"; }
   public boolean isEmpty() { return false; }
   public long getSize() { return MediaStorage.MAX_AUDIO + 1; }
   public byte[] getBytes() { return new byte[0]; }
   public InputStream getInputStream() { return new ByteArrayInputStream(new byte[0]); }
   public void transferTo(File dest) throws IOException { throw new IOException("must not be written"); }
  };
  assertEquals(413, assertThrows(AppException.class, () -> media.storeAudio(huge)).status);
 }

 @Test void uploadingMusicStripsNamesAndWritesTheFileTheRowAndNothingElse() throws Exception {
  MediaStorage media = storage();
  List<String> writes = new ArrayList<>();
  Music[] saved = new Music[1];
  LibraryServiceImpl service = new LibraryServiceImpl(mapper((method, args) -> {
   if (method.equals("insertMusic")) {
    Music m = (Music) args[0];
    m.id = 51L;
    saved[0] = m;
    writes.add("insert:" + m.title + "|" + m.artist);
    return null;
   }
   if (method.equals("music")) return saved[0];
   throw new UnsupportedOperationException(method);
  }), media);
  TransactionSynchronizationManager.initSynchronization();
  try {
   Music music = service.uploadMusic(7L, " 夜曲 ", " 周杰伦 ", audio("夜曲.mp3", mp3()));
   assertEquals("夜曲", music.title, "padding around a typed title is not part of the title");
   assertEquals("周杰伦", music.artist);
   assertEquals("audio/mpeg", music.fileType);
   assertEquals(List.of("insert:夜曲|周杰伦"), writes);
   assertTrue(music.filePath.startsWith("music/") && music.filePath.endsWith(".mp3"));
   assertArrayEquals(mp3(), Files.readAllBytes(temp.resolve(music.filePath)));

   assertEquals(400, assertThrows(AppException.class, () -> service.uploadMusic(7L, "  ", "", audio("a.mp3", mp3()))).status);
   assertEquals(400, assertThrows(AppException.class, () -> service.uploadMusic(7L, "　　", "", audio("b.mp3", mp3()))).status, "full-width spaces are whitespace too");
   assertEquals(400, assertThrows(AppException.class, () -> service.uploadMusic(7L, "x".repeat(121), "", audio("c.mp3", mp3()))).status);
   assertEquals(400, assertThrows(AppException.class, () -> service.uploadMusic(7L, "夜曲", "x".repeat(81), audio("d.mp3", mp3()))).status);
   assertEquals(List.of("insert:夜曲|周杰伦"), writes, "a refused upload never reaches the table");
   try (var files = Files.list(temp.resolve("music"))) {
    assertEquals(1, files.count(), "a refused upload never writes a second audio file");
   }
   TransactionSynchronizationManager.getSynchronizations().forEach(s -> s.afterCompletion(TransactionSynchronization.STATUS_COMMITTED));
  } finally {
   TransactionSynchronizationManager.clearSynchronization();
  }
  assertTrue(Files.exists(temp.resolve(saved[0].filePath)), "a committed upload keeps its file");
 }

 @Test void aFailedUploadRemovesTheFileItAlreadyWrote() throws Exception {
  MediaStorage media = storage();
  LibraryServiceImpl service = new LibraryServiceImpl(mapper((method, args) -> {
   if (method.equals("insertMusic")) throw new IllegalStateException("database is down");
   throw new UnsupportedOperationException(method);
  }), media);
  TransactionSynchronizationManager.initSynchronization();
  try {
   assertThrows(IllegalStateException.class, () -> service.uploadMusic(7L, "夜曲", "", audio("夜曲.mp3", mp3())));
   assertTrue(Files.exists(temp.resolve("music")), "the folder is still there");
   TransactionSynchronizationManager.getSynchronizations().forEach(s -> s.afterCompletion(TransactionSynchronization.STATUS_ROLLED_BACK));
  } finally {
   TransactionSynchronizationManager.clearSynchronization();
  }
  try (var files = Files.list(temp.resolve("music"))) {
   assertEquals(0, files.count(), "a rolled back upload leaves no orphan file behind");
  }
 }

 @Test void onlyTheUploaderOrAnAdminDeletesMusicAndTheFileGoesAfterCommit() throws Exception {
  MediaStorage media = storage();
  var stored = media.storeAudio(audio("曲.mp3", mp3()));
  List<String> writes = new ArrayList<>();
  Music track = new Music();
  track.id = 51L;
  track.userId = 7L;
  track.filePath = stored.path();
  LibraryServiceImpl service = new LibraryServiceImpl(mapper((method, args) -> {
   if (method.equals("music")) return (Long) args[0] == 51L ? track : null;
   if (method.equals("deleteMusic")) { writes.add("delete:" + args[0]); return 1; }
   throw new UnsupportedOperationException(method);
  }), media);
  assertEquals(403, assertThrows(AppException.class, () -> service.deleteMusic(51L, actor(8L, "USER"))).status);
  assertEquals(404, assertThrows(AppException.class, () -> service.deleteMusic(99L, actor(7L, "USER"))).status);
  assertTrue(writes.isEmpty(), "a refused delete never reaches the table");
  TransactionSynchronizationManager.initSynchronization();
  try {
   service.deleteMusic(51L, actor(8L, "ADMIN"));
   assertEquals(List.of("delete:51"), writes);
   assertTrue(Files.exists(temp.resolve(stored.path())), "the file survives until the transaction commits");
   TransactionSynchronizationManager.getSynchronizations().forEach(TransactionSynchronization::afterCommit);
  } finally {
   TransactionSynchronizationManager.clearSynchronization();
  }
  assertFalse(Files.exists(temp.resolve(stored.path())), "a committed delete takes the file with it");
 }

 @Test void anAccountWithMusicCannotBeDeleted() {
  List<String> writes = new ArrayList<>();
  LibraryServiceImpl service = new LibraryServiceImpl(mapper((method, args) -> {
   if (method.equals("userVideoCount")) return 0L;
   if (method.equals("userMusicCount")) return 1L;
   if (method.equals("deleteUser")) { writes.add("delete:" + args[0]); return 1; }
   throw new UnsupportedOperationException(method);
  }), null);
  assertEquals(409, assertThrows(AppException.class, () -> service.deleteUser(5L, actor(1L, "ADMIN"))).status, "music has to be dealt with before its uploader");
  assertTrue(writes.isEmpty());
 }

 @Test void theStreamAnswersGetHeadAndExactlyTheRange() throws Exception {
  MediaStorage media = storage();
  byte[] data = mp3();
  var stored = media.storeAudio(audio("曲.mp3", data));
  Music track = new Music();
  track.id = 51L;
  track.userId = 7L;
  track.filePath = stored.path();
  track.fileType = "audio/mpeg";
  LibraryServiceImpl service = new LibraryServiceImpl(mapper((method, args) -> {
   if (method.equals("music")) return track;
   throw new UnsupportedOperationException(method);
  }), media);
  MusicController controller = new MusicController(service, media);

  var get = new MockHttpServletRequest("GET", "/api/music/51/stream");
  var getResponse = new MockHttpServletResponse();
  controller.stream(51L, get, getResponse);
  assertEquals("private, no-store", getResponse.getHeader("Cache-Control"));
  assertEquals(200, getResponse.getStatus());
  assertEquals("bytes", getResponse.getHeader("Accept-Ranges"));
  assertEquals("audio/mpeg", getResponse.getContentType());
  assertArrayEquals(data, getResponse.getContentAsByteArray());

  var ranged = new MockHttpServletRequest("GET", "/api/music/51/stream");
  ranged.addHeader("Range", "bytes=2-5");
  var rangedResponse = new MockHttpServletResponse();
  controller.stream(51L, ranged, rangedResponse);
  assertEquals("private, no-store", rangedResponse.getHeader("Cache-Control"));
  assertEquals(206, rangedResponse.getStatus());
  assertEquals("bytes 2-5/" + data.length, rangedResponse.getHeader("Content-Range"));
  assertArrayEquals(Arrays.copyOfRange(data, 2, 6), rangedResponse.getContentAsByteArray());

  var head = new MockHttpServletRequest("HEAD", "/api/music/51/stream");
  var headResponse = new MockHttpServletResponse();
  controller.stream(51L, head, headResponse);
  assertEquals("private, no-store", headResponse.getHeader("Cache-Control"));
  assertEquals(200, headResponse.getStatus());
  assertEquals(String.valueOf(data.length), headResponse.getHeader("Content-Length"));
  assertEquals(0, headResponse.getContentAsByteArray().length, "HEAD describes the body without sending it");

  var headRange = new MockHttpServletRequest("HEAD", "/api/music/51/stream");
  headRange.addHeader("Range", "bytes=0-9");
  var headRangeResponse = new MockHttpServletResponse();
  controller.stream(51L, headRange, headRangeResponse);
  assertEquals("private, no-store", headRangeResponse.getHeader("Cache-Control"));
  assertEquals(206, headRangeResponse.getStatus());
  assertEquals("bytes 0-9/" + data.length, headRangeResponse.getHeader("Content-Range"));
  assertEquals(0, headRangeResponse.getContentAsByteArray().length);

  var bad = new MockHttpServletRequest("GET", "/api/music/51/stream");
  bad.addHeader("Range", "bytes=999-");
  var badResponse = new MockHttpServletResponse();
  controller.stream(51L, bad, badResponse);
  assertEquals("private, no-store", badResponse.getHeader("Cache-Control"));
  assertEquals(416, badResponse.getStatus());
  assertEquals("bytes */" + data.length, badResponse.getHeader("Content-Range"));
  assertEquals(0, badResponse.getContentAsByteArray().length);
  Files.delete(media.resolve(stored.path()));
  var missing = new MockHttpServletResponse();
  assertEquals(404, assertThrows(AppException.class, () -> controller.stream(51L, get, missing)).status);
  assertEquals("private, no-store", missing.getHeader("Cache-Control"));
 }

 @Test void musicRoutesMountTheirStreamForGetAndHead() throws Exception {
  assertEquals("/api/music", MusicController.class.getAnnotation(RequestMapping.class).value()[0]);
  var stream = MusicController.class.getMethod("stream", long.class, HttpServletRequest.class, HttpServletResponse.class);
  var mapping = stream.getAnnotation(RequestMapping.class);
  assertNotNull(mapping);
  assertEquals("/{id}/stream", mapping.value()[0]);
  assertTrue(Arrays.asList(mapping.method()).containsAll(List.of(RequestMethod.GET, RequestMethod.HEAD)), "the player probes with HEAD and seeks with GET");
 }

 private User actor(long id, String role) {
  User u = new User();
  u.id = id;
  u.role = role;
  return u;
 }
 private interface Stub { Object call(String method, Object[] args) throws Throwable; }
 private LibraryMapper mapper(Stub stub) {
  return (LibraryMapper) Proxy.newProxyInstance(getClass().getClassLoader(), new Class<?>[] {LibraryMapper.class},
   (proxy, method, args) -> stub.call(method.getName(), args));
 }
}
