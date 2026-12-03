package cn.yingku.entity;
import com.fasterxml.jackson.annotation.JsonIgnore;
import java.time.LocalDateTime;
public class Music {
    public Long id,userId;public String title,artist,fileName,fileType,username;
    @JsonIgnore public String filePath;
    public long fileSize;public boolean mine;public LocalDateTime uploadTime;
}
