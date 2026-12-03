package cn.yingku.music;

import cn.yingku.personal.PersonalJdbc;
import javax.sql.DataSource;
import java.sql.*;
import java.util.*;
import static cn.yingku.personal.PersonalJdbc.*;
import static cn.yingku.music.MusicHistory.*;

public final class MusicHistoryStore {
    private final PersonalJdbc jdbc;
    public MusicHistoryStore(DataSource source){jdbc=new PersonalJdbc(source);}

    private static Setting setting(Connection c,long owner,boolean lock)throws SQLException{
        try(var p=prepare(c,"SELECT enabled,revision FROM music_history_setting WHERE owner_id=?"+(lock?" FOR UPDATE":""),owner);var rows=p.executeQuery()){
            if(!rows.next())return defaults();return new Setting(rows.getBoolean(1),id(rows.getLong(2)));
        }
    }
    public History get(long owner)throws SQLException{
        id(owner);
        return jdbc.transaction(true,c->{
            Setting state=setting(c,owner,false);
            var items=new ArrayList<Recent>();
            String sql="SELECT m.id,m.title,m.artist,u.username,m.file_size,h.position_ms,h.duration_ms,h.last_played "+
                "FROM music_recent_play h JOIN music m ON m.id=h.music_id JOIN `user` u ON u.id=m.user_id "+
                "WHERE h.owner_id=? ORDER BY h.last_played DESC,h.music_id DESC LIMIT 200";
            try(var p=prepare(c,sql,owner);var rows=p.executeQuery()){
                while(rows.next()){
                    var position=position(rows.getLong(6),rows.getLong(7));
                    items.add(new Recent(new Track(id(rows.getLong(1)),rows.getString(2),rows.getString(3),rows.getString(4),rows.getLong(5)),
                        position.positionMs(),position.durationMs(),rows.getString(8)));
                }
            }
            return new History(state,items);
        });
    }
    private static void writeSetting(Connection c,long owner,Setting before,Setting after)throws SQLException{
        if(before.revision()==0){
            try(var p=prepare(c,"INSERT INTO music_history_setting(owner_id,enabled,revision) VALUES(?,?,?)",owner,after.enabled(),after.revision())){affectedOne(p);}
        }else{
            try(var p=prepare(c,"UPDATE music_history_setting SET enabled=?,revision=? WHERE owner_id=? AND revision=?",after.enabled(),after.revision(),owner,before.revision())){affectedOne(p);}
        }
    }
    public Setting configure(long owner,SettingEdit raw)throws SQLException{
        id(owner);SettingEdit edit=normalize(raw);
        return jdbc.transaction(false,c->{
            lockOwner(c,owner);Setting actual=setting(c,owner,true);requireVersion(actual,edit.revision());
            if(actual.enabled()==edit.enabled())return actual;
            Setting next=next(actual,edit.enabled());writeSetting(c,owner,actual,next);return next;
        });
    }
    /** The revision also invalidates every older in-flight start/checkpoint after clearing. */
    public Setting clear(long owner,Clear input)throws SQLException{
        id(owner);if(input==null)throw new Rejected(400,"缺少清除版本");long expected=version(input.revision());
        return jdbc.transaction(false,c->{
            lockOwner(c,owner);Setting actual=setting(c,owner,true);requireVersion(actual,expected);
            Setting next=next(actual,actual.enabled());writeSetting(c,owner,actual,next);
            try(var p=prepare(c,"DELETE FROM music_recent_play WHERE owner_id=?",owner)){p.executeUpdate();}
            return next;
        });
    }
    private static boolean trackExists(Connection c,long track)throws SQLException{
        try(var p=prepare(c,"SELECT id FROM music WHERE id=? FOR UPDATE",track);var rows=p.executeQuery()){return rows.next();}
    }
    private static String storedToken(Connection c,long owner,long track)throws SQLException{
        try(var p=prepare(c,"SELECT session_token FROM music_recent_play WHERE owner_id=? AND music_id=? FOR UPDATE",owner,track);var rows=p.executeQuery()){
            return rows.next()?rows.getString(1):null;
        }
    }
    private static void trim(Connection c,long owner)throws SQLException{
        // Only the oldest entry, after a successful insert. At most 200 rows under the owner lock.
        Long expired=null;
        try(var p=prepare(c,"SELECT music_id FROM music_recent_play WHERE owner_id=? ORDER BY last_played DESC,music_id DESC LIMIT 200,1 FOR UPDATE",owner);var rows=p.executeQuery()){
            if(rows.next())expired=id(rows.getLong(1));
        }
        if(expired!=null)try(var p=prepare(c,"DELETE FROM music_recent_play WHERE owner_id=? AND music_id=?",owner,expired)){affectedOne(p);}
    }
    public boolean start(long owner,Start raw)throws SQLException{
        id(owner);NormalStart value=normalize(raw);
        return jdbc.transaction(false,c->{
            lockOwner(c,owner);
            if(!accepts(setting(c,owner,true),value.revision()))return false;
            if(!trackExists(c,value.trackId()))return false;
            String old=storedToken(c,owner,value.trackId());
            if(value.token().equals(old))return true; // do not rewind an already accepted start
            Position pos=value.position();
            if(old==null){
                try(var p=prepare(c,"INSERT INTO music_recent_play(owner_id,music_id,session_token,position_ms,duration_ms) VALUES(?,?,?,?,?)",owner,value.trackId(),value.token(),pos.positionMs(),pos.durationMs())){affectedOne(p);}
                trim(c,owner);
            }else{
                try(var p=prepare(c,"UPDATE music_recent_play SET session_token=?,sequence_no=0,position_ms=?,duration_ms=?,last_played=CURRENT_TIMESTAMP(6) WHERE owner_id=? AND music_id=?",value.token(),pos.positionMs(),pos.durationMs(),owner,value.trackId())){affectedOne(p);}
            }
            return true;
        });
    }
    public boolean checkpoint(long owner,long track,Checkpoint raw)throws SQLException{
        id(owner);id(track);NormalCheckpoint value=normalize(raw);
        return jdbc.transaction(false,c->{
            lockOwner(c,owner);
            if(!accepts(setting(c,owner,true),value.revision()))return false;
            // Never inserts, never recreates cleared history, and cannot overwrite a newer sequence/session.
            Position pos=value.position();
            try(var p=prepare(c,"UPDATE music_recent_play SET sequence_no=?,position_ms=?,duration_ms=?,last_played=CURRENT_TIMESTAMP(6) "+
                "WHERE owner_id=? AND music_id=? AND session_token=? AND sequence_no<?",value.sequence(),pos.positionMs(),pos.durationMs(),owner,track,value.token(),value.sequence())){
                int count=p.executeUpdate();if(count<0||count>1)throw new SQLException("Unexpected checkpoint count");return count==1;
            }
        });
    }
}
