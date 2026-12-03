package cn.yingku.personal;

import cn.yingku.anime.AnimeWatchPlan;
import cn.yingku.anime.AnimeWatchStore;
import cn.yingku.anime.AnimeWatchPlan.*;
import cn.yingku.personal.PersonalCheckpoint.*;
import cn.yingku.personal.PersonalJdbc.Rejected;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.sql.*;
import java.util.*;
import static cn.yingku.personal.PersonalJdbcFixture.*;

/** Executable without Maven. Each check exercises a domain or JDBC contract rather than a mocked UI. */
public final class PersonalFeatureFixture {
    private static final long OWNER=4,SERIES=7,OTHER=8,EP=11,EP2=12,CHECKPOINT=21;
    private static final byte[] PAYLOAD="{\"note\":\"本地笔记😀\"}".getBytes(StandardCharsets.UTF_8);
    private static final String HASH=PersonalCheckpoint.hash(PAYLOAD),TIME="2026-11-29 01:00:00.000000";
    private static int passed;
    @FunctionalInterface interface Check { void run() throws Exception; }
    private static void check(String name,Check action)throws Exception{action.run();passed++;System.out.println("PASS: "+name);}
    private static void reject(int status,Check action)throws Exception{
        try{action.run();throw new AssertionError("Expected rejection");}catch(Rejected e){equal(status,e.status);}
    }
    private static void sqlFailure(Check action)throws Exception{
        try{action.run();throw new AssertionError("Expected SQL failure");}catch(SQLException e){}
    }
    private static Step owner(){return query("SELECT id FROM `user`",params(OWNER),rows(params(OWNER))).requiring("enabled=TRUE FOR UPDATE");}
    private static Step series(long key,boolean lock){
        Step step=query("SELECT title FROM anime_series WHERE id=? AND user_id=?",params(key,OWNER),rows(params("Series "+key)));
        return lock?step.requiring("FOR UPDATE"):step;
    }
    private static Step noPlan(long key){return query("SELECT p.revision",params(key),List.of());}
    private static Step plan(long key,long version,String status){
        return query("SELECT p.revision",params(key),rows(params(version,status,3,2,java.sql.Date.valueOf("2026-12-01"),"note")));
    }
    private static Step episodes(boolean lock){
        String prefix=lock?"SELECT id,episode_name,road_name,episode_index,0,0":"SELECT e.id,e.episode_name";
        Step step=query(prefix,lock?params(SERIES):params(OWNER,SERIES),rows(params(EP,"01","A",1,lock?0d:95d,lock?0d:100d),params(EP2,"01","B",1,0d,100d)));
        return lock?step.requiring("FOR UPDATE"):step.requiring("p.user_id=?");
    }
    private static Step marks(long... ids){return query("SELECT episode_id FROM anime_watch_mark",params(SERIES),Arrays.stream(ids).mapToObj(PersonalJdbcFixture::params).toList());}
    private static Edit edit(long revision,List<Long> before,List<Long> after){return new Edit(revision,"watching",4,2,"2026-12-01","  plan\r\nnext  ",before,after);}
    private static List<Object> savedPlan(long version){return params(SERIES,version,"watching",4,2,java.sql.Date.valueOf("2026-12-01"),"plan\nnext");}
    private static PersonalCheckpoint.Summary snapshot(){return new PersonalCheckpoint.Summary(CHECKPOINT,"本周",HASH,PAYLOAD.length,TIME);}
    private static Step snapshotHeader(){return query("SELECT id,label,content_sha256,payload_size,created_at FROM personal_checkpoint WHERE owner_id=? AND id=?",params(OWNER,CHECKPOINT),rows(params(CHECKPOINT,"本周",HASH,PAYLOAD.length,TIME)));}
    private static Upload upload()throws IOException{return PersonalCheckpoint.read(" 本周 ",HASH,new ByteArrayInputStream(PAYLOAD),PAYLOAD.length);}
    private static PersonalCheckpointStore checkpoints(PersonalJdbcFixture fixture){return new PersonalCheckpointStore(fixture.source());}
    private static AnimeWatchStore anime(PersonalJdbcFixture fixture){return new AnimeWatchStore(fixture.source());}
    public static void runAll()throws Exception{
        passed=0;
        check("canonical text, CRLF and Unicode",()->equal("测试😀\nline",PersonalJdbc.text(" 测试😀\r\nline ",30,true,true)));
        check("invalid unpaired surrogate",()->reject(400,()->PersonalJdbc.text("a\ud800",30,true,false)));
        check("control characters rejected",()->reject(400,()->PersonalJdbc.text("a\u0085b",30,true,true)));
        check("single-line names reject line breaks",()->reject(400,()->PersonalJdbc.text("a\nb",30,true,false)));
        check("safe integer boundaries",()->{equal(PersonalJdbc.MAX_ID,PersonalJdbc.id(PersonalJdbc.MAX_ID));reject(400,()->PersonalJdbc.id(PersonalJdbc.MAX_ID+1));reject(400,()->PersonalJdbc.revision(-1));});
        check("date validates Gregorian leap rules",()->{equal("2024-02-29",AnimeWatchPlan.date("2024-02-29"));reject(400,()->AnimeWatchPlan.date("2100-02-29"));reject(400,()->AnimeWatchPlan.date("1899-12-31"));equal(null,AnimeWatchPlan.date(""));});
        check("edit validates and sorts manual marks",()->{
            var value=AnimeWatchPlan.normalize(edit(2,List.of(EP2,EP),List.of(EP2)));
            equal(List.of(EP,EP2),value.previous());equal("plan\nnext",value.plan().note());equal(4,value.plan().rating());
        });
        check("duplicate marks rejected",()->reject(400,()->AnimeWatchPlan.marks(List.of(EP,EP))));
        check("null marks rejected",()->reject(400,()->AnimeWatchPlan.marks(Arrays.asList(EP,null))));
        check("rating and status bounds",()->{
            reject(400,()->AnimeWatchPlan.normalize(new Edit(0L,"other",3,2,null,"",List.of(),List.of())));
            reject(400,()->AnimeWatchPlan.normalize(new Edit(0L,"none",6,2,null,"",List.of(),List.of())));
        });
        check("batch sorts row locks and rejects duplicates",()->{
            var value=AnimeWatchPlan.normalize(new Batch(List.of(new BatchItem(OTHER,1L),new BatchItem(SERIES,0L)),"planned"));
            equal(SERIES,value.items().get(0).id());reject(400,()->AnimeWatchPlan.normalize(new Batch(List.of(new BatchItem(SERIES,0L),new BatchItem(SERIES,0L)),"none")));
        });
        check("batch cap",()->{
            var list=new ArrayList<BatchItem>();for(long i=1;i<=50;i++)list.add(new BatchItem(i,0L));
            equal(50,AnimeWatchPlan.normalize(new Batch(list,"none")).items().size());list.add(new BatchItem(51L,0L));reject(400,()->AnimeWatchPlan.normalize(new Batch(list,"none")));
        });
        check("manual mark quota",()->{
            var list=new ArrayList<Long>();for(long i=1;i<=2000;i++)list.add(i);equal(2000,AnimeWatchPlan.marks(list).size());list.add(2001L);reject(400,()->AnimeWatchPlan.marks(list));
        });
        check("automatic finished independent of marks",()->{equal(true,new Episode(EP,"01","A",1,90,100).automaticallyFinished());equal(false,new Episode(EP,"01","A",1,99,0).automaticallyFinished());equal(0d,AnimeWatchPlan.seconds(Double.NaN));});
        check("revision and cascade conflict",()->{
            var actual=new cn.yingku.anime.AnimeWatchPlan.Detail(SERIES,"Title",new Plan(1,"none",0,0,null,""),List.of(new Episode(EP,"01","A",1,0,0)),List.of());
            reject(409,()->AnimeWatchPlan.requireCurrent(actual,AnimeWatchPlan.normalize(edit(1,List.of(EP2),List.of()))));
            reject(409,()->AnimeWatchPlan.requireCurrent(actual,AnimeWatchPlan.normalize(edit(1,List.of(),List.of(EP2)))));
            reject(409,()->AnimeWatchPlan.requireCurrent(actual,AnimeWatchPlan.normalize(edit(0,List.of(),List.of()))));
        });
        check("revision exhaustion",()->reject(409,()->AnimeWatchPlan.next(new Plan(PersonalJdbc.MAX_ID-1,"none",0,0,null,""))));
        check("list owner-scoped default plan",()->{
            var f=new PersonalJdbcFixture(query("SELECT s.id,s.title,r.name",params(OWNER),rows(params(SERIES,"One","Local",null,null,null,null,null,null,3,0))).requiring("WHERE s.user_id=?"));
            var list=anime(f).list(OWNER);equal(AnimeWatchPlan.empty(),list.items().get(0).plan());equal(3,list.items().get(0).episodeCount());equal(false,list.truncated());equal(true,f.readOnly);f.finish(true);
        });
        check("list explicitly reports truncation",()->{
            var rows=new ArrayList<List<Object>>();for(long i=1;i<=1001;i++)rows.add(params(i,"One","Local",null,null,null,null,null,null,0,0));
            var f=new PersonalJdbcFixture(query("SELECT s.id,s.title,r.name",params(OWNER),rows).requiring("LIMIT 1001"));var value=anime(f).list(OWNER);equal(1000,value.items().size());equal(true,value.truncated());f.finish(true);
        });
        check("detail projects playback progress and manual marks separately",()->{
            var f=new PersonalJdbcFixture(series(SERIES,false),plan(SERIES,1,"watching"),episodes(false),marks(EP2));
            var value=anime(f).get(OWNER,SERIES);equal(95d,value.episodes().get(0).position());equal(List.of(EP2),value.markedIds());equal("B",value.episodes().get(1).road());f.finish(true);
        });
        check("other account series refused before reading plan",()->{
            var f=new PersonalJdbcFixture(query("SELECT title FROM anime_series WHERE id=? AND user_id=?",params(SERIES,OWNER),List.of()));reject(404,()->anime(f).get(OWNER,SERIES));f.finish(false);
        });
        check("new plan and mark commit together",()->{
            var f=new PersonalJdbcFixture(owner(),series(SERIES,true),noPlan(SERIES),episodes(true),marks(),write("INSERT INTO anime_watch_plan",savedPlan(1),1),batch("INSERT INTO anime_watch_mark",rows(params(SERIES,EP)),1));
            equal(1L,anime(f).update(OWNER,SERIES,edit(0,List.of(),List.of(EP))).revision());equal(false,f.readOnly);f.finish(true);
        });
        check("update only changed marks",()->{
            var f=new PersonalJdbcFixture(owner(),series(SERIES,true),plan(SERIES,3,"planned"),episodes(true),marks(EP),
                write("UPDATE anime_watch_plan",params(4L,"watching",4,2,java.sql.Date.valueOf("2026-12-01"),"plan\nnext",SERIES,3L),1).requiring("AND revision=?"),
                batch("DELETE FROM anime_watch_mark",rows(params(SERIES,EP)),1),batch("INSERT INTO anime_watch_mark",rows(params(SERIES,EP2)),1));
            equal(4L,anime(f).update(OWNER,SERIES,edit(3,List.of(EP),List.of(EP2))).revision());f.finish(true);
        });
        check("episode removed since editor opened refuses write",()->{
            var f=new PersonalJdbcFixture(owner(),series(SERIES,true),plan(SERIES,1,"none"),episodes(true),marks());reject(409,()->anime(f).update(OWNER,SERIES,edit(1,List.of(EP),List.of(EP2))));f.finish(false);
        });
        check("mark outside series refuses write",()->{
            var f=new PersonalJdbcFixture(owner(),series(SERIES,true),noPlan(SERIES),episodes(true),marks());reject(409,()->anime(f).update(OWNER,SERIES,edit(0,List.of(),List.of(999L))));f.finish(false);
        });
        check("mark batch failure rolls back plan write",()->{
            var f=new PersonalJdbcFixture(owner(),series(SERIES,true),noPlan(SERIES),episodes(true),marks(),write("INSERT INTO anime_watch_plan",savedPlan(1),1),batch("INSERT INTO anime_watch_mark",rows(params(SERIES,EP)),Statement.EXECUTE_FAILED));
            sqlFailure(()->anime(f).update(OWNER,SERIES,edit(0,List.of(),List.of(EP))));f.finish(false);
        });
        check("batch checks all versions before any write",()->{
            var f=new PersonalJdbcFixture(owner(),series(SERIES,true),noPlan(SERIES),series(OTHER,true),plan(OTHER,2,"watching"));
            reject(409,()->anime(f).batch(OWNER,new Batch(List.of(new BatchItem(OTHER,1L),new BatchItem(SERIES,0L)),"finished")));f.finish(false);
        });
        check("batch preserves unrelated plan fields",()->{
            var f=new PersonalJdbcFixture(owner(),series(SERIES,true),noPlan(SERIES),series(OTHER,true),plan(OTHER,2,"watching"),
                write("INSERT INTO anime_watch_plan",params(SERIES,1L,"finished",0,0,null,""),1),
                write("UPDATE anime_watch_plan",params(3L,"finished",3,2,java.sql.Date.valueOf("2026-12-01"),"note",OTHER,2L),1));
            equal(2,anime(f).batch(OWNER,new Batch(List.of(new BatchItem(OTHER,2L),new BatchItem(SERIES,0L)),"finished")));f.finish(true);
        });
        check("disabled owner write refused",()->{
            var f=new PersonalJdbcFixture(query("SELECT id FROM `user`",params(OWNER),List.of()));reject(401,()->anime(f).update(OWNER,SERIES,edit(0,List.of(),List.of())));f.finish(false);
        });
        check("UTF-8 bytes and digest round trip",()->{var u=upload();equal("本周",u.label());equal(HASH,u.sha256());equal(PAYLOAD,u.payload());equal(new String(PAYLOAD,StandardCharsets.UTF_8),PersonalCheckpoint.checked(snapshot(),PAYLOAD).raw());});
        check("private checkpoint label canonical base64url header",()->{
            String name="测试 😀", encoded=Base64.getUrlEncoder().withoutPadding().encodeToString(name.getBytes(StandardCharsets.UTF_8));
            equal(name,PersonalCheckpoint.decodeLabel(encoded));reject(400,()->PersonalCheckpoint.decodeLabel(encoded+"="));reject(400,()->PersonalCheckpoint.decodeLabel("wyg"));
        });
        check("checkpoint byte array defensive copy",()->{var u=upload();u.payload()[0]=0;equal(PAYLOAD,u.payload());});
        check("digest mismatch",()->reject(400,()->PersonalCheckpoint.read("x","0".repeat(64),new ByteArrayInputStream(PAYLOAD),PAYLOAD.length)));
        check("invalid UTF-8",()->{byte[] invalid={(byte)0xc3,0x28};reject(400,()->PersonalCheckpoint.decode(invalid));});
        check("empty and over-limit payloads",()->{reject(413,()->PersonalCheckpoint.decode(new byte[0]));reject(413,()->PersonalCheckpoint.decode(new byte[PersonalCheckpoint.MAX_BYTES+1]));});
        check("declared length rejected before read",()->{
            InputStream in=new InputStream(){public int read(){throw new AssertionError("Should not read");}};
            reject(413,()->PersonalCheckpoint.read("x",HASH,in,PersonalCheckpoint.MAX_BYTES+1L));
        });
        check("wrong declared length",()->reject(400,()->PersonalCheckpoint.read("x",HASH,new ByteArrayInputStream(PAYLOAD),1)));
        check("unknown-length body bounded",()->reject(413,()->PersonalCheckpoint.read("x",HASH,new ByteArrayInputStream(new byte[PersonalCheckpoint.MAX_BYTES+1]),-1)));
        check("non-object and control body rejected",()->{reject(400,()->PersonalCheckpoint.decode("[]".getBytes(StandardCharsets.UTF_8)));reject(400,()->PersonalCheckpoint.decode(new byte[]{'{',0,'}'}));});
        check("checkpoint list exposes summary only",()->{
            var f=new PersonalJdbcFixture(query("SELECT id,label,content_sha256,payload_size,created_at FROM personal_checkpoint WHERE owner_id=?",params(OWNER),rows(params(CHECKPOINT,"本周",HASH,PAYLOAD.length,TIME))));
            equal(List.of(snapshot()),checkpoints(f).list(OWNER));f.finish(true);
        });
        check("checkpoint read verifies bytes and owner",()->{
            var f=new PersonalJdbcFixture(snapshotHeader(),query("SELECT payload FROM personal_checkpoint WHERE owner_id=? AND id=?",params(OWNER,CHECKPOINT,PersonalCheckpoint.MAX_BYTES),rows(params(PAYLOAD))).requiring("OCTET_LENGTH(payload)<=?"));
            equal(snapshot(),checkpoints(f).get(OWNER,CHECKPOINT).summary());f.finish(true);
        });
        check("other account snapshot refuses before payload query",()->{
            var f=new PersonalJdbcFixture(query("SELECT id,label,content_sha256",params(OWNER,CHECKPOINT),List.of()));reject(404,()->checkpoints(f).get(OWNER,CHECKPOINT));f.finish(false);
        });
        check("corrupt database bytes rejected",()->{
            byte[] bad=PAYLOAD.clone();bad[1]=0;
            var f=new PersonalJdbcFixture(snapshotHeader(),query("SELECT payload",params(OWNER,CHECKPOINT,PersonalCheckpoint.MAX_BYTES),rows(params(bad))));reject(409,()->checkpoints(f).get(OWNER,CHECKPOINT));f.finish(false);
        });
        check("create serializes owner and persists exact bytes",()->{
            var f=new PersonalJdbcFixture(owner(),query("SELECT id FROM personal_checkpoint",params(OWNER),List.of()).requiring("FOR UPDATE"),
                insert("INSERT INTO personal_checkpoint",params(OWNER,"本周",HASH,PAYLOAD,PAYLOAD.length),CHECKPOINT),snapshotHeader().requiring("FOR UPDATE"));
            equal(snapshot(),checkpoints(f).create(OWNER,upload()));f.finish(true);
        });
        check("quota refuses without implicit deletion",()->{
            var f=new PersonalJdbcFixture(owner(),query("SELECT id FROM personal_checkpoint",params(OWNER),rows(params(1L),params(2L),params(3L),params(4L),params(5L))));reject(409,()->checkpoints(f).create(OWNER,upload()));f.finish(false);
        });
        check("stale deletion hash refused",()->{
            var f=new PersonalJdbcFixture(owner(),snapshotHeader().requiring("FOR UPDATE"));reject(409,()->checkpoints(f).delete(OWNER,CHECKPOINT,"0".repeat(64)));f.finish(false);
        });
        check("delete explicitly scoped to checkpoint",()->{
            var f=new PersonalJdbcFixture(owner(),snapshotHeader().requiring("FOR UPDATE"),write("DELETE FROM personal_checkpoint WHERE owner_id=? AND id=? AND content_sha256=?",params(OWNER,CHECKPOINT,HASH),1));checkpoints(f).delete(OWNER,CHECKPOINT,HASH);f.finish(true);
        });
        check("query error rolls back and closes JDBC resources",()->{
            var f=new PersonalJdbcFixture(failure("SELECT s.id,s.title,r.name",params(OWNER)));sqlFailure(()->anime(f).list(OWNER));f.finish(false);
        });
        check("commit failure rolls back and closes connection",()->{
            var f=new PersonalJdbcFixture();f.failCommit=true;sqlFailure(()->new PersonalJdbc(f.source()).transaction(false,c->1));f.finish(false);
        });
        check("rollback failure is suppressed, connection closes",()->{
            var f=new PersonalJdbcFixture();f.failRollback=true;try{new PersonalJdbc(f.source()).transaction(false,c->{throw new SQLException("original");});throw new AssertionError();}catch(SQLException e){equal("original",e.getMessage());equal(1,e.getSuppressed().length);}f.finish(false);
        });
        System.out.println("Personal feature fixture groups passed: "+passed);
    }
    public static void main(String[] args)throws Exception{runAll();}
}
