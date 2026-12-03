package cn.yingku;

import org.apache.catalina.startup.Tomcat;

import javax.swing.JOptionPane;
import java.awt.Desktop;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.ServerSocket;
import java.net.URI;
import java.net.URL;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.charset.Charset;
import java.nio.charset.CharacterCodingException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Properties;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Desktop entry point: the bundled MySQL server, the embedded Tomcat and the single-page app come up
 * with one double click, in their own window. The window is an Edge or Chrome frame opened with
 * {@code --app}, so there is no address bar, no tab strip and nothing to switch back to in the
 * user's browser; closing that window shuts the library down again.
 *
 * The package itself stays read-only. Everything that has to be written — data directory, media
 * library, generated credentials and logs — goes to %LOCALAPPDATA%\MeTube, so the app needs no
 * administrator rights and a library survives being updated. Where that folder cannot be written
 * (a locked-down or managed account), the same files land next to the program instead and the
 * folder becomes a portable installation that can be carried away whole.
 */
public class DesktopLauncher {
 private static final String APP_NAME = "MeTube";
 private static final int PREFERRED_WEB_PORT = 8080;
 private static Path appDir, data, webapp, migrations, schema, mysqlDirectory, mysqld, mysqlClient;
 private static Process database;
 private static DesktopDataLock dataLock;
 private static Tomcat server;
 private static boolean databaseReady;
 private static String databaseProbeStatus = "not run";
 private static boolean portable;
 private static volatile long pageRequestedAt;
 private static volatile long pageBootedAt;

 public static void main(String[] args) {
  boolean verifyClean = args.length == 1 && "--verify-clean-startup".equals(args[0]);
  boolean verifyFull = args.length == 1 && "--verify-full-startup".equals(args[0]);
  boolean verifyBrowser = args.length == 1 && "--verify-browser-smoke".equals(args[0]);
  boolean verifyUpgrade = args.length == 1 && "--verify-browser-upgrade".equals(args[0]);
  if (verifyClean || verifyFull || verifyBrowser || verifyUpgrade) System.setProperty("java.awt.headless", "true");
  try {
   if (verifyClean || verifyFull || verifyBrowser || verifyUpgrade) {
    String override = System.getProperty("yingku.data", System.getenv("METUBE_DATA_DIR"));
    if (override == null || override.isBlank()) throw new IOException("Startup verification requires an explicit isolated data directory.");
    if (verifyBrowser) requireFreshBrowserFixture(Path.of(override));
    if (verifyUpgrade) requireUpgradeFixture(Path.of(override), System.getenv("METUBE_BROWSER_UPGRADE_TOKEN"));
   }
   locate();
   dataLock = DesktopDataLock.tryAcquire(data);
   Properties state = readState();
   int preferred = Integer.parseInt(state.getProperty("app.port", String.valueOf(PREFERRED_WEB_PORT)));
   if (dataLock == null) {
    // A stale port plus a generic JSON response does not establish library identity.
    // Do not open an unknown service while another process holds the data lock.
    throw new IOException("此媒体库正在使用、启动、关闭或备份。请返回已打开的 MeTube 窗口，或等原程序正常退出后再试。");
   }
   if (verifyUpgrade) {
    requireUpgradeFixture(data, System.getenv("METUBE_BROWSER_UPGRADE_TOKEN"));
    Files.delete(data.resolve(UPGRADE_MARKER));
   }
   // Keep the OS lock until the JVM exits, including during shutdown hooks.
   Files.deleteIfExists(data.resolve(OfflineBackup.CLEAN_MARKER));
   Runtime.getRuntime().addShutdownHook(new Thread(DesktopLauncher::stopDesktop, "metube-ordered-shutdown"));
   startDatabase(state);
   databaseReady = true;
   int port = freePort(preferred);
   serve(port);
   state.setProperty("app.port", String.valueOf(port));
   writeState(state);
   log("MeTube is ready at " + url(port));
   if (verifyClean || verifyFull) {
    verifyStartupApi(port, true, verifyClean);
    log((verifyClean ? "Clean" : "Full") + " startup fixture verified; requesting ordered shutdown.");
    System.exit(0);
   }
   if (verifyBrowser || verifyUpgrade) {
    verifyStartupApi(port, !verifyUpgrade, DesktopLauncher.class.getResource("/metube-clean-template.flag") != null);
    if (verifyBrowser) {
     String token = System.getenv("METUBE_BROWSER_UPGRADE_TOKEN");
     if (token != null && token.matches("[a-f0-9]{64}")) Files.writeString(data.resolve(UPGRADE_MARKER), token, StandardCharsets.US_ASCII, StandardOpenOption.CREATE_NEW);
    }
    waitForBrowserFixture(port);
    System.exit(0);
   }
   openWindow(port, true);
  } catch (Throwable failure) {
   report(failure);
   System.exit(1);
  }
 }

 /** Every file the package ships is found next to the jar, so the image may live anywhere. */
 private static void locate() throws Exception {
  appDir = Path.of(DesktopLauncher.class.getProtectionDomain().getCodeSource().getLocation().toURI()).getParent().normalize();
  webapp = appDir.resolve("webapp");
  migrations = appDir.resolve("database/migrations");
  schema = appDir.resolve("database/database.sql");
  mysqlDirectory = appDir.resolve("mysql");
  mysqld = mysqlDirectory.resolve("bin/mysqld.exe");
  mysqlClient = mysqlDirectory.resolve("bin/mysql.exe");
  if (!Files.isDirectory(webapp) || !Files.isRegularFile(mysqld))
   throw new IOException("这个安装包缺少页面或数据库文件，请重新运行 scripts/package-windows.ps1。");
  String override = System.getProperty("yingku.data", System.getenv("METUBE_DATA_DIR"));
  portable = override == null || override.isBlank()
   ? dataFolders(candidates(appDir.resolveSibling("data"))) : dataFolders(List.of(Path.of(override)));
  useTempFolder(data);
  log("Program files " + appDir.getParent().getFileName() + ", user data " + data + (portable ? "（便携模式：数据与程序同目录，整个文件夹可整体搬走）" : ""));
 }

 /** The usual per-user folder first, then the program folder, then the temporary folder. */
 static List<Path> candidates(Path programData) {
  var places = new ArrayList<Path>();
  String local = System.getenv("LOCALAPPDATA");
  if (local != null && !local.isBlank()) places.add(Path.of(local, APP_NAME, "data"));
  places.add(programData);
  String temp = System.getProperty("java.io.tmpdir");
  if (temp != null && !temp.isBlank()) places.add(Path.of(temp, APP_NAME, "data"));
  return places;
 }

