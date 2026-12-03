package cn.yingku.entity;

import java.time.LocalDateTime;

public class AnimeProgress {
    public Long id, userId, seriesId, episodeId;
    public double positionSec, durationSec;
    public LocalDateTime lastWatchTime;
}
