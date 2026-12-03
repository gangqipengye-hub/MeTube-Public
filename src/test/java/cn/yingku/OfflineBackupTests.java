package cn.yingku;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import java.io.IOException;
import java.nio.file.*;
import static org.junit.jupiter.api.Assertions.*;

class OfflineBackupTests {
 @TempDir Path temp;
 private Path fixture() throws Exception {
  Path data = Files.createDirectory(temp.resolve("library"));
  Files.createDirectories(data.resolve("mysql/data/mysql"));
  Files.createDirectories(data.resolve("media/videos"));
  Files.writeString(data.resolve("desktop.properties"), "synthetic fixture");
  Files.writeString(data.resolve("mysql/client.ini"), "synthetic fixture");
  Files.writeString(data.resolve("mysql/data/mysql/metadata"), "database fixture");
  Files.writeString(data.resolve("media/videos/媒体.mp4"), "media fixture");
  Files.writeString(data.resolve(OfflineBackup.CLEAN_MARKER), OfflineBackup.CLEAN_VALUE);
  Files.writeString(data.resolve("not-in-backup.log"), "temporary log");
  return data;
 }
 @Test void copiesDatabaseMediaAndPrivateStateTogetherAndDetectsTampering() throws Exception {
  Path data = fixture(), backup = temp.resolve("backup");
  OfflineBackup.create(data, backup);
  OfflineBackup.verify(backup);
  assertEquals("media fixture", Files.readString(backup.resolve("media/videos/媒体.mp4")));
  assertFalse(Files.exists(backup.resolve("not-in-backup.log")));
  assertFalse(Files.exists(backup.resolve(".desktop.lock")));
  assertThrows(IOException.class, () -> OfflineBackup.create(data, backup));
  Files.writeString(backup.resolve("media/videos/媒体.mp4"), "changed");
  assertThrows(IOException.class, () -> OfflineBackup.verify(backup));
  assertEquals("media fixture", Files.readString(data.resolve("media/videos/媒体.mp4")));
 }
 @Test void refusesActiveOrUncleanLibraryAndNestedDestination() throws Exception {
  Path data = fixture(), backup = temp.resolve("backup");
  try (DesktopDataLock owner = DesktopDataLock.tryAcquire(data)) {
   assertNotNull(owner);
   assertNull(DesktopDataLock.tryAcquire(data));
   assertThrows(IOException.class, () -> OfflineBackup.create(data, backup));
  }
  assertThrows(IOException.class, () -> OfflineBackup.create(data, data.resolve("nested")));
  Files.delete(data.resolve(OfflineBackup.CLEAN_MARKER));
  assertThrows(IOException.class, () -> OfflineBackup.create(data, backup));
  assertFalse(Files.exists(backup));
 }
 @Test void rejectsAddedOrMissingMedia() throws Exception {
  Path data = fixture(), backup = temp.resolve("backup");
  OfflineBackup.create(data, backup);
  Files.writeString(backup.resolve("media/extra"), "extra");
  assertThrows(IOException.class, () -> OfflineBackup.verify(backup));
  Files.delete(backup.resolve("media/extra"));
  Files.delete(backup.resolve("media/videos/媒体.mp4"));
  assertThrows(IOException.class, () -> OfflineBackup.verify(backup));
 }
 @Test void restoresToIndependentNewDirectoryAndProtectsBackupFromLauncher() throws Exception {
  Path data = fixture(), backup = temp.resolve("backup"), restored = temp.resolve("restored");
  OfflineBackup.create(data, backup);
  byte[] manifest = Files.readAllBytes(backup.resolve(OfflineBackup.MANIFEST));
  assertThrows(IOException.class, () -> DesktopLauncher.dataFolders(java.util.List.of(backup)));
  assertFalse(Files.exists(backup.resolve("tomcat")));
  OfflineBackup.restore(backup, restored);
  assertFalse(Files.exists(restored.resolve(OfflineBackup.MANIFEST)));
  assertEquals("database fixture", Files.readString(restored.resolve("mysql/data/mysql/metadata")));
  assertEquals("synthetic fixture", Files.readString(restored.resolve("desktop.properties")));
  assertEquals("media fixture", Files.readString(restored.resolve("media/videos/媒体.mp4")));
  Files.writeString(restored.resolve("media/videos/媒体.mp4"), "changed independently");
  OfflineBackup.verify(backup);
  assertArrayEquals(manifest, Files.readAllBytes(backup.resolve(OfflineBackup.MANIFEST)));
  assertThrows(IOException.class, () -> OfflineBackup.restore(backup, restored));
  assertThrows(IOException.class, () -> OfflineBackup.restore(backup, backup.resolve("nested")));
  assertEquals("changed independently", Files.readString(restored.resolve("media/videos/媒体.mp4")));
 }
 @Test void corruptBackupCannotPublishPartialRestore() throws Exception {
  Path data = fixture(), backup = temp.resolve("backup"), restored = temp.resolve("restored");
  OfflineBackup.create(data, backup);
  Files.writeString(backup.resolve("mysql/data/mysql/metadata"), "corrupted");
  assertThrows(IOException.class, () -> OfflineBackup.restore(backup, restored));
  assertFalse(Files.exists(restored));
  assertEquals("database fixture", Files.readString(data.resolve("mysql/data/mysql/metadata")));
 }

}
