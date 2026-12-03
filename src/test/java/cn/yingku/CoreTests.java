package cn.yingku;
import cn.yingku.entity.User;
import cn.yingku.mapper.LibraryMapper;
import cn.yingku.service.impl.LibraryServiceImpl;
import cn.yingku.utils.*;
import cn.yingku.exception.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.servlet.NoHandlerFoundException;
import org.springframework.web.servlet.resource.NoResourceFoundException;
import org.springframework.web.context.request.async.AsyncRequestNotUsableException;
import java.io.IOException;
import java.lang.reflect.Proxy;
import java.nio.file.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
class CoreTests {
 @TempDir Path temp;
 @Test void passwordHashesAreSaltedAndVerified(){String a=Passwords.hash("Test@12345"),b=Passwords.hash("Test@12345");assertNotEquals(a,b);assertTrue(Passwords.matches("Test@12345",a));assertFalse(Passwords.matches("wrong",a));assertFalse(Passwords.matches("Test@12345","bad"));}
 @Test void rangeSupportsFullOpenSuffixAndClamping(){assertEquals(new ByteRange(0,99),ByteRange.parse(null,100));assertEquals(new ByteRange(10,19),ByteRange.parse("bytes=10-19",100));assertEquals(new ByteRange(95,99),ByteRange.parse("bytes=95-",100));assertEquals(new ByteRange(90,99),ByteRange.parse("bytes=-10",100));assertEquals(new ByteRange(0,99),ByteRange.parse("bytes=-200",100));assertEquals(new ByteRange(90,99),ByteRange.parse("bytes=90-200",100));}
 @Test void invalidRangesAreRejected(){for(String h:List.of("bytes=100-","bytes=9-1","bytes=-0","bytes=-","bytes=0-2,4-8","other=0-5","bytes=999999999999999999999-"))assertThrows(IllegalArgumentException.class,()->ByteRange.parse(h,100),h);}
 private MediaStorage storage()throws Exception{Properties p=new Properties();p.setProperty("media.root",temp.toString());return new MediaStorage(p);}
 @Test void traversalAndAbsolutePathsAreRejected()throws Exception{var s=storage();for(String p:List.of("../secret.txt","videos/../../secret.txt","C:/Windows/win.ini","videos/file.mp4","covers/..\\secret"))assertThrows(AppException.class,()->s.resolve(p));}
 @Test void storageUsesUniqueNamesAndKeepsOriginal()throws Exception{var s=storage();byte[] data=new byte[]{0,0,0,16,'f','t','y','p','i','s','o','m',0,0,0,0};var f=new MockMultipartFile("file","../../movie.mp4","video/mp4",data);var a=s.store(f,false);var b=s.store(f,false);assertNotEquals(a.path(),b.path());assertEquals("movie.mp4",a.original());assertArrayEquals(data,Files.readAllBytes(s.resolve(a.path())));assertTrue(a.path().startsWith("videos/"));s.delete(a.path());assertThrows(AppException.class,()->s.resolve(a.path()));}
 @Test void mediaStorageHashesVideoBytesDuringCopy()throws Exception{
  var s=storage();byte[] data=new byte[]{0,0,0,16,'f','t','y','p','i','s','o','m',0,0,0,0};
  var a=s.store(new MockMultipartFile("file","original.mp4","video/mp4",data),false);
  var b=s.store(new MockMultipartFile("file","renamed.mp4","video/mp4",data),false);
  String expected=java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(data));
  assertEquals(expected,a.sha256());assertEquals(a.sha256(),b.sha256());assertNotEquals(a.path(),b.path());
  data[15]=1;assertNotEquals(a.sha256(),s.store(new MockMultipartFile("file","original.mp4","video/mp4",data),false).sha256());
 }
 @Test void falseVideoHeadersAndExtensionsAreRejected()throws Exception{var s=storage();assertThrows(AppException.class,()->s.store(new MockMultipartFile("file","x.mp4","video/mp4","fake".getBytes()),false));assertThrows(AppException.class,()->s.store(new MockMultipartFile("file","x.exe","video/mp4",new byte[20]),false));assertThrows(AppException.class,()->s.store(new MockMultipartFile("file","x.mp4","video/mp4",new byte[0]),false));}
 @Test void mediaStreamFailuresNeverGainAJsonBody()throws Exception{
  var committed=new MockHttpServletResponse();committed.setContentType("video/mp4");committed.flushBuffer();
  var streamed=new ErrorHandler().other(new IOException("Connection reset by peer"),committed);
  assertEquals(500,streamed.getStatusCode().value());assertNull(streamed.getBody());
  var open=new MockHttpServletResponse();open.setContentType("image/png");
  assertNull(new ErrorHandler().other(new IOException("disk"),open).getBody());
  assertDoesNotThrow(()->new ErrorHandler().clientGone(new AsyncRequestNotUsableException("client left")));
 }
 @Test void missingRoutesAndAssetsUse404AndUnsupportedMethodsUse405()throws Exception{
  var handler=new ErrorHandler();
  assertEquals(404,handler.notFound(new NoResourceFoundException(HttpMethod.GET,"js/missing.js")).getStatusCode().value());
  assertEquals(404,handler.notFound(new NoHandlerFoundException("GET","/yingku/missing",new HttpHeaders())).getStatusCode().value());
  assertEquals(405,handler.method(new HttpRequestMethodNotSupportedException("PATCH")).getStatusCode().value());
 }
 @Test void htmlEntryDocumentsRevalidateAndApiResponsesNeverStore()throws Exception{
  var filter=new cn.yingku.config.WebInitializer.HeadersFilter();
  assertAll(
   ()->assertEquals("no-cache",header(filter,"/yingku/")),
   ()->assertEquals("no-cache",header(filter,"/yingku/static/index.html")),
   ()->assertEquals("no-store",header(filter,"/yingku/api/videos")),
   ()->assertNull(header(filter,"/yingku/static/js/app.js?v=interact29"),"versioned assets keep their own cache lifetime")
  );
 }
 private static String header(jakarta.servlet.Filter filter,String uri)throws Exception{
  var request=new org.springframework.mock.web.MockHttpServletRequest("GET",uri);request.setRequestURI(uri);
  var response=new MockHttpServletResponse();
  filter.doFilter(request,response,(req,res)->{});
  return response.getHeader("Cache-Control");
 }
 @Test void statsAddDiskCapacityFromTheMediaDrive()throws Exception{
  MediaStorage media=storage();
  LibraryMapper mapper=(LibraryMapper)Proxy.newProxyInstance(getClass().getClassLoader(),new Class<?>[]{LibraryMapper.class},(proxy,method,args)->{
   if(method.getName().equals("stats"))return new HashMap<>(Map.of("videos",1L));
   throw new UnsupportedOperationException(method.getName());
  });
  Map<String,Object> stats=new LibraryServiceImpl(mapper,media).stats(7L);
  assertTrue(((Number)stats.get("diskTotal")).longValue()>0);
  assertTrue(((Number)stats.get("diskFree")).longValue()>=0);
 }
 @Test void theFirstAccountOnAnEmptyLibraryBecomesTheOwner()throws Exception{
  List<String> fresh=new ArrayList<>(),later=new ArrayList<>();
  assertEquals("ADMIN",new LibraryServiceImpl(ownerMapper(true,fresh),null).register("站长甲","Desk-2026!ok").role);
  assertEquals(List.of("lock","check","insert","role:ADMIN"),fresh);
  assertEquals("USER",new LibraryServiceImpl(ownerMapper(false,later),null).register("访客乙","Desk-2026!ok").role);
  assertEquals(List.of("lock","check","insert"),later,"a library that already has an owner does not hand out admin rights");
 }
 @Test void sessionReportsFirstRunOnlyForAnEmptyUnauthenticatedLibrary(){
  var req=new org.springframework.mock.web.MockHttpServletRequest();
  req.getSession().setAttribute("csrf","test-csrf");
  var empty=new java.util.concurrent.atomic.AtomicBoolean(true);
  var service=(cn.yingku.service.LibraryService)Proxy.newProxyInstance(getClass().getClassLoader(),new Class<?>[]{cn.yingku.service.LibraryService.class},(proxy,method,args)->{
   if(method.getName().equals("needsSetup"))return empty.get();
   throw new AssertionError("Unexpected method: "+method.getName());
  });
  var api=new cn.yingku.controller.ApiController(service);
  assertEquals(true,api.me(req).get("needsSetup"));
  assertEquals("test-csrf",api.me(req).get("csrf"));
  empty.set(false);assertEquals(false,api.me(req).get("needsSetup"));
  empty.set(true);req.setAttribute("user",new User());
  assertEquals(false,api.me(req).get("needsSetup"));
 }
 @Test void missingRegistrationGuardFailsClosed(){
  LibraryMapper mapper=(LibraryMapper)Proxy.newProxyInstance(getClass().getClassLoader(),new Class<?>[]{LibraryMapper.class},(proxy,method,args)->{
   if(method.getName().equals("lockRegistration"))return null;
   throw new AssertionError("Registration must stop before "+method.getName());
  });
  var error=assertThrows(AppException.class,()->new LibraryServiceImpl(mapper,null).register("testuser","test-password"));
  assertEquals(503,error.status);
 }
 private LibraryMapper ownerMapper(boolean empty,List<String> writes){
  return (LibraryMapper)Proxy.newProxyInstance(getClass().getClassLoader(),new Class<?>[]{LibraryMapper.class},(proxy,method,args)->{
   String name=method.getName();
   if(name.equals("lockRegistration")){writes.add("lock");return 1;}
   if(name.equals("hasUsers")){writes.add("check");return !empty;}
   if(name.equals("insertUser")){((User)args[0]).id=empty?1L:2L;writes.add("insert");return null;}
   if(name.equals("updateUser")){writes.add("role:"+args[1]);return null;}
   if(name.equals("userById")){User u=new User();u.id=(Long)args[0];u.role=empty?"ADMIN":"USER";u.enabled=true;return u;}
   throw new UnsupportedOperationException(name);
  });
 }
 @Test void theDesktopWindowIsItsOwnAppWindowAndNotABrowserTab(){
  List<String> args=DesktopLauncher.windowArgs(Path.of("C:/Edge/msedge.exe"),"http://127.0.0.1:61655/yingku/",Path.of("D:/MeTube/data/window"));
  assertEquals(Path.of("C:/Edge/msedge.exe").toString(),args.get(0),"the library is shown by a local executable, never handed to url.dll");
  assertTrue(args.contains("--app=http://127.0.0.1:61655/yingku/"),"--app is what takes the address bar and the tab strip away");
  assertTrue(args.contains("--user-data-dir="+Path.of("D:/MeTube/data/window")),"a profile of its own keeps the window out of the tabs the user already has open");
  assertTrue(args.contains("--force_high_performance_gpu"),"dual-GPU laptops should render the app window on the discrete GPU instead of integrated graphics");
  assertFalse(args.stream().anyMatch(arg->arg.contains("rundll32")||arg.contains("url.dll")));
 }
 @Test void theDesktopDataFolderTriesTheProfileBeforeItFallsBack(){
  List<Path> places=DesktopLauncher.candidates(Path.of("E:/MeTube/data"));
  assertEquals(places.size(),places.stream().distinct().count(),"no location is tried twice");
  assertTrue(places.contains(Path.of("E:/MeTube/data")),"the program folder is the portable fallback");
  Path temp=Path.of(System.getProperty("java.io.tmpdir"),"MeTube","data");
  assertEquals(temp,places.get(places.size()-1),"the temporary folder is only the last resort");
 }
 @Test void aLockedDataFolderFallsBackToTheNextWritableOne(@TempDir Path root)throws Exception{
  Path blocker=root.resolve("locked-file");
  Files.writeString(blocker,"in the way");
  Path portable=root.resolve("MeTube/data");
  assertTrue(DesktopLauncher.dataFolders(List.of(blocker.resolve("data"),portable)),"a folder that cannot be created must not end the start");
  assertTrue(Files.isDirectory(portable.resolve("mysql/data")),"the fallback still lays out all five folders");
  assertFalse(DesktopLauncher.dataFolders(List.of(portable)),"a folder chosen by hand is not reported as portable mode");
 }
 @Test void freshFolderWithBlockedChildFallsBackWithoutChangingTheBlocker(@TempDir Path root)throws Exception{
  Path fresh=Files.createDirectories(root.resolve("locked-profile/data/mysql")).getParent();
  Path blocker=Files.writeString(fresh.resolve("mysql/tmp"),"keep");
  Path portable=root.resolve("MeTube/data");
  assertFalse(DesktopLauncher.hasExistingLibrary(fresh));
  assertTrue(DesktopLauncher.dataFolders(List.of(fresh,portable)),
   "a fresh unusable directory may fall back, but must not change existing files");
  assertEquals("keep",Files.readString(blocker));
  try(var entries=Files.walk(portable)){
   assertFalse(entries.anyMatch(p->p.getFileName().toString().startsWith(".metube-write-")),"temporary probes leave nothing behind");
  }
 }
 @Test void onlyThePageItselfProvesThatAWindowOpened(){
  assertTrue(DesktopLauncher.countsAsWindowRequest("/yingku/"));
  assertTrue(DesktopLauncher.countsAsWindowRequest("/yingku/static/js/app.js"));
  assertFalse(DesktopLauncher.countsAsWindowRequest("/yingku/api/auth/me"),
   "another instance probing whether the library is up is not somebody looking at it");
  assertFalse(DesktopLauncher.countsAsWindowRequest(null));
 }
 @Test void aWindowWithAnErrorPageIsNotAWindowShowingTheApp(){
  assertTrue(DesktopLauncher.countsAsBoot("/yingku/api/auth/me"),
   "the login page asks who is signed in the moment its scripts run, so this proves the page booted");
  assertFalse(DesktopLauncher.countsAsBoot("/yingku/static/js/app.js"),
   "a dying renderer can still fetch files; only the boot call proves the app itself started");
  assertFalse(DesktopLauncher.countsAsBoot("/yingku/api/videos"),
   "a working page asks this later, but a window must not be credited for a call it never reaches");
  assertFalse(DesktopLauncher.countsAsBoot(null));
 }
 @Test void aWindowProcessThatDiesIsJudgedByWhereThePageLanded(){
  long exited=2_000;
  assertEquals(DesktopLauncher.WindowState.MISSING,DesktopLauncher.windowState(0,exited),
   "a browser that exits without ever fetching the page left nothing on screen, which must not pass as a running app");
  assertEquals(DesktopLauncher.WindowState.CLOSED,DesktopLauncher.windowState(1_000,exited),
   "a page fetched before the process died was shown and then closed, which is how the app is quit");
  assertEquals(DesktopLauncher.WindowState.HANDED_OVER,DesktopLauncher.windowState(3_000,exited),
   "a page fetched after it died belongs to a browser process still running elsewhere");
 }
 @Test void theSecondWindowAttemptDropsThePrivateProfile(){
  List<String> alone=DesktopLauncher.windowArgs(Path.of("msedge.exe"),"http://127.0.0.1:8080/yingku/",Path.of("C:\\data\\window"));
  List<String> shared=DesktopLauncher.sharedWindowArgs(Path.of("msedge.exe"),"http://127.0.0.1:8080/yingku/");
  assertTrue(alone.contains("--user-data-dir=C:\\data\\window"),"the first attempt stays out of the tabs the user already has");
  assertTrue(shared.stream().noneMatch(a->a.startsWith("--user-data-dir")),
   "a browser that refuses a second profile is retried on its own, and naming one again would fail the same way");
  assertEquals(alone.get(1),shared.get(1),"both attempts open the address as an app window, not as a tab");
 }
 @Test void everyInstalledBrowserIsTriedAndEdgeIsTriedFirst(){
  List<Path> programs=DesktopLauncher.windowPrograms();
  assertEquals(programs.size(),programs.stream().map(p->p.toString().toLowerCase(java.util.Locale.ROOT)).distinct().count(),
   "a browser reached through two environment roots is still one browser, and naming it twice only repeats the wait");
  assertTrue(programs.stream().allMatch(Files::isRegularFile),"only an executable that is really there is a candidate");
  boolean seenChrome=false;
  for(Path program:programs){
   String name=program.getFileName().toString();
   if(name.equals("chrome.exe")) seenChrome=true;
   assertFalse(seenChrome&&name.equals("msedge.exe"),
    "Edge goes first, because a machine can hold a Chrome that dies the moment it starts and an Edge that does not");
  }
 }
 @Test void eachBrowserGetsAWindowProfileOfItsOwn(){
  Path root=Path.of("D:/MeTube/data");
  assertEquals(root.resolve("window").resolve("msedge"),
   DesktopLauncher.windowProfile(root,Path.of("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe")),
   "the folder a crashed browser left half-written must not be why the next one refuses to start");
  assertEquals(root.resolve("window").resolve("chrome"),
   DesktopLauncher.windowProfile(root,Path.of("C:/Program Files/Google/Chrome/Application/chrome.exe")));
 }
 @Test void aScriptedStartDoesNotPopAWindowOnTheDesktop(){
  String saved=System.getProperty(DesktopLauncher.WINDOW_PROPERTY);
  try {
   assertTrue(DesktopLauncher.windowWanted(),"double clicking the app has to give a window");
   System.setProperty(DesktopLauncher.WINDOW_PROPERTY,"1");
   assertFalse(DesktopLauncher.windowWanted(),"a test harness must not throw windows across the user's screen");
   System.setProperty(DesktopLauncher.WINDOW_PROPERTY,"false");
   assertTrue(DesktopLauncher.windowWanted(),"0 and false leave the window alone");
  } finally {
   if(saved==null) System.clearProperty(DesktopLauncher.WINDOW_PROPERTY);
   else System.setProperty(DesktopLauncher.WINDOW_PROPERTY,saved);
  }
 }
 @Test void theDesktopTempFolderLivesInsideTheChosenDataDirectory(@TempDir Path root)throws Exception{
  Path target=root.resolve("MeTube/data");
  assertFalse(DesktopLauncher.dataFolders(List.of(target)));
  assertTrue(Files.isDirectory(target.resolve("tmp")),"dataFolders must verify and create data/tmp");
  String oldTmp=System.getProperty("java.io.tmpdir");
  java.io.File oldCache=javax.imageio.ImageIO.getCacheDirectory();
  try {
   Path tmp=DesktopLauncher.useTempFolder(target);
   assertEquals(target.resolve("tmp"),tmp);
   assertEquals(tmp.toString(),System.getProperty("java.io.tmpdir"));
   assertEquals(tmp.toFile(),javax.imageio.ImageIO.getCacheDirectory());
  } finally {
   if(oldTmp==null) System.clearProperty("java.io.tmpdir");
   else System.setProperty("java.io.tmpdir",oldTmp);
   javax.imageio.ImageIO.setCacheDirectory(oldCache);
  }
 }
 @Test void batchVideoActionsDeduplicateValidateAndDispatch()throws Exception{
  List<String> calls=new ArrayList<>();
  LibraryMapper mapper=(LibraryMapper)Proxy.newProxyInstance(getClass().getClassLoader(),new Class<?>[]{LibraryMapper.class},(proxy,method,args)->{
   String n=method.getName();
   if(n.equals("video")){cn.yingku.entity.Video v=new cn.yingku.entity.Video();v.id=(Long)args[0];return v;}
   if(n.equals("favorite")||n.equals("unfavorite")||n.equals("addWatchLater")||n.equals("removeWatchLater")||n.equals("removeHistory")){calls.add(n+":"+args[1]);return 1;}
   throw new UnsupportedOperationException(n);
  });
  var svc=new LibraryServiceImpl(mapper,storage());
  Map<String,Object> res=svc.batchVideoAction(7L,"unfavorite",List.of(10L,11L,10L));
  assertEquals(2,res.get("count"));
  assertEquals(List.of("unfavorite:10","unfavorite:11"),calls);
  svc.batchVideoAction(7L,"watch-later",List.of(12L));
  svc.batchVideoAction(7L,"remove-history",List.of(13L));
  assertEquals(List.of("unfavorite:10","unfavorite:11","addWatchLater:12","removeHistory:13"),calls);
  assertThrows(AppException.class,()->svc.batchVideoAction(7L,"delete-all",List.of(10L)));
  assertThrows(AppException.class,()->svc.batchVideoAction(7L,"favorite",List.of()));
 }
 @Test void addPlaylistVideosSkipsDuplicatesAndTouchesOnlyWhenAdded()throws Exception{
  List<String> writes=new ArrayList<>();
  LibraryMapper mapper=(LibraryMapper)Proxy.newProxyInstance(getClass().getClassLoader(),new Class<?>[]{LibraryMapper.class},(proxy,method,args)->{
   String n=method.getName();
   if(n.equals("playlist")){cn.yingku.entity.Playlist p=new cn.yingku.entity.Playlist();p.id=(Long)args[0];p.userId=(Long)args[1];return p;}
   if(n.equals("playlistVideoIds"))return List.of(2L);
   if(n.equals("video")){cn.yingku.entity.Video v=new cn.yingku.entity.Video();v.id=(Long)args[0];return v;}
   if(n.equals("addPlaylistItem")){writes.add("add:"+args[1]);return 1;}
   if(n.equals("touchPlaylist")){writes.add("touch:"+args[0]);return null;}
   throw new UnsupportedOperationException(n);
  });
  var svc=new LibraryServiceImpl(mapper,storage());
  Map<String,Object> res=svc.addPlaylistVideos(5L,7L,List.of(2L,3L,4L,3L));
  assertEquals(2,res.get("added"));
  assertEquals(3,res.get("total"));
  assertEquals(List.of("add:3","add:4","touch:5"),writes);
  writes.clear();
  Map<String,Object> dupOnly=svc.addPlaylistVideos(5L,7L,List.of(2L));
  assertEquals(0,dupOnly.get("added"));
  assertTrue(writes.isEmpty());
 }
}
