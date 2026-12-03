package cn.yingku.personal;

import cn.yingku.workspace.VideoWorkspaceStore;
import cn.yingku.workspace.VideoWorkspace.*;
import cn.yingku.workspace.WorkspaceTransfer;
import cn.yingku.workspace.WorkspaceTransfer.*;
import cn.yingku.personal.PersonalJdbc.Rejected;
import java.sql.SQLException;
import java.util.*;
import static cn.yingku.personal.PersonalJdbcFixture.*;
import static cn.yingku.personal.VideoWorkspaceFixture.owner;
import static cn.yingku.personal.VideoWorkspaceFixture.video;
import static cn.yingku.personal.VideoWorkspaceFixture.header;
import static cn.yingku.personal.VideoWorkspaceFixture.remove;

/** Transfer safety: read-only preview and all-or-nothing destination version validation. */
public final class WorkspaceTransferFixture {
    @FunctionalInterface interface Action{void run()throws Exception;}
    static int passed;
    private static void test(String label,Action a)throws Exception{a.run();passed++;System.out.println("PASS "+label);}
    private static void reject(int code,Action a)throws Exception{try{a.run();throw new AssertionError("Expected rejection");}catch(Rejected e){equal(code,e.status);}}
    static Draft blank(long rev){return new Draft(rev,0,"none","",List.of(),List.of());}
    static Draft local(String text){return new Draft(0L,4,"watching",text,List.of("Study"),List.of());}
    static Note note(String id,String body){return new Note(id,10,null,"title",body,List.of("Core"),"neutral");}
    static Input input(long id,Long rev,Draft d){return new Input(List.of(new Row(id,rev,d)));}
    static Step emptyTags(long uid,long video){return query("SELECT tag_name",params(uid,video),List.of());}
    static Step emptyNoteTags(long uid,long video){return query("SELECT note_id,tag_name",params(uid,video),List.of());}
    static Step emptyNotes(long uid,long video){return query("SELECT note_id,start_ms",params(uid,video),List.of());}
    static void domain()throws Exception{
        test("merge fills all empty fields without changing revision",()->{
            var m=WorkspaceTransfer.merge(blank(3),local("summary"));equal(3L,m.draft().revision());equal(4,m.draft().rating());equal("watching",m.draft().status());equal("summary",m.draft().summary());equal(3,m.changes().fieldsAdded());equal(1,m.changes().tagsAdded());
        });
        test("merge never overwrites conflicting metadata or notes",()->{
            var current=new Draft(5L,2,"finished","server",List.of("Java"),List.of(note("note0001","server")));
            var source=new Draft(0L,4,"watching","local",List.of("JAVA","Study"),List.of(note("note0001","local"),note("note0002","new")));
            var m=WorkspaceTransfer.merge(current,source);equal(3,m.changes().fieldsConflicts());equal(1,m.changes().notesConflicts());equal(1,m.changes().notesAdded());equal(1,m.changes().tagsAdded());equal(2,m.draft().rating());equal("finished",m.draft().status());equal("server",m.draft().notes().get(0).text());
        });
        test("identical existing draft produces no update",()->{
            var source=new Draft(0L,4,"watching","same",List.of("Study"),List.of(note("note0001","same")));
            var before=new Draft(7L,4,"watching","same",List.of("Study"),source.notes());
            var m=WorkspaceTransfer.merge(before,source);equal(false,m.changes().changed());equal(1,m.changes().notesIdentical());equal(7L,m.draft().revision());
        });
        test("destination full note capacity refuses whole merge",()->{
            var notes=new ArrayList<Note>();for(int i=0;i<200;i++)notes.add(note("note000"+i,"text"));
            var current=new Draft(1L,0,"none","",List.of(),notes);var incoming=new Draft(0L,0,"none","",List.of(),List.of(note("newnote1","new")));
            reject(400,()->WorkspaceTransfer.merge(current,incoming));
        });
        test("full tags preserved and extra source tag skipped",()->{
            var tags=new ArrayList<String>();for(int i=0;i<12;i++)tags.add("Tag"+i);
            var m=WorkspaceTransfer.merge(new Draft(1L,0,"none","",tags,List.of()),local(""));equal(12,m.draft().tags().size());equal(1,m.changes().tagsSkipped());
        });
        test("nonzero source revision refused",()->reject(400,()->WorkspaceTransfer.merge(blank(1),blank(2))));
        test("preview rejects expected version, commit requires it",()->{
            reject(400,()->WorkspaceTransfer.validate(input(8,1L,local("")),false));reject(400,()->WorkspaceTransfer.validate(input(8,null,local("")),true));
        });
        test("transfer sorts IDs and rejects duplicates",()->{
            equal(2L,WorkspaceTransfer.validate(new Input(List.of(new Row(8L,null,blank(0)),new Row(2L,null,blank(0)))),false).rows().get(0).videoId());
            reject(400,()->WorkspaceTransfer.validate(new Input(List.of(new Row(8L,null,blank(0)),new Row(8L,null,blank(0)))),false));
        });
        test("aggregate data limit enforced across individually valid drafts",()->{
            var notes=new ArrayList<Note>();for(int i=0;i<155;i++)notes.add(note("note000"+i,"汉".repeat(1000)));
            var d=new Draft(0L,0,"none","",List.of(),notes);var rows=new ArrayList<Row>();for(long i=1;i<=6;i++)rows.add(new Row(i,null,d));
            reject(400,()->WorkspaceTransfer.validate(new Input(rows),false));
        });
    }
    static void jdbc()throws Exception{
        test("preview new row does not write or lock owner",()->{
            var f=new PersonalJdbcFixture(video(8,false),header(2,8,null,false));
            var result=new VideoWorkspaceStore(f.source()).previewTransfer(2,input(8,null,local("example")));
            equal(0L,result.rows().get(0).revision());equal(true,result.rows().get(0).changes().changed());equal(true,f.readOnly);f.finish(true);
        });
        test("preview existing database fields preserved",()->{
            var f=new PersonalJdbcFixture(video(8,false),header(2,8,3L,false),emptyTags(2,8),emptyNoteTags(2,8),emptyNotes(2,8));
            var result=new VideoWorkspaceStore(f.source()).previewTransfer(2,input(8,null,local("local")));
            equal(3L,result.rows().get(0).revision());equal(1,result.rows().get(0).changes().fieldsConflicts());equal(1,result.rows().get(0).changes().tagsAdded());f.finish(true);
        });
        test("commit new row validates quota, saves and returns changed version",()->{
            var f=new PersonalJdbcFixture(owner(2),video(8,true),header(2,8,null,true),query("SELECT COUNT(*)",params(2L),rows(params(0))),
                query("SELECT COUNT(*)",params(2L),rows(params(0))),write("INSERT INTO video_workspace(",params(2L,8L,1L,4,"watching","example"),1),remove("video_workspace_tag",2,8,0),remove("video_workspace_note",2,8,0),write("INSERT INTO video_workspace_tag",params(2L,8L,"study","Study"),1));
            var r=new VideoWorkspaceStore(f.source()).commitTransfer(2,input(8,0L,local("example")));
            equal(List.of(new Saved(8,1,true)),r.rows());f.finish(true);
        });
        test("unchanged transfer does not create a tombstone",()->{
            var f=new PersonalJdbcFixture(owner(2),video(8,true),header(2,8,null,true));
            var r=new VideoWorkspaceStore(f.source()).commitTransfer(2,input(8,0L,blank(0)));equal(List.of(new Saved(8,0,false)),r.rows());f.finish(true);
        });
        test("any stale row aborts before any data writes",()->{
            var f=new PersonalJdbcFixture(owner(2),video(4,true),header(2,4,null,true),video(8,true),header(2,8,3L,true));
            reject(409,()->new VideoWorkspaceStore(f.source()).commitTransfer(2,new Input(List.of(new Row(8L,2L,local("B")),new Row(4L,0L,local("A"))))));f.finish(false);
        });
        test("combined new row quota checked before writes",()->{
            var f=new PersonalJdbcFixture(owner(2),video(4,true),header(2,4,null,true),video(8,true),header(2,8,null,true),query("SELECT COUNT(*)",params(2L),rows(params(1999))));
            reject(409,()->new VideoWorkspaceStore(f.source()).commitTransfer(2,new Input(List.of(new Row(8L,0L,local("B")),new Row(4L,0L,local("A"))))));f.finish(false);
        });
        test("second write failure rolls back first imported row",()->{
            var f=new PersonalJdbcFixture(owner(2),video(4,true),header(2,4,null,true),video(8,true),header(2,8,null,true),query("SELECT COUNT(*)",params(2L),rows(params(0))),query("SELECT COUNT(*)",params(2L),rows(params(0))),
                write("INSERT INTO video_workspace(",params(2L,4L,1L,4,"watching","A"),1),remove("video_workspace_tag",2,4,0),remove("video_workspace_note",2,4,0),write("INSERT INTO video_workspace_tag",params(2L,4L,"study","Study"),1),
                query("SELECT COUNT(*)",params(2L),rows(params(1))),failure("INSERT INTO video_workspace(",params(2L,8L,1L,4,"watching","B")));
            try{new VideoWorkspaceStore(f.source()).commitTransfer(2,new Input(List.of(new Row(4L,0L,local("A")),new Row(8L,0L,local("B")))));throw new AssertionError("Expected SQLException");}catch(SQLException expected){}f.finish(false);
        });
    }
    public static void runAll()throws Exception{passed=0;domain();jdbc();System.out.println("WorkspaceTransferFixture: "+passed+" passed");}
    public static void main(String[] args)throws Exception{runAll();}
}
