package cn.yingku;

import cn.yingku.utils.MediaStorage;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockMultipartFile;
import java.nio.file.*;
import java.util.Properties;
import static org.junit.jupiter.api.Assertions.*;

class VideoFingerprintTests {
 @TempDir Path media;
 @Test void existingVideoMatchesUploadFingerprintAndDoesNotChangeBytes()throws Exception{
  var props=new Properties();props.setProperty("media.root",media.toString());
  var storage=new MediaStorage(props);
  byte[] bytes={0,0,0,16,'f','t','y','p','i','s','o','m',0,0,0,1};
  var saved=storage.store(new MockMultipartFile("file","sample.mp4","video/mp4",bytes),false);
  assertEquals(saved.sha256(),storage.fingerprintVideo(saved.path(),saved.size()));
  assertArrayEquals(bytes,Files.readAllBytes(storage.resolve(saved.path())));
  assertThrows(java.io.IOException.class,()->storage.fingerprintVideo(saved.path(),saved.size()+1));
  assertThrows(java.io.IOException.class,()->storage.fingerprintVideo("../sample.mp4",saved.size()));
 }
}
