package cn.yingku.entity;

import java.time.LocalDateTime;

public class AnimeSeries {
    public Long id, userId, ruleId, lastEpisodeId;
    public String sourceKey, title, cover, description, sourceUrl, ruleName,
            lastEpisodeName;
    public double progress, duration;
    public LocalDateTime createTime, lastOpenTime, lastWatchTime;
}
