package cn.yingku.personal;

import cn.yingku.workspace.PersonalSearch;
import cn.yingku.workspace.PersonalSearchStore;
import cn.yingku.personal.PersonalJdbc.Rejected;
import java.util.*;
import java.sql.SQLException;
import static cn.yingku.workspace.PersonalSearch.*;
import static cn.yingku.personal.PersonalJdbcFixture.*;
import static cn.yingku.workspace.VideoWorkspace.literalLike;

/** Tests fixed query shapes, owner parameters, pagination and result boundaries. */
public final class PersonalSearchFixture {
    private PersonalSearchFixture() {}
    @FunctionalInterface interface Action { void run() throws Exception; }
    private static int passed;
    private static void test(String title,Action a)throws Exception {a.run();passed++;System.out.println("PASS "+title);}
    private static void invalid(Action a)throws Exception{
        try{a.run();throw new AssertionError("Expected rejection");}catch(Rejected e){equal(400,e.status);}
    }
    private static Input request(String kind,String q,Cursor c,int limit){return new Input(kind,q,c,limit);}
    private static List<Object> note(long video,String note){return params(video,"Video","Note","A line\nSecond line",note,123,null,"watching",4);}
    public static void runAll()throws Exception{
        passed=0;
        test("valid note cursor",()->equal(new Cursor(3L,"note0001"),validate(request("note"," Study ",new Cursor(3L,"note0001"),20)).after()));
        test("unknown kind denied",()->invalid(()->validate(request("checkpoint","",null,20))));
        test("non-note cursor cannot include note id",()->invalid(()->validate(request("anime","",new Cursor(3L,"note0001"),20))));
        test("note cursor must include valid note id",()->invalid(()->validate(request("note","",new Cursor(3L,null),20))));
        test("invalid id denied",()->invalid(()->validate(request("note","",new Cursor(-1L,"note0001"),20))));
        test("malformed query and oversized page denied",()->{invalid(()->validate(request("note","a\nb",null,20)));invalid(()->validate(request("note","",null,31)));});
        test("invalid input opens no JDBC connection",()->{
            var f=new PersonalJdbcFixture();invalid(()->new PersonalSearchStore(f.source()).search(1,null));equal(0,f.connections);
        });
        test("notes empty query only uses current owner",()->{
            var f=new PersonalJdbcFixture(query("SELECT n.video_id",params(5L,21),rows(note(9,"note0001"))).requiring("WHERE n.owner_id=?"));
            var result=new PersonalSearchStore(f.source()).search(5,request("note","",null,20));
            equal("note",result.kind());equal(null,result.next());equal("A line Second line",result.items().get(0).excerpt());equal(123,result.items().get(0).start());equal(null,result.items().get(0).end());f.finish(true);
        });
        test("note query binds escaped keyword four times, scoped note tags",()->{
            String like=literalLike("%_!");
            var f=new PersonalJdbcFixture(query("SELECT n.video_id",params(8L,like,like,like,like,3),rows(note(9,"note0001"),note(9,"note0002"),note(8,"note0001"))).requiring("t.owner_id=n.owner_id AND t.video_id=n.video_id AND t.note_id=n.note_id"));
            Page page=new PersonalSearchStore(f.source()).search(8,request("note","%_!",null,2));
            equal(new Cursor(9L,"note0002"),page.next());equal(2,page.items().size());f.finish(true);
        });
        test("note composite cursor binds id twice, then exact note id",()->{
            var f=new PersonalJdbcFixture(query("SELECT n.video_id",params(8L,9L,9L,"note0002",3),rows(note(8,"note0001"))).requiring("(n.video_id<? OR (n.video_id=? AND n.note_id>?))"));
            equal(8L,new PersonalSearchStore(f.source()).search(8,request("note","",new Cursor(9L,"note0002"),2)).items().get(0).id());f.finish(true);
        });
        test("anime plans joined to own series, never return source URLs",()->{
            String like=literalLike("Study");var f=new PersonalJdbcFixture(query("SELECT s.id,s.title,p.note,p.watch_status,p.rating",params(4L,10L,like,like,2),rows(params(9L,"Series","Study plan","dropped",3),params(8L,"Other","","planned",0))).requiring("WHERE s.user_id=?"));
            Page result=new PersonalSearchStore(f.source()).search(4,request("anime","Study",new Cursor(10L,null),1));equal(new Cursor(9L,null),result.next());equal("dropped",result.items().get(0).status());equal(null,result.items().get(0).noteId());f.finish(true);
        });
        test("collection query matches name description or member track, current owner",()->{
            String like=literalLike("piano");var f=new PersonalJdbcFixture(query("SELECT c.id,c.name,c.description",params(2L,like,like,like,like,21),rows(params(7L,"Playlist","Original",3))).requiring("i.collection_id=c.id AND (m.title LIKE ?"));
            Hit h=new PersonalSearchStore(f.source()).search(2,request("collection","piano",null,20)).items().get(0);equal("3 首音乐",h.subtitle());equal(null,h.rating());equal(null,h.start());f.finish(true);
        });
        test("collection cursor never accesses another collection directly",()->{
            var f=new PersonalJdbcFixture(query("SELECT c.id",params(2L,5L,21),List.of()).requiring("WHERE c.owner_id=? AND c.id<?"));
            equal(List.of(),new PersonalSearchStore(f.source()).search(2,request("collection","",new Cursor(5L,null),20)).items());f.finish(true);
        });
        test("oversized body excerpt remains bounded and valid UTF16",()->{
            String text="😀".repeat(115)+"needle"+"汉".repeat(800);
            var f=new PersonalJdbcFixture(query("SELECT n.video_id",params(2L,26),rows(params(7L,"V","N",text,"note0001",1,2,"none",0))));
            String excerpt=new PersonalSearchStore(f.source()).search(2,request("note","",null,25)).items().get(0).excerpt();
            equal(true,excerpt.length()<=222);equal(true,excerpt.endsWith("…"));for(int i=0;i<excerpt.length();i++)if(Character.isHighSurrogate(excerpt.charAt(i)))equal(true,Character.isLowSurrogate(excerpt.charAt(++i)));f.finish(true);
        });
        test("invalid stored note range fails transaction",()->{
            var f=new PersonalJdbcFixture(query("SELECT n.video_id",params(2L,21),rows(params(7L,"V","N","","note0001",4,2,"none",0))));
            try{new PersonalSearchStore(f.source()).search(2,request("note","",null,20));throw new AssertionError("Invalid note accepted");}catch(SQLException expected){}f.finish(false);
        });
        test("JDBC failure closes resources and rolls back",()->{
            var f=new PersonalJdbcFixture(failure("SELECT c.id",params(2L,21)));
            try{new PersonalSearchStore(f.source()).search(2,request("collection","",null,20));throw new AssertionError("Expected SQLException");}catch(SQLException expected){}f.finish(false);
        });
        System.out.println("PersonalSearchFixture: "+passed+" passed");
    }
    public static void main(String[] args)throws Exception{runAll();}
}
