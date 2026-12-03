package cn.yingku;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import java.nio.file.Files;
import java.io.IOException;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

class NativeCommandTests {
 private List<String> command(String mode) {
  return List.of(Path.of(System.getProperty("java.home"), "bin", "java").toString(),
    "-cp", System.getProperty("java.class.path"), Fixture.class.getName(), mode);
 }
 @Test void drainsInputAndOutputConcurrentlyAndCapsCapturedOutput() throws Exception {
  var result = NativeCommand.run(command("exchange"), 15, "x".repeat(256 * 1024));
  assertEquals(0, result.exitCode());
  assertTrue(result.output().startsWith("a".repeat(32)));
  assertTrue(result.output().endsWith("[output truncated]"));
  assertTrue(result.output().length() <= NativeCommand.MAX_OUTPUT + 32);
 }
 @Test void returnsExitCodeAndOutput() throws Exception {
  var result = NativeCommand.run(command("failure"), 15, null);
  assertEquals(7, result.exitCode());
  assertEquals("fixture failure", result.output().trim());
 }
 @Test void childUsesExplicitChineseAndSpaceWorkingDirectory(@TempDir Path temp) throws Exception {
  Path directory=Files.createDirectory(temp.resolve("\u6d4b\u8bd5 working directory"));
  Files.writeString(directory.resolve("client.ini"),"cwd fixture");
  var result=NativeCommand.run(command("cwd"),15,null,directory);
  assertEquals(0,result.exitCode());
  assertEquals("cwd fixture",result.output());
 }
 @Test void enforcesTimeoutEvenWhenChildDoesNotReadInputOrCloseOutput() {
  assertTimeoutPreemptively(Duration.ofSeconds(8), () -> {
   var failure = assertThrows(IOException.class, () -> NativeCommand.run(command("stall"), 2, "x".repeat(2 * 1024 * 1024)));
   assertTrue(failure.getMessage().contains("timed out"));
  });
 }
 public static class Fixture {
  public static void main(String[] args) throws Exception {
   switch (args[0]) {
    case "exchange" -> {
     System.out.print("a".repeat(256 * 1024));
     System.out.flush();
     if (System.in.readAllBytes().length != 256 * 1024) System.exit(9);
    }
    case "failure" -> { System.err.print("fixture failure"); System.exit(7); }
    case "cwd" -> System.out.print(Files.readString(Path.of("client.ini")));
    case "stall" -> Thread.sleep(30_000);
    default -> System.exit(8);
   }
  }
 }
}
