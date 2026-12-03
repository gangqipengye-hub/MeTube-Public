package cn.yingku.workspace;

import cn.yingku.personal.PersonalJdbc;
import javax.sql.DataSource;
import java.sql.*;
import java.util.*;
import static cn.yingku.personal.PersonalJdbc.*;
import static cn.yingku.workspace.PersonalSearch.*;
import static cn.yingku.workspace.VideoWorkspace.literalLike;

/** Independent keyset queries. Every subquery is anchored to the authenticated owner. */
public final class PersonalSearchStore {
    private final PersonalJdbc jdbc;
    public PersonalSearchStore(DataSource source) { jdbc=new PersonalJdbc(source); }
    private record StatementSpec(String sql,List<Object> args) {}
    private static StatementSpec notes(long owner,Query q) {
        var sql=new StringBuilder("SELECT n.video_id,v.title,n.title,n.body,n.note_id,n.start_ms,n.end_ms,w.watch_status,w.rating " +
            "FROM video_workspace_note n JOIN video_workspace w ON w.owner_id=n.owner_id AND w.video_id=n.video_id JOIN video v ON v.id=n.video_id WHERE n.owner_id=?");
        var args=new ArrayList<Object>();args.add(owner);
        if(q.after()!=null){
            sql.append(" AND (n.video_id<? OR (n.video_id=? AND n.note_id>?))");
            args.add(q.after().id());args.add(q.after().id());args.add(q.after().noteId());
        }
        if(!q.query().isEmpty()){
            sql.append(" AND (v.title LIKE ? ESCAPE '!' OR n.title LIKE ? ESCAPE '!' OR n.body LIKE ? ESCAPE '!' OR EXISTS(" +
                "SELECT 1 FROM video_workspace_note_tag t WHERE t.owner_id=n.owner_id AND t.video_id=n.video_id AND t.note_id=n.note_id AND t.tag_name LIKE ? ESCAPE '!'))");
            for(int i=0;i<4;i++)args.add(literalLike(q.query()));
        }
        sql.append(" ORDER BY n.video_id DESC,n.note_id ASC LIMIT ?");args.add(q.limit()+1);
        return new StatementSpec(sql.toString(),args);
    }
    private static StatementSpec anime(long owner,Query q) {
        var sql=new StringBuilder("SELECT s.id,s.title,p.note,p.watch_status,p.rating FROM anime_watch_plan p " +
            "JOIN anime_series s ON s.id=p.series_id WHERE s.user_id=?");
        var args=new ArrayList<Object>();args.add(owner);
        if(q.after()!=null){sql.append(" AND s.id<?");args.add(q.after().id());}
        if(!q.query().isEmpty()){
            sql.append(" AND (s.title LIKE ? ESCAPE '!' OR p.note LIKE ? ESCAPE '!')");
            args.add(literalLike(q.query()));args.add(literalLike(q.query()));
        }
        sql.append(" ORDER BY s.id DESC LIMIT ?");args.add(q.limit()+1);
        return new StatementSpec(sql.toString(),args);
    }
    private static StatementSpec collections(long owner,Query q) {
        var sql=new StringBuilder("SELECT c.id,c.name,c.description,(SELECT COUNT(*) FROM music_collection_item i WHERE i.collection_id=c.id) " +
            "FROM music_collection c WHERE c.owner_id=?");
        var args=new ArrayList<Object>();args.add(owner);
        if(q.after()!=null){sql.append(" AND c.id<?");args.add(q.after().id());}
        if(!q.query().isEmpty()){
            sql.append(" AND (c.name LIKE ? ESCAPE '!' OR c.description LIKE ? ESCAPE '!' OR EXISTS(" +
                "SELECT 1 FROM music_collection_item i JOIN music m ON m.id=i.music_id WHERE i.collection_id=c.id AND (m.title LIKE ? ESCAPE '!' OR m.artist LIKE ? ESCAPE '!')))");
            for(int i=0;i<4;i++)args.add(literalLike(q.query()));
        }
        sql.append(" ORDER BY c.id DESC LIMIT ?");args.add(q.limit()+1);
        return new StatementSpec(sql.toString(),args);
    }
    private static Hit read(ResultSet r,Query q)throws SQLException {
        long id=id(r.getLong(1));String title=r.getString(2);
        return switch(q.kind()){
            case note -> {
                String noteId=r.getString(5);int start=r.getInt(6),end=r.getInt(7);Integer nullable=r.wasNull()?null:end;
                if(noteId==null||!noteId.matches("[A-Za-z0-9_-]{8,64}")||start<0||start>VideoWorkspace.MAX_TIME||
                    (nullable!=null&&(nullable<=start||nullable>VideoWorkspace.MAX_TIME)))throw new SQLException("Invalid note data");
                yield new Hit(id,title,r.getString(3),excerpt(r.getString(4),q.query()),noteId,start,nullable,
                    VideoWorkspace.status(r.getString(8)),VideoWorkspace.rating(r.getInt(9)));
            }
            case anime -> new Hit(id,title,"追番计划",excerpt(r.getString(3),q.query()),null,null,null,r.getString(4),r.getInt(5));
            case collection -> new Hit(id,title,r.getInt(4)+" 首音乐",excerpt(r.getString(3),q.query()),null,null,null,null,null);
        };
    }
    public Page search(long owner,Input input)throws SQLException {
        id(owner);Query q=validate(input);
        StatementSpec spec=switch(q.kind()){
            case note -> notes(owner,q);
            case anime -> anime(owner,q);
            case collection -> collections(owner,q);
        };
        return jdbc.transaction(true,c->{
            var hits=new ArrayList<Hit>();Cursor next=null;
            try(var p=prepare(c,spec.sql(),spec.args().toArray());var r=p.executeQuery()){
                while(r.next()){
                    if(hits.size()==q.limit()){
                        Hit last=hits.get(hits.size()-1);next=new Cursor(last.id(),last.noteId());break;
                    }
                    hits.add(read(r,q));
                }
            }
            return new Page(q.kind().name(),hits,next);
        });
    }
}
