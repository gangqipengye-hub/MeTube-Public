package cn.yingku.workspace;

import cn.yingku.personal.PersonalJdbc.Rejected;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static cn.yingku.personal.PersonalJdbc.id;
import static cn.yingku.workspace.VideoWorkspace.*;

/** Explicit one-way merge of legacy local notes/catalog into the server workspace. */
public final class WorkspaceTransfer {
    private WorkspaceTransfer() {}
    public static final int MAX_ROWS = 10;
    public static final long MAX_BYTES = 2L * 1024 * 1024;
    public record Row(Long videoId, Long expectedRevision, Draft source) {}
    public record Input(List<Row> rows) {}
    public record Changes(int notesAdded,int notesIdentical,int notesConflicts,int tagsAdded,
                          int tagsSkipped,int fieldsAdded,int fieldsConflicts) {
        public boolean changed(){return notesAdded>0||tagsAdded>0||fieldsAdded>0;}
    }
    public record Merge(Draft draft,Changes changes) {}
    public record PreviewRow(long videoId,String title,long revision,Changes changes) {}
    public record Preview(List<PreviewRow> rows) { public Preview { rows=List.copyOf(rows); } }
    public record Saved(long videoId,long revision,boolean changed) {}
    public record Result(List<Saved> rows) { public Result { rows=List.copyOf(rows); } }
    static Rejected invalid(String reason){return new Rejected(400,reason);}
    public static Input validate(Input input,boolean commit){
        if(input==null||input.rows()==null||input.rows().isEmpty()||input.rows().size()>MAX_ROWS)
            throw invalid("每批请选择1至10个视频");
        var unique=new TreeMap<Long,Row>();long bytes=0;
        for(Row raw:input.rows()){
            if(raw==null||raw.videoId()==null)throw invalid("缺少视频编号");
            long video=id(raw.videoId());
            if(commit)version(raw.expectedRevision());
            else if(raw.expectedRevision()!=null)throw invalid("预览请求不应携带版本");
            Draft source=draft(raw.source());
            if(source.revision()!=0)throw invalid("导入源版本须为0");
            bytes+=estimate(source);
            if(bytes>MAX_BYTES)throw invalid("本批导入内容超过2MiB容量");
            if(unique.putIfAbsent(video,new Row(video,raw.expectedRevision(),source))!=null)throw invalid("视频编号重复");
        }
        return new Input(List.copyOf(unique.values()));
    }
    private static int bytes(String value){return value.getBytes(StandardCharsets.UTF_8).length;}
    private static long estimate(Draft d){
        long size=256+bytes(d.summary());
        for(String t:d.tags())size+=bytes(t)+8;
        for(Note n:d.notes()){
            size+=128+bytes(n.id())+bytes(n.title())+bytes(n.text());
            for(String t:n.tags())size+=bytes(t)+8;
        }
        return size;
    }
    /** Destination always wins. The final merged document is revalidated, including total size. */
    public static Merge merge(Draft destination,Draft source){
        Draft current=draft(destination),incoming=draft(source);
        if(incoming.revision()!=0)throw invalid("导入源版本须为0");
        var notes=new LinkedHashMap<String,Note>();
        for(Note n:current.notes())notes.put(n.id(),n);
        int notesAdded=0,notesIdentical=0,notesConflicts=0,tagsAdded=0,tagsSkipped=0,fieldsAdded=0,fieldsConflicts=0;
        for(Note n:incoming.notes()){
            Note existing=notes.get(n.id());
            if(existing==null){notes.put(n.id(),n);notesAdded++;}
            else if(existing.equals(n))notesIdentical++;
            else notesConflicts++;
        }
        var tags=new ArrayList<>(current.tags());var keys=new HashSet<String>();
        for(String t:tags)keys.add(tagKey(t));
        for(String t:incoming.tags()){
            if(tags.size()>=12||!keys.add(tagKey(t))){tagsSkipped++;continue;}
            tags.add(t);tagsAdded++;
        }
        int rating=current.rating();String status=current.status(),summary=current.summary();
        if(incoming.rating()!=0&&incoming.rating()!=rating){if(rating==0){rating=incoming.rating();fieldsAdded++;}else fieldsConflicts++;}
        if(!incoming.status().equals("none")&&!incoming.status().equals(status)){if(status.equals("none")){status=incoming.status();fieldsAdded++;}else fieldsConflicts++;}
        if(!incoming.summary().isEmpty()&&!incoming.summary().equals(summary)){if(summary.isEmpty()){summary=incoming.summary();fieldsAdded++;}else fieldsConflicts++;}
        Draft result=draft(new Draft(current.revision(),rating,status,summary,tags,new ArrayList<>(notes.values())));
        return new Merge(result,new Changes(notesAdded,notesIdentical,notesConflicts,tagsAdded,tagsSkipped,fieldsAdded,fieldsConflicts));
    }
}
