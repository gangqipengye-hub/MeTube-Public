package cn.yingku;
import cn.yingku.entity.MediaSearchHit;
import cn.yingku.exception.AppException;
import cn.yingku.mapper.LibraryMapper;
import cn.yingku.service.impl.LibraryServiceImpl;
import java.lang.reflect.Proxy;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class MediaSearchTests {
 @Test void queryIsEscapedBoundedAndPartitionedByKind(){
  List<Map<String,Object>> calls=new ArrayList<>();
  var mapper=(LibraryMapper)Proxy.newProxyInstance(getClass().getClassLoader(),new Class<?>[]{LibraryMapper.class},(proxy,method,args)->{
   if(!method.getName().equals("searchMedia"))throw new AssertionError(method.getName());
   var filter=(Map<String,Object>)args[0];calls.add(new HashMap<>(filter));
   return Collections.nCopies((Integer)filter.get("limit"),new MediaSearchHit());
  });
  var service=new LibraryServiceImpl(mapper,null);
  var result=service.searchMedia(42,"  a%_!  ","all",1);
  assertEquals(5,calls.size());
  for(var filter:calls){assertEquals(42L,filter.get("uid"));assertEquals("a!%!_!!",filter.get("keyword"));assertEquals(9,filter.get("limit"));assertEquals(0,filter.get("offset"));}
  var groups=(List<Map<String,Object>>)result.get("groups");
  assertEquals(8,((List<?>)groups.get(0).get("items")).size());assertEquals(true,groups.get(0).get("hasMore"));
  calls.clear();service.searchMedia(42,"x","playlist",2);
  assertEquals(1,calls.size());assertEquals(25,calls.get(0).get("limit"));assertEquals(24,calls.get(0).get("offset"));assertEquals("playlist",calls.get(0).get("kind"));
  calls.clear();assertEquals(List.of(),service.searchMedia(42,"   ","all",1).get("groups"));assertTrue(calls.isEmpty());
  assertThrows(AppException.class,()->service.searchMedia(42,"x","unknown",1));
  assertThrows(AppException.class,()->service.searchMedia(42,"x","all",2));
  assertThrows(AppException.class,()->service.searchMedia(42,"x".repeat(121),"video",1));
 }
}
