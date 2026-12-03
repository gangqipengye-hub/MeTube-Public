package cn.yingku.utils;

import javax.sql.DataSource;
import java.io.IOException;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.sql.*;
import java.util.List;

/** Bounded, read-only aggregate probes. No paths, credentials, SQL errors or names in the report. */
public final class RuntimeDiagnostics {
 private RuntimeDiagnostics() {}
 public record Report(boolean databaseReachable, boolean schemaChecksComplete,
     boolean registrationGuardPresent, boolean videoFingerprintPresent, boolean sharedStoragePresent,
     long enabledAnimeRules, long pendingRetiredVideoFiles, boolean cleanMode,
     boolean mediaDirectoriesAppearWritable) {}
 private static final long UNAVAILABLE=-1;
 private static long count(Connection connection,String query){
  try(Statement statement=connection.createStatement()){
   statement.setQueryTimeout(3);
   try(ResultSet result=statement.executeQuery(query)){
    if(!result.next())return UNAVAILABLE;
    long value=result.getLong(1);
    return result.wasNull()||value<0||result.next()?UNAVAILABLE:value;
   }
  }catch(SQLException|RuntimeException unavailable){return UNAVAILABLE;}
 }
 public static Report inspect(DataSource source,boolean cleanMode,boolean mediaWritable){
  boolean reachable=false;
  long registration=UNAVAILABLE,fingerprint=UNAVAILABLE,shared=UNAVAILABLE,rules=UNAVAILABLE,retired=UNAVAILABLE;
  try(Connection connection=source.getConnection()){
   reachable=count(connection,"SELECT 1")==1;
   if(reachable){
    registration=count(connection,"SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='registration_guard'");
    fingerprint=count(connection,"SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='video' AND COLUMN_NAME='content_sha256'");
    shared=count(connection,"SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('video_storage_guard','video_storage_retired')");
    rules=count(connection,"SELECT COUNT(*) FROM anime_rule WHERE enabled=TRUE");
    retired=count(connection,"SELECT COUNT(*) FROM video_storage_retired");
   }
  }catch(SQLException|RuntimeException unavailable){/* Never include a driver exception or connection details. */}
  return new Report(reachable,registration>=0&&fingerprint>=0&&shared>=0,registration==1,fingerprint==1,shared==2,rules,retired,cleanMode,mediaWritable);
 }
 /** Advisory only: no file is created and no filesystem enumeration is performed. */
 public static boolean directoriesAppearWritable(Path root){
  try{
   Path base=root.toAbsolutePath().normalize();
   for(Path p=base;p!=null;p=p.getParent())if(!realDirectory(p))return false;
   for(Path p:List.of(base,base.resolve("videos"),base.resolve("covers"),base.resolve("music")))
    if(!realDirectory(p)||!Files.isWritable(p))return false;
   return true;
  }catch(IOException|RuntimeException unavailable){return false;}
 }
 private static boolean realDirectory(Path path)throws IOException{
  BasicFileAttributes a=Files.readAttributes(path,BasicFileAttributes.class,LinkOption.NOFOLLOW_LINKS);
  return a.isDirectory()&&!a.isSymbolicLink()&&!a.isOther()&&path.toRealPath(LinkOption.NOFOLLOW_LINKS).equals(path.toRealPath());
 }
}
