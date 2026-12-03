package cn.yingku;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;

/** Dependency-free fixtures; the JUnit wrapper executes the same assertions. */
public final class DesktopDiagnosticsFixture {
 private record Result(int code,String output){}
 private static final String SECRET="d".repeat(48);
 private static void check(boolean value,String label){if(!value)throw new AssertionError(label);}
 private static void file(Path path,String text)throws IOException{Files.createDirectories(path.getParent());Files.writeString(path,text);}
 private static Path image(Path root)throws IOException{
  Path image=root.resolve("MeTube \u6d4b\u8bd5");
  for(String name:List.of("MeTube.exe","runtime/bin/java.exe","app/yingku.jar","app/mysql/bin/mysqld.exe","app/mysql/bin/mysql.exe","app/webapp/static/index.html","app/database/database.sql"))file(image.resolve(name),"synthetic image");
  return image;
 }
 private static Result run(Path image,String...args){
  var bytes=new ByteArrayOutputStream();int code;
  try(var out=new PrintStream(bytes,true,StandardCharsets.UTF_8)){code=DesktopDiagnostics.run(args,image,Map.of(),null,null,out);}
  String output=bytes.toString(StandardCharsets.UTF_8);
  check(!output.contains(SECRET)&&!output.contains(image.getParent().toString())&&!output.contains("private-filename"),"diagnostic leaked private data");
  return new Result(code,output);
 }
 private static Map<String,String> snapshot(Path root)throws Exception{
  var result=new TreeMap<String,String>();
  try(var files=Files.walk(root)){for(Path p:files.toList()){
   String value=Files.isSymbolicLink(p)?"link":Files.isDirectory(p)?"directory":HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(p)));
   result.put(root.relativize(p).toString(),value);
  }}return result;
 }
 private interface Work{void run(Path root)throws Exception;}
 private static void isolated(Work work)throws Exception{
  Path root=Files.createTempDirectory("metube-diagnostics-").toRealPath();
  try{work.run(root);}finally{try(var files=Files.walk(root)){for(Path p:files.sorted(Comparator.reverseOrder()).toList())Files.delete(p);}}
 }
 private static String state(String accounts,int port){return "accounts="+accounts+"\nroot\\ password="+SECRET+"\napp\\ password="+"e".repeat(48)+"\ndb.port="+port+"\n";}
 static void freshAndIncompleteImage()throws Exception{isolated(root->{
  Path image=image(root),data=root.resolve("absent library");var before=snapshot(root);
  Result result=run(image,"inspect",data.toString());check(result.output.contains("FRESH_OR_ABSENT")&&result.output.contains("PACKAGE_FILES_PRESENT"),"fresh preflight");
  check(before.equals(snapshot(root)),"fresh diagnostic wrote files");
  Files.delete(image.resolve("app/mysql/bin/mysql.exe"));result=run(image,"inspect",data.toString());check(result.code==1&&result.output.contains("PACKAGE_INCOMPLETE"),"incomplete image");
 });}
 static void partialStateAndSavedPort()throws Exception{isolated(root->{
  Path image=image(root),data=root.resolve("private library");
  try(var occupied=new ServerSocket(0,1,InetAddress.getByName("127.0.0.1"))){
   file(data.resolve("desktop.properties"),state("pending",occupied.getLocalPort()));file(data.resolve("mysql/data/ibdata1"),"partial");
   var before=snapshot(root);Result result=run(image,"inspect",data.toString());
   check(result.code==1&&result.output.contains("DATABASE_STATE_INCOMPLETE")&&result.output.contains("DATABASE_PORT_UNAVAILABLE: "+occupied.getLocalPort()),"partial database and occupied port");
   check(before.equals(snapshot(root))&&!occupied.isClosed(),"diagnostic changed library or listener");
  }
 });}
 static void configuredAndPendingState()throws Exception{isolated(root->{
  Path image=image(root),data=root.resolve("library");
  Files.createDirectories(data.resolve("mysql/data/mysql"));for(String folder:List.of("videos","music","covers"))Files.createDirectories(data.resolve("media/"+folder));
  file(data.resolve("desktop.properties"),state("applied",3307));file(data.resolve(OfflineBackup.CLEAN_MARKER),OfflineBackup.CLEAN_VALUE);
  var before=snapshot(root);Result result=run(image,"inspect",data.toString());
  check(result.output.contains("DATABASE_STATE_PRESENT")&&result.output.contains("CLEAN_MARKER_PRESENT"),"configured layout");check(before.equals(snapshot(root)),"configured diagnostic changed files");
  file(data.resolve("desktop.properties"),state("pending",3307));result=run(image,"inspect",data.toString());check(result.code==1&&result.output.contains("DATABASE_SETUP_PENDING"),"pending state");
  file(data.resolve("desktop.properties"),"accounts=applied\nroot\\ password="+SECRET);result=run(image,"inspect",data.toString());check(result.code==1&&result.output.contains("DATABASE_STATE_INCOMPLETE"),"inconsistent credentials");
 });}
 static void mediaPresenceAndTraversal()throws Exception{isolated(root->{
  Path image=image(root),data=root.resolve("library");file(data.resolve("media/videos/private-filename.mp4"),"media");
  var before=snapshot(root);check(run(image,"media",data.toString(),"videos/private-filename.mp4").code==0,"present media");
  Result absent=run(image,"media",data.toString(),"music/private-filename.mp3");check(absent.code==1&&absent.output.contains("MEDIA_UNAVAILABLE"),"missing media");
  for(String unsafe:List.of("../private-filename.mp4","videos/../private-filename.mp4","videos/..","videos/a:b","videos/a\\b","/videos/a","videos/NUL.mp4","videos/foo. ","videos/foo."))check(run(image,"media",data.toString(),unsafe).code==2,"unsafe relative media");
  check(before.equals(snapshot(root)),"media diagnostic changed files");
 });}
 static void backupVerificationAndTamper()throws Exception{isolated(root->{
  Path image=image(root),data=root.resolve("library"),backup=root.resolve("private backup");
  file(data.resolve("desktop.properties"),state("applied",3307));file(data.resolve("mysql/client.ini"),SECRET);file(data.resolve("mysql/data/mysql/meta"),"fixture");file(data.resolve("media/videos/private-filename.mp4"),"media");file(data.resolve(OfflineBackup.CLEAN_MARKER),OfflineBackup.CLEAN_VALUE);
  OfflineBackup.create(data,backup);var before=snapshot(root);
  check(run(image,"backup",backup.toString()).code==0,"actual backup hash validation");check(run(image,"inspect",backup.toString()).output.contains("BACKUP_DIRECTORY"),"backup not treated as live data");check(before.equals(snapshot(root)),"backup diagnostic changed bytes");
  file(backup.resolve("media/videos/private-filename.mp4"),"tampered");before=snapshot(root);Result result=run(image,"backup",backup.toString());check(result.code==1&&result.output.contains("BACKUP_REFUSED"),"tamper detection");check(before.equals(snapshot(root)),"invalid backup was modified");
 });}
 static void invalidStateAndExistingMedia()throws Exception{isolated(root->{
  Path image=image(root),data=root.resolve("library");file(data.resolve("media/videos/private-filename.mp4"),"keep");
  check(run(image,"inspect",data.toString()).output.contains("DATABASE_STATE_INCOMPLETE"),"existing media without state not fresh");
  file(data.resolve("desktop.properties"),SECRET.repeat(1500));var before=snapshot(root);Result r=run(image,"inspect",data.toString());check(r.code==1&&r.output.contains("LIBRARY_UNAVAILABLE"),"bounded state read");check(before.equals(snapshot(root)),"oversized file changed");
  check(run(image,"unknown").code==2,"bad command");
 });}
 static void linkedMediaRefused()throws Exception{isolated(root->{
  Path image=image(root),data=root.resolve("library"),external=root.resolve("outside");file(external.resolve("private-filename.mp4"),"private");Files.createDirectories(data.resolve("media"));
  try{Files.createSymbolicLink(data.resolve("media/videos"),external);}catch(UnsupportedOperationException|FileSystemException unavailable){System.out.println("SKIP symlink fixture: host permission");return;}
  var before=snapshot(root);Result r=run(image,"media",data.toString(),"videos/private-filename.mp4");check(r.code==1&&!r.output.contains("MEDIA_PRESENT"),"linked media refused");check(before.equals(snapshot(root)),"linked fixture changed");
 });}
 public static void main(String[] args)throws Exception{
  freshAndIncompleteImage();System.out.println("PASS fresh and incomplete image");partialStateAndSavedPort();System.out.println("PASS partial database and occupied port");configuredAndPendingState();System.out.println("PASS configured and pending state");mediaPresenceAndTraversal();System.out.println("PASS media presence and traversal");backupVerificationAndTamper();System.out.println("PASS backup verify and tamper");invalidStateAndExistingMedia();System.out.println("PASS bounded state and existing media");linkedMediaRefused();System.out.println("PASS linked media fixture (see skip if applicable)");
 }
}
