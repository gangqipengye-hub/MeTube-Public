package cn.yingku.mapper;

import cn.yingku.entity.*;
import org.apache.ibatis.annotations.Param;
import java.util.List;

public interface AnimeMapper {
    List<AnimeRule> rules(@Param("uid") long uid);
    AnimeRule rule(@Param("id") long id, @Param("uid") long uid);
    int insertRule(AnimeRule rule);
    int updateRule(AnimeRule rule);
    int setRuleEnabled(@Param("id") long id, @Param("uid") long uid, @Param("enabled") boolean enabled);
    int deleteRule(@Param("id") long id, @Param("uid") long uid);
    int countRules(@Param("uid") long uid);
    boolean animeDefaultsSeeded(@Param("uid") long uid);
    int markAnimeDefaultsSeeded(@Param("uid") long uid);
    int countSeriesByRule(@Param("uid") long uid, @Param("ruleId") long ruleId);
    int countEpisodesByRule(@Param("uid") long uid, @Param("ruleId") long ruleId);
    int countProgressByRule(@Param("uid") long uid, @Param("ruleId") long ruleId);

    List<AnimeSeries> series(@Param("uid") long uid);
    AnimeSeries seriesById(@Param("id") long id, @Param("uid") long uid);
    AnimeSeries seriesBySource(@Param("uid") long uid, @Param("ruleId") long ruleId, @Param("sourceKey") String sourceKey);
    int insertSeries(AnimeSeries series);
    int touchSeries(@Param("id") long id);
    int updateSeriesMeta(@Param("id") long id, @Param("title") String title, @Param("cover") String cover);
    int deleteSeries(@Param("id") long id, @Param("uid") long uid);

    List<AnimeEpisode> episodes(@Param("seriesId") long seriesId, @Param("uid") long uid);
    AnimeEpisode episode(@Param("id") long id);
    int clearEpisodes(@Param("seriesId") long seriesId);
    int maxEpisodeIndex(@Param("seriesId") long seriesId);
    int insertEpisode(AnimeEpisode episode);
    int resolved(@Param("id") long id, @Param("url") String url, @Param("kind") String kind,
                 @Param("error") String error);

    AnimeProgress progress(@Param("uid") long uid, @Param("episodeId") long episodeId);
    int upsertProgress(AnimeProgress progress);
}
