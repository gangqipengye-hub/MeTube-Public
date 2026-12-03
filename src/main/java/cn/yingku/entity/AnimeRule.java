package cn.yingku.entity;

import java.time.LocalDateTime;

/** An anime source rule managed by MeTube (auto HTML, CSS, MacCMS VOD API, or legacy XPath/API). */
public class AnimeRule {
    public Long id, userId;
    public String name, version, baseUrl, searchUrl, searchList, searchName, searchResult,
            chapterRoads, chapterResult, searchMode, chapterMode,
            searchApiConfig, chapterApiConfig, antiCrawlerConfig, userAgent, referer;
    public boolean enabled;
    public LocalDateTime createTime, updateTime;
}
