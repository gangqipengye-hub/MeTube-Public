package cn.yingku.personal;

import cn.yingku.music.MusicHistory;
import cn.yingku.music.MusicHistoryStore;
import cn.yingku.music.MusicHistory.*;
import cn.yingku.personal.PersonalJdbc.Rejected;
import java.sql.SQLException;
import java.util.*;
import static cn.yingku.personal.PersonalJdbcFixture.*;

public final class MusicHistoryFixture {
    private static final long OWNER=4,TRACK=7;
    private static final String TOKEN="0123456789abcdef0123456789abcdef",OLD="f".repeat(32);
    private static int passed;
    @FunctionalInterface interface Check{void run()throws Exception;}
    private static void check(String name,Check action)throws Exception{action.run();passed++;System.out.println("PASS: "+name);}
    private static void reject(int status,Check action)throws Exception{try{action.run();throw new AssertionError("Expected rejection");}catch(Rejected e){equal(status,e.status);}}
    private static Step owner(){return query("SELECT id FROM `user` WHERE id=? AND enabled=TRUE FOR UPDATE",params(OWNER),rows(params(OWNER)));}
    private static Step setting(boolean enabled,long revision){return query("SELECT enabled,revision FROM music_history_setting WHERE owner_id=?",params(OWNER),rows(params(enabled,revision)));}
    private static Step defaultSetting(){return query("SELECT enabled,revision FROM music_history_setting",params(OWNER),List.of());}
    private static Step track(boolean exists){return query("SELECT id FROM music WHERE id=? FOR UPDATE",params(TRACK),exists?rows(params(TRACK)):List.of());}
    private static Step token(String existing){return query("SELECT session_token FROM music_recent_play WHERE owner_id=? AND music_id=? FOR UPDATE",params(OWNER,TRACK),existing==null?List.of():rows(params(existing)));}
    private static Start start(long revision){return new Start(revision,TRACK,TOKEN,1000L,5000L);}
    private static Checkpoint checkpoint(long revision,long sequence){return new Checkpoint(revision,TOKEN,sequence,2000L,5000L);}
    private static MusicHistoryStore store(PersonalJdbcFixture f){return new MusicHistoryStore(f.source());}
    public static void runAll()throws Exception{
        passed=0;
        check("history defaults disabled",()->equal(new Setting(false,0),MusicHistory.defaults()));
        check("bounded positions, duration and token",()->{
            equal(new Position(1000,5000),MusicHistory.position(1000L,5000L));
            for(long value:new long[]{-1,5001,MusicHistory.MAX_MS+1})reject(400,()->MusicHistory.position(value,5000L));
            reject(400,()->MusicHistory.position(1L,0L));reject(400,()->MusicHistory.token("x"));
        });
        check("sequence and revision required",()->{reject(400,()->MusicHistory.normalize(checkpoint(1,0)));reject(400,()->MusicHistory.normalize(start(-1)));});
        check("version invalidation on disable and clear",()->{var current=new Setting(true,2);equal(false,MusicHistory.accepts(current,1));equal(false,MusicHistory.accepts(new Setting(false,2),2));equal(new Setting(false,3),MusicHistory.next(current,false));});
        check("list is private and read-only",()->{
            var f=new PersonalJdbcFixture(defaultSetting(),query("SELECT m.id,m.title,m.artist,u.username,m.file_size",params(OWNER),rows(params(TRACK,"Track","Artist","Local",42L,1000L,5000L,"2026-11-29 01:00:00.0"))).requiring("WHERE h.owner_id=?"));
            var value=store(f).get(OWNER);equal(false,value.setting().enabled());equal(1000L,value.items().get(0).positionMs());equal(true,f.readOnly);f.finish(true);
        });
        check("explicit enable inserts owner setting",()->{
            var f=new PersonalJdbcFixture(owner(),defaultSetting(),write("INSERT INTO music_history_setting",params(OWNER,true,1L),1));equal(new Setting(true,1),store(f).configure(OWNER,new SettingEdit(0L,true)));f.finish(true);
        });
        check("disable changes epoch but retains prior records",()->{
            var f=new PersonalJdbcFixture(owner(),setting(true,2),write("UPDATE music_history_setting",params(false,3L,OWNER,2L),1));equal(new Setting(false,3),store(f).configure(OWNER,new SettingEdit(2L,false)));f.finish(true);
        });
        check("same setting does not create an unnecessary revision",()->{
            var f=new PersonalJdbcFixture(owner(),setting(false,2));equal(new Setting(false,2),store(f).configure(OWNER,new SettingEdit(2L,false)));f.finish(true);
        });
        check("stale settings update refused",()->{var f=new PersonalJdbcFixture(owner(),setting(true,2));reject(409,()->store(f).configure(OWNER,new SettingEdit(1L,false)));f.finish(false);});
        check("clear invalidates old revision and removes only owner history",()->{
            var f=new PersonalJdbcFixture(owner(),setting(true,2),write("UPDATE music_history_setting",params(true,3L,OWNER,2L),1),write("DELETE FROM music_recent_play WHERE owner_id=?",params(OWNER),2));equal(new Setting(true,3),store(f).clear(OWNER,new Clear(2L)));f.finish(true);
        });
        check("late start after clear cannot reinsert",()->{var f=new PersonalJdbcFixture(owner(),setting(true,3));equal(false,store(f).start(OWNER,start(2)));f.finish(true);});
        check("disabled setting blocks starts",()->{var f=new PersonalJdbcFixture(owner(),setting(false,3));equal(false,store(f).start(OWNER,start(3)));f.finish(true);});
        check("missing music cannot create a row",()->{var f=new PersonalJdbcFixture(owner(),setting(true,3),track(false));equal(false,store(f).start(OWNER,start(3)));f.finish(true);});
        check("start inserts exact marker and keeps within quota",()->{
            var f=new PersonalJdbcFixture(owner(),setting(true,3),track(true),token(null),write("INSERT INTO music_recent_play",params(OWNER,TRACK,TOKEN,1000L,5000L),1),query("SELECT music_id FROM music_recent_play",params(OWNER),List.of()).requiring("LIMIT 200,1 FOR UPDATE"));equal(true,store(f).start(OWNER,start(3)));f.finish(true);
        });
        check("new history entry evicts only oldest when full",()->{
            var f=new PersonalJdbcFixture(owner(),setting(true,3),track(true),token(null),write("INSERT INTO music_recent_play",params(OWNER,TRACK,TOKEN,1000L,5000L),1),query("SELECT music_id FROM music_recent_play",params(OWNER),rows(params(9L))),write("DELETE FROM music_recent_play WHERE owner_id=? AND music_id=?",params(OWNER,9L),1));equal(true,store(f).start(OWNER,start(3)));f.finish(true);
        });
        check("same start token is idempotent",()->{var f=new PersonalJdbcFixture(owner(),setting(true,3),track(true),token(TOKEN));equal(true,store(f).start(OWNER,start(3)));f.finish(true);});
        check("new start replaces previous token and sequence",()->{
            var f=new PersonalJdbcFixture(owner(),setting(true,3),track(true),token(OLD),write("UPDATE music_recent_play SET session_token=?,sequence_no=0",params(TOKEN,1000L,5000L,OWNER,TRACK),1));equal(true,store(f).start(OWNER,start(3)));f.finish(true);
        });
        check("checkpoint conditional update uses owner, token and increasing sequence",()->{
            var f=new PersonalJdbcFixture(owner(),setting(true,3),write("UPDATE music_recent_play SET sequence_no=?",params(2L,2000L,5000L,OWNER,TRACK,TOKEN,2L),1).requiring("session_token=? AND sequence_no<?"));equal(true,store(f).checkpoint(OWNER,TRACK,checkpoint(3,2)));f.finish(true);
        });
        check("old token or sequence never inserts",()->{
            var f=new PersonalJdbcFixture(owner(),setting(true,3),write("UPDATE music_recent_play SET sequence_no=?",params(1L,2000L,5000L,OWNER,TRACK,TOKEN,1L),0));equal(false,store(f).checkpoint(OWNER,TRACK,checkpoint(3,1)));f.finish(true);
        });
        check("old checkpoint after setting changes has no update",()->{var f=new PersonalJdbcFixture(owner(),setting(false,4));equal(false,store(f).checkpoint(OWNER,TRACK,checkpoint(3,1)));f.finish(true);});
        check("failed clear rolls back version write",()->{
            var f=new PersonalJdbcFixture(owner(),setting(true,2),write("UPDATE music_history_setting",params(true,3L,OWNER,2L),1),failure("DELETE FROM music_recent_play",params(OWNER)));
            try{store(f).clear(OWNER,new Clear(2L));throw new AssertionError();}catch(SQLException expected){}f.finish(false);
        });
        System.out.println("Music history fixture groups passed: "+passed);
    }
    public static void main(String[] args)throws Exception{runAll();}
}
