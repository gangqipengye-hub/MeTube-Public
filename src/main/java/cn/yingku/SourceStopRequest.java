package cn.yingku;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Arrays;

/** Private source-worktree stop request, not an HTTP or remote control endpoint. */
final class SourceStopRequest {
    private SourceStopRequest() {}

    static boolean matches(Path file, String instance) throws IOException {
        if (instance == null || !instance.matches("[a-f0-9]{32}")) return false;
        if (!Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS)) return false;
        try (InputStream input = Files.newInputStream(file, StandardOpenOption.READ, LinkOption.NOFOLLOW_LINKS)) {
            // One extra byte rejects oversized files without reading an unbounded input.
            byte[] actual = input.readNBytes(33);
            return Arrays.equals(actual, instance.getBytes(StandardCharsets.US_ASCII));
        }
    }
}
