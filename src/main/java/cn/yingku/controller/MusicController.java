package cn.yingku.controller;
import cn.yingku.entity.Music;
import cn.yingku.entity.User;
import cn.yingku.service.LibraryService;
import cn.yingku.utils.*;
import jakarta.servlet.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import java.io.*;
import java.nio.file.*;
import java.util.*;

@RestController @RequestMapping("/api/music")
public class MusicController {
 private static final org.slf4j.Logger log=org.slf4j.LoggerFactory.getLogger(MusicController.class);
 private final LibraryService service;private final MediaStorage storage;
 public MusicController(LibraryService s,MediaStorage m){service=s;storage=m;}
 private User current(HttpServletRequest r){return (User)r.getAttribute("user");}
 @GetMapping public List<Music> list(@RequestParam(required=false)Long trackId,HttpServletRequest r){
  long uid=current(r).id;
  List<Music> tracks=new ArrayList<>(service.music(uid));
  if(trackId!=null){
   Music selected=tracks.stream().filter(t->Objects.equals(t.id,trackId)).findFirst().orElse(null);
   if(selected==null){selected=service.musicTrack(trackId);selected.mine=Objects.equals(selected.userId,uid);}
   tracks.removeIf(t->Objects.equals(t.id,trackId));tracks.add(0,selected);
  }
  return tracks;
 }
 @PostMapping @ResponseStatus(org.springframework.http.HttpStatus.CREATED)
 public Music upload(@RequestParam String title,@RequestParam(defaultValue="")String artist,@RequestPart MultipartFile file,HttpServletRequest r)throws IOException{
  return service.uploadMusic(current(r).id,title,artist,file);
 }
 @DeleteMapping("/{id}") public Map<String,String> delete(@PathVariable long id,HttpServletRequest r){service.deleteMusic(id,current(r));return Map.of("message","音乐已删除");}
 @RequestMapping(value="/{id}/stream",method={RequestMethod.GET,RequestMethod.HEAD})
 public void stream(@PathVariable long id,HttpServletRequest req,HttpServletResponse res)throws IOException{
  // Local media may be moved or replaced outside the application.
  res.setHeader("Cache-Control","private, no-store");
  Music music=service.musicTrack(id);Path file=storage.resolve(music.filePath);long size=Files.size(file);
  res.setHeader("Accept-Ranges","bytes");res.setContentType(music.fileType);
  ByteRange range;
  try{range=ByteRange.parse(req.getHeader("Range"),size);}catch(IllegalArgumentException e){res.setStatus(416);res.setHeader("Content-Range","bytes */"+size);return;}
  if(req.getHeader("Range")!=null){res.setStatus(206);res.setHeader("Content-Range","bytes "+range.start()+"-"+range.end()+"/"+size);}
  res.setContentLengthLong(range.length());if(req.getMethod().equals("HEAD"))return;
  try(var in=new RandomAccessFile(file.toFile(),"r")){in.seek(range.start());byte[] buffer=new byte[65536];long left=range.length();var out=res.getOutputStream();while(left>0){int n=in.read(buffer,0,(int)Math.min(buffer.length,left));if(n<0)break;out.write(buffer,0,n);left-=n;}}
  catch(IOException e){
   if(!res.isCommitted())throw e;
   log.debug("Music stream {} closed by the client: {}",id,e.toString());
  }
 }
}
