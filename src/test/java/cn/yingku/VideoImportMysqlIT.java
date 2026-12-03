package cn.yingku;

import cn.yingku.config.AppConfig;
import cn.yingku.entity.Video;
import cn.yingku.exception.DuplicateVideoException;
import cn.yingku.mapper.LibraryMapper;
import cn.yingku.service.impl.LibraryServiceImpl;
import cn.yingku.utils.MediaStorage;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mybatis.spring.SqlSessionTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;

/** Run only with the disposable MySQL CI fixture. Never delete existing media. */
class VideoImportMysqlIT {
 @TempDir Path media;
 @Test void importSkipsExactContentPerOwnerAndRollsBackTemporaryFile()throws Exception{
  String url=System.getenv("METUBE_REGISTRATION_TEST_URL");
  String user=System.getenv("METUBE_REGISTRATION_TEST_USER");
  String password=System.getenv("METUBE_REGISTRATION_TEST_PASSWORD");
  assertNotNull(url);assertNotNull(user);assertNotNull(password);
  var ds=new DriverManagerDataSource(url,user,password);
  var jdbc=new JdbcTemplate(ds);
  assertEquals(0L,jdbc.queryForObject("SELECT COUNT(*) FROM video",Long.class),"Use an isolated empty test library");
  var mapper=new SqlSessionTemplate(new AppConfig().sqlSessionFactory(ds)).getMapper(LibraryMapper.class);
  var props=new Properties();props.setProperty("media.root",media.toString());
  var service=new LibraryServiceImpl(mapper,new MediaStorage(props));
  var tx=new TransactionTemplate(new DataSourceTransactionManager(ds));
  tx.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
  long uid=tx.execute(s->service.register("ci_import_one","test-fixture-password")).id;
  long uid2=tx.execute(s->service.register("ci_import_two","test-fixture-password")).id;
  long category=jdbc.queryForObject("SELECT MIN(id) FROM category",Long.class);
  var pool=Executors.newFixedThreadPool(2);
  var start=new CountDownLatch(1);
  try{
   List<Future<Boolean>> futures=new ArrayList<>();
   for(int i=0;i<2;i++){final int n=i;futures.add(pool.submit(()->{
    if(!start.await(10,TimeUnit.SECONDS))throw new TimeoutException();
    try{tx.execute(s->importUnchecked(service,uid,category,"file"+n,0));return true;}
    catch(DuplicateVideoException expected){return false;}
   }));}
   start.countDown();int saved=0;for(var future:futures)if(future.get(30,TimeUnit.SECONDS))saved++;
   assertEquals(1,saved);assertEquals(1L,fileCount());
   assertThrows(DuplicateVideoException.class,()->tx.execute(s->importUnchecked(service,uid,category,"renamed",0)));
   assertEquals(1L,fileCount());
   tx.execute(s->importUnchecked(service,uid2,category,"same-by-other-user",0));
   tx.execute(s->importUnchecked(service,uid,category,"different",1));
   assertEquals(3L,fileCount());
   tx.execute(s->{try{return service.upload(uid,"intentional-copy","",category,"",file("copy",0),null);}catch(java.io.IOException e){throw new java.io.UncheckedIOException(e);}});
   assertEquals(4L,fileCount());
   assertEquals(4L,jdbc.queryForObject("SELECT COUNT(*) FROM video",Long.class));
   assertEquals(4L,jdbc.queryForObject("SELECT COUNT(*) FROM video WHERE content_sha256 IS NOT NULL",Long.class));
   // Simulate pre-migration records without rewriting any file or relationship.
   long legacy=jdbc.queryForObject("SELECT MIN(id) FROM video WHERE user_id=?",Long.class,uid);
   long other=jdbc.queryForObject("SELECT MIN(id) FROM video WHERE user_id=?",Long.class,uid2);
   String original=jdbc.queryForObject("SELECT content_sha256 FROM video WHERE id=?",String.class,legacy);
   jdbc.update("INSERT INTO favorite(user_id,video_id) VALUES(?,?)",uid,legacy);
   jdbc.update("UPDATE video SET content_sha256=NULL WHERE id IN (?,?)",legacy,other);
   assertEquals(1,((List<?>)service.fingerprintReport(uid,"missing",0,10).get("items")).size());
   assertThrows(cn.yingku.exception.AppException.class,()->tx.execute(s->backfill(service,uid,other)));
   assertEquals("INDEXED",tx.execute(s->backfill(service,uid,legacy)).get("status"));
   assertEquals("ALREADY_INDEXED",tx.execute(s->backfill(service,uid,legacy)).get("status"));
   assertEquals(original,jdbc.queryForObject("SELECT content_sha256 FROM video WHERE id=?",String.class,legacy));
   assertEquals(1L,jdbc.queryForObject("SELECT COUNT(*) FROM favorite WHERE user_id=? AND video_id=?",Long.class,uid,legacy));
   var report=service.fingerprintReport(uid,"duplicates",0,1);
   assertEquals(true,report.get("hasMore"));
   assertEquals(legacy,((cn.yingku.entity.VideoFingerprintRow)((List<?>)report.get("items")).get(0)).canonicalId.longValue());
   assertEquals(1,((List<?>)service.fingerprintReport(uid,"duplicates",(long)report.get("nextAfter"),10).get("items")).size());
   assertEquals(0,((List<?>)service.fingerprintReport(uid2,"duplicates",0,10).get("items")).size());
   // Missing or changed bytes must not acquire a fingerprint.
   String otherPath=jdbc.queryForObject("SELECT file_path FROM video WHERE id=?",String.class,other);
   Files.write(media.resolve(otherPath),new byte[]{0},StandardOpenOption.APPEND);
   assertThrows(cn.yingku.exception.AppException.class,()->tx.execute(s->backfill(service,uid2,other)));
   assertNull(jdbc.queryForObject("SELECT content_sha256 FROM video WHERE id=?",String.class,other));
   assertEquals(4L,fileCount());
   long copy=jdbc.queryForObject("SELECT id FROM video WHERE user_id=? AND title='intentional-copy'",Long.class,uid);
   String copyPath=jdbc.queryForObject("SELECT file_path FROM video WHERE id=?",String.class,copy);
   String legacyPath=jdbc.queryForObject("SELECT file_path FROM video WHERE id=?",String.class,legacy);
   jdbc.update("INSERT INTO danmaku(video_id,user_id,offset_ms,content) VALUES(?,?,0,'fixture')",copy,uid);
   jdbc.update("INSERT INTO favorite(user_id,video_id) VALUES(?,?)",uid,copy);
   jdbc.update("INSERT INTO watch_later(user_id,video_id) VALUES(?,?)",uid,copy);
   jdbc.update("INSERT INTO play_history(user_id,video_id,progress) VALUES(?,?,12)",uid,copy);
   jdbc.update("INSERT INTO playlist(user_id,name) VALUES(?,'ci-shared-fixture')",uid);
   long playlist=jdbc.queryForObject("SELECT id FROM playlist WHERE user_id=? AND name='ci-shared-fixture'",Long.class,uid);
   jdbc.update("INSERT INTO playlist_item(playlist_id,video_id) VALUES(?,?)",playlist,copy);
   assertThrows(cn.yingku.exception.AppException.class,()->tx.execute(st->service.shareVideoStorage(uid2,copy,legacy)));
   tx.execute(st->{assertEquals("SHARED",service.shareVideoStorage(uid,copy,legacy).get("status"));st.setRollbackOnly();return null;});
   assertEquals(copyPath,jdbc.queryForObject("SELECT file_path FROM video WHERE id=?",String.class,copy));
   assertEquals(0L,jdbc.queryForObject("SELECT COUNT(*) FROM video_storage_retired",Long.class));
   var gate=new CountDownLatch(1);
   var shares=new ArrayList<Future<String>>();
   for(int i=0;i<2;i++)shares.add(pool.submit(()->{assertTrue(gate.await(10,TimeUnit.SECONDS));return (String)tx.execute(st->service.shareVideoStorage(uid,copy,legacy)).get("status");}));
   gate.countDown();
   assertEquals(Set.of("SHARED","ALREADY_SHARED"),Set.of(shares.get(0).get(30,TimeUnit.SECONDS),shares.get(1).get(30,TimeUnit.SECONDS)));
   assertEquals(legacyPath,jdbc.queryForObject("SELECT file_path FROM video WHERE id=?",String.class,copy));
   assertEquals(4L,fileCount(),"Switch cannot delete bytes before commit");
   for(String table:List.of("danmaku","favorite","watch_later","play_history","playlist_item"))assertEquals(1L,jdbc.queryForObject("SELECT COUNT(*) FROM "+table+" WHERE video_id=?",Long.class,copy),table);
   assertEquals(0,tx.execute(st->service.cleanRetiredVideoStorage(uid2)).get("removed"));
   // A cleanup ticket may not delete a path that has acquired another reference.
   jdbc.update("UPDATE video SET file_path=? WHERE id=?",copyPath,copy);
   assertEquals(1,tx.execute(st->service.cleanRetiredVideoStorage(uid)).get("blocked"));
   assertTrue(Files.exists(media.resolve(copyPath)));
   jdbc.update("UPDATE video SET file_path=? WHERE id=?",legacyPath,copy);
   assertEquals(1,tx.execute(st->service.cleanRetiredVideoStorage(uid)).get("removed"));
   assertFalse(Files.exists(media.resolve(copyPath)));assertEquals(3L,fileCount());
   assertEquals(0,tx.execute(st->service.cleanRetiredVideoStorage(uid)).get("removed"));
   var owner=service.user(uid);
   tx.executeWithoutResult(st->service.deleteVideo(legacy,owner));
   assertTrue(Files.exists(media.resolve(legacyPath)));
   for(String table:List.of("danmaku","favorite","watch_later","play_history","playlist_item"))assertEquals(1L,jdbc.queryForObject("SELECT COUNT(*) FROM "+table+" WHERE video_id=?",Long.class,copy),table);
   tx.executeWithoutResult(st->service.deleteVideo(copy,owner));
   assertFalse(Files.exists(media.resolve(legacyPath)));assertEquals(2L,fileCount());
   exercisePersistence(service,tx,jdbc,uid,uid2,category);
  }finally{start.countDown();pool.shutdownNow();}
 }

