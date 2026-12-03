package cn.yingku;
import cn.yingku.config.AppConfig;
import cn.yingku.entity.MediaSearchHit;
import cn.yingku.mapper.LibraryMapper;
import cn.yingku.service.impl.LibraryServiceImpl;
import org.junit.jupiter.api.Test;
import org.mybatis.spring.SqlSessionTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class MediaSearchMysqlIT {
 @Test void matchesLocalMetadataAndNeverReturnsOtherAccountsPrivateCollections()throws Exception{
  String url=System.getenv("METUBE_REGISTRATION_TEST_URL"),user=System.getenv("METUBE_REGISTRATION_TEST_USER"),password=System.getenv("METUBE_REGISTRATION_TEST_PASSWORD");
  assertNotNull(url);assertNotNull(user);assertNotNull(password);
  var ds=new DriverManagerDataSource(url,user,password);var jdbc=new JdbcTemplate(ds);
  long owner=jdbc.queryForObject("SELECT MIN(id) FROM `user`",Long.class);
  long other=jdbc.queryForObject("SELECT MAX(id) FROM `user`",Long.class);assertNotEquals(owner,other);
  String tag="ci-search-"+UUID.randomUUID().toString().substring(0,8);
  jdbc.update("INSERT INTO category(name) VALUES (?)",tag);
  long cat=jdbc.queryForObject("SELECT id FROM category WHERE name=?",Long.class,tag);
  jdbc.update("INSERT INTO video(user_id,category_id,title,file_name,file_path,file_size,file_type) VALUES (?,?,?,?,?,16,'video/mp4')",owner,cat,tag+"-video","a.mp4",tag+".mp4");
  jdbc.update("INSERT INTO music(user_id,title,artist,file_name,file_path,file_size,file_type) VALUES (?,?,?,?,?,16,'audio/mpeg')",owner,"Song",tag+"-artist","a.mp3",tag+".mp3");
  for(long uid:List.of(owner,other)){
   jdbc.update("INSERT INTO playlist(user_id,name) VALUES (?,?)",uid,tag+"-"+uid);
   jdbc.update("INSERT INTO anime_rule(user_id,name) VALUES (?,?)",uid,tag+"-rule");
   long rule=jdbc.queryForObject("SELECT id FROM anime_rule WHERE user_id=? AND name=?",Long.class,uid,tag+"-rule");
   jdbc.update("INSERT INTO anime_series(user_id,rule_id,source_key,title,source_url) VALUES (?,?,? ,?,?)",uid,rule,"a".repeat(64),tag+"-"+uid,"https://example.invalid/");
  }
  var mapper=new SqlSessionTemplate(new AppConfig().sqlSessionFactory(ds)).getMapper(LibraryMapper.class);
  var service=new LibraryServiceImpl(mapper,null);
  var result=service.searchMedia(owner,tag,"all",1);
  var groups=(List<Map<String,Object>>)result.get("groups");
  assertEquals(5,groups.size());
  for(var group:groups){
   var hits=(List<MediaSearchHit>)group.get("items");
   assertEquals(1,hits.size(),group.get("kind").toString());
   if(Set.of("anime","playlist").contains(group.get("kind")))assertEquals(tag+"-"+owner,hits.get(0).title);
  }
  var escaped=(List<Map<String,Object>>)service.searchMedia(owner,"%","video",1).get("groups");
  assertTrue(((List<?>)escaped.get(0).get("items")).isEmpty());
 }
}
