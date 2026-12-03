package cn.yingku.music;

import cn.yingku.personal.PersonalJdbc.Rejected;
import java.util.List;
import static cn.yingku.personal.PersonalJdbc.*;

/** Private resume markers, not trustworthy listening-duration or play-count analytics. */
public final class MusicHistory {
    public static final int MAX_RECENTS=200;
    public static final long MAX_MS=7L*24*60*60*1000;
    private MusicHistory() {}
    public record Setting(boolean enabled,long revision) {}
    public record Track(long id,String title,String artist,String username,long fileSize) {}
    public record Recent(Track track,long positionMs,long durationMs,String lastPlayed) {}
    public record History(Setting setting,List<Recent> items) {
        public History { items=List.copyOf(items); }
    }
    public record SettingEdit(Long revision,Boolean enabled) {}
    public record Clear(Long revision) {}
    public record Start(Long revision,Long trackId,String token,Long positionMs,Long durationMs) {}
    public record Checkpoint(Long revision,String token,Long sequence,Long positionMs,Long durationMs) {}
    public record Position(long positionMs,long durationMs) {}
    public record NormalStart(long revision,long trackId,String token,Position position) {}
    public record NormalCheckpoint(long revision,String token,long sequence,Position position) {}

    public static Setting defaults(){return new Setting(false,0);}
    public static String token(String value){
        if(value==null||!value.matches("[a-f0-9]{32}"))throw new Rejected(400,"播放会话编号无效");return value;
    }
    public static long version(Long value){if(value==null)throw new Rejected(400,"缺少历史设置版本");return revision(value);}
    public static Position position(Long position,Long duration){
        if(position==null||duration==null||position<0||duration<0||position>MAX_MS||duration>MAX_MS||(duration==0&&position!=0)||position>duration)
            throw new Rejected(400,"播放位置无效");
        return new Position(position,duration);
    }
    public static SettingEdit normalize(SettingEdit edit){
        if(edit==null||edit.enabled()==null)throw new Rejected(400,"历史设置无效");version(edit.revision());return edit;
    }
    public static NormalStart normalize(Start input){
        if(input==null||input.trackId()==null)throw new Rejected(400,"音轨编号无效");
        return new NormalStart(version(input.revision()),id(input.trackId()),token(input.token()),position(input.positionMs(),input.durationMs()));
    }
    public static NormalCheckpoint normalize(Checkpoint input){
        if(input==null||input.sequence()==null)throw new Rejected(400,"缺少播放序列");
        return new NormalCheckpoint(version(input.revision()),token(input.token()),id(input.sequence()),position(input.positionMs(),input.durationMs()));
    }
    public static void requireVersion(Setting actual,long expected){if(actual.revision()!=expected)throw new Rejected(409,"历史设置已变化，请刷新");}
    public static boolean accepts(Setting actual,long expected){return actual.enabled()&&actual.revision()==expected;}
    public static Setting next(Setting old,boolean enabled){
        long value=revision(old.revision());if(value>=MAX_ID-1)throw new Rejected(409,"历史设置版本已达上限");return new Setting(enabled,value+1);
    }
}
