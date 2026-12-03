package cn.yingku.entity;
import com.fasterxml.jackson.annotation.JsonIgnore;
import java.time.LocalDateTime;
public class Video {
    public Long id,userId,categoryId;public String title,description,fileName,fileType,categoryName,username,status,creatorNames,creatorIds;
    @JsonIgnore public String filePath;
    @JsonIgnore public String contentSha256;
    @JsonIgnore public String coverPath;
    public long fileSize,playCount;public boolean favorite,hasCover,watchLater;public double progress;public LocalDateTime uploadTime,updateTime,lastPlayTime;
    public long danmakuCount,commentCount,coinCount;public int myCoin;
}
