package cn.yingku;

import cn.yingku.config.AppConfig;
import cn.yingku.entity.User;
import cn.yingku.mapper.LibraryMapper;
import cn.yingku.service.impl.LibraryServiceImpl;
import org.junit.jupiter.api.Test;
import org.mybatis.spring.SqlSessionTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.*;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;

/** Only invoked explicitly by the isolated MySQL CI job; never deletes existing data. */
class RegistrationMysqlIT {
 @Test void concurrentFirstRegistrationElectsExactlyOneOwner() throws Exception {
  String url=System.getenv("METUBE_REGISTRATION_TEST_URL");
  String username=System.getenv("METUBE_REGISTRATION_TEST_USER");
  String password=System.getenv("METUBE_REGISTRATION_TEST_PASSWORD");
  assertNotNull(url,"Supply a dedicated empty MySQL test database");
  assertNotNull(username);assertNotNull(password);
  var ds=new DriverManagerDataSource(url,username,password);
  var jdbc=new JdbcTemplate(ds);
  assertEquals(0L,jdbc.queryForObject("SELECT COUNT(*) FROM `user`",Long.class),"Refuse to run against a populated library");
  assertEquals(1L,jdbc.queryForObject("SELECT COUNT(*) FROM registration_guard WHERE id=1",Long.class));
  var mapper=new SqlSessionTemplate(new AppConfig().sqlSessionFactory(ds)).getMapper(LibraryMapper.class);
  var service=new LibraryServiceImpl(mapper,null);
  assertTrue(service.needsSetup());
  var tx=new TransactionTemplate(new DataSourceTransactionManager(ds));
  tx.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
  int workers=6;
  var ready=new CountDownLatch(workers);
  var start=new CountDownLatch(1);
  var pool=Executors.newFixedThreadPool(workers);
  try {
   List<Future<User>> futures=new ArrayList<>();
   for(int i=0;i<workers;i++){
    final int n=i;
    futures.add(pool.submit(()->{
     ready.countDown();
     if(!start.await(15,TimeUnit.SECONDS))throw new TimeoutException("Start barrier timed out");
     return tx.execute(status->service.register("ci_owner_"+n,"ci-fixture-password-"+n));
    }));
   }
   assertTrue(ready.await(15,TimeUnit.SECONDS));start.countDown();
   List<User> users=new ArrayList<>();
   for(var future:futures)users.add(future.get(45,TimeUnit.SECONDS));
   assertEquals(1L,users.stream().filter(u->"ADMIN".equals(u.role)).count());
   assertEquals(5L,users.stream().filter(u->"USER".equals(u.role)).count());
   assertEquals(1L,jdbc.queryForObject("SELECT COUNT(*) FROM `user` WHERE role='ADMIN'",Long.class));
   assertFalse(service.needsSetup());
   assertEquals("USER",tx.execute(status->service.register("ci_later_user","ci-fixture-password")).role);
   assertEquals(7L,jdbc.queryForObject("SELECT COUNT(*) FROM `user`",Long.class));
  } finally {start.countDown();pool.shutdownNow();}
 }
}
