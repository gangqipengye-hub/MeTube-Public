package cn.yingku;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import static org.junit.jupiter.api.Assertions.*;

class SourceStopRequestTests {
    @TempDir Path root;
    @Test void acceptsOnlyTheExactPrivateRequest() throws Exception {
        String token="a".repeat(32);
        Path request=root.resolve("server-stop.request");
        assertFalse(SourceStopRequest.matches(request,token));
        Files.writeString(request,"b".repeat(32),StandardCharsets.US_ASCII);
        assertFalse(SourceStopRequest.matches(request,token));
        Files.writeString(request,token+"\n",StandardCharsets.US_ASCII);
        assertFalse(SourceStopRequest.matches(request,token));
        Files.writeString(request,token+"x".repeat(8192),StandardCharsets.US_ASCII);
        assertFalse(SourceStopRequest.matches(request,token));
        Files.writeString(request,token,StandardCharsets.US_ASCII);
        assertTrue(SourceStopRequest.matches(request,token));
        assertFalse(SourceStopRequest.matches(request,"bad"));
        assertFalse(SourceStopRequest.matches(root,token));
    }
}
