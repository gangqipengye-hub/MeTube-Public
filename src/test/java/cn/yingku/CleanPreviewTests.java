package cn.yingku;
import cn.yingku.config.CleanPreview;
import cn.yingku.anime.AnimeService;
import cn.yingku.mapper.AnimeMapper;
import cn.yingku.exception.AppException;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import java.util.*;
import java.lang.reflect.Proxy;
import static org.junit.jupiter.api.Assertions.*;

class CleanPreviewTests {
 @Test void cleanProfileServesOriginalPlaceholdersEvenWithoutFilesAndBlocksBundledAudio()throws Exception{
  var filter=new CleanPreview.AssetFilter(true);
  for(String path:List.of("/static/images/metube/entry/missing.jpg","/static/images/logo.svg","/static/images/cover.svg")){
   var req=new MockHttpServletRequest("GET",path);req.setServletPath(path);
   var res=new MockHttpServletResponse();
   filter.doFilter(req,res,(a,b)->fail("must not access unreviewed static files"));
   assertEquals(200,res.getStatus());assertEquals("image/svg+xml",res.getContentType());assertTrue(res.getContentAsString().contains("<svg"));assertEquals("no-store",res.getHeader("Cache-Control"));
  }
  var req=new MockHttpServletRequest("GET","/static/audio/login-bgm.mp3");req.setServletPath("/static/audio/login-bgm.mp3");var res=new MockHttpServletResponse();
  filter.doFilter(req,res,(a,b)->fail("audio must be blocked"));assertEquals(404,res.getStatus());
  req.setServletPath("/api/music/7/stream");var passed=new boolean[1];filter.doFilter(req,res,(a,b)->passed[0]=true);assertTrue(passed[0]);
  passed[0]=false;req.setServletPath("/static/images/metube/private.jpg");new CleanPreview.AssetFilter(false).doFilter(req,res,(a,b)->passed[0]=true);assertTrue(passed[0]);
 }
 @Test void cleanProfileDoesNotSeedOrRestoreBundledRules() {
  String prior=System.getProperty("yingku.cleanMode");
  try{
   System.setProperty("yingku.cleanMode","true");
   AnimeMapper mapper=(AnimeMapper)Proxy.newProxyInstance(getClass().getClassLoader(),new Class[]{AnimeMapper.class},(proxy,method,args)->{
    if(method.getName().equals("rules"))return List.of();
    throw new AssertionError("Unexpected call "+method.getName());
   });
   var service=new AnimeService(mapper,null,null,null);
   assertEquals(List.of(),service.rulesWithDefaults(1L));assertThrows(AppException.class,()->service.restoreDefaults(1L));
  }finally{if(prior==null)System.clearProperty("yingku.cleanMode");else System.setProperty("yingku.cleanMode",prior);}
 }
}
