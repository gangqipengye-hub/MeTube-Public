package cn.yingku.entity;
import com.fasterxml.jackson.annotation.JsonIgnore;
import java.time.LocalDateTime;
public class Danmaku {
    public Long id;
    @JsonIgnore public Long videoId,userId;
    public long offsetMs; public int mode; public String color,content;
    @JsonIgnore public LocalDateTime createTime;
}
