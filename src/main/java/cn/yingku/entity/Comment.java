package cn.yingku.entity;
import com.fasterxml.jackson.annotation.JsonIgnore;
import java.time.LocalDateTime;
public class Comment {
    public Long id,userId,parentId;
    @JsonIgnore public Long videoId;
    public String username,content,replyTo;
    public boolean mine; public long replyCount;
    public LocalDateTime createTime;
}