 private void exercisePersistence(LibraryServiceImpl service,TransactionTemplate tx,JdbcTemplate jdbc,long uid,long other,long category)throws Exception{
  long first=tx.execute(st->importUnchecked(service,uid,category,"service-lifecycle-one",7)).id;
  long second=tx.execute(st->importUnchecked(service,uid,category,"service-lifecycle-two",8)).id;
  service.favorite(uid,first,true);service.favorite(uid,first,true);
  service.watchLater(uid,first,true);
  service.history(uid,first,9.25,true);service.history(uid,first,12.5,false);
  var posted=service.postDanmaku(first,uid,1200,1,"#FFFFFF","service fixture");
  assertEquals(posted.id,service.danmaku(first).get(0).id);
  assertTrue(service.video(first,uid).favorite);assertTrue(service.video(first,uid).watchLater);
  assertEquals(12.5,service.video(first,uid).progress,0.0001);
  assertFalse(service.video(first,other).favorite);assertEquals(0,service.video(first,other).progress,0.0001);
  assertEquals(1L,service.video(first,uid).playCount);
  assertEquals(1L,jdbc.queryForObject("SELECT COUNT(*) FROM favorite WHERE user_id=? AND video_id=?",Long.class,uid,first));
  var playlist=service.createPlaylist(uid,"ci-service-lifecycle","synthetic fixture");
  assertEquals(2,tx.execute(st->service.addPlaylistVideos(playlist.id,uid,List.of(first,second,first))).get("added"));
  assertEquals(0,tx.execute(st->service.addPlaylistVideos(playlist.id,uid,List.of(first,second))).get("added"));
  tx.executeWithoutResult(st->service.reorderPlaylist(playlist.id,uid,List.of(second,first)));
  assertEquals(List.of(second,first),service.playlist(playlist.id,uid).items.stream().map(v->v.id).toList());
  assertThrows(cn.yingku.exception.AppException.class,()->service.playlist(playlist.id,other));
  assertThrows(cn.yingku.exception.AppException.class,()->tx.execute(st->service.addPlaylistVideos(playlist.id,other,List.of(first))));
  // Valid small PCM WAV, generated in memory; no external media or encoder required.
  var wav=java.nio.ByteBuffer.allocate(46).order(java.nio.ByteOrder.LITTLE_ENDIAN);
  wav.put("RIFF".getBytes(java.nio.charset.StandardCharsets.US_ASCII)).putInt(38);
  wav.put("WAVEfmt ".getBytes(java.nio.charset.StandardCharsets.US_ASCII)).putInt(16).putShort((short)1).putShort((short)1).putInt(8000).putInt(16000).putShort((short)2).putShort((short)16);
  wav.put("data".getBytes(java.nio.charset.StandardCharsets.US_ASCII)).putInt(2).putShort((short)0);
  var music=tx.execute(st->{try{return service.uploadMusic(uid,"ci-tone","fixture",new MockMultipartFile("file","tone.wav","audio/wav",wav.array()));}catch(java.io.IOException ex){throw new java.io.UncheckedIOException(ex);}});
  assertEquals("audio/wav",music.fileType);assertEquals(46L,music.fileSize);
  assertTrue(service.music(uid).stream().anyMatch(m->m.id.equals(music.id)&&m.mine));
  assertTrue(service.music(other).stream().anyMatch(m->m.id.equals(music.id)&&!m.mine));
  assertArrayEquals(wav.array(),Files.readAllBytes(media.resolve(music.filePath)));
  // Other account cannot modify/delete; rollback must retain the real audio bytes.
  assertThrows(cn.yingku.exception.AppException.class,()->tx.executeWithoutResult(st->service.deleteMusic(music.id,service.user(other))));
  tx.executeWithoutResult(st->{service.deleteMusic(music.id,service.user(uid));st.setRollbackOnly();});
  assertTrue(Files.exists(media.resolve(music.filePath)));assertEquals(music.id,service.musicTrack(music.id).id);
  tx.executeWithoutResult(st->service.deleteMusic(music.id,service.user(uid)));
  assertFalse(Files.exists(media.resolve(music.filePath)));
  assertThrows(cn.yingku.exception.AppException.class,()->service.musicTrack(music.id));
  tx.executeWithoutResult(st->service.deletePlaylist(playlist.id,uid));
  assertThrows(cn.yingku.exception.AppException.class,()->service.playlist(playlist.id,uid));
  assertEquals(first,service.video(first,uid).id.longValue());assertEquals(posted.id,service.danmaku(first).get(0).id);
  assertTrue(service.video(first,uid).favorite);
 }
 private Map<String,Object> backfill(LibraryServiceImpl service,long uid,long id){
  try{return service.backfillVideoFingerprint(uid,id);}catch(java.io.IOException e){throw new java.io.UncheckedIOException(e);}
 }
 private long fileCount()throws Exception{try(var files=Files.list(media.resolve("videos"))){return files.count();}}
 private MockMultipartFile file(String name,int value){return new MockMultipartFile("file",name+".mp4","video/mp4",new byte[]{0,0,0,16,'f','t','y','p','i','s','o','m',0,0,0,(byte)value});}
 private Video importUnchecked(LibraryServiceImpl service,long uid,long category,String title,int value){
  try{return service.importVideo(uid,title,category,file(title,value));}catch(java.io.IOException e){throw new java.io.UncheckedIOException(e);}
 }
}