 /** Takes the first location that will actually hold the files, and says whether that was a fallback. */
 static boolean dataFolders(List<Path> places) throws IOException {
  Exception refused = null;
  for (Path candidate : places) {
   Path place = candidate.toAbsolutePath().normalize();
   // Never silently select a fresh library if an existing one cannot be written.
   boolean existing = hasExistingLibrary(place);
   // A verified backup is immutable input, not a live database directory.
   if (Files.exists(place.resolve(OfflineBackup.MANIFEST), java.nio.file.LinkOption.NOFOLLOW_LINKS))
    throw new IOException("不能直接启动备份目录，请先使用 OfflineBackup restore 恢复到新的目录。");
   try {
    for (String folder : List.of("mysql/data", "mysql/tmp", "mysql/log", "media", "tomcat", "tmp"))
     Files.createDirectories(place.resolve(folder));
    // A folder that already exists accepts the mkdir without checking anything, so only a write
    // tells whether the account can really use it; desktop.properties and my.ini are the top two.
    // Never probe mysql/data: MySQL's --initialize-insecure refuses a non-empty
    // datadir, and a transient probe file left behind by antivirus/account policy
    // would make the first launch fail before the server can create its tables.
    for (Path folder : List.of(place, place.resolve("mysql"),
      place.resolve("mysql/tmp"), place.resolve("mysql/log"), place.resolve("media"), place.resolve("tomcat"), place.resolve("tmp")))
     acceptsWrites(folder);
    data = place;
    return places.size() > 1 && !place.equals(places.get(0).toAbsolutePath().normalize());
   } catch (Exception denied) {
    if (existing) throw new IOException("已有媒体库无法写入。请保留原目录，检查权限或从已验证备份恢复；不会改用空库。", denied);
    refused = denied;
    System.err.println("MeTube cannot write user data to " + place + "; trying the next location.");
   }
  }
  throw new IOException("找不到可以存放数据的文件夹，试过 " + places + "，最后一次的错误是 " + refused
   + "。请给其中任意一个写入权限。");
 }

 static Path useTempFolder(Path data) throws IOException {
  Path tmp = data.resolve("tmp");
  Files.createDirectories(tmp);
  System.setProperty("java.io.tmpdir", tmp.toString());
  javax.imageio.ImageIO.setCacheDirectory(tmp.toFile());
  return tmp;
 }

 static boolean hasExistingLibrary(Path folder) throws IOException {
  // A known regular-file ancestor cannot contain a library. On some file systems
  // notExists(descendant) is inconclusive for this case, unlike an absent path.
  for (Path ancestor=folder; ancestor!=null; ancestor=ancestor.getParent())
   if (Files.isRegularFile(ancestor, java.nio.file.LinkOption.NOFOLLOW_LINKS)) return false;
  for (String name : List.of("desktop.properties", ".desktop.lock", OfflineBackup.CLEAN_MARKER,
    OfflineBackup.MANIFEST, "mysql/client.ini", "config.properties")) {
   Path path = folder.resolve(name);
   if (!Files.notExists(path, java.nio.file.LinkOption.NOFOLLOW_LINKS)) return true;
  }
  for (String name : List.of("mysql/data", "media")) {
   Path path = folder.resolve(name);
   if (Files.notExists(path, java.nio.file.LinkOption.NOFOLLOW_LINKS)) continue;
   if (!Files.isDirectory(path, java.nio.file.LinkOption.NOFOLLOW_LINKS)) return true;
   try (Stream<Path> entries = Files.list(path)) {
    if (entries.findAny().isPresent()) return true;
   }
  }
  return false;
 }

 static void acceptsWrites(Path folder) throws IOException {
  // Unique CREATE_NEW probe: do not truncate/delete a pre-existing user file or race another launch.
  Path probe = Files.createTempFile(folder, ".metube-write-", ".tmp");
  try { Files.write(probe, new byte[] { 0 }); }
  finally { Files.deleteIfExists(probe); }
 }

 private static String url(int port) { return "http://127.0.0.1:" + port + "/yingku/"; }

 /**
  * Opens the library in its own window and stays alive while that window is up. Closing the window
  * is how the app is quit: the JVM exits and the shutdown hooks take Tomcat and the database with it.
  * The window process is not always the window itself — the browser can hand the profile to one of
  * its own, or die without showing anything — so the page being fetched is what decides, and a
  * window that never appeared is said out loud rather than left running in silence.
  * {@code ownsServer} is false when another instance is already serving; this process then has
  * nothing to shut down and the one holding the library decides when it stops.
  */
 private static void openWindow(int port, boolean ownsServer) {
  if (!windowWanted()) {
   log("Window suppressed by " + WINDOW_SWITCH + ", MeTube is reachable at " + url(port));
   if (ownsServer) stayAlive();
   return;
  }
  List<Path> programs = windowPrograms();
  String address = url(port);
  if (programs.isEmpty()) {
   log("No Edge or Chrome on this machine; trying the default browser.");
   if (!java.awt.GraphicsEnvironment.isHeadless()) {
    JOptionPane.showMessageDialog(null, "未找到 Edge 或 Chrome，将尝试使用系统默认浏览器。\n若未打开，可复制或手动输入：\n" + address,
      "MeTube", JOptionPane.INFORMATION_MESSAGE);
   }
   openBrowser(address);
   if (ownsServer) waitForManualExit(port);
   return;
  }
  WindowState state = WindowState.MISSING;
  try {
   /* One browser being broken says nothing about the other, and which of the two a machine holds in
      working order is not something this launcher can know in advance, so each is tried in turn and
      only a window that never painted moves on to the next. */
   for (Path program : programs) {
    state = WindowState.MISSING;
    try {
     Path profile = windowProfile(data, program);
     Files.createDirectories(profile);
     state = showWindow(withFlags(windowArgs(program, address, profile)), profile);
    } catch (IOException refused) {
     /* A data folder that will not hold a profile is the same machine where the isolated window can
        never start, so this is not worth failing over — the address still has a window to reach. */
     log("MeTube could not prepare its own window profile: " + refused);
    }
    /* A browser that is managed, mid-update, or holding a profile another process locked can start
       and die without painting anything. Its own profile still gives a window with no tab strip and
       no address bar, which is nearer the app that was asked for than a tab. */
    if (state == WindowState.MISSING) {
     log("The window on MeTube's own profile never painted; using the browser's own profile.");
     state = showWindow(withFlags(sharedWindowArgs(program, address)), null);
    }
    if (state != WindowState.MISSING) break;
    if (programs.size() > 1) log("Nothing on screen from " + program.getFileName() + ", trying the other browser.");
   }
  } catch (InterruptedException left) {
   Thread.currentThread().interrupt();
   return;
  }
  if (!ownsServer) return;
  switch (state) {
   case CLOSED -> {
    log("Window closed, stopping MeTube.");
    System.exit(0);
   }
   case HANDED_OVER -> {
    log("The browser took the page into a window of its own, so this process cannot watch it.");
    waitForManualExit(port);
   }
   case MISSING -> {
    if (noWindow(port)) waitForManualExit(port);
    else System.exit(0);
   }
  }
 }

