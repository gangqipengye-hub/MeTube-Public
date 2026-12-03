package cn.yingku;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import java.io.IOException;
import java.nio.file.*;
import java.util.Properties;
import static org.junit.jupiter.api.Assertions.*;

class DesktopStartupTests {
 @TempDir Path temp;
 @Test void firstRunPersistsTheSameCredentialsAcrossRetry() throws Exception {
  Path data = Files.createDirectory(temp.resolve("data"));
  Properties state = new Properties();
  assertTrue(DesktopLauncher.prepareDatabaseState(state, data));
  String root = state.getProperty("root password"), app = state.getProperty("app password");
  assertTrue(root.matches("[a-f0-9]{48}"));
  assertTrue(app.matches("[a-f0-9]{48}"));
  assertNotEquals(root, app);
  assertEquals("pending", state.getProperty("accounts"));
  assertTrue(DesktopLauncher.prepareDatabaseState(state, data));
  Files.createDirectory(data.resolve("mysql"));
  assertFalse(DesktopLauncher.prepareDatabaseState(state, data));
  assertEquals(root, state.getProperty("root password"));
  assertEquals(app, state.getProperty("app password"));
  state.setProperty("accounts", "applied");
  assertFalse(DesktopLauncher.prepareDatabaseState(state, data));
  assertEquals("applied", state.getProperty("accounts"));
 }
 @Test void refusesUnrecognizedDatadirMissingAppliedLibraryAndPartialFiles() throws Exception {
  Path data = Files.createDirectory(temp.resolve("data"));
  Path system = Files.createDirectory(data.resolve("mysql"));
  assertThrows(IOException.class, () -> DesktopLauncher.prepareDatabaseState(new Properties(), data));
  Files.delete(system);
  Properties state = new Properties();
  assertTrue(DesktopLauncher.prepareDatabaseState(state, data));
  state.setProperty("accounts", "applied");
  assertThrows(IOException.class, () -> DesktopLauncher.prepareDatabaseState(state, data));
  state.setProperty("accounts", "pending");
  Path partial = Files.writeString(data.resolve("ibdata1"), "private fixture");
  assertThrows(IOException.class, () -> DesktopLauncher.prepareDatabaseState(state, data));
  assertEquals("private fixture", Files.readString(partial));
  state.remove("app password");
  assertThrows(IOException.class, () -> DesktopLauncher.prepareDatabaseState(state, data));
 }
 @Test void databaseIdentityRequiresSameExistingAbsoluteDirectory() throws Exception {
  Path data = Files.createDirectory(temp.resolve("媒体 data"));
  Path other = Files.createDirectory(temp.resolve("other"));
  assertTrue(DesktopLauncher.sameDataDirectory(data.toString(), data));
  assertFalse(DesktopLauncher.sameDataDirectory(other.toString(), data));
  assertFalse(DesktopLauncher.sameDataDirectory("媒体 data", data));
  assertFalse(DesktopLauncher.sameDataDirectory(data.resolve("missing").toString(), data));
 }
 @Test void packagedVerificationRequiresActualCleanEmptyLibraryBootstrap() throws Exception {
  String fixture = "{\"user\":null,\"csrf\":\"fixture\",\"needsSetup\":true,\"cleanMode\":true}";
  assertTrue(DesktopLauncher.cleanStartupResponse(fixture.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
  byte[] full=fixture.replace("\"cleanMode\":true","\"cleanMode\":false").getBytes(java.nio.charset.StandardCharsets.UTF_8);
  assertTrue(DesktopLauncher.startupResponse(full,true,false));
  assertFalse(DesktopLauncher.startupResponse(full,true,true));
  assertFalse(DesktopLauncher.startupResponse(fixture.getBytes(java.nio.charset.StandardCharsets.UTF_8),true,false));
  for (String invalid : java.util.List.of(
    fixture.replace("\"cleanMode\":true", "\"cleanMode\":false"),
    fixture.replace("\"needsSetup\":true", "\"needsSetup\":false"),
    fixture.replace("\"csrf\":\"fixture\"", "\"csrf\":null"),
    "{\"user\":null}", "[]")) {
   assertFalse(DesktopLauncher.cleanStartupResponse(invalid.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
  }
 }

 @Test void browserFixtureNeverReusesAnExistingDataDirectory() throws Exception {
  Path fresh = temp.resolve("browser fixture");
  DesktopLauncher.requireFreshBrowserFixture(fresh);
  assertTrue(Files.isDirectory(fresh));
  Path sentinel = Files.writeString(fresh.resolve("existing"), "keep");
  assertThrows(IOException.class, () -> DesktopLauncher.requireFreshBrowserFixture(fresh));
  assertEquals("keep", Files.readString(sentinel));
  assertThrows(IOException.class, () -> DesktopLauncher.requireFreshBrowserFixture(Path.of("relative")));
  assertThrows(IOException.class, () -> DesktopLauncher.requireFreshBrowserFixture(temp.resolve("missing-parent/fresh")));
 }

 @Test void upgradeFixtureRequiresNonceAndOrderedShutdown() throws Exception {
  Path fixture=Files.createDirectory(temp.resolve("upgrade fixture"));
  String token="a".repeat(64);
  assertThrows(IOException.class,()->DesktopLauncher.requireUpgradeFixture(fixture,token));
  Files.writeString(fixture.resolve(".browser-upgrade-fixture"),token);
  assertThrows(IOException.class,()->DesktopLauncher.requireUpgradeFixture(fixture,token));
  Files.writeString(fixture.resolve(OfflineBackup.CLEAN_MARKER),OfflineBackup.CLEAN_VALUE);
  assertThrows(IOException.class,()->DesktopLauncher.requireUpgradeFixture(fixture,"b".repeat(64)));
  assertDoesNotThrow(()->DesktopLauncher.requireUpgradeFixture(fixture,token));
  assertThrows(IOException.class,()->DesktopLauncher.requireUpgradeFixture(fixture,null));
  assertTrue(DesktopLauncher.startupResponse("{\"user\":null,\"csrf\":\"fixture\",\"needsSetup\":false,\"cleanMode\":true}".getBytes(java.nio.charset.StandardCharsets.UTF_8),false));
 }
 @Test void identityRowIsUnicodeSafeAndCannotBeConfusedWithClientWarnings() {
  String directory = "C:/MeTube/媒体/mysql/data/";
  String hex = java.util.HexFormat.of().formatHex(directory.getBytes(java.nio.charset.StandardCharsets.UTF_8));
  String row = "METUBE_DATADIR:" + hex;
  assertEquals(directory, DesktopLauncher.decodeDataDirectory("mysql: warning\r\n" + row + "\r\n"));
  assertNull(DesktopLauncher.decodeDataDirectory(row + "\n" + row));
  assertNull(DesktopLauncher.decodeDataDirectory("C:/wrong/"));
  assertNull(DesktopLauncher.decodeDataDirectory("METUBE_DATADIR:zz"));
  assertNull(DesktopLauncher.decodeDataDirectory("METUBE_DATADIR:ff",java.nio.charset.StandardCharsets.UTF_8));
 }

 @Test void rawGbkAndUtf8IdentityRowsDecodeStrictlyAndMatchTheActualDirectory() throws Exception {
  var gbk=java.nio.charset.Charset.forName("GBK");
  var utf8=java.nio.charset.StandardCharsets.UTF_8;
  var hex=java.util.HexFormat.of();
  String directory="C:/MeTube/\u6d4b\u8bd5/mysql/data/";
  for(var encoding:java.util.List.of(gbk,utf8)){
   String row="METUBE_DATADIR:"+hex.formatHex(directory.getBytes(encoding));
   assertEquals(directory,DesktopLauncher.decodeDataDirectory("warning\n"+row+"\n",gbk));
  }
  assertNull(DesktopLauncher.decodeDataDirectory("METUBE_DATADIR:b2",gbk));
  assertNull(DesktopLauncher.decodeDataDirectory("METUBE_DATADIR:abc",gbk));
  Path actual=Files.createDirectory(temp.resolve("\u6d4b\u8bd5 data"));
  // Temp paths on another locale may contain characters unavailable in CP936.
  String suffix=actual.getFileName().toString();
  assertEquals(suffix,DesktopLauncher.decodeDataDirectory("METUBE_DATADIR:"+hex.formatHex(suffix.getBytes(gbk)),gbk));
  String utf8Row="METUBE_DATADIR:"+hex.formatHex(actual.toString().getBytes(utf8));
  assertTrue(DesktopLauncher.sameDataDirectory(DesktopLauncher.decodeDataDirectory(utf8Row,gbk),actual));
  if(gbk.newEncoder().canEncode(actual.toString())){
   String nativeRow="METUBE_DATADIR:"+hex.formatHex(actual.toString().getBytes(gbk));
   assertTrue(DesktopLauncher.sameDataDirectory(DesktopLauncher.decodeDataDirectory(nativeRow,gbk),actual));
  }
 }
 @Test void identityMustMatchTheFilesystemEvenWhenGbkBytesAreValidUtf8() throws Exception {
  var gbk=java.nio.charset.Charset.forName("GBK");
  var utf8=java.nio.charset.StandardCharsets.UTF_8;
  var hex=java.util.HexFormat.of();
  assertEquals("c2a9",hex.formatHex("\u6f0f".getBytes(gbk)));
  assertEquals("\u00a9",DesktopLauncher.decodeDataDirectory("METUBE_DATADIR:c2a9",gbk));
  Path actual=Files.createDirectory(temp.resolve("\u6f0f"));
  Path alternative=temp.resolve("\u00a9");
  String utf8Row="METUBE_DATADIR:"+hex.formatHex(actual.toString().getBytes(utf8));
  assertTrue(DesktopLauncher.matchesDataDirectory(utf8Row,gbk,actual));
  assertFalse(DesktopLauncher.matchesDataDirectory(utf8Row,gbk,temp));
  assertFalse(DesktopLauncher.matchesDataDirectory(utf8Row+"\n"+utf8Row,gbk,actual));
  assertFalse(DesktopLauncher.matchesDataDirectory("METUBE_DATADIR:b2",gbk,actual));
  if(gbk.newEncoder().canEncode(actual.toString())){
   String nativeRow="METUBE_DATADIR:"+hex.formatHex(actual.toString().getBytes(gbk));
   assertTrue(DesktopLauncher.matchesDataDirectory(nativeRow,gbk,actual));
   // On an ASCII parent path both complete decodings exist under this temp root.
   if(alternative.toString().equals(DesktopLauncher.decodeDataDirectory(nativeRow,gbk))){
    Files.createDirectory(alternative);
    assertFalse(DesktopLauncher.matchesDataDirectory(nativeRow,gbk,actual));
    assertFalse(DesktopLauncher.matchesDataDirectory(nativeRow,gbk,alternative));
   }
  }
 }
 @Test void mysqlOptionFileUsesNativeBytesAndRefusesLossyOverwrite() throws Exception {
  var gbk=java.nio.charset.Charset.forName("GBK");
  Path ini=temp.resolve("my.ini");
  String text="[mysqld]\ndatadir=\"C:/\u6d4b\u8bd5/mysql/data\"\n";
  DesktopLauncher.writeMysqlIni(ini,text,gbk);
  assertArrayEquals(text.getBytes(gbk),Files.readAllBytes(ini));
  assertThrows(IOException.class,()->DesktopLauncher.writeMysqlIni(ini,text+"\ud83d\ude00",gbk));
  assertArrayEquals(text.getBytes(gbk),Files.readAllBytes(ini));
 }

 @Test void writableDirectoryProbeNeverOverwritesAnExistingUserFile() throws Exception {
  Path directory=Files.createDirectory(temp.resolve("媒体 测试"));
  Path sentinel=Files.writeString(directory.resolve("write-probe.tmp"),"keep");
  DesktopLauncher.acceptsWrites(directory);
  assertEquals("keep",Files.readString(sentinel));
  try(var entries=Files.list(directory)){assertEquals(1,entries.count());}
 }
 @Test void existingLibraryCannotSilentlyFallBackWhenOneDirectoryIsBroken() throws Exception {
  Path library=Files.createDirectory(temp.resolve("已有 library"));
  Path state=Files.writeString(library.resolve("desktop.properties"),"private fixture");
  Files.writeString(library.resolve("mysql"),"not a directory");
  Path fallback=temp.resolve("fresh fallback");
  assertTrue(DesktopLauncher.hasExistingLibrary(library));
  assertThrows(IOException.class,()->DesktopLauncher.dataFolders(java.util.List.of(library,fallback)));
  assertFalse(Files.exists(fallback));
  assertEquals("private fixture",Files.readString(state));
 }
 @Test void blankDirectoryMayUseAlternativeWhenFirstFreshLocationCannotBeCreated() throws Exception {
  Path broken=Files.writeString(temp.resolve("not a folder"),"keep");
  Path empty=Files.createDirectory(temp.resolve("空 库"));
  assertFalse(DesktopLauncher.hasExistingLibrary(broken.resolve("data")));
  assertFalse(DesktopLauncher.hasExistingLibrary(empty));
  assertTrue(DesktopLauncher.dataFolders(java.util.List.of(broken.resolve("data"),empty)));
  assertEquals("keep",Files.readString(broken));
  assertTrue(Files.isDirectory(empty.resolve("mysql/data")));
  assertFalse(DesktopLauncher.dataFolders(java.util.List.of(empty)));
 }
}
