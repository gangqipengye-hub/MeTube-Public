package cn.yingku.entity;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.LocalDateTime;
public class Playlist {
    public Long id,userId,coverVideoId;
    public String name,description;
    public long videoCount;
    public LocalDateTime createTime,updateTime;
    @JsonInclude(JsonInclude.Include.NON_NULL) public java.util.List<Video> items;
}
