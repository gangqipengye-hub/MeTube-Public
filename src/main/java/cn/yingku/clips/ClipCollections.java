package cn.yingku.clips;

import cn.yingku.personal.PersonalJdbc.Rejected;
import java.util.*;
import static cn.yingku.personal.PersonalJdbc.*;

/** Cross-video clip collections: metadata only, stable ordered keys, bounded playback ranges. */
public final class ClipCollections {
    private ClipCollections() {}
    public static final int MAX_COLLECTIONS=50,MAX_ITEMS=100,MAX_TIME=604_800_000,MIN_SPAN=500;
    public record Clip(String id,Long videoId,String title,Integer start,Integer end,Integer repeats) {}
    public record DisplayClip(String id,long videoId,String title,int start,int end,int repeats,String videoTitle) {
        public Clip clip(){return new Clip(id,videoId,title,start,end,repeats);}
    }
    public record Input(String name,String description,List<Clip> items) {}
    public record Edit(Long revision,List<String> previousIds,String name,String description,List<Clip> items) {}
    public record Delete(Long revision,List<String> previousIds) {}
    public record Summary(long id,long revision,String name,String description,int count) {}
    public record Detail(long id,long revision,String name,String description,List<DisplayClip> items) {
        public Detail { items=List.copyOf(items); }
        public List<String> orderedIds(){return items.stream().map(DisplayClip::id).toList();}
    }
    static Rejected invalid(String reason){return new Rejected(400,reason);}
    public static String key(String value){
        if(value==null||!value.matches("[A-Za-z0-9_-]{8,64}"))throw invalid("片段编号无效");return value;
    }
    public static Clip clip(Clip input){
        if(input==null||input.videoId()==null)throw invalid("视频编号无效");
        int a=time(input.start()),b=time(input.end());
        if(b-a<MIN_SPAN)throw invalid("区间至少0.5秒");
        if(input.repeats()==null||input.repeats()<1||input.repeats()>20)throw invalid("重复次数须为1至20");
        return new Clip(key(input.id()),id(input.videoId()),text(input.title(),100,true,false),a,b,input.repeats());
    }
    private static int time(Integer value){if(value==null||value<0||value>MAX_TIME)throw invalid("片段时间无效");return value;}
    public static List<String> keys(List<String> raw){
        if(raw==null||raw.size()>MAX_ITEMS)throw invalid("每个合集最多100个片段");
        var unique=new LinkedHashSet<String>();for(String s:raw)if(!unique.add(key(s)))throw invalid("片段编号重复");
        return List.copyOf(unique);
    }
    public static Input input(Input raw){
        if(raw==null||raw.items()==null||raw.items().size()>MAX_ITEMS)throw invalid("每个合集最多100个片段");
        var result=new ArrayList<Clip>();var seen=new HashSet<String>();
        for(Clip item:raw.items()){
            Clip clean=clip(item);if(!seen.add(clean.id()))throw invalid("片段编号重复");result.add(clean);
        }
        return new Input(text(raw.name(),80,true,false),text(raw.description(),500,false,true),List.copyOf(result));
    }
    private static long existingRevision(Long value){
        if(value==null||value<=0||value>=MAX_ID)throw invalid("版本无效");return value;
    }
    public static Edit edit(Edit raw){
        if(raw==null)throw invalid("缺少编辑数据");var d=input(new Input(raw.name(),raw.description(),raw.items()));
        return new Edit(existingRevision(raw.revision()),keys(raw.previousIds()),d.name(),d.description(),d.items());
    }
    public static Delete deletion(Delete raw){
        if(raw==null)throw invalid("缺少删除数据");return new Delete(existingRevision(raw.revision()),keys(raw.previousIds()));
    }
    public static void requireCurrent(Detail actual,long revision,List<String> previous){
        // Existing video deletion cascades membership without changing collection revision.
        if(actual.revision()!=revision||!actual.orderedIds().equals(previous))throw new Rejected(409,"片段合集已变化，请重新读取");
    }
    public static long nextRevision(long current){
        if(current>=MAX_ID-1)throw new Rejected(409,"版本已达上限");return current+1;
    }
}
