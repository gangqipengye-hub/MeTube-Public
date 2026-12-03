package cn.yingku.personal;

import cn.yingku.anime.AnimeWatchPlan;
import cn.yingku.anime.AnimeWatchStore;
import cn.yingku.music.MusicCollectionStore;
import cn.yingku.music.MusicCollections;
import cn.yingku.music.MusicHistory;
import cn.yingku.music.MusicHistoryStore;
import cn.yingku.workspace.VideoWorkspace;
import cn.yingku.workspace.VideoWorkspaceStore;
import cn.yingku.workspace.PersonalSearch;
import cn.yingku.workspace.PersonalSearchStore;
import cn.yingku.workspace.WorkspaceTransfer;
import cn.yingku.clips.ClipCollections;
import cn.yingku.clips.ClipCollectionStore;
import javax.sql.DataSource;
import java.io.PrintWriter;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.logging.Logger;

/** Explicit opt-in integration fixture. Owns a NEW random loopback MySQL schema only. */
public final class PersonalFeaturesMysqlFixture {
    private static final String TOKEN1="11111111111111111111111111111111";
    private static final String TOKEN2="22222222222222222222222222222222";
    private static final Map<String,Set<String>> MIGRATIONS=Map.of(
        "011_music_collections.sql",Set.of("music_collection","music_collection_item"),
        "012_personal_anime_tracker.sql",Set.of("anime_watch_plan","anime_watch_mark"),
        "013_personal_checkpoints.sql",Set.of("personal_checkpoint"),
        "014_music_recent_playback.sql",Set.of("music_history_setting","music_recent_play"),
        "015_video_workspace.sql",Set.of("video_workspace","video_workspace_tag","video_workspace_note","video_workspace_note_tag"),
        "016_video_clip_collections.sql",Set.of("video_clip_collection","video_clip_item"));
    private int checks;
    private final DataSource source;
    private PersonalFeaturesMysqlFixture(DataSource source){this.source=source;}
    private record LocalSource(String url, Properties credentials) implements DataSource {
        public Connection getConnection()throws SQLException{return DriverManager.getConnection(url,credentials);}
        public Connection getConnection(String user,String pass)throws SQLException{throw new SQLFeatureNotSupportedException();}
        public PrintWriter getLogWriter(){return null;}
        public void setLogWriter(PrintWriter writer)throws SQLException{throw new SQLFeatureNotSupportedException();}
        public void setLoginTimeout(int seconds)throws SQLException{throw new SQLFeatureNotSupportedException();}
        public int getLoginTimeout(){return 5;}
        public Logger getParentLogger()throws SQLFeatureNotSupportedException{throw new SQLFeatureNotSupportedException();}
        public <T>T unwrap(Class<T> type)throws SQLException{if(type.isInstance(this))return type.cast(this);throw new SQLException("Not a wrapper");}
        public boolean isWrapperFor(Class<?> type){return type.isInstance(this);}
    }
    private static void sql(Connection c,String text)throws SQLException{
        try(var s=c.createStatement()){s.setQueryTimeout(10);s.execute(text);}
    }
    private void sql(String text)throws SQLException{try(var c=source.getConnection()){sql(c,text);}}
    private long scalar(String query)throws SQLException{
        try(var c=source.getConnection();var s=c.createStatement()){
            s.setQueryTimeout(10);try(var r=s.executeQuery(query)){if(!r.next())throw new AssertionError("Missing scalar");return r.getLong(1);}
        }
    }
    private void check(boolean valid,String label){if(!valid)throw new AssertionError(label);checks++;System.out.println("PASS "+label);}
    @FunctionalInterface interface Action{void run()throws Exception;}
    private void reject(int code,Action work,String label)throws Exception{
        try{work.run();}catch(PersonalJdbc.Rejected e){check(e.status==code,label);return;}catch(MusicCollections.Rejected e){check(e.status==code,label);return;}
        throw new AssertionError("Expected rejection: "+label);
    }
    private void seed()throws SQLException{
        try(var c=source.getConnection()){
            sql(c,"CREATE TABLE `user` (id BIGINT PRIMARY KEY, username VARCHAR(120) NOT NULL, enabled BOOLEAN NOT NULL) ENGINE=InnoDB");
            sql(c,"CREATE TABLE video (id BIGINT PRIMARY KEY,title VARCHAR(120) NOT NULL) ENGINE=InnoDB");
            sql(c,"INSERT INTO video VALUES(40,'video A'),(41,'video B'),(42,'video C')");
            sql(c,"CREATE TABLE music (id BIGINT PRIMARY KEY,user_id BIGINT NOT NULL,title VARCHAR(300) NOT NULL,artist VARCHAR(300) NOT NULL,file_size BIGINT NOT NULL, FOREIGN KEY(user_id) REFERENCES `user`(id)) ENGINE=InnoDB");
            sql(c,"CREATE TABLE anime_rule (id BIGINT PRIMARY KEY,name VARCHAR(120) NOT NULL) ENGINE=InnoDB");
            sql(c,"CREATE TABLE anime_series (id BIGINT PRIMARY KEY,user_id BIGINT NOT NULL,rule_id BIGINT NOT NULL,title VARCHAR(300) NOT NULL,last_open_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(user_id) REFERENCES `user`(id),FOREIGN KEY(rule_id) REFERENCES anime_rule(id)) ENGINE=InnoDB");
            sql(c,"CREATE TABLE anime_episode (id BIGINT PRIMARY KEY,series_id BIGINT NOT NULL,episode_name VARCHAR(500) NOT NULL,road_name VARCHAR(300) NOT NULL,episode_index INT NOT NULL,INDEX ix_series(series_id),FOREIGN KEY(series_id) REFERENCES anime_series(id) ON DELETE CASCADE) ENGINE=InnoDB");
            sql(c,"CREATE TABLE anime_progress (user_id BIGINT NOT NULL,episode_id BIGINT NOT NULL,position_sec DOUBLE NOT NULL,duration_sec DOUBLE NOT NULL,PRIMARY KEY(user_id,episode_id),FOREIGN KEY(episode_id) REFERENCES anime_episode(id) ON DELETE CASCADE) ENGINE=InnoDB");
            sql(c,"INSERT INTO `user` VALUES(1,'fixture-one',TRUE),(2,'fixture-two',TRUE),(3,'disabled',FALSE)");
            sql(c,"INSERT INTO music VALUES(10,1,'first','original',100),(11,2,'second','original',200),(12,1,'third','original',300)");
            sql(c,"INSERT INTO anime_rule VALUES(1,'fixture-rule')");
            sql(c,"INSERT INTO anime_series(id,user_id,rule_id,title) VALUES(20,1,1,'series A'),(21,1,1,'series B'),(22,2,1,'private series')");
            sql(c,"INSERT INTO anime_episode VALUES(30,20,'first','road A',1),(31,20,'second','road A',2),(32,20,'first','road B',1),(33,21,'first','road A',1),(34,22,'first','road A',1)");
            sql(c,"INSERT INTO anime_progress VALUES(1,30,95,100),(1,31,20,100),(2,34,5,100)");
        }
    }
    private static List<String> migrationStatements(Path file,Set<String> expected)throws Exception{
        StringBuilder body=new StringBuilder();int uses=0;
        for(String line:Files.readAllLines(file,StandardCharsets.UTF_8)){
            String text=line.strip();if(text.isEmpty()||text.startsWith("--"))continue;
            if(text.equals("USE media_platform;")){uses++;continue;}
            body.append(line).append('\n');
        }
        if(uses!=1)throw new AssertionError("Unexpected migration database declaration");
        List<String> statements=new ArrayList<>();Set<String> seen=new HashSet<>();
        for(String raw:body.toString().split(";")){
            String text=raw.strip();if(text.isEmpty())continue;
            var match=java.util.regex.Pattern.compile("^CREATE TABLE IF NOT EXISTS ([a-z_]+) \\(").matcher(text);
            if(!match.find()||!expected.contains(match.group(1))||!seen.add(match.group(1))||text.replace("`user`", "user").contains("`")||text.contains(".")||text.contains("/*")||text.contains("--"))throw new AssertionError("Unexpected migration statement");
            statements.add(text);
        }
        if(!seen.equals(expected))throw new AssertionError("Missing migration table");
        return statements;
    }
    private void migrate(Path directory)throws Exception{
        var names=new TreeSet<>(MIGRATIONS.keySet());
        for(int pass=0;pass<2;pass++)try(var c=source.getConnection()){
            for(String name:names)for(String statement:migrationStatements(directory.resolve(name),MIGRATIONS.get(name)))sql(c,statement);
        }
        check(scalar("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name IN ('music_collection','music_collection_item','anime_watch_plan','anime_watch_mark','personal_checkpoint','music_history_setting','music_recent_play','video_workspace','video_workspace_tag','video_workspace_note','video_workspace_note_tag','video_clip_collection','video_clip_item')")==13,"all six migrations replay twice");
    }
    private static AnimeWatchPlan.Edit edit(long revision,String status,List<Long> before,List<Long> after){
        return new AnimeWatchPlan.Edit(revision,status,4,2,"2027-01-02","fixture note",before,after);
    }
    private void anime()throws Exception{
        var store=new AnimeWatchStore(source);
        check(store.list(1).items().size()==2&&store.list(2).items().size()==1,"anime account-scoped listing");
        reject(404,()->store.get(1,22),"anime cross-account read");
        check(store.get(1,20).episodes().stream().anyMatch(e->e.id()==30&&e.automaticallyFinished()),"existing playback progress read");
        var plan=store.update(1,20,edit(0,"watching",List.of(),List.of(31L)));
        check(plan.revision()==1&&store.get(1,20).markedIds().equals(List.of(31L)),"manual mark persisted");
        check(scalar("SELECT CAST(position_sec AS SIGNED) FROM anime_progress WHERE user_id=1 AND episode_id=30")==95,"original progress unchanged");
        reject(409,()->store.update(1,20,edit(0,"paused",List.of(),List.of())),"stale plan rejected");
        reject(409,()->store.update(1,20,edit(1,"paused",List.of(31L),List.of(34L))),"foreign episode rejected");
        var gate=new CountDownLatch(1);ExecutorService pool=Executors.newFixedThreadPool(2);
        try{
            Callable<Integer> write=()->{gate.await();try{store.update(1,20,edit(1,"paused",List.of(31L),List.of(31L)));return 200;}catch(PersonalJdbc.Rejected e){return e.status;}};
            var first=pool.submit(write);var second=pool.submit(write);gate.countDown();
            check(Set.of(first.get(15,TimeUnit.SECONDS),second.get(15,TimeUnit.SECONDS)).equals(Set.of(200,409)),"concurrent same revision one winner");
        }finally{pool.shutdownNow();}
        reject(409,()->store.batch(1,new AnimeWatchPlan.Batch(List.of(new AnimeWatchPlan.BatchItem(20L,2L),new AnimeWatchPlan.BatchItem(21L,1L)),"finished")),"batch stale rejected");
        check(store.get(1,20).plan().revision()==2&&store.get(1,21).plan().revision()==0,"batch rollback leaves both plans unchanged");
        check(store.batch(1,new AnimeWatchPlan.Batch(List.of(new AnimeWatchPlan.BatchItem(20L,2L),new AnimeWatchPlan.BatchItem(21L,0L)),"finished"))==2,"batch commits both plans");
        check(store.get(1,20).plan().rating()==4&&store.get(1,20).markedIds().equals(List.of(31L)),"batch preserves personal fields");
        sql("DELETE FROM anime_episode WHERE id=31");
        check(store.get(1,20).markedIds().isEmpty(),"episode delete cascades manual mark");
        reject(409,()->store.update(1,20,edit(3,"finished",List.of(31L),List.of())),"cascade stale edit rejected");
    }
    private void checkpoints()throws Exception{
        var store=new PersonalCheckpointStore(source);
        byte[] bytes="{\"fixture\":\"原创笔记🙂\"}".getBytes(StandardCharsets.UTF_8);
        String hash=PersonalCheckpoint.hash(bytes);
        var input=new PersonalCheckpoint.Upload("检查点",hash,bytes);
        var one=store.create(1,input);var two=store.create(2,input);
        check(store.get(1,one.id()).raw().equals(new String(bytes,StandardCharsets.UTF_8)),"checkpoint byte-exact UTF-8 roundtrip");
        check(store.list(1).size()==1&&store.list(2).get(0).id()==two.id(),"checkpoint account isolation");
        reject(404,()->store.get(2,one.id()),"checkpoint cross-account read rejected");
        reject(404,()->store.delete(2,one.id(),hash),"checkpoint cross-account delete rejected");
        reject(409,()->store.delete(1,one.id(),"0".repeat(64)),"checkpoint stale hash rejected");
        for(int i=1;i<5;i++)store.create(1,input);
        reject(409,()->store.create(1,input),"checkpoint quota enforced");
        sql("UPDATE personal_checkpoint SET payload=X'7B7D' WHERE id="+one.id());
        reject(409,()->store.get(1,one.id()),"damaged checkpoint refused");
        store.delete(1,one.id(),hash);check(store.list(1).size()==4,"checkpoint deletion preserves other rows");
        reject(401,()->store.create(3,input),"disabled account cannot write checkpoint");
    }
    private void music()throws Exception{
        var lists=new MusicCollectionStore(source);var history=new MusicHistoryStore(source);
        var group=lists.create(1,new MusicCollections.Input("fixture collection","",List.of(11L,10L)));
        check(group.trackIds().equals(List.of(11L,10L)),"music collection ordered insert");
        reject(404,()->lists.get(2,group.id()),"music collection cross-account read rejected");
        var reordered=lists.update(1,group.id(),new MusicCollections.Edit(group.revision(),group.trackIds(),"fixture collection","",List.of(10L,11L)));
        check(reordered.trackIds().equals(List.of(10L,11L)),"music collection ordered update");
        check(!history.get(1).setting().enabled(),"music history default disabled");
        check(!history.start(1,new MusicHistory.Start(0L,10L,TOKEN1,0L,3000L)),"disabled history start ignored");
        var setting=history.configure(1,new MusicHistory.SettingEdit(0L,true));long rev=setting.revision();
        check(history.start(1,new MusicHistory.Start(rev,10L,TOKEN1,0L,3000L)),"history start accepted");
        check(history.checkpoint(1,10,new MusicHistory.Checkpoint(rev,TOKEN1,2L,1200L,3000L)),"history progress written");
        check(!history.checkpoint(1,10,new MusicHistory.Checkpoint(rev,TOKEN1,1L,100L,3000L)),"history stale sequence rejected");
        check(history.start(1,new MusicHistory.Start(rev,10L,TOKEN1,0L,3000L))&&history.get(1).items().get(0).positionMs()==1200,"duplicate start does not rewind");
        check(history.start(1,new MusicHistory.Start(rev,10L,TOKEN2,500L,3000L)),"new playback session accepted");
        check(!history.checkpoint(1,10,new MusicHistory.Checkpoint(rev,TOKEN1,3L,1500L,3000L)),"old session checkpoint rejected");
        check(history.get(2).items().isEmpty(),"history account isolation");
        var cleared=history.clear(1,new MusicHistory.Clear(rev));
        check(history.get(1).items().isEmpty()&&!history.start(1,new MusicHistory.Start(rev,10L,TOKEN1,0L,3000L)),"clear invalidates old starts");
        check(!history.checkpoint(1,10,new MusicHistory.Checkpoint(rev,TOKEN2,4L,2000L,3000L)),"clear invalidates old updates");
        check(history.start(1,new MusicHistory.Start(cleared.revision(),10L,TOKEN1,500L,3000L)),"new epoch can record");
        sql("DELETE FROM music WHERE id=10");
        check(history.get(1).items().isEmpty()&&lists.get(1,group.id()).trackIds().equals(List.of(11L)),"track deletion cascades both features");
        reject(409,()->lists.update(1,group.id(),new MusicCollections.Edit(reordered.revision(),reordered.trackIds(),"old","",List.of(11L))),"collection stale after cascade");
        var current=lists.get(1,group.id());lists.delete(1,group.id(),new MusicCollections.Delete(current.revision(),current.trackIds()));
        check(scalar("SELECT COUNT(*) FROM music WHERE id=11")==1,"collection deletion preserves media row");
        var disabled=history.configure(1,new MusicHistory.SettingEdit(cleared.revision(),false));
        check(!disabled.enabled()&&!history.start(1,new MusicHistory.Start(cleared.revision(),11L,TOKEN1,0L,3000L)),"disable invalidates pending requests");
    }
    private static VideoWorkspace.Draft workspaceDraft(long revision,String text,String status){
        return new VideoWorkspace.Draft(revision,4,status,text,List.of("Study"),List.of(
            new VideoWorkspace.Note("note0001",100,200,"fixture note",text,List.of("Core"),"teal")));
    }
    private void workspaces()throws Exception{
        var store=new VideoWorkspaceStore(source);var search=new PersonalSearchStore(source);
        check(store.get(1,40).revision()==0,"new workspace is unmodified");
        var first=store.save(1,40,workspaceDraft(0,"private note %_!","watching"));
        check(first.revision()==1&&store.get(1,40).notes().equals(first.notes()),"workspace notes and tags roundtrip");
        check(store.get(2,40).revision()==0&&store.list(2,VideoWorkspace.search("","","any",0,false,0,25)).items().isEmpty(),"workspace account isolation");
        check(store.list(1,VideoWorkspace.search("%_!","CORE","watching",4,true,0,25)).items().size()==1,"literal wildcard and note tag search");
        check(search.search(1,new PersonalSearch.Input("note","%_!",null,20)).items().size()==1&&search.search(2,new PersonalSearch.Input("note","%_!",null,20)).items().isEmpty(),"private note search account isolation");
        check(search.search(1,new PersonalSearch.Input("anime","fixture",null,20)).items().size()>0,"private anime plan search");
        var group=new MusicCollectionStore(source).create(1,new MusicCollections.Input("fixture search playlist","",List.of(11L)));
        check(search.search(1,new PersonalSearch.Input("collection","second",null,20)).items().stream().anyMatch(h->h.id()==group.id()),"private collection member search");
        reject(409,()->store.save(1,40,workspaceDraft(0,"stale","paused")),"workspace stale revision refused");
        var gate=new CountDownLatch(1);var pool=Executors.newFixedThreadPool(2);
        try{
            Callable<Integer> write=()->{gate.await();try{store.save(1,40,workspaceDraft(1,"updated","paused"));return 200;}catch(PersonalJdbc.Rejected e){return e.status;}};
            var a=pool.submit(write);var b=pool.submit(write);gate.countDown();
            check(Set.of(a.get(15,TimeUnit.SECONDS),b.get(15,TimeUnit.SECONDS)).equals(Set.of(200,409)),"workspace concurrent revision one winner");
        }finally{pool.shutdownNow();}
        var sourceA=workspaceDraft(0,"local conflict","finished");var sourceB=workspaceDraft(0,"new local","planned");
        var previewInput=new WorkspaceTransfer.Input(List.of(new WorkspaceTransfer.Row(40L,null,sourceA),new WorkspaceTransfer.Row(41L,null,sourceB)));
        var preview=store.previewTransfer(1,previewInput);
        check(preview.rows().get(0).changes().notesConflicts()==1&&preview.rows().get(1).changes().notesAdded()==1,"transfer preview conflicts and additions");
        check(store.get(1,41).revision()==0,"transfer preview is read only");
        var stale=new WorkspaceTransfer.Input(List.of(new WorkspaceTransfer.Row(40L,1L,sourceA),new WorkspaceTransfer.Row(41L,0L,sourceB)));
        reject(409,()->store.commitTransfer(1,stale),"stale transfer rolls back whole batch");
        check(store.get(1,41).revision()==0,"failed transfer did not create second workspace");
        var commit=new WorkspaceTransfer.Input(List.of(new WorkspaceTransfer.Row(40L,2L,sourceA),new WorkspaceTransfer.Row(41L,0L,sourceB)));
        var saved=store.commitTransfer(1,commit);
        check(!saved.rows().get(0).changed()&&saved.rows().get(1).changed()&&store.get(1,40).summary().equals("updated")&&store.get(1,41).summary().equals("new local"),"atomic transfer preserves server fields");
        reject(409,()->store.batchStatus(1,new VideoWorkspace.Batch(List.of(new VideoWorkspace.Target(40L,2L),new VideoWorkspace.Target(41L,0L)),"finished")),"workspace batch checks every revision");
        check(store.get(1,40).status().equals("paused"),"stale batch preserves earlier row");
        check(store.batchStatus(1,new VideoWorkspace.Batch(List.of(new VideoWorkspace.Target(40L,2L),new VideoWorkspace.Target(41L,1L)),"finished")).updated().size()==2,"workspace batch commits two rows");
        sql("DELETE FROM video WHERE id=40");
        check(scalar("SELECT COUNT(*) FROM video_workspace_note WHERE video_id=40")==0&&scalar("SELECT COUNT(*) FROM video_workspace_note_tag WHERE video_id=40")==0&&store.get(1,41).revision()==2,"video deletion cascades personal metadata only");
    }
    private void clips()throws Exception{
        var store=new ClipCollectionStore(source);
        var first=new ClipCollections.Clip("clip0001",41L,"first",500,1500,2);
        var second=new ClipCollections.Clip("clip0002",42L,"second",2000,3000,1);
        var created=store.create(1,new ClipCollections.Input("Study","private collection",List.of(first,second)));
        check(created.revision()==1&&created.orderedIds().equals(List.of("clip0001","clip0002")),"clip collection create and ordered read");
        check(store.list(2).isEmpty(),"clip collection account isolation");
        reject(404,()->store.get(2,created.id()),"foreign collection read rejected");
        var edit=new ClipCollections.Edit(1L,created.orderedIds(),"Reordered","",List.of(second,first));
        var updated=store.update(1,created.id(),edit);
        check(updated.revision()==2&&updated.orderedIds().equals(List.of("clip0002","clip0001")),"clip order committed");
        reject(409,()->store.update(1,created.id(),edit),"stale clip edit rejected");
        sql("DELETE FROM video WHERE id=42");
        var remaining=store.get(1,created.id());
        check(remaining.revision()==2&&remaining.orderedIds().equals(List.of("clip0001")),"video cascade changes membership without revising collection");
        reject(409,()->store.delete(1,created.id(),new ClipCollections.Delete(2L,updated.orderedIds())),"stale membership prevents delete");
        store.delete(1,created.id(),new ClipCollections.Delete(2L,remaining.orderedIds()));
        check(store.list(1).isEmpty()&&scalar("SELECT COUNT(*) FROM video WHERE id=41")==1,"clip deletion preserves referenced video");
    }
    public static void runAll()throws Exception{
        if(!"YES".equals(System.getenv("METUBE_TEST_MYSQL_RUN")))throw new IllegalStateException("Explicit isolated MySQL test opt-in required");
        String user=System.getenv("METUBE_TEST_MYSQL_USER"),password=System.getenv("METUBE_TEST_MYSQL_PASSWORD");
        if(user==null||user.isBlank()||password==null)throw new IllegalStateException("Explicit test server credentials required");
        int port=Integer.parseInt(System.getenv().getOrDefault("METUBE_TEST_MYSQL_PORT","3307"));
        if(port<1||port>65535)throw new IllegalArgumentException("Invalid port");
        Properties p=new Properties();p.setProperty("user",user);p.setProperty("password",password);
        p.setProperty("connectTimeout","5000");p.setProperty("socketTimeout","15000");p.setProperty("allowMultiQueries","false");
        String url="jdbc:mysql://127.0.0.1:"+port+"/",schema="metube_fixture_"+UUID.randomUUID().toString().replace("-","");
        // CREATE without IF NOT EXISTS: never claim ownership of a pre-existing schema.
        try(var admin=DriverManager.getConnection(url,p)){
            sql(admin,"CREATE DATABASE `"+schema+"` CHARACTER SET utf8mb4");
            try{
                var fixture=new PersonalFeaturesMysqlFixture(new LocalSource(url+schema,p));
                try(var c=fixture.source.getConnection();var s=c.createStatement();var r=s.executeQuery("SELECT DATABASE()")){
                    if(!r.next()||!schema.equals(r.getString(1)))throw new AssertionError("Unexpected schema");
                }
                fixture.seed();fixture.migrate(Path.of("database","migrations"));fixture.anime();fixture.checkpoints();fixture.music();fixture.workspaces();fixture.clips();
                System.out.println("MYSQL checks passed: "+fixture.checks);
            }finally{sql(admin,"DROP DATABASE `"+schema+"`");}
        }
    }
    public static void main(String[] args)throws Exception{
        if(args.length==1&&args[0].equals("--validate-migrations")){
            for(var entry:MIGRATIONS.entrySet())migrationStatements(Path.of("database","migrations",entry.getKey()),entry.getValue());
            System.out.println("Six migration files passed fixture statement validation; no database connected.");return;
        }
        if(args.length!=0)throw new IllegalArgumentException("Unexpected fixture arguments");
        runAll();
    }
}