 /**
  * Runs one window command and says what it turned out to be. A process still alive once the
  * hand-off wait is over has shown its window, and is watched until the user closes it — unless the
  * page itself never started, which is what a window parked on a browser error page looks like from
  * here: that window is closed and reported as missing so the next profile gets its turn.
  */
 private static WindowState showWindow(List<String> command, Path profile) throws InterruptedException {
  Process window;
  long startedAt = System.nanoTime();
  try {
   window = new ProcessBuilder(command).start();
  } catch (IOException refused) {
   log("The application window could not be started: " + refused);
   return WindowState.MISSING;
  }
  log("Window process pid " + window.pid() + " for " + Path.of(command.get(0)).getFileName() + " " + command.get(1));
  boolean diedEarly = window.waitFor(HANDOFF_WAIT_SECONDS, TimeUnit.SECONDS);
  WindowState state;
  boolean killed = false;
  boolean watchedProfile = false;
  int successors = 0;
  if (diedEarly && window.exitValue() == 0) {
   boolean pageSeen = awaitPageRequest(startedAt) > startedAt;
   /* Edge can start, hand the window to a browser process it spawns itself and exit 0. That exit is
      not the user closing the window: treating it as one tore the server down under a window that
      was still open and left it on a connection-refused page. The processes it left behind are the
      window, so they are watched exactly as the launched process itself would have been. */
   List<ProcessHandle> remaining = window.toHandle().descendants()
     .filter(ProcessHandle::isAlive).collect(Collectors.toList());
   if (!pageSeen) {
    /* Nothing ever asked for the page, so whatever was started never painted; let the next profile try. */
    remaining.forEach(ProcessHandle::destroy);
    state = WindowState.MISSING;
   } else if (remaining.isEmpty()) {
    /* The page is in a window this process never started: a browser already running on the same
       profile took the hand-off. While it lives it keeps the profile's lockfile open, which is the
       one handle that says when its last window is gone, so closing that window still stops MeTube. */
    if (profile == null || !profileInUse(profile)) {
     state = WindowState.HANDED_OVER;
    } else {
     watchedProfile = true;
     awaitProfileRelease(profile);
     state = WindowState.CLOSED;
    }
   } else {
    successors = remaining.size();
    for (ProcessHandle successor : remaining) successor.onExit().join();
    state = WindowState.CLOSED;
   }
  } else if (diedEarly) {
   /* A browser taken out by a signal will not ask for the page afterwards, so holding the ladder ten
      seconds for a request that can no longer arrive only delays the browser that may still work. */
   state = windowState(pageRequestedAt > startedAt ? pageRequestedAt : 0, System.nanoTime());
  } else if (pageBootedAt <= startedAt) {
   /* The browser process can stay up while its renderer dies, leaving a window with an error page in
      it that looks exactly like a working window from here. The login page asks the server who is
      signed in as soon as it runs; a window that never asked never showed the app. Closing it lets
      the ladder try the browser's own profile instead of blocking forever on an empty window. */
   log("The window process stayed up but the page never started; closing it and trying again.");
   closeWindow(window);
   state = WindowState.MISSING;
   killed = true;
  } else {
   window.waitFor();
   state = WindowState.CLOSED;
  }
  /* Which browser, which address and what it did to them is the whole difference between "the window
     is up" and "nothing on screen", and the two look identical from here unless the exit is written down. */
  log("Window attempt " + Path.of(command.get(0)).getFileName() + " " + command.get(1) + ": "
   + (successors > 0 ? "handed the window to " + successors + " process(es), closed "
     : watchedProfile ? "handed the window to the browser already on the profile, closed "
     : diedEarly ? "exited with " + window.exitValue() + " after "
     : (killed ? "never got the page, closed " : "stayed up, closed "))
   + TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedAt) + " ms after starting"
   + ", page " + state);
  return state;
 }

 /** Ends a window that never painted, together with the browser processes it spawned. */
 private static void closeWindow(Process window) throws InterruptedException {
  window.toHandle().descendants().forEach(ProcessHandle::destroy);
  window.destroy();
  if (!window.waitFor(5, TimeUnit.SECONDS)) window.destroyForcibly().waitFor();
 }

 private static final int HANDOFF_WAIT_SECONDS = 15;

 enum WindowState { MISSING, CLOSED, HANDED_OVER }

 /** Whether a window is up somewhere this process cannot see, was closed, or never appeared. */
 static WindowState windowState(long firstRequest, long processExitedAt) {
  if (firstRequest == 0) return WindowState.MISSING;
  return firstRequest > processExitedAt ? WindowState.HANDED_OVER : WindowState.CLOSED;
 }

 /** Waits a little for somebody to ask for the page after a given moment; zero means nobody ever did. */
 private static long awaitPageRequest(long since) throws InterruptedException {
  for (int tick = 0; tick < 40 && pageRequestedAt <= since; tick++) Thread.sleep(250);
  return pageRequestedAt;
 }

 /**
  * Chromium keeps its profile's lockfile open with no sharing for as long as the browser runs, so a
  * file that cannot even be opened for writing is a browser that is still there.
  */
 private static boolean profileInUse(Path profile) {
  if (!System.getProperty("os.name", "").startsWith("Windows")) return false;
  Path lock = profile.resolve("lockfile");
  if (!Files.exists(lock)) return false;
  try (FileChannel opened = FileChannel.open(lock, StandardOpenOption.WRITE)) {
   return false;
  } catch (IOException busy) {
   return true;
  }
 }

 /** Returns once the browser that held the profile has exited, which is when its window is gone. */
 private static void awaitProfileRelease(Path profile) throws InterruptedException {
  Path lock = profile.resolve("lockfile");
  while (true) {
   try (FileChannel opened = FileChannel.open(lock, StandardOpenOption.WRITE)) {
    return;
   } catch (IOException busy) {
    Thread.sleep(1000);
   }
  }
 }

 /** Only the page counts. The health probe hits the api, and an unrelated instance probing us is not a window. */
 static boolean countsAsWindowRequest(String path) {
  return path != null && path.startsWith("/yingku/") && !path.startsWith("/yingku/api/");
 }

 /**
  * The login page asks who is signed in the moment its scripts start, so that one request is the
  * proof that the window shows the app and not the browser's error page. Static files are not
  * proof: a dying renderer can still have fetched some of them.
  */
 static boolean countsAsBoot(String path) {
  return "/yingku/api/auth/me".equals(path);
 }

 /** The app is serving but nothing is on screen: say so, and let the user choose how to get in. */
 private static boolean noWindow(int port) {
  log("No application window could be shown; the address is " + url(port) + ", crash reports left by the browser: " + crashReports());
  if (java.awt.GraphicsEnvironment.isHeadless()) return false;
  int allowed = JOptionPane.showConfirmDialog(null,
   "MeTube 已在本地运行，但独立的应用窗口没能打开（Edge 或 Chrome 可能被损坏或被策略拦住）。\n\n"
    + "要改用普通浏览器窗口打开吗？也可以自己在新窗口里输入这个地址：\n" + url(port),
   "MeTube", JOptionPane.YES_NO_OPTION, JOptionPane.WARNING_MESSAGE);
  if (allowed != JOptionPane.YES_OPTION) return false;
  openBrowser(url(port));
  return true;
 }

 /** A shared/default browser is not owned by this launcher; give the user a normal shutdown control. */
 private static void waitForManualExit(int port) {
  if (java.awt.GraphicsEnvironment.isHeadless()) { stayAlive(); return; }
  JOptionPane.showMessageDialog(null,
    "MeTube 正在本机运行：\n" + url(port)
      + "\n\n请保留此控制窗口。结束使用后，先关闭 MeTube 网页，再点击确定或关闭本窗口，程序将正常停止数据库。"
      + "\n不要使用任务管理器强制结束数据库。",
    "MeTube · 正常退出", JOptionPane.INFORMATION_MESSAGE);
  System.exit(0);
 }

 /** A browser that died instead of showing the page leaves a report behind, and that is the next clue. */
 private static long crashReports() {
  Path reports = data.resolve("window");
  if (!Files.isDirectory(reports)) return -1;
  try (Stream<Path> files = Files.walk(reports)) {
   return files.filter(name -> name.toString().endsWith(".dmp")).count();
  } catch (IOException unreadable) {
   return -1;
  }
 }

 /** The launcher is the only thing holding the server up, so the main thread simply waits. */
 private static void stayAlive() {
  try {
   Thread.currentThread().join();
  } catch (InterruptedException left) {
   Thread.currentThread().interrupt();
  }
 }

 /**
  * Chromium in app mode: a plain window with no tab strip and no address bar, backed by its own
  * profile folder so it never merges into the tabs the user already has open.
  */
 static List<String> windowArgs(Path program, String address, Path profile) {
  return List.of(program.toString(), "--app=" + address, "--user-data-dir=" + profile,
   "--window-size=1440,960", "--window-position=60,50",
   "--no-first-run", "--no-default-browser-check", "--no-service-autorun", "--disable-sync",
   "--disable-extensions", "--disable-background-networking", "--disable-component-update",
   "--metrics-recording-only", "--renderer-process-limit=1", "--js-flags=--max-old-space-size=256",
   "--force_high_performance_gpu",
   "--disable-features=msEdgeCollections,EdgeCollections,msUndersideButton,msEdgeShoppingAssist,msEdgeWorkspaces,msEdgeSplitScreen,msEdgeMiniMenu,msEntityExtraction,EntityExtraction,OnDeviceEntityExtraction");
 }

 /**
  * The same window without the separate profile. A browser that cannot start an isolated one still
  * opens this as its own app window, which is closer to what the user asked for than a tab.
  */
 static List<String> sharedWindowArgs(Path program, String address) {
  return List.of(program.toString(), "--app=" + address,
   "--window-size=1440,960", "--window-position=60,50", "--no-first-run", "--no-default-browser-check",
   "--force_high_performance_gpu");
 }

 /** -Dyingku.window.flags=--enable-logging,--log-file=… adds browser switches; a diagnostic hook. */
 private static List<String> windowFlags() {
  String extra = System.getProperty("yingku.window.flags", "").trim();
  if (extra.isEmpty()) return List.of();
  return Stream.of(extra.split(",")).map(String::trim).filter(flag -> !flag.isEmpty()).toList();
 }

 private static List<String> withFlags(List<String> command) {
  List<String> extra = windowFlags();
  if (extra.isEmpty()) return command;
  var all = new ArrayList<>(command);
  all.addAll(extra);
  return all;
 }

 /** METUBE_NO_WINDOW=1 (or -Dyingku.no.window=true) starts the library with no window at all. */
 static final String WINDOW_SWITCH = "METUBE_NO_WINDOW";
 static final String WINDOW_PROPERTY = "yingku.no.window";
 static boolean windowWanted() {
  String off = System.getProperty(WINDOW_PROPERTY, System.getenv(WINDOW_SWITCH));
  return off == null || off.isBlank() || off.equals("0") || off.equalsIgnoreCase("false");
 }

 /** Edge is part of Windows 10 and 11; Chrome is checked as well. Neither needs a plug-in to run the page. */
 static List<Path> windowPrograms() {
  var edges = new ArrayList<Path>();
  var chromes = new ArrayList<Path>();
  for (String key : List.of("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA")) {
   String root = System.getenv(key);
   if (root == null || root.isBlank()) continue;
   addProgram(edges, root + "/Microsoft/Edge/Application/msedge.exe");
   addProgram(chromes, root + "/Google/Chrome/Application/chrome.exe");
  }
  for (String folder : String.valueOf(System.getenv("PATH")).split(java.io.File.pathSeparator)) {
   addProgram(edges, folder + java.io.File.separator + "msedge.exe");
   addProgram(chromes, folder + java.io.File.separator + "chrome.exe");
  }
  /* Edge first, and every browser of each kind before the next kind. A Chrome off the dev channel has
     been seen dying the moment it is started, on a machine whose Edge opens the same window happily. */
  List<Path> programs = new ArrayList<>(edges);
  programs.addAll(chromes);
  return programs;
 }

 /** A named file that is really there, and is only listed once however many roots reach it. */
 private static void addProgram(List<Path> programs, String candidate) {
  try {
   Path program = Path.of(candidate);
   if (Files.isRegularFile(program)
    && programs.stream().noneMatch(seen -> seen.toString().equalsIgnoreCase(program.toString()))) {
    programs.add(program);
   }
  } catch (java.nio.file.InvalidPathException odd) {
   // A PATH entry can hold anything; a folder we cannot name is simply not the browser.
  }
 }

 /**
  * One profile folder per browser, so that the folder a crashed one left half-written is never the
  * reason the next one refuses to start.
  */
 static Path windowProfile(Path data, Path program) {
  return data.resolve("window").resolve(program.getFileName().toString().replace(".exe", ""));
 }

 private static Properties readState() throws IOException {
  Properties state = new Properties();
  Path file = data.resolve("desktop.properties");
  if (Files.exists(file)) try (InputStream in = Files.newInputStream(file)) { state.load(in); }
  return state;
 }
 private static void writeState(Properties state) throws IOException {
  Path temporary = Files.createTempFile(data, "desktop-", ".tmp");
  try {
   try (var out = Files.newOutputStream(temporary)) {
    state.store(out, "MeTube desktop: private ports, credentials and first-run markers.");
   }
   Files.move(temporary, data.resolve("desktop.properties"),
    java.nio.file.StandardCopyOption.ATOMIC_MOVE, java.nio.file.StandardCopyOption.REPLACE_EXISTING);
  } finally {
   Files.deleteIfExists(temporary);
  }
 }

 private static synchronized void log(String message) {
  String line = java.time.LocalDateTime.now().withNano(0) + " " + message;
  System.out.println(line);
  try {
   Files.writeString(data.resolve("mysql/log/desktop.log"), line + System.lineSeparator(), StandardCharsets.UTF_8,
    java.nio.file.StandardOpenOption.CREATE, java.nio.file.StandardOpenOption.APPEND);
  } catch (IOException ignored) {
   // Losing the log must never be the reason the application fails to start.
  }
 }

 /** A browser diagnostic may never open an existing library or silently fall back. */
 static void requireFreshBrowserFixture(Path directory) throws IOException {
  if (!directory.isAbsolute() || Files.exists(directory, java.nio.file.LinkOption.NOFOLLOW_LINKS))
   throw new IOException("Browser verification requires a fresh absolute data path.");
  if (directory.getParent() == null || !Files.isDirectory(directory.getParent()))
   throw new IOException("Browser verification requires an existing parent directory.");
  // Claim the path atomically; no existing user directory may be reused.
  Files.createDirectory(directory);
 }
 private static final String UPGRADE_MARKER = ".browser-upgrade-fixture";
 /** A resume is permitted only for a cleanly stopped fixture claimed by a prior fresh diagnostic. */
 static void requireUpgradeFixture(Path directory, String token) throws IOException {
  if (!directory.isAbsolute() || !Files.isDirectory(directory, java.nio.file.LinkOption.NOFOLLOW_LINKS) || Files.isSymbolicLink(directory)
   || token == null || !token.matches("[a-f0-9]{64}")) throw new IOException("Upgrade verification requires a claimed fixture and nonce.");
  Path marker = directory.resolve(UPGRADE_MARKER), clean = directory.resolve(OfflineBackup.CLEAN_MARKER);
  if (!Files.isRegularFile(marker, java.nio.file.LinkOption.NOFOLLOW_LINKS) || Files.size(marker) != 64
   || !token.equals(Files.readString(marker, StandardCharsets.US_ASCII))
   || !Files.isRegularFile(clean, java.nio.file.LinkOption.NOFOLLOW_LINKS)
   || !OfflineBackup.CLEAN_VALUE.equals(Files.readString(clean, StandardCharsets.UTF_8)))
   throw new IOException("Upgrade verification will not reuse an unclaimed or unclean library.");
 }
 private static void waitForBrowserFixture(int port) throws Exception {
  Path ready = data.resolve(".browser-smoke-ready");
  Path done = data.resolve(".browser-smoke-done");
  Files.writeString(ready, Integer.toString(port), StandardCharsets.US_ASCII, StandardOpenOption.CREATE_NEW);
  long deadline = System.nanoTime() + TimeUnit.MINUTES.toNanos(5);
  while (System.nanoTime() < deadline) {
   if (Files.isRegularFile(done, java.nio.file.LinkOption.NOFOLLOW_LINKS)) {
    Files.delete(ready); Files.delete(done);
    log("Browser verification requested ordered shutdown.");
    return;
   }
   Thread.sleep(200);
  }
  Files.deleteIfExists(ready);
  throw new IOException("Browser verification deadline expired.");
 }

 /** Local diagnostic only: start the actual packaged service and verify its empty-library API. */
 private static void verifyStartupApi(int port, boolean empty, boolean clean) throws Exception {
  var connection = (HttpURLConnection) new URI(url(port) + "api/auth/me").toURL().openConnection();
  connection.setConnectTimeout(5000);
  connection.setReadTimeout(10000);
  try {
   if (connection.getResponseCode() != 200 || !String.valueOf(connection.getContentType()).contains("json"))
    throw new IOException("Startup verification did not receive the authenticated-session bootstrap API.");
   try (InputStream input = connection.getInputStream()) {
    byte[] body = input.readNBytes(65537);
    if (body.length > 65536 || !startupResponse(body, empty, clean))
     throw new IOException("Startup verification requires the expected preview mode and user database state.");
   }
  } finally { connection.disconnect(); }
 }

 static boolean cleanStartupResponse(byte[] body) throws IOException { return startupResponse(body, true); }
 static boolean startupResponse(byte[] body, boolean empty) throws IOException { return startupResponse(body, empty, true); }
 static boolean startupResponse(byte[] body, boolean empty, boolean clean) throws IOException {
  var result = new com.fasterxml.jackson.databind.ObjectMapper().readTree(body);
  return result != null && result.isObject() && result.has("user") && result.get("user").isNull()
   && result.path("csrf").isTextual() && !result.path("csrf").asText().isBlank()
   && result.path("needsSetup").isBoolean() && result.path("needsSetup").asBoolean() == empty
   && result.path("cleanMode").isBoolean() && result.path("cleanMode").asBoolean() == clean;
 }

 private static int freePort(int preferred) {
  if (usable(preferred)) return preferred;
  int spare = ephemeral();
  log("Port " + preferred + " is busy, MeTube will use " + spare);
  return spare;
 }
 private static boolean usable(int port) {
  try (ServerSocket socket = new ServerSocket(port, 1, java.net.InetAddress.getByName("127.0.0.1"))) {
   return true;
  } catch (IOException busy) {
   return false;
  }
 }
 private static int ephemeral() {
  try (ServerSocket socket = new ServerSocket(0, 1, java.net.InetAddress.getByName("127.0.0.1"))) {
   return socket.getLocalPort();
  } catch (IOException impossible) {
   return PREFERRED_WEB_PORT;
  }
 }

 private static String secret() {
  var bytes = new byte[24];
  new SecureRandom().nextBytes(bytes);
  var hex = new StringBuilder();
  for (byte b : bytes) hex.append(String.format("%02x", b));
  return hex.toString();
 }

 private static String forIni(Path path) { return path.toString().replace('\\', '/'); }

 static Charset mysqlPathCharset() {
  return System.getProperty("os.name", "").startsWith("Windows")
   ? Charset.forName(System.getProperty("native.encoding", Charset.defaultCharset().name()))
   : StandardCharsets.UTF_8;
 }

 static void writeMysqlIni(Path ini, String contents, Charset encoding) throws IOException {
  // mysqld on Windows reads option files in the native ANSI code page, not file.encoding.
  // Refuse a lossy path before replacing the existing option file.
  if (!encoding.newEncoder().canEncode(contents))
   throw new IOException("MySQL option-file path cannot be represented in the system native encoding (" + encoding.name() + ").");
  Files.writeString(ini, contents, encoding);
 }

 /**
  * Brings the bundled database up: the data directory, the two accounts and the schema are created
  * on the first start. Both passwords are random, live only in the user's own data directory, and
  * are kept in desktop.properties so that no crash can leave the library without its credentials.
  */
 private static void startDatabase(Properties state) throws Exception {
  Path ini = data.resolve("mysql/my.ini");
  Path clientIni = data.resolve("mysql/client.ini");
  if (state.getProperty("db.port") == null) state.setProperty("db.port", String.valueOf(freePort(3307)));
  int port = Integer.parseInt(state.getProperty("db.port"));
  if (port < 1 || port > 65535) throw new IOException("Invalid saved database port.");
  Path datadir = data.resolve("mysql/data");
  boolean initialize = prepareDatabaseState(state, datadir);
  // Persist credentials and the selected port before starting or changing MySQL.
  writeState(state);
  writeClientIni(clientIni, port, state.getProperty("root password"));
  writeMysqlIni(ini, """
   [mysqld]
   basedir="%s"
   datadir="%s"
   tmpdir="%s"
   port=%d
   bind-address=127.0.0.1
   mysqlx=0
   character-set-server=utf8mb4
   collation-server=utf8mb4_0900_ai_ci
   max_allowed_packet=64M
   performance_schema=OFF
   innodb_buffer_pool_size=32M
   innodb_log_buffer_size=4M
   table_open_cache=256
   table_open_cache_instances=2
   table_definition_cache=256
   max_connections=32
   thread_cache_size=4
   tmp_table_size=16M
   max_heap_table_size=16M
   temptable_max_ram=33554432
   [client]
   host=127.0.0.1
   port=%d
   protocol=TCP
   """.formatted(forIni(mysqlDirectory), forIni(datadir), forIni(data.resolve("mysql/tmp")), port, port), mysqlPathCharset());
  if (portOpen(port)) throw new IOException("数据库端口已被占用。请正常关闭旧服务，再启动此媒体库；不会连接或关闭未知数据库。");
  if (initialize) {
   log("Creating the local database. This happens only once…");
   if (execute(List.of(mysqld.toString(), "--defaults-file=my.ini", "--initialize-insecure", "--console"), 300) != 0)
    throw new IOException("数据库初始化失败，详见 mysql/log/desktop.log");
  }
  if (portOpen(port)) throw new IOException("Database port was occupied during initialization.");
  // Keep MySQL in the foreground on Windows. Its restart monitor can fail to
  // relaunch the server from a non-ASCII path, and debug mode can delay shutdown.
  List<String> serverCommand = new ArrayList<>(List.of(mysqld.toString(), "--defaults-file=my.ini"));
  if (System.getProperty("os.name", "").startsWith("Windows")) serverCommand.add("--no-monitor");
  serverCommand.add("--console");
  database = new ProcessBuilder(serverCommand).directory(data.resolve("mysql").toFile())
   .redirectOutput(data.resolve("mysql/log/mysqld.out").toFile())
   .redirectError(data.resolve("mysql/log/mysqld.err").toFile()).start();
  for (int attempt = 0; attempt < 200 && database.isAlive() && !portOpen(port); attempt++) Thread.sleep(250);
  if (!database.isAlive() || !portOpen(port)) throw new IOException("数据库没能启动，详见 mysql/log/mysqld.err");
  boolean applied = "applied".equals(state.getProperty("accounts"));
  boolean configured = !initialize && awaitConnection(port, clientIni);
  if (!configured && (applied || !awaitConnection(port, null))) {
   log("MySQL identity probe: " + databaseProbeStatus);
   throw new IOException("数据库身份或已保存的凭据无法确认；不会重置已有数据库。");
  }
  log("Verified local database is up on 127.0.0.1:" + port);
  if (!applied) accounts(port, clientIni, state, configured);
  if (!ping(port, clientIni)) throw new IOException("Database account verification failed.");
  writeSettings(port, state.getProperty("app password"));
  System.setProperty("yingku.config", data.resolve("config.properties").toString());
  importSchema(port, clientIni);
 }

 /** A missing/unknown existing datadir is never an invitation to generate a new library. */
 static boolean prepareDatabaseState(Properties state, Path datadir) throws IOException {
  boolean initialized = Files.isDirectory(datadir.resolve("mysql"), java.nio.file.LinkOption.NOFOLLOW_LINKS);
  String marker = state.getProperty("accounts");
  boolean applied = "applied".equals(marker);
  if (marker != null && !applied && !"pending".equals(marker)) throw new IOException("Unknown desktop account state.");
  String root = state.getProperty("root password"), app = state.getProperty("app password");
  boolean hasCredentials = root != null && app != null && root.matches("[a-f0-9]{48}") && app.matches("[a-f0-9]{48}");
  if ((root != null || app != null || marker != null || initialized) && !hasCredentials)
   throw new IOException("Existing desktop state or database has no recoverable credentials; preserve its files.");
  if (!initialized) {
   if (applied) throw new IOException("Existing desktop database is missing; restore it instead of initializing.");
   try (Stream<Path> files = Files.list(datadir)) {
    if (files.findAny().isPresent()) throw new IOException("Incomplete database directory; preserve it for recovery.");
   }
  }
  if (!hasCredentials) {
   state.setProperty("root password", secret());
   state.setProperty("app password", secret());
  }
  if (!applied) state.setProperty("accounts", "pending");
  return !initialized;
 }

 /**
  * Creates the schema, the unprivileged application account and a root password. Re-running the
  * batch is safe, and trying it both with and without the stored root password means a crash
  * between the password change and the marker below still recovers on the next start.
  */
 private static void accounts(int port, Path clientIni, Properties state, boolean configured) throws IOException {
  String root = state.getProperty("root password");
  String account = state.getProperty("app password");
  String sql = """
   CREATE DATABASE IF NOT EXISTS media_platform CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
   CREATE USER IF NOT EXISTS 'yingku'@'127.0.0.1' IDENTIFIED BY '%s';
   ALTER USER 'yingku'@'127.0.0.1' IDENTIFIED BY '%s';
   GRANT SELECT,INSERT,UPDATE,DELETE ON media_platform.* TO 'yingku'@'127.0.0.1';
   ALTER USER 'root'@'localhost' IDENTIFIED BY '%s';
   FLUSH PRIVILEGES;
   """.formatted(account, account, root);
  Path authentication = configured ? clientIni : null;
  if (ping(port, authentication) && query(port, authentication, sql, "数据库账号")) {
   state.setProperty("accounts", "applied");
   writeState(state);
   return;
  }
  throw new IOException("数据库账号创建失败，详见 mysql/log/desktop.log");
 }

 private static void writeClientIni(Path clientIni, int port, String root) throws IOException {
  Path temporary = Files.createTempFile(clientIni.getParent(), "client-", ".tmp");
  try {
   Files.writeString(temporary, "[client]\nhost=127.0.0.1\nport=" + port
    + "\nuser=root\npassword=" + root + "\nprotocol=TCP\n", StandardCharsets.US_ASCII);
   Files.move(temporary, clientIni, java.nio.file.StandardCopyOption.ATOMIC_MOVE,
    java.nio.file.StandardCopyOption.REPLACE_EXISTING);
  } finally { Files.deleteIfExists(temporary); }
 }

 /** The application reads its database settings from here, so they are rewritten on every start. */
 private static void writeSettings(int port, String account) throws IOException {
  var settings = new Properties();
  settings.setProperty("db.url", "jdbc:mysql://127.0.0.1:" + port
   + "/media_platform?useUnicode=true&characterEncoding=UTF-8&serverTimezone=Asia/Shanghai&allowPublicKeyRetrieval=true&useSSL=false");
  settings.setProperty("db.username", "yingku");
  settings.setProperty("db.password", account);
  settings.setProperty("media.root", data.resolve("media").toString());
  try (var out = Files.newOutputStream(data.resolve("config.properties"))) {
   settings.store(out, "MeTube desktop: derived from desktop.properties. Keep this file private.");
  }
 }

 private static boolean awaitConnection(int port, Path clientIni) throws InterruptedException {
  for (int attempt = 0; attempt < 20 && database != null && database.isAlive(); attempt++) {
   if (ping(port, clientIni)) return true;
   Thread.sleep(500);
  }
  return false;
 }

 /** The migrations are written to be idempotent, so replaying them after an update is safe. */
 private static void importSchema(int port, Path clientIni) throws IOException {
  if (!query(port, clientIni, withoutSeededAccount(Files.readString(schema, StandardCharsets.UTF_8)), "基础表结构"))
   throw new IOException("表结构导入失败，详见 mysql/log/desktop.log");
  try (Stream<Path> files = Files.list(migrations)) {
   for (Path file : files.filter(name -> name.toString().endsWith(".sql")).sorted(Comparator.naturalOrder()).collect(Collectors.toList()))
    if (!query(port, clientIni, withoutSeededAccount(Files.readString(file, StandardCharsets.UTF_8)), file.getFileName().toString()))
     throw new IOException("迁移 " + file.getFileName() + " 失败，详见 mysql/log/desktop.log");
  }
 }

 /**
  * The schema seeds the shared course account, whose password is written in the repository, so a
  * private desktop install drops that one insert: nobody logs in with a published password, and
  * LibraryServiceImpl.register then makes the first local account the owner of the library.
  */
 private static String withoutSeededAccount(String sql) {
  return sql.replaceAll("(?is)insert\\s+ignore\\s+into\\s+`user`\\s*\\([^;]*;", "")
   .replaceAll("(?m)^\\s*--[^\\n]*bootstrap[^\\n]*\\n", "");
 }

 private static boolean ping(int port, Path clientIni) {
  List<String> command = command(List.of(), port, clientIni);
  command.addAll(List.of("--default-character-set=utf8mb4", "--batch", "--skip-column-names",
   "--raw", "--connect-timeout=2", "-e", "SELECT CONCAT('METUBE_DATADIR:',HEX(@@datadir))"));
  try {
   var response = NativeCommand.run(command, 5, null, data.resolve("mysql"));
   if (response.exitCode() != 0) {
    var code = java.util.regex.Pattern.compile("(?m)\\bERROR ([0-9]{4})\\b").matcher(response.output());
    databaseProbeStatus = "client exit " + response.exitCode() + (code.find() ? ", MySQL error " + code.group(1) : ", no numeric MySQL error");
    return false;
   }
   boolean matches = matchesDataDirectory(response.output(), mysqlPathCharset(), data.resolve("mysql/data"));
   databaseProbeStatus = matches ? "matching data directory" : "missing, ambiguous or mismatched authenticated data directory identity";
   return matches;
  } catch (IOException unavailable) {
   databaseProbeStatus = "client invocation failed or timed out";
   return false;
  }
 }

 // Hex avoids Windows console code-page loss, and a tagged row keeps warnings separate
 // without accepting an arbitrary path or logging credentials/actual directory names.
 static String decodeDataDirectory(String output) { return decodeDataDirectory(output, mysqlPathCharset()); }

 static String decodeDataDirectory(String output, Charset nativeCharset) {
  var candidates = decodeDataDirectories(output, nativeCharset);
  return candidates.isEmpty() ? null : candidates.get(0);
 }

 private static List<String> decodeDataDirectories(String output, Charset nativeCharset) {
  var rows = output.lines().filter(line -> line.startsWith("METUBE_DATADIR:")).toList();
  if (rows.size() != 1) return List.of();
  String hex = rows.get(0).substring("METUBE_DATADIR:".length());
  if (hex.isEmpty() || hex.length() > 65536 || (hex.length() & 1) != 0 || !hex.matches("[a-fA-F0-9]+")) return List.of();
  byte[] bytes = java.util.HexFormat.of().parseHex(hex);
  var candidates = new ArrayList<String>(2);
  for (Charset encoding : List.of(StandardCharsets.UTF_8, nativeCharset)) {
   try {
    String candidate = encoding.newDecoder().decode(java.nio.ByteBuffer.wrap(bytes)).toString();
    if (!candidates.contains(candidate)) candidates.add(candidate);
   } catch (CharacterCodingException malformed) { /* Strict decoding: no replacement bytes. */ }
  }
  return candidates;
 }

 static boolean matchesDataDirectory(String output, Charset nativeCharset, Path expected) {
  // Some valid GBK byte pairs also form valid UTF-8. Decoding success alone is
  // not identity. Accept only an actual directory match, refusing ambiguity
  // when another interpretation names a different existing directory.
  boolean matched = false;
  for (String candidate : decodeDataDirectories(output, nativeCharset)) {
   try {
    Path path = Path.of(candidate);
    if (!path.isAbsolute() || Files.notExists(path)) continue;
    if (!Files.isDirectory(path) || !Files.isSameFile(path, expected)) return false;
    matched = true;
   } catch (java.nio.file.InvalidPathException invalid) { /* Not a possible native directory. */ }
   catch (IOException | SecurityException unavailable) { return false; }
  }
  return matched;
 }

 static boolean sameDataDirectory(String actual, Path expected) {
  if (actual == null) return false;
  try {
   Path path = Path.of(actual);
   return path.isAbsolute() && Files.isDirectory(path) && Files.isSameFile(path, expected);
  } catch (IOException | IllegalArgumentException unavailable) { return false; }
 }

 private static List<String> command(List<String> base, int port, Path clientIni) {
  var command = new ArrayList<String>();
  command.add(mysqlClient.toString());
  /* Before the first run writes client.ini, root still answers over TCP without a password. */
  if (clientIni != null) command.add("--defaults-file=client.ini");
  else command.add("--no-defaults");
  command.add("--no-login-paths");
  if (clientIni == null) command.add("--skip-password");
  command.addAll(List.of("--user=root", "--protocol=TCP", "--host=127.0.0.1", "--port=" + port));
  return command;
 }

 private static boolean portOpen(int port) {
  try (var socket = new java.net.Socket()) {
   socket.connect(new java.net.InetSocketAddress("127.0.0.1", port), 400);
   return true;
  } catch (IOException closed) {
   return false;
  }
 }

 private static boolean query(int port, Path clientIni, String sql, String label) throws IOException {
  return query(port, clientIni, sql, label, false);
 }

 /** A quiet probe is one whose failure is expected, such as the second of the two credential attempts below. */
 private static boolean query(int port, Path clientIni, String sql, String label, boolean quiet) throws IOException {
  List<String> command = command(List.of(), port, clientIni);
  command.add("--default-character-set=utf8mb4");
  if (execute(command, 180, sql, quiet) != 0) {
   if (!quiet) log(label + " 未能执行");
   return false;
  }
  return true;
 }

 /** Native child processes are given a closed stdin and their output is folded into one stream. */
 private static int execute(List<String> command, int seconds) throws IOException { return execute(command, seconds, null, false); }
 private static int execute(List<String> command, int seconds, String stdin) throws IOException { return execute(command, seconds, stdin, false); }
 private static int execute(List<String> command, int seconds, String stdin, boolean quiet) throws IOException {
  var result = NativeCommand.run(command, seconds, stdin, data.resolve("mysql"));
  // SQL can contain generated credentials; never forward its native error text into logs.
  if (result.exitCode() != 0 && !quiet) {
   String detail = stdin == null ? result.output().trim() : "";
   log(Path.of(command.get(0)).getFileName() + " exited with " + result.exitCode()
    + (detail.isBlank() ? "" : ": " + detail));
  }
  return result.exitCode();
 }

 private static void serve(int port) throws Exception {
  var tomcat = new Tomcat();
  server = tomcat;
  tomcat.setBaseDir(data.resolve("tomcat").toString());
  tomcat.setPort(port);
  tomcat.getConnector().setProperty("address", "127.0.0.1");
  tomcat.getConnector().setProperty("maxThreads", "24");
  tomcat.getConnector().setProperty("minSpareThreads", "2");
  tomcat.getConnector().setProperty("acceptCount", "32");
  tomcat.getConnector().setMaxPostSize(1084227584);
  var context = tomcat.addWebapp("/yingku", webapp.toString());
  context.setParentClassLoader(DesktopLauncher.class.getClassLoader());
  var cookies = new org.apache.tomcat.util.http.Rfc6265CookieProcessor();
  cookies.setSameSiteCookies("lax");
  context.setCookieProcessor(cookies);
  context.getPipeline().addValve(new org.apache.catalina.valves.ValveBase() {
   @Override
   public void invoke(org.apache.catalina.connector.Request request, org.apache.catalina.connector.Response response)
     throws java.io.IOException, jakarta.servlet.ServletException {
    if (countsAsWindowRequest(request.getRequestURI())) pageRequestedAt = System.nanoTime();
    if (countsAsBoot(request.getRequestURI())) pageBootedAt = System.nanoTime();
    getNext().invoke(request, response);
   }
  });
  tomcat.start();
 }

 private static void stopDesktop() {
  boolean webStopped = true;
  if (server != null) try {
   server.stop();
   server.destroy();
  } catch (Exception refused) {
   webStopped = false;
   log("Web service shutdown was not confirmed.");
  }
  boolean databaseStopped = stopDatabase();
  if (databaseReady && webStopped && databaseStopped) {
   try {
    Files.writeString(data.resolve(OfflineBackup.CLEAN_MARKER), OfflineBackup.CLEAN_VALUE,
     StandardCharsets.UTF_8, StandardOpenOption.CREATE_NEW);
    log("Clean desktop shutdown recorded; offline backup is available.");
   } catch (IOException refused) {
    log("Clean shutdown marker could not be written.");
   }
  }
 }

 private static boolean stopDatabase() {
  if (database == null || !database.isAlive()) return false;
  try {
   Properties state = readState();
   int port = Integer.parseInt(state.getProperty("db.port", "0"));
   if (port <= 0) return false;
   Path authentication = data.resolve("mysql/client.ini");
   if (!ping(port, authentication)) {
    if (!"pending".equals(state.getProperty("accounts")) || !ping(port, null)) return false;
    authentication = null;
   }
   if (!database.isAlive() || !query(port, authentication, "SHUTDOWN;", "数据库关闭")) return false;
   if (!database.waitFor(30, TimeUnit.SECONDS) || database.exitValue() != 0) return false;
   log("Local database stopped cleanly.");
   return true;
  } catch (Exception refused) {
   if (refused instanceof InterruptedException) Thread.currentThread().interrupt();
   log("Database shutdown was not confirmed; offline backup is blocked.");
   return false;
  }
 }

 private static void openBrowser(String url) {
  try {
   if (Desktop.isDesktopSupported() && Desktop.getDesktop().isSupported(Desktop.Action.BROWSE)) Desktop.getDesktop().browse(URI.create(url));
   else new ProcessBuilder("rundll32.exe", "url.dll", "FileProtocolHandler", url).start();
  } catch (Exception refused) {
   log("无法自动打开浏览器，请手动访问 " + url);
   if (!java.awt.GraphicsEnvironment.isHeadless())
    JOptionPane.showMessageDialog(null, "无法自动打开浏览器。请手动打开浏览器并输入：\n" + url, "MeTube", JOptionPane.WARNING_MESSAGE);
  }
 }

 private static void report(Throwable failure) {
  String message = failure.getMessage() == null ? failure.getClass().getSimpleName() : failure.getMessage();
  if (data != null) log("Startup failed: " + message);
  System.err.println("MeTube could not start: " + message);
  if (java.awt.GraphicsEnvironment.isHeadless()) return;
  JOptionPane.showMessageDialog(null, "MeTube 无法启动：\n" + message + "\n\n详细信息见\n"
    + (data == null ? "%LOCALAPPDATA%\\MeTube\\data\\mysql\\log\\desktop.log" : data.resolve("mysql/log/desktop.log")), "MeTube", JOptionPane.ERROR_MESSAGE);
 }
}
