package cn.yingku.entity;

import java.time.LocalDateTime;

public class AnimeEpisode {
    public Long id, seriesId;
    public String roadName, episodeName, pageUrl, resolvedUrl, resolvedKind, resolveError;
    public int episodeIndex;
    public double progress, duration;
    public LocalDateTime resolvedAt;
}
