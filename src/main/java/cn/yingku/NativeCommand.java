package cn.yingku;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.List;
import java.util.concurrent.*;

/** Drain both directions concurrently. Bound memory and elapsed time even if a child stalls. */
final class NativeCommand {
 static final int MAX_OUTPUT = 64 * 1024;
 record Result(int exitCode, String output) {}
 private NativeCommand() {}

 static Result run(List<String> command, int seconds, String stdin) throws IOException {
  return run(command, seconds, stdin, null);
 }

 static Result run(List<String> command, int seconds, String stdin, Path workingDirectory) throws IOException {
  if (seconds <= 0) throw new IllegalArgumentException("Timeout must be positive");
  long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(seconds);
  ProcessBuilder builder = new ProcessBuilder(command).redirectErrorStream(true);
  if (workingDirectory != null) builder.directory(workingDirectory.toFile());
  Process child = builder.start();
  ExecutorService io = Executors.newFixedThreadPool(2, task -> {
   Thread t = new Thread(task, "metube-native-io");
   t.setDaemon(true);
   return t;
  });
  Future<String> output = io.submit(() -> {
   try (var stream = child.getInputStream(); var saved = new ByteArrayOutputStream()) {
    byte[] buffer = new byte[8192];
    boolean truncated = false;
    for (int n; (n = stream.read(buffer)) != -1;) {
     int keep = Math.min(n, MAX_OUTPUT - saved.size());
     saved.write(buffer, 0, keep);
     if (keep < n) truncated = true;
    }
    return saved.toString(StandardCharsets.UTF_8) + (truncated ? "\n[output truncated]" : "");
   }
  });
  Future<?> input = io.submit(() -> {
   try (var stream = child.getOutputStream()) {
    if (stdin != null) stream.write(stdin.getBytes(StandardCharsets.UTF_8));
   }
   return null;
  });
  try {
   if (!child.waitFor(remaining(deadline), TimeUnit.NANOSECONDS)) throw new TimeoutException();
   String captured = output.get(remaining(deadline), TimeUnit.NANOSECONDS);
   try {
    input.get(remaining(deadline), TimeUnit.NANOSECONDS);
   } catch (ExecutionException failedWrite) {
    if (child.exitValue() == 0) throw new IOException("Native command input failed", failedWrite.getCause());
   }
   return new Result(child.exitValue(), captured);
  } catch (TimeoutException timeout) {
   throw new IOException("Native command timed out: " + java.nio.file.Path.of(command.get(0)).getFileName(), timeout);
  } catch (InterruptedException interrupted) {
   Thread.currentThread().interrupt();
   throw new IOException("Native command interrupted", interrupted);
  } catch (ExecutionException failure) {
   throw new IOException("Native command output failed", failure.getCause());
  } finally {
   if (child.isAlive()) {
    child.descendants().forEach(ProcessHandle::destroyForcibly);
    child.destroyForcibly();
   }
   input.cancel(true);
   output.cancel(true);
   io.shutdownNow();
  }
 }

 private static long remaining(long deadline) throws TimeoutException {
  long nanos = deadline - System.nanoTime();
  if (nanos <= 0) throw new TimeoutException();
  return nanos;
 }
}
