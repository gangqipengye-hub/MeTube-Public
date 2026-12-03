package cn.yingku.personal;

import cn.yingku.clips.ClipCollectionStore;
import cn.yingku.clips.ClipCollections;
import java.sql.Statement;
import java.util.*;
import static cn.yingku.clips.ClipCollections.*;
import static cn.yingku.personal.PersonalJdbcFixture.*;
import static cn.yingku.personal.VideoWorkspaceFixture.*;

/** JDK domain and JDBC protocol checks; real SQL is validated by the opt-in MySQL suite. */
public final class ClipCollectionsFixture {
    static Clip clip1(){return new Clip("clip0001",8L,"First",1000,2000,2);}
    static Clip clip2(){return new Clip("clip0002",9L,"Second",3000,4000,1);}
    static Input value(){return new Input("Study","Desc",List.of(clip1(),clip2()));}
    static Edit edit(){return new Edit(1L,List.of("clip0001","clip0002"),"Study","Desc",List.of(clip1(),clip2()));}
    static Step header(long uid,long rev,boolean lock){return query("SELECT revision,name,description FROM video_clip_collection",params(uid,12L),rows(params(rev,"Study","Desc"))).requiring(lock?"FOR UPDATE":"owner_id=? AND id=?");}
    static Step items(boolean lock,boolean both){var a=params("clip0001",8L,"First",1000,2000,2,"Video 8");var b=params("clip0002",9L,"Second",3000,4000,1,"Video 9");return query("SELECT i.item_key",params(12L),both?rows(a,b):rows(a)).requiring(lock?"FOR UPDATE":"ORDER BY i.position");}
    static Step videos(boolean both){return query("SELECT id FROM video WHERE id IN",params(8L,9L),both?rows(params(8L),params(9L)):rows(params(8L))).requiring("ORDER BY id FOR UPDATE");}
    static Step batchRows(int... counts){return batch("INSERT INTO video_clip_item",rows(params(12L,"clip0001",8L,0,1000,2000,2,"First"),params(12L,"clip0002",9L,1,3000,4000,1,"Second")),counts);}
    static Step count(int n){return query("SELECT COUNT(*) FROM video_clip_collection",params(2L),rows(params(n)));}
    public static void runAll()throws Exception{
        passed=0;
        check("clip normalization",()->equal("First",ClipCollections.clip(new Clip("clip0001",8L," First ",1000,2000,2)).title()));
        check("interval minimum",()->reject(400,()->ClipCollections.clip(new Clip("clip0001",8L,"First",1000,1499,2))));
        check("bounded timestamp",()->reject(400,()->ClipCollections.clip(new Clip("clip0001",8L,"First",1000,MAX_TIME+1,2))));
        check("repetitions validated",()->reject(400,()->ClipCollections.clip(new Clip("clip0001",8L,"First",1000,2000,21))));
        check("unsafe clip key rejected",()->reject(400,()->key("../bad")));
        check("duplicate IDs rejected",()->reject(400,()->input(new Input("X","",List.of(clip1(),clip1())))));
        check("missing revision rejected",()->reject(400,()->deletion(new Delete(null,List.of()))));
        check("duplicate previous membership rejected",()->reject(400,()->deletion(new Delete(1L,List.of("clip0001","clip0001")))));
        check("read returns ordered owner detail",()->{var f=new PersonalJdbcFixture(header(2,1,false),items(false,true));var d=new ClipCollectionStore(f.source()).get(2,12);equal(List.of("clip0001","clip0002"),d.orderedIds());f.finish(true);});
        check("foreign or absent collection rejected",()->{var f=new PersonalJdbcFixture(query("SELECT revision,name,description FROM video_clip_collection",params(3L,12L),List.of()));reject(404,()->new ClipCollectionStore(f.source()).get(3,12));f.finish(false);});
        check("summary owner scope",()->{var f=new PersonalJdbcFixture(query("SELECT c.id,c.revision,c.name",params(2L),rows(params(12L,1L,"Study","Desc",2))).requiring("c.owner_id=?"));equal(2,new ClipCollectionStore(f.source()).list(2).get(0).count());f.finish(true);});
        check("create locks owner, validates videos, writes ordered items",()->{var f=new PersonalJdbcFixture(owner(2),count(0),videos(true),insert("INSERT INTO video_clip_collection",params(2L,"Study","Desc"),12),write("DELETE FROM video_clip_item",params(12L),0),batchRows(1,1),header(2,1,true),items(true,true));equal(12L,new ClipCollectionStore(f.source()).create(2,value()).id());f.finish(true);});
        check("quota blocks creation",()->{var f=new PersonalJdbcFixture(owner(2),count(50));reject(409,()->new ClipCollectionStore(f.source()).create(2,value()));f.finish(false);});
        check("missing media blocks creation before writes",()->{var f=new PersonalJdbcFixture(owner(2),count(1),videos(false));reject(409,()->new ClipCollectionStore(f.source()).create(2,value()));f.finish(false);});
        check("batch error rolls back new collection",()->{var f=new PersonalJdbcFixture(owner(2),count(0),videos(true),insert("INSERT INTO video_clip_collection",params(2L,"Study","Desc"),12),write("DELETE FROM video_clip_item",params(12L),0),batchRows(1,Statement.EXECUTE_FAILED));sqlFailure(()->new ClipCollectionStore(f.source()).create(2,value()));f.finish(false);});
        check("stale revision rejects prior to writes",()->{var f=new PersonalJdbcFixture(owner(2),header(2,2,true),items(true,true));reject(409,()->new ClipCollectionStore(f.source()).update(2,12,edit()));f.finish(false);});
        check("cascade membership change rejects same revision",()->{var f=new PersonalJdbcFixture(owner(2),header(2,1,true),items(true,false));reject(409,()->new ClipCollectionStore(f.source()).update(2,12,edit()));f.finish(false);});
        check("update version and ordered replacement",()->{var f=new PersonalJdbcFixture(owner(2),header(2,1,true),items(true,true),videos(true),write("UPDATE video_clip_collection",params("Study","Desc",2L,2L,12L,1L),1),write("DELETE FROM video_clip_item",params(12L),2),batchRows(1,1),header(2,2,true),items(true,true));equal(2L,new ClipCollectionStore(f.source()).update(2,12,edit()).revision());f.finish(true);});
        check("delete only parent owned by current account",()->{var f=new PersonalJdbcFixture(owner(2),header(2,1,true),items(true,true),write("DELETE FROM video_clip_collection",params(2L,12L,1L),1).requiring("owner_id=?"));new ClipCollectionStore(f.source()).delete(2,12,new Delete(1L,List.of("clip0001","clip0002")));f.finish(true);});
        check("stale delete cannot remove changed collection",()->{var f=new PersonalJdbcFixture(owner(2),header(2,1,true),items(true,false));reject(409,()->new ClipCollectionStore(f.source()).delete(2,12,new Delete(1L,List.of("clip0001","clip0002"))));f.finish(false);});
        System.out.println("Clip collections: "+passed+" checks passed");
    }
    public static void main(String[] args)throws Exception{runAll();}
}
