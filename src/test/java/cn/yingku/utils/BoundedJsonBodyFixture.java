package cn.yingku.utils;

import cn.yingku.personal.PersonalCheckpoint;
import cn.yingku.personal.PersonalJdbc.Rejected;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** No framework dependencies; also executable on the isolated JDK. */
public final class BoundedJsonBodyFixture {
    private static int passed;
    private interface Case { void run() throws Exception; }
    private static void test(String name, Case body) throws Exception {
        body.run(); passed++; System.out.println("PASS: " + name);
    }
    private static void require(boolean value) { if (!value) throw new AssertionError(); }
    private static void status(int expected, Case body) throws Exception {
        try { body.run(); throw new AssertionError("Expected HTTP " + expected); }
        catch (BoundedJsonBody.Refused e) { require(e.status == expected); }
    }
    private static final class Counting extends InputStream {
        int remaining, read;
        Counting(int count) { remaining = count; }
        @Override public int read() { if (remaining == 0) return -1; remaining--; read++; return 'x'; }
        @Override public int read(byte[] data, int offset, int length) {
            Objects.checkFromIndexSize(offset, length, data.length);
            if (length == 0) return 0;
            if (remaining == 0) return -1;
            int n = Math.min(Math.min(length, remaining), 31); // deliberately short/chunked reads
            Arrays.fill(data, offset, offset + n, (byte)'x'); remaining -= n; read += n; return n;
        }
    }
    private static byte[] raw(int n) { return new byte[n]; }
    private static byte[] read(int n, long declared, int limit) throws IOException {
        return BoundedJsonBody.read(new ByteArrayInputStream(raw(n)), declared, limit);
    }
    public static void runAll() throws Exception {
        passed = 0;
        test("known body below limit", () -> require(read(63,63,64).length == 63));
        test("known body exactly at limit", () -> require(read(64,64,64).length == 64));
        test("known Content-Length over limit: no body bytes read", () -> {
            Counting in = new Counting(500); status(413, () -> BoundedJsonBody.read(in,65,64)); require(in.read == 0);
        });
        test("huge declared length rejects without int overflow", () -> {
            Counting in = new Counting(5); status(413, () -> BoundedJsonBody.read(in,Long.MAX_VALUE,64)); require(in.read == 0);
        });
        test("unknown body below limit", () -> require(read(63,-1,64).length == 63));
        test("unknown body exactly at limit", () -> require(read(64,-1,64).length == 64));
        test("unknown body over limit reads only limit+1", () -> {
            Counting in = new Counting(10_000); status(413, () -> BoundedJsonBody.read(in,-1,64)); require(in.read == 65);
        });
        test("understated length cannot bypass cap", () -> {
            Counting in = new Counting(10_000); status(413, () -> BoundedJsonBody.read(in,1,64)); require(in.read == 65);
        });
        test("short read mismatch", () -> status(400, () -> read(63,64,64)));
        test("long read mismatch below cap", () -> status(400, () -> read(63,1,64)));
        test("empty body and unknown length preserved for MVC required-body handling", () -> {
            require(read(0,0,64).length == 0); require(read(0,-1,64).length == 0);
        });
        test("empty body with inconsistent declared length", () -> status(400, () -> read(0,1,64)));
        test("invalid negative length", () -> status(400, () -> read(0,-2,64)));
        test("null body", () -> status(400, () -> BoundedJsonBody.read(null,-1,64)));
        test("UTF-8 exact bytes preserved: Chinese emoji quotes newline", () -> {
            byte[] expected = "{\"text\":\"中文😀\\\"\\n\"}".getBytes(StandardCharsets.UTF_8);
            require(Arrays.equals(expected, BoundedJsonBody.read(new ByteArrayInputStream(expected),-1,expected.length)));
            status(413, () -> BoundedJsonBody.read(new ByteArrayInputStream(expected),-1,expected.length-1));
        });
        test("fragmented stream at exact cap", () -> {
            Counting in = new Counting(1025); require(BoundedJsonBody.read(in,-1,1025).length == 1025); require(in.read == 1025);
        });
        test("read error propagated, no partial body returned", () -> {
            try { BoundedJsonBody.read(new InputStream(){public int read() throws IOException {throw new IOException("private");}},-1,64); throw new AssertionError(); }
            catch(IOException expected) { require(expected.getMessage().equals("private")); }
        });
        test("scope and byte ceilings for seven candidate controllers", () -> {
            Map<String,Integer> caps = Map.of("AnimeWatchPlanController",256,"ClipCollectionsController",256,"MusicCollectionsController",128,
                "MusicHistoryController",8,"PersonalCheckpointsController",8,"PersonalSearchController",8,"VideoWorkspaceController",64);
            for (var entry : caps.entrySet()) require(BoundedJsonBody.limit(entry.getKey(),"futureMethod") == entry.getValue()*1024);
            for (String name : List.of("MusicController","VideoController","AnimeController","AuthController","UploadController"))
                require(BoundedJsonBody.limit(name,"upload") == 0);
            require(BoundedJsonBody.limit("VideoWorkspaceController","save") == 2*1024*1024);
            require(BoundedJsonBody.limit("VideoWorkspaceController","previewTransfer") == 8*1024*1024);
            require(BoundedJsonBody.limit("VideoWorkspaceController","commitTransfer") == 8*1024*1024);
        });
        test("real largest wire cap exactly accepted and +1 refused", () -> {
            int cap=BoundedJsonBody.limit("VideoWorkspaceController","commitTransfer");
            require(read(cap,-1,cap).length==cap);
            Counting in=new Counting(cap+100);status(413,()->BoundedJsonBody.read(in,-1,cap));require(in.read==cap+1);
        });
        test("raw checkpoint exact 2MiB preserved including hash", () -> {
            byte[] payload=new byte[PersonalCheckpoint.MAX_BYTES]; Arrays.fill(payload,(byte)' ');payload[0]='{';payload[payload.length-1]='}';
            String hash=PersonalCheckpoint.hash(payload);
            require(Arrays.equals(payload,PersonalCheckpoint.read("snapshot",hash,new ByteArrayInputStream(payload),payload.length).payload()));
        });
        test("raw checkpoint unknown and understated overflow are both 413", () -> {
            for(long declared:new long[]{-1,1,PersonalCheckpoint.MAX_BYTES}) {
                Counting in=new Counting(PersonalCheckpoint.MAX_BYTES+100);
                try { PersonalCheckpoint.read("snapshot","0".repeat(64),in,declared);throw new AssertionError(); }
                catch(Rejected e){require(e.status==413);require(in.read==PersonalCheckpoint.MAX_BYTES+1);}
            }
        });
        System.out.println("Bounded JSON body: " + passed + " checks passed");
    }
    public static void main(String[] args) throws Exception { runAll(); }
}
