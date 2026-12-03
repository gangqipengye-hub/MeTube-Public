package cn.yingku.utils;
import cn.yingku.exception.AppException;
import org.springframework.stereotype.Component;
import org.springframework.web.multipart.MultipartFile;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import javax.imageio.ImageIO;

@Component
public class MediaStorage {
 public static final long MAX_VIDEO=1073741824L;
 public static final long MAX_AUDIO=104857600L;
 private enum Kind{VIDEO,COVER,AUDIO}
 private final Path root;
 public MediaStorage(Properties settings)throws IOException{
  Path configured=Path.of(settings.getProperty("media.root")).toAbsolutePath().normalize();
  Files.createDirectories(configured);root=configured;
  rejectSymbolicLink(root);
  for(String folder:List.of("videos","covers","music")){
   Path p=root.resolve(folder);Files.createDirectories(p);rejectSymbolicLink(p);
   if(!p.toAbsolutePath().normalize().startsWith(root))throw new IOException("Media directory escapes root");
  }
 }
 public record Stored(String path,String original,long size,String type,String sha256){}
 public Stored store(MultipartFile file,boolean cover)throws IOException{return store(file,cover?Kind.COVER:Kind.VIDEO);}
 public Stored storeAudio(MultipartFile file)throws IOException{return store(file,Kind.AUDIO);}
 private Stored store(MultipartFile file,Kind kind)throws IOException{
  if(file==null||file.isEmpty())throw new AppException(400,"请选择文件");
  long max=kind==Kind.COVER?5*1024*1024:kind==Kind.AUDIO?MAX_AUDIO:MAX_VIDEO;
  if(file.getSize()>max)throw new AppException(413,kind==Kind.COVER?"封面最大 5 MB":kind==Kind.AUDIO?"音乐最大 100 MB":"视频最大 1 GB");
  String original=Optional.ofNullable(file.getOriginalFilename()).orElse(kind==Kind.AUDIO?"music":"video").replace('\\','/');
  original=original.substring(original.lastIndexOf('/')+1);
  if(original.length()>255)throw new AppException(400,"文件名过长");
  String ext=original.contains(".")?original.substring(original.lastIndexOf('.')+1).toLowerCase(Locale.ROOT):"";
  Set<String> allowed=kind==Kind.COVER?Set.of("jpg","jpeg","png","webp"):kind==Kind.AUDIO?Set.of("mp3","flac","m4a","ogg","wav"):Set.of("mp4","mov","webm");
  if(!allowed.contains(ext))throw new AppException(400,kind==Kind.COVER?"封面仅支持 JPG / PNG / WebP":kind==Kind.AUDIO?"音乐仅支持 MP3 / FLAC / M4A / OGG / WAV":"视频仅支持 MP4 / WebM / MOV");
  try(var input=file.getInputStream()){
   byte[] head=input.readNBytes(16);
   boolean valid=kind==Kind.COVER?(head.length>=12 && ((head[0]==(byte)0x89 && head[1]==0x50 && head[2]==0x4e && head[3]==0x47 && ext.equals("png")) || (head[0]==(byte)0xff && head[1]==(byte)0xd8 && (ext.equals("jpg")||ext.equals("jpeg"))) || (head[0]==0x52 && head[1]==0x49 && head[2]==0x46 && head[3]==0x46 && head[8]==0x57 && head[9]==0x45 && head[10]==0x42 && head[11]==0x50 && ext.equals("webp")))):
    kind==Kind.AUDIO?audioHead(head,ext):(ext.equals("webm")?head.length>=4&&head[0]==0x1a&&head[1]==0x45&&head[2]==(byte)0xdf&&head[3]==(byte)0xa3:head.length>=12&&new String(head,4,4,java.nio.charset.StandardCharsets.US_ASCII).equals("ftyp"));
   if(!valid)throw new AppException(400,"文件内容与扩展名不匹配");
  }
  if(kind==Kind.COVER&&!ext.equals("webp"))try(var raw=file.getInputStream();var in=new javax.imageio.stream.MemoryCacheImageInputStream(raw)){
   var readers=ImageIO.getImageReaders(in);if(!readers.hasNext())throw new AppException(400,"无法读取封面图片");
   var reader=readers.next();try{reader.setInput(in);if((long)reader.getWidth(0)*reader.getHeight(0)>25000000)throw new AppException(400,"封面像素过大");}finally{reader.dispose();}
  }
  String folder=kind==Kind.COVER?"covers":kind==Kind.AUDIO?"music":"videos";
  String relative=folder+"/"+UUID.randomUUID()+"."+ext;
  Path destination=resolveNew(relative);
  MessageDigest digest=null;
  if(kind==Kind.VIDEO)try{digest=MessageDigest.getInstance("SHA-256");}catch(NoSuchAlgorithmException e){throw new IllegalStateException("SHA-256 unavailable",e);}
  try(var in=file.getInputStream();var out=Files.newOutputStream(destination,StandardOpenOption.CREATE_NEW)){
   byte[] buffer=new byte[65536];long total=0;int n;
   while((n=in.read(buffer))!=-1){total+=n;if(total>max)throw new AppException(413,"文件超过大小限制");out.write(buffer,0,n);if(digest!=null)digest.update(buffer,0,n);}
  }catch(Exception e){Files.deleteIfExists(destination);throw e;}
  return new Stored(relative,original,Files.size(destination),kind==Kind.COVER?(ext.equals("png")?"image/png":ext.equals("webp")?"image/webp":"image/jpeg"):kind==Kind.AUDIO?audioType(ext):(ext.equals("webm")?"video/webm":ext.equals("mov")?"video/quicktime":"video/mp4"),digest==null?null:HexFormat.of().formatHex(digest.digest()));
 }
 private static boolean audioHead(byte[] head,String ext){
  return switch(ext){
   case "mp3" -> (head.length>=3 && head[0]=='I' && head[1]=='D' && head[2]=='3') || (head.length>=2 && (head[0]&0xff)==0xff && (head[1]&0xe0)==0xe0);
   case "flac" -> head.length>=4 && head[0]=='f' && head[1]=='L' && head[2]=='a' && head[3]=='C';
   case "ogg" -> head.length>=4 && head[0]=='O' && head[1]=='g' && head[2]=='g' && head[3]=='S';
   case "wav" -> head.length>=12 && head[0]=='R' && head[1]=='I' && head[2]=='F' && head[3]=='F' && head[8]=='W' && head[9]=='A' && head[10]=='V' && head[11]=='E';
   default -> head.length>=12 && new String(head,4,4,java.nio.charset.StandardCharsets.US_ASCII).equals("ftyp");
  };
 }
 private static String audioType(String ext){
  return switch(ext){case "mp3"->"audio/mpeg";case "flac"->"audio/flac";case "m4a"->"audio/mp4";case "ogg"->"audio/ogg";default->"audio/wav";};
 }
 private Path resolveNew(String relative)throws IOException{
  if(relative==null||!relative.matches("(videos|covers|music)/[a-f0-9-]{36}\\.(mp4|webm|mov|jpg|jpeg|png|webp|mp3|flac|m4a|ogg|wav)"))throw new AppException(400,"非法媒体路径");
  Path p=root.resolve(relative).toAbsolutePath().normalize();
  if(!p.startsWith(root))throw new AppException(403,"禁止访问媒体目录外的文件");
  rejectSymbolicLink(root);rejectSymbolicLink(p.getParent());
  return p;
 }
 /** Read an existing immutable managed video without modifying it or following links. */
 public String fingerprintVideo(String relative,long expectedSize)throws IOException{
  if(relative==null||!relative.matches("videos/[a-f0-9-]{36}\\.(mp4|webm|mov)"))throw new IOException("Invalid video location");
  Path p=resolve(relative);
  var before=Files.readAttributes(p,java.nio.file.attribute.BasicFileAttributes.class,LinkOption.NOFOLLOW_LINKS);
  if(!before.isRegularFile()||expectedSize<=0||expectedSize>MAX_VIDEO||before.size()!=expectedSize)throw new IOException("Video size mismatch");
  MessageDigest digest;
  try{digest=MessageDigest.getInstance("SHA-256");}catch(NoSuchAlgorithmException e){throw new IllegalStateException(e);}
  long total=0;
  try(var in=Files.newInputStream(p,LinkOption.NOFOLLOW_LINKS)){
   byte[] buffer=new byte[65536];int n;
   while((n=in.read(buffer))!=-1){total+=n;if(total>expectedSize)throw new IOException("Video changed");digest.update(buffer,0,n);}
  }
  var after=Files.readAttributes(p,java.nio.file.attribute.BasicFileAttributes.class,LinkOption.NOFOLLOW_LINKS);
  if(total!=expectedSize||!after.isRegularFile()||after.size()!=before.size()||!after.lastModifiedTime().equals(before.lastModifiedTime())||!Objects.equals(before.fileKey(),after.fileKey()))throw new IOException("Video changed");
  return HexFormat.of().formatHex(digest.digest());
 }
 public void removeRetiredVideo(String relative,long size,String sha256)throws IOException{
  if(relative==null||!relative.matches("videos/[a-f0-9-]{36}\\.(mp4|webm|mov)"))throw new IOException("Invalid retired path");
  Path p=resolveNew(relative);
  if(Files.notExists(p,LinkOption.NOFOLLOW_LINKS))return; // retry after an earlier successful deletion
  if(!Objects.equals(sha256,fingerprintVideo(relative,size)))throw new IOException("Retired video changed");
  Files.delete(p);
 }
 /** Advisory filesystem health without creating a write-probe file. */
 public boolean directoriesAppearWritable(){return RuntimeDiagnostics.directoriesAppearWritable(root);}
 public java.nio.file.FileStore fileStore()throws IOException{return Files.getFileStore(root);}
 public Path resolve(String relative)throws IOException{
  Path p=resolveNew(relative);
  if(!Files.isRegularFile(p,LinkOption.NOFOLLOW_LINKS)||Files.isSymbolicLink(p))throw new AppException(404,"媒体文件不存在");
  return p;
 }
 private void rejectSymbolicLink(Path path)throws IOException{
  if(Files.isSymbolicLink(path))throw new AppException(403,"禁止通过符号链接访问媒体文件");
 }
 public void delete(String relative){if(relative==null)return;try{Files.deleteIfExists(resolveNew(relative));}catch(Exception e){org.slf4j.LoggerFactory.getLogger(getClass()).warn("Unable to remove media {}",relative,e);}}
}
