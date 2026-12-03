package cn.yingku;

import cn.yingku.controller.StreamController;
import cn.yingku.entity.User;
import cn.yingku.entity.Video;
import cn.yingku.exception.AppException;
import cn.yingku.service.LibraryService;
import cn.yingku.utils.MediaStorage;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import java.lang.reflect.Proxy;
import java.nio.file.*;
import java.util.Properties;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

class PrivateMediaCacheTests {
 @TempDir Path temp;
 @Test void stableCoverUrlNeverCachesReplacementMissingFileOrFallback() throws Exception {
  Properties settings=new Properties();settings.setProperty("media.root",temp.toString());
  MediaStorage storage=new MediaStorage(settings);
  Video video=new Video();video.id=1L;video.userId=7L;
  LibraryService service=(LibraryService)Proxy.newProxyInstance(LibraryService.class.getClassLoader(),new Class<?>[]{LibraryService.class},(proxy,method,args)->{
   if(method.getName().equals("video"))return video;
   throw new UnsupportedOperationException(method.getName());
  });
  StreamController controller=new StreamController(service,storage);
  MockHttpServletRequest request=new MockHttpServletRequest("GET","/yingku/api/videos/1/cover");request.setContextPath("/yingku");
  User user=new User();user.id=7L;request.setAttribute("user",user);
  for(byte[] bytes:new byte[][]{{1,2,3},{4,5,6}}){
   video.coverPath="covers/"+UUID.randomUUID()+".png";Files.write(temp.resolve(video.coverPath),bytes);
   MockHttpServletResponse response=new MockHttpServletResponse();controller.cover(1L,request,response);
   assertEquals("private, no-store",response.getHeader("Cache-Control"));assertEquals("image/png",response.getContentType());assertArrayEquals(bytes,response.getContentAsByteArray());
  }
  Files.delete(temp.resolve(video.coverPath));
  MockHttpServletResponse missing=new MockHttpServletResponse();
  assertEquals(404,assertThrows(AppException.class,()->controller.cover(1L,request,missing)).status);
  assertEquals("private, no-store",missing.getHeader("Cache-Control"));
  video.coverPath=null;
  MockHttpServletResponse fallback=new MockHttpServletResponse();controller.cover(1L,request,fallback);
  assertEquals(302,fallback.getStatus());assertEquals("/yingku/static/images/cover.svg",fallback.getRedirectedUrl());assertEquals("private, no-store",fallback.getHeader("Cache-Control"));
 }
}
