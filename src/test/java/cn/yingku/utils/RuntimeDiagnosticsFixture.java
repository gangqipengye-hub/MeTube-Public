package cn.yingku.utils;

import javax.sql.DataSource;
import java.lang.reflect.*;
import java.nio.file.*;
import java.sql.*;
import java.util.*;

public final class RuntimeDiagnosticsFixture {
 private static void check(boolean value,String message){if(!value)throw new AssertionError(message);}
 private static <T> T proxy(Class<T> type,InvocationHandler h){return type.cast(Proxy.newProxyInstance(type.getClassLoader(),new Class<?>[]{type},h));}
 private static final String SECRET="private-path-and-password";
 private static final List<String> SQL=List.of("SELECT 1","SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='registration_guard'","SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='video' AND COLUMN_NAME='content_sha256'","SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('video_storage_guard','video_storage_retired')","SELECT COUNT(*) FROM anime_rule WHERE enabled=TRUE","SELECT COUNT(*) FROM video_storage_retired");
 private static final class Db {
  final Map<String,Long> values=new HashMap<>();final List<String> queries=new ArrayList<>();int statementCloses,resultCloses,connectionCloses,timeouts;boolean failConnect;
  Db(){for(int i=0;i<SQL.size();i++)values.put(SQL.get(i),new long[]{1,1,1,2,7,3}[i]);}
  DataSource source(){return proxy(DataSource.class,(p,m,a)->{
   if(!m.getName().equals("getConnection"))throw new AssertionError("unexpected data source call");
   if(failConnect)throw new SQLException(SECRET);
   return proxy(Connection.class,(c,n,b)->switch(n.getName()){
    case "createStatement" -> statement();case "close" -> {connectionCloses++;yield null;}
    default -> throw new AssertionError("unexpected connection call: "+n.getName());
   });
  });}
  Statement statement(){return proxy(Statement.class,(p,m,a)->switch(m.getName()){
   case "setQueryTimeout" -> {check((int)a[0]==3,"timeout");timeouts++;yield null;}
   case "executeQuery" -> {String sql=(String)a[0];check(SQL.contains(sql),"non-allowlisted query");queries.add(sql);if(!values.containsKey(sql))throw new SQLException(SECRET);yield result(values.get(sql));}
   case "close" -> {statementCloses++;yield null;}
   default -> throw new AssertionError("unexpected statement call: "+m.getName());
  });}
  ResultSet result(Long value){int[] rows={0};return proxy(ResultSet.class,(p,m,a)->switch(m.getName()){
   case "next" -> ++rows[0]==1;case "getLong" -> value==null?0L:value;case "wasNull" -> value==null;
   case "close" -> {resultCloses++;yield null;}
   default -> throw new AssertionError("unexpected result call: "+m.getName());
  });}
 }
 public static void complete() {
  Db db=new Db();var r=RuntimeDiagnostics.inspect(db.source(),true,true);
  check(r.equals(new RuntimeDiagnostics.Report(true,true,true,true,true,7,3,true,true)),"exact aggregate report");
  check(db.queries.equals(SQL)&&db.timeouts==6&&db.statementCloses==6&&db.resultCloses==6&&db.connectionCloses==1,"bounded closed SELECTs only");
 }
 public static void partial() {
  Db db=new Db();db.values.remove(SQL.get(2));db.values.put(SQL.get(3),1L);db.values.put(SQL.get(4),null);
  var r=RuntimeDiagnostics.inspect(db.source(),false,false);
  check(r.databaseReachable()&&!r.schemaChecksComplete()&&r.registrationGuardPresent()&&!r.videoFingerprintPresent()&&!r.sharedStoragePresent()&&r.enabledAnimeRules()==-1&&r.pendingRetiredVideoFiles()==3&&!r.toString().contains(SECRET),"partial unavailable vs absent");
  check(db.statementCloses==6&&db.resultCloses==5&&db.connectionCloses==1,"resources released after SQL failure");
 }
 public static void unavailable(){
  Db db=new Db();db.failConnect=true;var r=RuntimeDiagnostics.inspect(db.source(),true,false);
  check(!r.databaseReachable()&&!r.schemaChecksComplete()&&r.enabledAnimeRules()==-1&&r.pendingRetiredVideoFiles()==-1&&db.queries.isEmpty()&&!r.toString().contains(SECRET),"redacted connection failure");
  Db invalid=new Db();invalid.values.put(SQL.get(0),0L);r=RuntimeDiagnostics.inspect(invalid.source(),false,true);check(!r.databaseReachable()&&invalid.queries.size()==1,"failed ping avoids count queries");
 }
 public static void filesystem()throws Exception{
  Path temp=Files.createTempDirectory("metube-runtime-check-").toRealPath();
  try{
   Path root=temp.resolve(SECRET);Files.createDirectory(root);check(!RuntimeDiagnostics.directoriesAppearWritable(root),"missing child not writable");
   for(String folder:List.of("videos","covers","music"))Files.createDirectory(root.resolve(folder));
   check(RuntimeDiagnostics.directoriesAppearWritable(root),"normal directories");
   try(var entries=Files.walk(root)){check(entries.count()==4,"no write probe or created file");}
   Files.delete(root.resolve("music"));Files.writeString(root.resolve("music"),SECRET);check(!RuntimeDiagnostics.directoriesAppearWritable(root),"file instead of directory");Files.delete(root.resolve("music"));
   Path external=Files.createDirectory(temp.resolve("outside"));
   try{Files.createSymbolicLink(root.resolve("music"),external);}catch(UnsupportedOperationException|FileSystemException denied){System.out.println("SKIP symlink fixture: host permission");return;}
   check(!RuntimeDiagnostics.directoriesAppearWritable(root),"linked directory refused");
  }finally{try(var entries=Files.walk(temp)){for(Path p:entries.sorted(Comparator.reverseOrder()).toList())Files.delete(p);}}
 }
 public static void main(String[] args)throws Exception{complete();System.out.println("PASS aggregate counts and closed read-only queries");partial();System.out.println("PASS partial query failure and schema uncertainty");unavailable();System.out.println("PASS connection failure redaction");filesystem();System.out.println("PASS advisory filesystem checks");}
}
