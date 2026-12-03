package cn.yingku;

import java.io.IOException;
import java.nio.channels.FileChannel;
import java.nio.channels.FileLock;
import java.nio.channels.OverlappingFileLockException;
import java.nio.file.*;

/** One writer or offline backup per desktop data directory. Never unlink the lock file. */
final class DesktopDataLock implements AutoCloseable {
 private final FileChannel channel;
 private final FileLock lock;
 private DesktopDataLock(FileChannel channel, FileLock lock) { this.channel = channel; this.lock = lock; }
 static DesktopDataLock tryAcquire(Path directory) throws IOException {
  Path file = directory.resolve(".desktop.lock");
  FileChannel channel = FileChannel.open(file, StandardOpenOption.CREATE, StandardOpenOption.WRITE, LinkOption.NOFOLLOW_LINKS);
  try {
   FileLock lock = channel.tryLock();
   if (lock != null) return new DesktopDataLock(channel, lock);
  } catch (OverlappingFileLockException busy) {
   // Same JVM (including a test) already owns the lock.
  } catch (IOException | RuntimeException failure) {
   channel.close();
   throw failure;
  }
  channel.close();
  return null;
 }
 @Override public void close() throws IOException {
  try { lock.release(); } finally { channel.close(); }
 }
}
