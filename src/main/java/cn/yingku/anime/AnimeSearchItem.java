package cn.yingku.anime;

public class AnimeSearchItem {
    public String title, cover, sourceUrl, description;
    public long ruleId;
    public String ruleName;

    public AnimeSearchItem() {}
    public AnimeSearchItem(long ruleId, String ruleName, String title, String cover, String sourceUrl) {
        this.ruleId = ruleId; this.ruleName = ruleName; this.title = title;
        this.cover = cover; this.sourceUrl = sourceUrl;
    }
}
