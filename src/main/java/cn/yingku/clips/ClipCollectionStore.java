package cn.yingku.clips;

import cn.yingku.personal.PersonalJdbc;
import javax.sql.DataSource;
import java.sql.*;
import java.util.*;
import static cn.yingku.personal.PersonalJdbc.*;
import static cn.yingku.clips.ClipCollections.*;

/** Ordered collection CRUD, owner locked writes, exact previous membership validation. */
public final class ClipCollectionStore {
    private final PersonalJdbc jdbc;
    public ClipCollectionStore(DataSource source){jdbc=new PersonalJdbc(source);}
    public List<Summary> list(long owner)throws SQLException{
        id(owner);
        return jdbc.transaction(true,c->{
            var result=new ArrayList<Summary>();
            try(var p=prepare(c,"SELECT c.id,c.revision,c.name,c.description,(SELECT COUNT(*) FROM video_clip_item i WHERE i.collection_id=c.id) FROM video_clip_collection c WHERE c.owner_id=? ORDER BY c.id DESC LIMIT 51",owner);var r=p.executeQuery()){
                while(r.next()){
                    if(result.size()>=MAX_COLLECTIONS)throw new SQLException("Clip collection quota violated");
                    int count=r.getInt(5);if(count<0||count>MAX_ITEMS)throw new SQLException("Clip item quota violated");
                    result.add(new Summary(id(r.getLong(1)),id(r.getLong(2)),r.getString(3),r.getString(4),count));
                }
            }
            return List.copyOf(result);
        });
    }
    private static Detail detail(Connection c,long owner,long collection,boolean lock)throws SQLException{
        long revision;String name,description;
        try(var p=prepare(c,"SELECT revision,name,description FROM video_clip_collection WHERE owner_id=? AND id=?"+(lock?" FOR UPDATE":""),owner,collection);var r=p.executeQuery()){
            if(!r.next())throw new Rejected(404,"片段合集不存在");revision=id(r.getLong(1));name=r.getString(2);description=r.getString(3);
        }
        var items=new ArrayList<DisplayClip>();
        try(var p=prepare(c,"SELECT i.item_key,i.video_id,i.title,i.start_ms,i.end_ms,i.repeats,v.title FROM video_clip_item i JOIN video v ON v.id=i.video_id WHERE i.collection_id=? ORDER BY i.position LIMIT 101"+(lock?" FOR UPDATE":""),collection);var r=p.executeQuery()){
            while(r.next()){
                if(items.size()>=MAX_ITEMS)throw new SQLException("Clip item quota violated");
                Clip checked=clip(new Clip(r.getString(1),r.getLong(2),r.getString(3),r.getInt(4),r.getInt(5),r.getInt(6)));
                items.add(new DisplayClip(checked.id(),checked.videoId(),checked.title(),checked.start(),checked.end(),checked.repeats(),r.getString(7)));
            }
        }
        return new Detail(collection,revision,name,description,items);
    }
    public Detail get(long owner,long collection)throws SQLException{
        id(owner);id(collection);return jdbc.transaction(true,c->detail(c,owner,collection,false));
    }
    private static int count(Connection c,long owner)throws SQLException{
        try(var p=prepare(c,"SELECT COUNT(*) FROM video_clip_collection WHERE owner_id=?",owner);var r=p.executeQuery()){
            if(!r.next())throw new SQLException("Missing collection count");return r.getInt(1);
        }
    }
    /** Validate shared video identities once, using a bounded placeholder list, ordered locks. */
    private static void requireVideos(Connection c,List<Clip> clips)throws SQLException{
        var ids=new TreeSet<Long>();for(Clip clip:clips)ids.add(clip.videoId());if(ids.isEmpty())return;
        String placeholders=String.join(",",Collections.nCopies(ids.size(),"?"));var found=new TreeSet<Long>();
        try(var p=prepare(c,"SELECT id FROM video WHERE id IN ("+placeholders+") ORDER BY id FOR UPDATE",ids.toArray());var r=p.executeQuery()){
            while(r.next())found.add(r.getLong(1));
        }
        if(!found.equals(ids))throw new Rejected(409,"部分视频已不存在，请重新读取");
    }
    private static void replaceItems(Connection c,long collection,List<Clip> clips)throws SQLException{
        try(var p=prepare(c,"DELETE FROM video_clip_item WHERE collection_id=?",collection)){p.executeUpdate();}
        if(clips.isEmpty())return;
        try(var p=prepare(c,"INSERT INTO video_clip_item(collection_id,item_key,video_id,position,start_ms,end_ms,repeats,title) VALUES(?,?,?,?,?,?,?,?)")){
            for(int i=0;i<clips.size();i++){
                Clip clip=clips.get(i);Object[] values={collection,clip.id(),clip.videoId(),i,clip.start(),clip.end(),clip.repeats(),clip.title()};
                for(int j=0;j<values.length;j++)p.setObject(j+1,values[j]);p.addBatch();
            }
            int[] counts=p.executeBatch();if(counts.length!=clips.size())throw new SQLException("Incomplete clip batch");
            for(int n:counts)if(n!=1&&n!=Statement.SUCCESS_NO_INFO)throw new SQLException("Clip batch failed");
        }
    }
    public Detail create(long owner,Input raw)throws SQLException{
        id(owner);Input value=input(raw);
        return jdbc.transaction(false,c->{
            lockOwner(c,owner);if(count(c,owner)>=MAX_COLLECTIONS)throw new Rejected(409,"片段合集数量已达上限");
            requireVideos(c,value.items());long collection;
            try(var p=c.prepareStatement("INSERT INTO video_clip_collection(owner_id,revision,name,description) VALUES(?,1,?,?)",Statement.RETURN_GENERATED_KEYS)){
                p.setQueryTimeout(5);p.setObject(1,owner);p.setObject(2,value.name());p.setObject(3,value.description());affectedOne(p);
                try(var r=p.getGeneratedKeys()){if(!r.next())throw new SQLException("Missing generated key");collection=id(r.getLong(1));}
            }
            replaceItems(c,collection,value.items());return detail(c,owner,collection,true);
        });
    }
    public Detail update(long owner,long collection,Edit raw)throws SQLException{
        id(owner);id(collection);Edit value=edit(raw);
        return jdbc.transaction(false,c->{
            lockOwner(c,owner);Detail actual=detail(c,owner,collection,true);requireCurrent(actual,value.revision(),value.previousIds());
            requireVideos(c,value.items());long next=nextRevision(actual.revision());
            try(var p=prepare(c,"UPDATE video_clip_collection SET name=?,description=?,revision=?,updated_at=CURRENT_TIMESTAMP(6) WHERE owner_id=? AND id=? AND revision=?",
                value.name(),value.description(),next,owner,collection,actual.revision())){affectedOne(p);}
            replaceItems(c,collection,value.items());return detail(c,owner,collection,true);
        });
    }
    public void delete(long owner,long collection,Delete raw)throws SQLException{
        id(owner);id(collection);Delete value=deletion(raw);
        jdbc.transaction(false,c->{
            lockOwner(c,owner);Detail actual=detail(c,owner,collection,true);requireCurrent(actual,value.revision(),value.previousIds());
            try(var p=prepare(c,"DELETE FROM video_clip_collection WHERE owner_id=? AND id=? AND revision=?",owner,collection,actual.revision())){affectedOne(p);}
            return null;
        });
    }
}
