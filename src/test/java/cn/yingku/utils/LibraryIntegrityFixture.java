package cn.yingku.utils;

import java.io.IOException;
import java.lang.reflect.Proxy;
import java.nio.file.*;
import java.security.MessageDigest;
import java.sql.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.atomic.AtomicLong;
import javax.sql.DataSource;
import static cn.yingku.utils.LibraryIntegrity.*;

/** JDK-only fixtures also invoked by the project's JUnit wrapper. */
public final class LibraryIntegrityFixture {
    private static int passed;
    private static final String A = "00000000-0000-0000-0000-000000000001";
    private static final String B = "00000000-0000-0000-0000-000000000002";
    private static final String C = "00000000-0000-0000-0000-000000000003";
    private static final String D = "00000000-0000-0000-0000-000000000004";
    private static final byte[] BYTES = {1,2,3,4,5};
    private static final Limits QUICK = new Limits(100,100,0,Duration.ofSeconds(3));
    private static final Limits DEEP = new Limits(100,100,1000,Duration.ofSeconds(3));
    @FunctionalInterface interface Check { void run(Path root) throws Exception; }
    private static void eq(Object actual, Object expected) {
        if (!Objects.equals(actual,expected)) throw new AssertionError("expected="+expected+" actual="+actual);
    }
    private static void yes(boolean value) { if (!value) throw new AssertionError("Expected true"); }
    private static void no(boolean value) { if (value) throw new AssertionError("Expected false"); }
    private static String video(String id) { return "videos/"+id+".mp4"; }
    private static String cover(String id) { return "covers/"+id+".jpg"; }
    private static String music(String id) { return "music/"+id+".wav"; }
    private static String hash(byte[] bytes) throws Exception { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)); }
    private static Reference ref(String path, Long size, String hash, boolean retired) {
        Kind kind = path.startsWith("covers/")?Kind.COVER:path.startsWith("music/")?Kind.MUSIC:Kind.VIDEO;
        return new Reference(kind,path,size,hash,retired);
    }
    private static Report scan(Path root, Limits limits, Reference... refs) {
        return LibraryIntegrity.inspect(root,new References(List.of(refs),true),limits);
    }
    private static int count(Report r, Finding f) { return r.findings().get(f); }
    private static void put(Path root,String path,byte[] bytes) throws IOException { Files.write(root.resolve(path),bytes); }
    private static void test(String name, Check check) throws Exception {
        Path root = Files.createTempDirectory("metube-integrity-fixture-").toRealPath();
        try {
            for (String folder : List.of("videos","covers","music")) Files.createDirectory(root.resolve(folder));
            check.run(root);
            passed++;
            System.out.println("PASS "+name);
        } finally {
            try(var walk=Files.walk(root)){for(Path p:walk.sorted(Comparator.reverseOrder()).toList()) Files.delete(p);}
        }
    }
    public static void main(String[] args) throws Exception { runAll(); }
    public static void runAll() throws Exception {
        passed=0;
        test("empty library", root -> {
            Report r=scan(root,QUICK);
            yes(r.filesystemComplete());yes(r.referencesComplete());yes(r.orphanCandidatesAvailable());
            eq(r.references(),0);eq(r.managedBytes(),0L);eq(r.findings().values().stream().mapToInt(Integer::intValue).sum(),0);
        });
        test("all three managed kinds",root->{
            put(root,video(A),BYTES);put(root,cover(B),BYTES);put(root,music(C),BYTES);
            Report r=scan(root,DEEP,ref(video(A),5L,hash(BYTES),false),ref(cover(B),null,null,false),ref(music(C),5L,null,false));
            eq(r.managedFiles(),3);eq(r.managedBytes(),15L);eq(r.uniqueManagedReferences(),3);eq(r.hashesVerified(),1);eq(r.bytesHashed(),5L);
            eq(count(r,Finding.UNREFERENCED_CANDIDATE),0);
        });
        test("shared video counted once",root->{
            put(root,video(A),BYTES);Reference ref=ref(video(A),5L,hash(BYTES),false);
            Report r=scan(root,DEEP,ref,ref,ref);
            eq(r.references(),3);eq(r.uniqueManagedReferences(),1);eq(r.sharedVideoPaths(),1);eq(r.hashesVerified(),1);eq(r.bytesHashed(),5L);
        });
        test("retired file not orphan",root->{
            put(root,video(A),BYTES);Report r=scan(root,DEEP,ref(video(A),5L,hash(BYTES),true));
            eq(r.retiredOnlyPaths(),1);eq(count(r,Finding.UNREFERENCED_CANDIDATE),0);
        });
        test("active retired collision",root->{
            put(root,video(A),BYTES);Report r=scan(root,DEEP,ref(video(A),5L,hash(BYTES),true),ref(video(A),5L,hash(BYTES),false));
            eq(count(r,Finding.ACTIVE_RETIRED_CONFLICT),1);eq(r.retiredOnlyPaths(),0);
        });
        test("retired absent separate from active absent",root->{
            Report r=scan(root,QUICK,ref(video(A),5L,null,false),ref(video(B),5L,hash(BYTES),true),ref(cover(C),null,null,false));
            eq(count(r,Finding.MISSING_ACTIVE),2);eq(count(r,Finding.MISSING_RETIRED),1);
        });
        test("unreferenced files not deleted",root->{
            put(root,video(A),BYTES);Report r=scan(root,QUICK);
            eq(count(r,Finding.UNREFERENCED_CANDIDATE),1);yes(Files.exists(root.resolve(video(A))));
            yes(Arrays.equals(BYTES,Files.readAllBytes(root.resolve(video(A)))));
        });
        test("size mismatch",root->{
            put(root,video(A),BYTES);Report r=scan(root,DEEP,ref(video(A),6L,hash(BYTES),false));
            eq(count(r,Finding.SIZE_MISMATCH),1);eq(r.hashesVerified(),0);eq(r.hashDeferred(),1);eq(r.bytesHashed(),0L);
        });
        test("same size hash mismatch",root->{
            put(root,video(A),BYTES);Report r=scan(root,DEEP,ref(video(A),5L,hash(new byte[]{9,8,7,6,5}),false));
            eq(r.hashesMismatched(),1);eq(count(r,Finding.HASH_MISMATCH),1);eq(r.hashesVerified(),0);
        });
        test("quick never reads hash",root->{
            put(root,video(A),BYTES);Report r=scan(root,QUICK,ref(video(A),5L,hash(BYTES),false));
            no(r.deepRequested());eq(r.hashEligible(),1);eq(r.hashDeferred(),1);eq(r.bytesHashed(),0L);
        });
        test("budget not exceeded",root->{
            put(root,video(A),BYTES);put(root,video(B),BYTES);
            Report r=scan(root,new Limits(100,100,5,Duration.ofSeconds(3)),ref(video(A),5L,hash(BYTES),false),ref(video(B),5L,hash(BYTES),false));
            eq(r.hashesVerified(),1);eq(r.hashDeferred(),1);eq(r.bytesHashed(),5L);
        });
        test("conflicting shared size",root->{
            put(root,video(A),BYTES);Report r=scan(root,DEEP,ref(video(A),5L,hash(BYTES),false),ref(video(A),8L,hash(BYTES),false));
            eq(count(r,Finding.REFERENCE_CONFLICT),1);eq(r.bytesHashed(),0L);
        });
        test("conflicting shared digest",root->{
            put(root,video(A),BYTES);Report r=scan(root,DEEP,ref(video(A),5L,hash(BYTES),false),ref(video(A),5L,"0".repeat(64),false));
            eq(count(r,Finding.REFERENCE_CONFLICT),1);eq(r.bytesHashed(),0L);
        });
        test("bad size hash and reference",root->{
            put(root,video(A),BYTES);Report r=scan(root,DEEP,ref(video(A),-1L,"bad",false),ref("videos/../secret.mp4",5L,null,false));
            eq(count(r,Finding.INVALID_SIZE),1);eq(count(r,Finding.INVALID_HASH),1);eq(count(r,Finding.INVALID_REFERENCE),1);
            no(r.referencesComplete());no(r.orphanCandidatesAvailable());eq(r.bytesHashed(),0L);
        });
        test("empty file",root->{
            put(root,video(A),new byte[0]);Report r=scan(root,DEEP,ref(video(A),5L,hash(BYTES),false));
            eq(count(r,Finding.EMPTY_FILE),1);eq(count(r,Finding.SIZE_MISMATCH),1);
        });
        test("unknown file not an orphan candidate",root->{
            put(root,"videos/notes.txt",BYTES);Report r=scan(root,QUICK);
            eq(count(r,Finding.UNMANAGED_ENTRY),1);eq(count(r,Finding.UNREFERENCED_CANDIDATE),0);
        });
        test("subdirectory never traversed",root->{
            Path dir=Files.createDirectory(root.resolve("videos/nested"));Files.write(dir.resolve("private.txt"),BYTES);
            Report r=scan(root,QUICK);eq(count(r,Finding.UNSAFE_ENTRY),1);eq(r.scannedEntries(),1);eq(r.managedFiles(),0);
        });
        test("unavailable folder disables orphan classification",root->{
            Files.delete(root.resolve("covers"));put(root,video(A),BYTES);
            Report r=scan(root,QUICK,ref(cover(B),null,null,false));
            no(r.filesystemComplete());no(r.orphanCandidatesAvailable());eq(count(r,Finding.DIRECTORY_UNAVAILABLE),1);eq(count(r,Finding.MISSING_ACTIVE),0);
        });
        test("linked file not followed",root->{
            Path secret=root.resolve("private.txt");Files.write(secret,BYTES);
            try { Files.createSymbolicLink(root.resolve(video(A)),secret); }
            catch(UnsupportedOperationException|FileSystemException unavailable){System.out.println("  SKIP symlink creation unavailable");return;}
            Report r=scan(root,DEEP,ref(video(A),5L,hash(BYTES),false));
            eq(count(r,Finding.UNSAFE_ENTRY),1);eq(r.bytesHashed(),0L);eq(r.managedFiles(),0);
        });
        test("linked folder refused",root->{
            Files.delete(root.resolve("videos"));Path secret=Files.createDirectory(root.resolve("private"));Files.write(secret.resolve(A+".mp4"),BYTES);
            try{Files.createSymbolicLink(root.resolve("videos"),secret);}catch(UnsupportedOperationException|FileSystemException unavailable){System.out.println("  SKIP symlink creation unavailable");return;}
            Report r=scan(root,DEEP,ref(video(A),5L,hash(BYTES),false));
            no(r.filesystemComplete());eq(r.bytesHashed(),0L);
        });
        test("incomplete references suppress candidate classification",root->{
            put(root,video(A),BYTES);Report r=LibraryIntegrity.inspect(root,new References(List.of(),false),QUICK);
            no(r.referencesComplete());no(r.orphanCandidatesAvailable());eq(count(r,Finding.UNREFERENCED_CANDIDATE),0);
        });
        test("reference cap",root->{
            put(root,video(A),BYTES);Report r=scan(root,new Limits(1,100,0,Duration.ofSeconds(3)),ref(video(B),5L,null,false),ref(video(A),5L,null,false));
            yes(r.referenceLimitReached());no(r.orphanCandidatesAvailable());eq(r.references(),1);
        });
        test("entry cap",root->{
            put(root,video(A),BYTES);put(root,video(B),BYTES);
            Report r=scan(root,new Limits(100,1,0,Duration.ofSeconds(3)),ref(video(C),5L,null,false));
            yes(r.entryLimitReached());no(r.orphanCandidatesAvailable());eq(r.scannedEntries(),1);eq(count(r,Finding.MISSING_ACTIVE),0);
        });
        test("deadline marks partial",root->{
            AtomicLong clock=new AtomicLong();Report r=LibraryIntegrity.inspect(root,new References(List.of(ref(video(A),5L,null,false)),true),
                new Limits(100,100,0,Duration.ofNanos(1)),clock::getAndIncrement);
            yes(r.timedOut());no(r.orphanCandidatesAvailable());
        });
        test("report has no path or digest",root->{
            put(root,video(A),BYTES);String digest=hash(BYTES);Report r=scan(root,DEEP,ref(video(A),5L,digest,false));
            no(r.toString().contains(A));no(r.toString().contains(root.toString()));no(r.toString().contains(digest));
            try{r.findings().clear();throw new AssertionError("mutable report");}catch(UnsupportedOperationException expected){}
        });
        test("duplicate cover is not legitimate shared video",root->{
            put(root,cover(A),BYTES);Reference row=ref(cover(A),null,null,false);Report r=scan(root,QUICK,row,row);
            eq(r.sharedVideoPaths(),0);eq(count(r,Finding.REFERENCE_CONFLICT),1);
        });
        test("JDBC snapshot query contract",root->{
            Jdbc fixture=new Jdbc(false);References refs=IntegrityReferences.read(fixture.source(),10);
            yes(refs.complete());eq(refs.rows().size(),4);yes(fixture.rolledBack);yes(fixture.closed);
            eq(fixture.queries.size(),3);yes(fixture.readOnly);eq(fixture.isolation,Connection.TRANSACTION_REPEATABLE_READ);
            eq(refs.rows().get(1).kind(),Kind.COVER);yes(refs.rows().get(3).retired());
        });
        test("JDBC cap",root->{
            Jdbc fixture=new Jdbc(false);References refs=IntegrityReferences.read(fixture.source(),1);
            no(refs.complete());eq(refs.rows().size(),1);eq(fixture.queries.size(),1);yes(fixture.rolledBack);
        });
        test("JDBC failure returns incomplete and closes",root->{
            Jdbc fixture=new Jdbc(true);References refs=IntegrityReferences.read(fixture.source(),10);
            no(refs.complete());eq(refs.rows().size(),2);yes(fixture.rolledBack);yes(fixture.closed);
        });
        System.out.println("Integrity fixture groups: "+passed);
    }
    private static final class Jdbc {
        final boolean failMusic;
        boolean readOnly, rolledBack, closed;
        int isolation;
        final List<String> queries=new ArrayList<>();
        Jdbc(boolean failMusic){this.failMusic=failMusic;}
        @SuppressWarnings("unchecked") private <T>T proxy(Class<T> type,java.lang.reflect.InvocationHandler handler){
            return (T)Proxy.newProxyInstance(type.getClassLoader(),new Class<?>[]{type},handler);
        }
        DataSource source(){return proxy(DataSource.class,(p,m,a)->{
            if(m.getName().equals("getConnection"))return connection();throw new AssertionError(m.getName());
        });}
        Connection connection(){return proxy(Connection.class,(p,m,a)->switch(m.getName()){
            case "setReadOnly"->{readOnly=(boolean)a[0];yield null;}
            case "setTransactionIsolation"->{isolation=(int)a[0];yield null;}
            case "setAutoCommit"->{eq(a[0],false);yield null;}
            case "prepareStatement"->{String sql=(String)a[0];queries.add(sql);yield statement(sql);}
            case "rollback"->{rolledBack=true;yield null;}
            case "close"->{closed=true;yield null;}
            default->throw new AssertionError(m.getName());
        });}
        PreparedStatement statement(String sql){return proxy(PreparedStatement.class,(p,m,a)->switch(m.getName()){
            case "setQueryTimeout"->{eq(a[0],3);yield null;}
            case "setMaxRows"->{yes((int)a[0]>1);yield null;}
            case "close"->null;
            case "executeQuery"->{
                if(sql.contains("FROM music")&&failMusic)throw new SQLException("private fixture data");
                Map<String,Object> row=new HashMap<>();row.put("file_size",5L);
                if(sql.contains("FROM video_storage_retired")){row.put("file_path",video(C));row.put("content_sha256","0".repeat(64));}
                else if(sql.contains("FROM music"))row.put("file_path",music(B));
                else{row.put("file_path",video(A));row.put("cover_path",cover(A));row.put("content_sha256","0".repeat(64));}
                yield result(row);
            }
            default->throw new AssertionError(m.getName());
        });}
        ResultSet result(Map<String,Object> row){boolean[] next={true},wasNull={false};return proxy(ResultSet.class,(p,m,a)->switch(m.getName()){
            case "next"->{boolean value=next[0];next[0]=false;yield value;}
            case "getLong"->{Object value=row.get(a[0]);wasNull[0]=value==null;yield value==null?0L:((Number)value).longValue();}
            case "getString"->(String)row.get(a[0]);
            case "wasNull"->wasNull[0];
            case "close"->null;
            default->throw new AssertionError(m.getName());
        });}
    }
}
