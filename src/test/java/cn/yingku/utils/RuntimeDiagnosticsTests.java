package cn.yingku.utils;

import cn.yingku.controller.DiagnosticsController;
import cn.yingku.entity.User;
import cn.yingku.exception.AppException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import com.fasterxml.jackson.databind.ObjectMapper;
import javax.sql.DataSource;
import java.lang.reflect.Proxy;
import java.nio.file.Path;
import java.sql.SQLException;
import java.util.Properties;
import java.util.Set;
import static org.junit.jupiter.api.Assertions.*;

class RuntimeDiagnosticsTests {
 @TempDir Path temp;
 @Test void complete(){RuntimeDiagnosticsFixture.complete();}
 @Test void partial(){RuntimeDiagnosticsFixture.partial();}
 @Test void unavailable(){RuntimeDiagnosticsFixture.unavailable();}
 @Test void filesystem()throws Exception{RuntimeDiagnosticsFixture.filesystem();}
 @Test void controllerRefusesAnonymousDisabledAndOrdinaryUsersBeforeAccessingDatabase(){
  var controller=new DiagnosticsController(null,null);
  var request=new MockHttpServletRequest();
  var response=new MockHttpServletResponse();
  assertEquals(401,assertThrows(AppException.class,()->controller.diagnostics(request,response)).status);
  var user=new User();user.enabled=true;user.role="USER";request.setAttribute("user",user);
  assertEquals(403,assertThrows(AppException.class,()->controller.diagnostics(request,response)).status);
  user.role="ADMIN";user.enabled=false;
  assertEquals(401,assertThrows(AppException.class,()->controller.diagnostics(request,response)).status);
  assertEquals("no-store",response.getHeader("Cache-Control"));
 }
 @Test void authenticatedReportHasOnlyAllowedFieldsEvenOnDatabaseFailure()throws Exception{
  String secret="private-credential-and-path";
  DataSource source=(DataSource)Proxy.newProxyInstance(DataSource.class.getClassLoader(),new Class<?>[]{DataSource.class},(p,m,a)->{throw new SQLException(secret);});
  Properties settings=new Properties();settings.setProperty("media.root",temp.resolve(secret).toString());
  var controller=new DiagnosticsController(source,new MediaStorage(settings));
  var request=new MockHttpServletRequest();var response=new MockHttpServletResponse();
  var user=new User();user.enabled=true;user.role="ADMIN";request.setAttribute("user",user);
  var report=controller.diagnostics(request,response);
  var json=new ObjectMapper().valueToTree(report);
  var keys=new java.util.HashSet<String>();json.fieldNames().forEachRemaining(keys::add);
  assertEquals(Set.of("databaseReachable","schemaChecksComplete","registrationGuardPresent","videoFingerprintPresent","sharedStoragePresent","enabledAnimeRules","pendingRetiredVideoFiles","cleanMode","mediaDirectoriesAppearWritable"),keys);
  assertFalse(report.databaseReachable());assertEquals(-1,report.enabledAnimeRules());assertFalse(json.toString().contains(secret));
  assertEquals("no-store",response.getHeader("Cache-Control"));
 }
}
