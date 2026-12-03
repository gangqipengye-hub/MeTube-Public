package cn.yingku.personal;

import cn.yingku.workspace.VideoWorkspace;
import cn.yingku.workspace.VideoWorkspaceStore;
import cn.yingku.personal.PersonalJdbc.Rejected;
import java.sql.*;
import java.util.*;
import static cn.yingku.workspace.VideoWorkspace.*;
import static cn.yingku.personal.PersonalJdbcFixture.*;

/** Domain and ordered JDBC protocol tests. Does not claim to execute SQL. */
public final class VideoWorkspaceFixture {
    private VideoWorkspaceFixture() {}
    @FunctionalInterface interface Case { void run() throws Exception; }
    static int passed;
    static void check(String title, Case test) throws Exception {
        test.run(); passed++; System.out.println("PASS " + title);
    }
    static void reject(int status, Case work) throws Exception {
        try { work.run(); throw new AssertionError("Expected rejection"); }
        catch (Rejected r) { equal(status,r.status); }
    }
    static void sqlFailure(Case work) throws Exception {
        try { work.run(); throw new AssertionError("Expected SQL failure"); }
        catch (SQLException expected) { }
    }
    static Note note(String id,int start,Integer end) {
        return new Note(id,start,end,"Example title","A line\nSecond line",List.of("Core"),"teal");
    }
    static Draft edit(long rev,List<Note> notes) {
        return new Draft(rev,4,"watching","Review",List.of("Study"),notes);
    }
    static Step owner(long uid) { return query("SELECT id FROM `user`",params(uid),rows(params(uid))).requiring("FOR UPDATE"); }
    static Step video(long id, boolean lock) { return query("SELECT title FROM video",params(id),rows(params("Video"))).requiring(lock?"FOR UPDATE":"WHERE id=?"); }
    static Step header(long uid,long id,Long rev,boolean lock) {
        return query("SELECT revision,rating,watch_status,summary FROM video_workspace",params(uid,id),rev==null?List.of():rows(params(rev,4,"watching","Review"))).requiring(lock?"FOR UPDATE":"WHERE owner_id=? AND video_id=?");
    }
    static Step remove(String table,long uid,long id,int count) {
        return write("DELETE FROM "+table,params(uid,id),count).requiring("WHERE owner_id=? AND video_id=?");
    }
    static void domain() throws Exception {
        check("draft normalizes and sorts notes",()->{
            var d=draft(edit(0,List.of(note("note0002",200,300),note("note0001",100,null))));
            equal("note0001",d.notes().get(0).id());equal(4,d.rating());equal(0L,d.revision());
        });
        check("null draft rejected",()->reject(400,()->draft(null)));
        check("missing revision rejected",()->reject(400,()->draft(new Draft(null,0,"none","",List.of(),List.of()))));
        check("negative revision rejected",()->reject(400,()->draft(edit(-1,List.of()))));
        check("unsafe revision rejected",()->reject(400,()->draft(edit(PersonalJdbc.MAX_ID,List.of()))));
        check("invalid score rejected",()->reject(400,()->rating(6)));
        check("missing score rejected",()->reject(400,()->rating(null)));
        check("invalid state rejected",()->reject(400,()->status("admin")));
        check("tag normalization and deterministic sort",()->equal(List.of("Ａ","Z"),tags(List.of("Z","Ａ"),12,32)));
        check("normalized duplicate tag rejected",()->reject(400,()->tags(List.of("A","ａ"),12,32)));
        check("tag delimiter rejected",()->reject(400,()->tags(List.of("a,b"),12,32)));
        check("tag control rejected",()->reject(400,()->tags(List.of("a\nB"),12,32)));
        check("tag count rejected",()->reject(400,()->tags(Collections.nCopies(13,"a"),12,32)));
        check("title surrogate rejected",()->reject(400,()->VideoWorkspace.note(new Note("note0001",0,null,"\ud800","",List.of(),"neutral"))));
        check("null timestamp rejected",()->reject(400,()->VideoWorkspace.note(new Note("note0001",null,null,"title","",List.of(),"neutral"))));
        check("equal end rejected",()->reject(400,()->VideoWorkspace.note(note("note0001",100,100))));
        check("maximum timestamp accepted",()->equal(MAX_TIME,VideoWorkspace.note(note("note0001",MAX_TIME,null)).start()));
        check("invalid note color rejected",()->reject(400,()->VideoWorkspace.note(new Note("note0001",0,null,"title","",List.of(),"red"))));
        check("duplicate note ids rejected",()->reject(400,()->draft(edit(0,List.of(note("note0001",0,null),note("note0001",1,null))))));
        check("UTF8 capacity enforced",()->{
            var notes=new ArrayList<Note>();for(int i=0;i<200;i++)notes.add(new Note("longnote"+i,i,null,"title","汉".repeat(1000),List.of(),"neutral"));
            reject(400,()->draft(edit(0,notes)));
        });
        check("search validates page and rating",()->{reject(400,()->search("","","any",0, false,0,51));reject(400,()->search("","","any",-1,false,0,25));});
        check("search escapes SQL wildcards literally",()->equal("%!!a!%!_%",literalLike("!a%_")));
        check("batch sorts ids to fix lock order",()->equal(2L,VideoWorkspace.batch(new Batch(List.of(new Target(9L,1L),new Target(2L,1L)),"paused")).targets().get(0).videoId()));
        check("batch duplicate refused",()->reject(400,()->VideoWorkspace.batch(new Batch(List.of(new Target(2L,1L),new Target(2L,2L)),"none"))));
    }
    static void contracts() throws Exception {
        check("missing workspace is revision zero and not inserted",()->{
            var f=new PersonalJdbcFixture(video(8,false),header(2,8,null,false));
            Item item=new VideoWorkspaceStore(f.source()).get(2,8);equal(0L,item.revision());equal(List.of(),item.notes());equal(true,f.readOnly);f.finish(true);
        });
        check("missing parent video refuses read",()->{
            var f=new PersonalJdbcFixture(query("SELECT title FROM video",params(8L),List.of()));
            reject(404,()->new VideoWorkspaceStore(f.source()).get(2,8));f.finish(false);
        });
        check("read notes and nullable end, account scoped all joins",()->{
            var f=new PersonalJdbcFixture(video(8,false),header(2,8,3L,false),
                query("SELECT tag_name",params(2L,8L),rows(params("Study"))),
                query("SELECT note_id,tag_name",params(2L,8L),rows(params("note0001","Core"))),
                query("SELECT note_id,start_ms",params(2L,8L),rows(params("note0001",100,null,"Example title","A line\nSecond line","teal"))));
            Item item=new VideoWorkspaceStore(f.source()).get(2,8);equal(3L,item.revision());equal(List.of(note("note0001",100,null)),item.notes());f.finish(true);
        });
        check("create with normalized tags and prepared child batches",()->{
            var f=new PersonalJdbcFixture(owner(2),video(8,true),header(2,8,null,true),
                query("SELECT COUNT(*) FROM video_workspace",params(2L),rows(params(0))),
                write("INSERT INTO video_workspace(",params(2L,8L,1L,4,"watching","Review"),1),
                remove("video_workspace_tag",2,8,0),remove("video_workspace_note",2,8,0),
                write("INSERT INTO video_workspace_tag",params(2L,8L,"study","Study"),1),
                PersonalJdbcFixture.batch("INSERT INTO video_workspace_note(",rows(params(2L,8L,"note0001",100,null,"Example title","A line\nSecond line","teal")),1),
                PersonalJdbcFixture.batch("INSERT INTO video_workspace_note_tag",rows(params(2L,8L,"note0001","core","Core")),Statement.SUCCESS_NO_INFO));
            Item item=new VideoWorkspaceStore(f.source()).save(2,8,edit(0,List.of(note("note0001",100,null))));equal(1L,item.revision());equal(false,f.readOnly);f.finish(true);
        });
        check("stale save refuses before writing",()->{
            var f=new PersonalJdbcFixture(owner(2),video(8,true),header(2,8,3L,true));
            reject(409,()->new VideoWorkspaceStore(f.source()).save(2,8,edit(2,List.of())));f.finish(false);
        });
        check("disabled account refused before touching video",()->{
            var f=new PersonalJdbcFixture(query("SELECT id FROM `user`",params(2L),List.of()));
            reject(401,()->new VideoWorkspaceStore(f.source()).save(2,8,edit(0,List.of())));f.finish(false);
        });
        check("quota refuses new workspace",()->{
            var f=new PersonalJdbcFixture(owner(2),video(8,true),header(2,8,null,true),query("SELECT COUNT(*)",params(2L),rows(params(MAX_VIDEOS))));
            reject(409,()->new VideoWorkspaceStore(f.source()).save(2,8,edit(0,List.of())));f.finish(false);
        });
        check("empty draft keeps revision and removes metadata only",()->{
            var f=new PersonalJdbcFixture(owner(2),video(8,true),header(2,8,3L,true),
                write("UPDATE video_workspace SET revision",params(4L,0,"none","",2L,8L,3L),1),
                remove("video_workspace_tag",2,8,1),remove("video_workspace_note",2,8,2));
            Item item=new VideoWorkspaceStore(f.source()).save(2,8,new Draft(3L,0,"none","",List.of(),List.of()));equal(4L,item.revision());f.finish(true);
        });
        check("child batch failure rolls back header and deletes",()->{
            var f=new PersonalJdbcFixture(owner(2),video(8,true),header(2,8,3L,true),
                write("UPDATE video_workspace SET revision",params(4L,4,"watching","Review",2L,8L,3L),1),
                remove("video_workspace_tag",2,8,1),remove("video_workspace_note",2,8,2),
                write("INSERT INTO video_workspace_tag",params(2L,8L,"study","Study"),1),
                PersonalJdbcFixture.batch("INSERT INTO video_workspace_note(",rows(params(2L,8L,"note0001",100,null,"Example title","A line\nSecond line","teal")),Statement.EXECUTE_FAILED));
            sqlFailure(()->new VideoWorkspaceStore(f.source()).save(2,8,edit(3,List.of(note("note0001",100,null)))));f.finish(false);
        });
        check("search filters are all parameterized and cursor correct",()->{
            String like=literalLike("%_!");
            var f=new PersonalJdbcFixture(query("SELECT w.video_id",params(2L,99L,"watching",4,"study","study",like,like,like,like,2),
                rows(params(8L,"V8",2L,4,"watching","Review",2),params(7L,"V7",1L,5,"watching","",1))).requiring("ORDER BY w.video_id DESC LIMIT ?"));
            Page p=new VideoWorkspaceStore(f.source()).list(2,search("%_!","Study","watching",4,true,99,1));equal(8L,p.nextBefore());equal(1,p.items().size());f.finish(true);
        });
        check("empty search only current owner",()->{
            var f=new PersonalJdbcFixture(query("SELECT w.video_id",params(7L,26),List.of()).requiring("WHERE w.owner_id=?"));
            Page p=new VideoWorkspaceStore(f.source()).list(7,search("","","any",0,false,0,25));equal(null,p.nextBefore());equal(List.of(),p.items());f.finish(true);
        });
        check("batch prevalidates all rows then writes sorted",()->{
            var f=new PersonalJdbcFixture(owner(2),video(4,true),header(2,4,2L,true),video(8,true),header(2,8,3L,true),
                write("UPDATE video_workspace SET watch_status",params("finished",3L,2L,4L,2L),1),write("UPDATE video_workspace SET watch_status",params("finished",4L,2L,8L,3L),1));
            var result=new VideoWorkspaceStore(f.source()).batchStatus(2,new Batch(List.of(new Target(8L,3L),new Target(4L,2L)),"finished"));
            equal(List.of(new Target(4L,3L),new Target(8L,4L)),result.updated());f.finish(true);
        });
        check("second batch target stale causes no updates",()->{
            var f=new PersonalJdbcFixture(owner(2),video(4,true),header(2,4,2L,true),video(8,true),header(2,8,3L,true));
            reject(409,()->new VideoWorkspaceStore(f.source()).batchStatus(2,new Batch(List.of(new Target(8L,2L),new Target(4L,2L)),"finished")));f.finish(false);
        });
        check("second update failure rolls back first",()->{
            var f=new PersonalJdbcFixture(owner(2),video(4,true),header(2,4,2L,true),video(8,true),header(2,8,3L,true),
                write("UPDATE video_workspace SET watch_status",params("finished",3L,2L,4L,2L),1),failure("UPDATE video_workspace SET watch_status",params("finished",4L,2L,8L,3L)));
            sqlFailure(()->new VideoWorkspaceStore(f.source()).batchStatus(2,new Batch(List.of(new Target(8L,3L),new Target(4L,2L)),"finished")));f.finish(false);
        });
        check("invalid draft never opens connection",()->{
            var f=new PersonalJdbcFixture();reject(400,()->new VideoWorkspaceStore(f.source()).save(2,8,null));equal(0,f.connections);
        });
    }
    public static void runAll() throws Exception {passed=0;domain();contracts();System.out.println("VideoWorkspaceFixture: "+passed+" passed");}
    public static void main(String[] args) throws Exception { runAll(); }
}
