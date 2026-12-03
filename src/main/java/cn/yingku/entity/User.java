package cn.yingku.entity;
import com.fasterxml.jackson.annotation.JsonIgnore;
import java.time.LocalDateTime;
public class User {
    public Long id; public String username,role; public boolean enabled;
    public int followerBoost;public long followerCount;
    @JsonIgnore public String password;
    @JsonIgnore public int authVersion;
    public LocalDateTime createTime,updateTime;
}
