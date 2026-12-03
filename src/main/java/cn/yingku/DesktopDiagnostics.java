package cn.yingku;

import java.io.*;
import java.net.*;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.*;

/** Read-only local preflight. Never starts services, creates files, prints paths or reads logs. */
public final class DesktopDiagnostics {
 private enum Kind { MISSING, DIRECTORY, FILE }
 private DesktopDiagnostics() {}
 public static void main(String[] args) {
  int code;
  try {
   Path image=Path.of(DesktopDiagnostics.class.getProtectionDomain().getCodeSource().getLocation().toURI()).getParent().getParent();
   code=run(args,image,System.getenv(),System.getProperty("java.io.tmpdir"),System.getProperty("yingku.data"),System.out);
  } catch(Exception failure) { System.out.println("DIAGNOSTIC_UNAVAILABLE: Check the complete extracted package and try again."); code=1; }
  System.exit(code);
 }
 static int run(String[] args,Path image,Map<String,String> env,String temp,String override,PrintStream out) {
  try {
   String mode=args.length==0?"inspect":args[0];
   if(mode.equals("backup")&&args.length==2){
    try { OfflineBackup.verify(Path.of(args[1])); out.println("BACKUP_VERIFIED: Manifest and backup bytes match; not a restore test."); return 0; }
    catch(Exception refused){out.println("BACKUP_REFUSED: Preserve the backup; use another verified copy or seek help. Do not repair the manifest manually.");return 1;}
   }
   if(mode.equals("media")&&args.length==3)return media(Path.of(args[1]),args[2],out);
   if(!mode.equals("inspect")||args.length>2){out.println("Usage: Diagnose-MeTube.cmd [inspect [data-directory] | media <data-directory> <managed-relative-file> | backup <backup-directory>]");return 2;}
   boolean ok=true;
   for(String file:List.of("MeTube.exe","runtime/bin/java.exe","app/yingku.jar","app/mysql/bin/mysqld.exe","app/mysql/bin/mysql.exe","app/webapp/static/index.html","app/database/database.sql")){
    if(kind(image.resolve(file))!=Kind.FILE){ok=false;break;}
   }
   out.println(ok?"PACKAGE_FILES_PRESENT: Required files exist; not an authenticity check.":"PACKAGE_INCOMPLETE: Extract the entire verified ZIP again into a new folder.");
   out.println("READ_ONLY: No service starts, writes, repairs or database login. Port observations do not identify an owner.");
   var candidates=new LinkedHashMap<String,Path>();
   if(args.length==2)candidates.put("EXPLICIT",Path.of(args[1]));
   else {
    String selected=override!=null?override:env.get("METUBE_DATA_DIR");
    if(selected!=null&&!selected.isBlank())candidates.put("OVERRIDE",Path.of(selected));
    else {
     String local=env.get("LOCALAPPDATA");
     if(local!=null&&!local.isBlank())candidates.put("LOCALAPPDATA",Path.of(local,"MeTube","data"));
     candidates.put("PORTABLE",image.resolve("data"));
     if(temp!=null&&!temp.isBlank())candidates.put("TEMP",Path.of(temp,"MeTube","data"));
    }
   }
   for(var entry:candidates.entrySet()){
    out.println("CANDIDATE: "+entry.getKey()+" (not a confirmed active library)");
    try { if(!inspect(image,entry.getValue(),out))ok=false; }
    catch(Exception refused){out.println("LIBRARY_UNAVAILABLE: Preserve the directory; check access and links. Do not initialize or delete it.");ok=false;}
   }
   return ok?0:1;
  } catch(Exception refused){out.println("DIAGNOSTIC_UNAVAILABLE: Check arguments and access. No private details are included.");return 1;}
 }
 private static Kind kind(Path path)throws IOException {
  Path absolute=path.toAbsolutePath().normalize();
  // Check every existing ancestor before reading a child; refuse special or linked entries.
  var parts=new ArrayList<Path>();for(Path p=absolute;p!=null;p=p.getParent())parts.add(p);
  Collections.reverse(parts);
  for(Path p:parts){
   BasicFileAttributes a;
   try { a=Files.readAttributes(p,BasicFileAttributes.class,LinkOption.NOFOLLOW_LINKS); }
   catch(NoSuchFileException missing){return Kind.MISSING;}
   if(a.isSymbolicLink()||a.isOther()||!p.toRealPath(LinkOption.NOFOLLOW_LINKS).equals(p.toRealPath()))throw new IOException("Linked entry");
   if(!p.equals(absolute)&&!a.isDirectory())throw new IOException("Non-directory ancestor");
   if(p.equals(absolute)){
    if(a.isDirectory())return Kind.DIRECTORY;
    if(a.isRegularFile())return Kind.FILE;
    throw new IOException("Special entry");
   }
  }
  throw new IOException("Unknown entry");
 }
 private static byte[] readSmall(Path file,int limit)throws IOException {
  if(kind(file)!=Kind.FILE)throw new IOException("Not a regular file");
  try(var in=Files.newInputStream(file,LinkOption.NOFOLLOW_LINKS)){
   byte[] bytes=in.readNBytes(limit+1);if(bytes.length>limit)throw new IOException("Oversized input");return bytes;
  }
 }
 private static boolean inspect(Path image,Path data,PrintStream out)throws IOException {
  Kind root=kind(data);if(root==Kind.FILE)throw new IOException("Not a directory");
  if(kind(data.resolve(OfflineBackup.MANIFEST))!=Kind.MISSING){out.println("BACKUP_DIRECTORY: Do not launch it. Run backup verification and restore to a new directory.");return false;}
  boolean ok=true;
  Charset charset=System.getProperty("os.name","").startsWith("Windows")?Charset.forName(System.getProperty("native.encoding",Charset.defaultCharset().name())):StandardCharsets.UTF_8;
  for(Path p:List.of(image.resolve("app/mysql"),data.resolve("mysql/data"),data.resolve("mysql/tmp"))){
   if(!charset.newEncoder().canEncode(p.toAbsolutePath().toString())){out.println("PATH_ENCODING_UNSUPPORTED: Choose a directory representable in the Windows native code page; preserve existing data.");ok=false;break;}
  }
  Properties state=new Properties();Kind stateKind=kind(data.resolve("desktop.properties"));
  if(stateKind!=Kind.MISSING)state.load(new ByteArrayInputStream(readSmall(data.resolve("desktop.properties"),65536)));
  boolean initialized=kind(data.resolve("mysql/data/mysql"))==Kind.DIRECTORY;
  Kind dataKind=kind(data.resolve("mysql/data"));
  boolean nonempty=false;if(dataKind==Kind.DIRECTORY)try(var entries=Files.list(data.resolve("mysql/data"))){nonempty=entries.findAny().isPresent();}
  String marker=state.getProperty("accounts"),rootPassword=state.getProperty("root password",""),appPassword=state.getProperty("app password","");
  Kind mediaKind=kind(data.resolve("media"));
  boolean existingMedia=false;if(mediaKind==Kind.DIRECTORY)try(var entries=Files.list(data.resolve("media"))){existingMedia=entries.findAny().isPresent();}
  boolean existingState=kind(data.resolve("mysql/client.ini"))!=Kind.MISSING||kind(data.resolve("config.properties"))!=Kind.MISSING;
  if(stateKind==Kind.MISSING&&!nonempty&&!existingMedia&&!existingState&&dataKind!=Kind.FILE&&mediaKind!=Kind.FILE){out.println("FRESH_OR_ABSENT: No database state found here; permissions and successful initialization are not proven.");}
  else if(!rootPassword.matches("[a-f0-9]{48}")||!appPassword.matches("[a-f0-9]{48}")||!("applied".equals(marker)||"pending".equals(marker))||dataKind==Kind.FILE||(!initialized&&(nonempty||"applied".equals(marker)))){
   out.println("DATABASE_STATE_INCOMPLETE: Preserve the entire library. Do not delete database files or reset credentials; use a verified backup or support.");ok=false;
  }else if("pending".equals(marker)){out.println("DATABASE_SETUP_PENDING: Credentials exist; if no service is active, retry normal startup. Never erase existing files.");ok=false;}
  else out.println("DATABASE_STATE_PRESENT: Initialized layout and saved state exist; database health and authentication are not tested.");
  if(root==Kind.DIRECTORY&&!Files.isWritable(data)){out.println("LIBRARY_ACCESS_WARNING: Directory appears unwritable; check permissions without moving or deleting data.");ok=false;}
  if(mediaKind==Kind.FILE){out.println("MEDIA_LAYOUT_INVALID: Preserve files; media root is not a directory.");ok=false;}
  else if(initialized){
   for(String folder:List.of("videos","music","covers"))if(kind(data.resolve("media").resolve(folder))!=Kind.DIRECTORY){out.println("MEDIA_LAYOUT_INCOMPLETE: Check the managed media directory and verified backup; individual records are not scanned.");ok=false;break;}
  }
  Kind clean=kind(data.resolve(OfflineBackup.CLEAN_MARKER));
  if(clean==Kind.FILE&&Arrays.equals(readSmall(data.resolve(OfflineBackup.CLEAN_MARKER),256),OfflineBackup.CLEAN_VALUE.getBytes(StandardCharsets.UTF_8)))out.println("CLEAN_MARKER_PRESENT: A marker alone does not prove the library is currently offline.");
  else if(initialized)out.println("CLEAN_MARKER_ABSENT_OR_INVALID: Close MeTube normally before attempting a cold backup.");
  if(!port(state,"app.port",8080,"WEB",out))ok=false;
  if(!port(state,"db.port",3307,"DATABASE",out))ok=false;
  return ok;
 }
 private static boolean port(Properties state,String key,int fallback,String label,PrintStream out){
  int value;try{value=Integer.parseInt(state.getProperty(key,Integer.toString(fallback)));if(value<1||value>65535)throw new NumberFormatException();}
  catch(NumberFormatException invalid){out.println(label+"_PORT_INVALID: Preserve the saved state and seek support.");return false;}
  try(ServerSocket socket=new ServerSocket()){
   socket.setReuseAddress(false);socket.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"),value));
   out.println(label+"_PORT_AVAILABLE: "+value+" (instantaneous observation only)");return true;
  }catch(IOException|SecurityException unavailable){
   out.println(label+"_PORT_UNAVAILABLE: "+value+". If MeTube is open, close it normally; otherwise check the port owner. Never terminate an unknown process.");return false;
  }
 }
 private static int media(Path data,String name,PrintStream out)throws IOException {
  String leaf=name.substring(name.indexOf('/')+1);
  if(!name.matches("(?:videos|music|covers)/[^/\\\\:\\p{Cntrl}]+")||leaf.endsWith(".")||leaf.endsWith(" ")||leaf.matches("(?i)(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\\..*)?")){out.println("MEDIA_ARGUMENT_INVALID: Use a managed relative filename, not an absolute path.");return 2;}
  if(kind(data.resolve(OfflineBackup.MANIFEST))!=Kind.MISSING){out.println("BACKUP_DIRECTORY: Use backup verification instead.");return 1;}
  Path file=data.resolve("media").resolve(name);
  if(kind(file)!=Kind.FILE||!Files.isReadable(file)){out.println("MEDIA_UNAVAILABLE: Check whether the managed copy was moved; restore from a verified backup. No metadata was changed.");return 1;}
  out.println("MEDIA_PRESENT: Managed file exists and appears readable; decoding and database references are not tested.");return 0;
 }
}
