package cn.yingku.controller;
import cn.yingku.entity.User;
import cn.yingku.entity.Video;
import cn.yingku.exception.AppException;
import cn.yingku.service.LibraryService;
import cn.yingku.utils.*;
import jakarta.servlet.http.*;
import org.springframework.web.bind.annotation.*;
import java.io.*;
import java.nio.file.*;

@RestController @RequestMapping("/api/videos")
public class StreamController {
 private static final org.slf4j.Logger log=org.slf4j.LoggerFactory.getLogger(StreamController.class);
 private final LibraryService service;private final MediaStorage storage;
 public StreamController(LibraryService s,MediaStorage m){service=s;storage=m;}
 @RequestMapping(value="/{id}/stream",method={RequestMethod.GET,RequestMethod.HEAD})
 public void stream(@PathVariable long id,HttpServletRequest req,HttpServletResponse res)throws IOException{
  long uid=((User)req.getAttribute("user")).id;
  // The file can be moved or replaced outside MeTube; do not reuse a stale private media response.
  res.setHeader("Cache-Control","private, no-store");
  Opened opened=openVideo(id,uid);
  try(var in=opened.file()){
  long size=in.length();
  res.setHeader("Accept-Ranges","bytes");res.setContentType(opened.video().fileType);
  ByteRange range;
  try{range=ByteRange.parse(req.getHeader("Range"),size);}catch(IllegalArgumentException e){res.setStatus(416);res.setHeader("Content-Range","bytes */"+size);return;}
  if(req.getHeader("Range")!=null){res.setStatus(206);res.setHeader("Content-Range","bytes "+range.start()+"-"+range.end()+"/"+size);}
  res.setContentLengthLong(range.length());if(req.getMethod().equals("HEAD"))return;
  in.seek(range.start());byte[] buffer=new byte[65536];long left=range.length();var out=res.getOutputStream();while(left>0){int n=in.read(buffer,0,(int)Math.min(buffer.length,left));if(n<0)break;out.write(buffer,0,n);left-=n;}
  }
  catch(IOException e){
   // Seeking, pausing or closing the player drops the socket. Once the response
   // is committed the browser cannot receive an error page, so report the
   // disconnect quietly instead of surfacing it as a server failure.
   if(!res.isCommitted())throw e;
   log.debug("Video stream {} closed by the client: {}",id,e.toString());
  }
 }
 private record Opened(Video video,RandomAccessFile file){}
 private Opened openVideo(long id,long uid)throws IOException{
  Video video=service.video(id,uid);
  try{return new Opened(video,new RandomAccessFile(storage.resolve(video.filePath).toFile(),"r"));}
  catch(IOException|AppException failure){
   // A committed reference switch may retire a file between metadata lookup and open.
   Video latest=service.video(id,uid);
   if(java.util.Objects.equals(video.filePath,latest.filePath))throw failure;
   return new Opened(latest,new RandomAccessFile(storage.resolve(latest.filePath).toFile(),"r"));
  }
 }
 @GetMapping("/{id}/cover") public void cover(@PathVariable long id,HttpServletRequest req,HttpServletResponse res)throws IOException{
  // A stable cover URL must not reuse a replaced image or a previous redirect.
  res.setHeader("Cache-Control","private, no-store");
  var video=service.video(id,((User)req.getAttribute("user")).id);
  if(video.coverPath==null){res.sendRedirect(req.getContextPath()+"/static/images/cover.svg");return;}
  Path file=storage.resolve(video.coverPath);String path=video.coverPath.toLowerCase(java.util.Locale.ROOT);res.setContentType(path.endsWith(".png")?"image/png":path.endsWith(".webp")?"image/webp":"image/jpeg");res.setContentLengthLong(Files.size(file));
  try{Files.copy(file,res.getOutputStream());}
  catch(IOException e){if(!res.isCommitted())throw e;log.debug("Cover {} closed by the client: {}",id,e.toString());}
 }
}
