package cn.yingku.entity;
import java.time.LocalDateTime;
public class UserProfile {
    public Long id;public String username,role;
    public int followerBoost;public long followers,followingCount,videoCount;
    public boolean following,self;
    public LocalDateTime createTime;
}
