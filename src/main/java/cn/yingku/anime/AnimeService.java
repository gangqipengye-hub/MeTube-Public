package cn.yingku.anime;

import cn.yingku.entity.*;
import cn.yingku.exception.AppException;
import cn.yingku.mapper.AnimeMapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@Service
public class AnimeService {
    private static final long DISCOVER_CACHE_TTL_MS = 3L * 60 * 1000;
    private static final int DISCOVER_CACHE_LIMIT = 24;
    private static final ExecutorService SOURCE_FETCH_POOL = Executors.newFixedThreadPool(4, r -> {
        Thread t = new Thread(r, "anime-source-fetch");
        t.setDaemon(true);
        return t;
    });
    private record CachedDiscover(Map<String, Object> payload, long expiresAt) { }

    private final AnimeMapper mapper;
    private final AnimeRuleEngine engine;
    private final AnimeResolver resolver;
    private final AnimeStreamService streams;
    private final ObjectMapper json = new ObjectMapper();
    private final Map<String, CachedDiscover> discoverCache = new ConcurrentHashMap<>();

    public AnimeService(AnimeMapper mapper, AnimeRuleEngine engine, AnimeResolver resolver, AnimeStreamService streams) {
        this.mapper = mapper; this.engine = engine; this.resolver = resolver; this.streams = streams;
    }

    public List<AnimeRule> rules(long uid) { return rulesWithDefaults(uid); }

    /**
     * First visit seeds missing bundled default rules so both fresh accounts and
     * pre-existing accounts with legacy manual rules receive the full default
     * pool immediately. A per-account flag keeps seeding one-time: if the user
     * later deletes every rule, the empty list stays empty.
     */
    @Transactional
    public List<AnimeRule> rulesWithDefaults(long uid) {
        List<AnimeRule> existing = mapper.rules(uid);
        if (cn.yingku.config.CleanPreview.enabled() || mapper.animeDefaultsSeeded(uid)) return existing;
        seedMissingDefaults(uid, existing);
        mapper.markAnimeDefaultsSeeded(uid);
        return mapper.rules(uid);
    }

    private static final String[] DEFAULT_RULE_FILES = {"AGE", "akianime", "MXdm", "xfdmneo", "ezdmw", "DM84"};

    public static int bundledDefaultCount() { return DEFAULT_RULE_FILES.length; }

    @Transactional
    public AnimeRule importRule(long uid, JsonNode input) {
        AnimeRule rule = parseRule(uid, input);
        for (AnimeRule existing : mapper.rules(uid)) {
            if (existing.name.equalsIgnoreCase(rule.name))
                throw new AppException(409, "已有同名规则「" + rule.name + "」。请用该规则的「更新」原位覆盖，删除会连带删掉番剧和观看进度。");
        }
        mapper.insertRule(rule);
        invalidateDiscoverCache(uid);
        return mapper.rule(rule.id, uid);
    }

    /**
     * Replaces a rule in place. The row id never changes, so every series,
     * episode and watch-progress record that references it survives an edit.
     */
    @Transactional
    public AnimeRule updateRule(long uid, long id, JsonNode input) {
        AnimeRule current = mapper.rule(id, uid);
        if (current == null) throw new AppException(404, "规则不存在");
        AnimeRule rule = parseRule(uid, input);
        rule.id = id;
        JsonNode rawNode = input != null && input.has("rule") ? input.get("rule") : input;
        if (rawNode == null || !rawNode.has("enabled")) {
            rule.enabled = current.enabled;
        }
        for (AnimeRule existing : mapper.rules(uid)) {
            if (existing.id != id && existing.name.equalsIgnoreCase(rule.name))
                throw new AppException(409, "另一条规则已经叫「" + rule.name + "」");
        }
        if (mapper.updateRule(rule) == 0) throw new AppException(404, "规则不存在");
        invalidateDiscoverCache(uid);
        return mapper.rule(id, uid);
    }

    /** What a rule deletion would actually cascade away, so the UI can warn honestly. */
    public Map<String, Object> ruleImpact(long uid, long id) {
        if (mapper.rule(id, uid) == null) throw new AppException(404, "规则不存在");
        Map<String, Object> impact = new LinkedHashMap<>();
        impact.put("series", mapper.countSeriesByRule(uid, id));
        impact.put("episodes", mapper.countEpisodesByRule(uid, id));
        impact.put("progress", mapper.countProgressByRule(uid, id));
        return impact;
    }

    public AnimeRule parseRuleInput(long uid, JsonNode input) {
        return parseRule(uid, input);
    }

    private AnimeRule parseRule(long uid, JsonNode input) {
        JsonNode node = input != null && input.has("rule") ? input.get("rule") : input;
        if (node == null || !node.isObject()) throw new AppException(400, "片源配置必须是一个 JSON 对象");
        String name = text(node, "name");
        if (name.isBlank()) throw new AppException(400, "片源缺少名称（name）");
        AnimeRule rule = new AnimeRule();
        rule.userId = uid;
        rule.name = name.length() > 120 ? name.substring(0, 120) : name;
        String ver = text(node, "version");
        rule.version = ver.length() > 40 ? ver.substring(0, 40) : ver;
        rule.baseUrl = text(node, "baseUrl", "baseURL");
        rule.searchUrl = text(node, "searchUrl", "searchURL");
        rule.searchList = text(node, "searchList", "listSelector");
        rule.searchName = text(node, "searchName", "titleSelector");
        rule.searchResult = text(node, "searchResult", "linkSelector");
        rule.chapterRoads = text(node, "chapterRoads", "lineSelector");
        rule.chapterResult = text(node, "chapterResult", "episodeSelector");
        String globalMode = text(node, "mode");
        String explicitSearchMode = text(node, "searchMode");
        String explicitChapterMode = text(node, "chapterMode");
        rule.searchApiConfig = node.has("searchApiConfig") && !node.get("searchApiConfig").isNull()
                ? node.get("searchApiConfig").toString() : null;
        rule.chapterApiConfig = node.has("chapterApiConfig") && !node.get("chapterApiConfig").isNull()
                ? node.get("chapterApiConfig").toString() : null;
        rule.antiCrawlerConfig = node.has("antiCrawlerConfig") && !node.get("antiCrawlerConfig").isNull()
                ? node.get("antiCrawlerConfig").toString() : null;

        rule.searchMode = inferSearchMode(explicitSearchMode.isBlank() ? globalMode : explicitSearchMode,
                rule.searchList, rule.searchApiConfig);
        rule.chapterMode = inferChapterMode(explicitChapterMode.isBlank() ? globalMode : explicitChapterMode,
                rule.chapterRoads, rule.chapterResult, rule.chapterApiConfig, rule.searchMode);

        rule.userAgent = text(node, "userAgent");
        rule.referer = text(node, "referer");
        rule.enabled = !node.has("enabled") || node.path("enabled").asBoolean(true);

        if ("maccms".equals(rule.searchMode)) {
            if (rule.baseUrl.isBlank() && !rule.searchUrl.isBlank()) rule.baseUrl = rule.searchUrl;
            if (rule.searchUrl.isBlank() && !rule.baseUrl.isBlank()) rule.searchUrl = rule.baseUrl;
        }

        if (!rule.baseUrl.isBlank() && !isHttpUrl(rule.baseUrl)) {
            throw new AppException(400, "站点地址必须以 http:// 或 https:// 开头");
        }
        if ("auto".equals(rule.searchMode)) {
            if (rule.baseUrl.isBlank()) throw new AppException(400, "自适应片源缺少站点地址 baseUrl");
            if (rule.searchUrl.isBlank()) throw new AppException(400, "自适应片源缺少搜索模板 searchUrl");
        } else if ("css".equals(rule.searchMode)) {
            if (rule.searchUrl.isBlank()) throw new AppException(400, "CSS 片源缺少搜索模板 searchUrl");
            if (rule.searchList.isBlank()) throw new AppException(400, "CSS 片源缺少列表选择器");
        } else if ("maccms".equals(rule.searchMode)) {
            if (rule.baseUrl.isBlank() && rule.searchUrl.isBlank()) {
                throw new AppException(400, "VOD API 片源缺少接口地址 baseUrl");
            }
        } else if ("api".equals(rule.searchMode)) {
            if (rule.searchApiConfig == null) throw new AppException(400, "API 规则缺少 searchApiConfig");
        } else {
            if (rule.searchList.isBlank()) throw new AppException(400, "XPath 规则缺少 searchList");
        }

        if ("css".equals(rule.chapterMode)) {
            if (rule.chapterRoads.isBlank()) throw new AppException(400, "CSS 片源缺少线路容器选择器");
        } else if ("api".equals(rule.chapterMode)) {
            if (rule.chapterApiConfig == null) throw new AppException(400, "API 规则缺少 chapterApiConfig");
        } else if ("xpath".equals(rule.chapterMode)) {
            if (rule.chapterResult.isBlank()) throw new AppException(400, "XPath 规则缺少 chapterResult");
        }
        return rule;
    }

    @Transactional
    public AnimeRule setRuleEnabled(long uid, long id, boolean enabled) {
        AnimeRule current = mapper.rule(id, uid);
        if (current == null) throw new AppException(404, "片源不存在");
        mapper.setRuleEnabled(id, uid, enabled);
        invalidateDiscoverCache(uid);
        return mapper.rule(id, uid);
    }

    private record SeedOutcome(List<String> restored, List<String> skipped) {}

    private SeedOutcome seedMissingDefaults(long uid, List<AnimeRule> current) {
        Set<String> existingNames = new HashSet<>();
        Set<String> existingHosts = new HashSet<>();
        for (AnimeRule rule : current) {
            if (rule.name != null && !rule.name.isBlank()) {
                existingNames.add(rule.name.trim().toLowerCase(Locale.ROOT));
            }
            String host = normalizedHost(rule.baseUrl);
            if (!host.isBlank()) existingHosts.add(host);
        }
        List<String> restored = new ArrayList<>();
        List<String> skipped = new ArrayList<>();
        for (String file : DEFAULT_RULE_FILES) {
            try (java.io.InputStream in = AnimeService.class.getResourceAsStream("/anime-default-rules/" + file + ".json")) {
                if (in == null) continue;
                JsonNode node = json.readTree(in);
                String name = text(node, "name");
                String host = normalizedHost(text(node, "baseUrl", "baseURL"));
                boolean dupName = !name.isBlank() && existingNames.contains(name.toLowerCase(Locale.ROOT));
                boolean dupHost = !host.isBlank() && existingHosts.contains(host);
                if (dupName || dupHost) {
                    skipped.add(name.isBlank() ? file : name);
                    continue;
                }
                AnimeRule created = importRule(uid, node);
                String addedName = (created != null && created.name != null && !created.name.isBlank()) ? created.name : name;
                restored.add(addedName);
                existingNames.add(addedName.trim().toLowerCase(Locale.ROOT));
                if (!host.isBlank()) existingHosts.add(host);
            } catch (Exception ignored) {
                // Skip individual malformed resources safely.
            }
        }
        return new SeedOutcome(restored, skipped);
    }

    @Transactional
    public Map<String, Object> restoreDefaults(long uid) {
        if(cn.yingku.config.CleanPreview.enabled())throw new AppException(403,"干净预览模式不恢复内置片源，请仅添加获得授权的来源。");
        SeedOutcome outcome = seedMissingDefaults(uid, mapper.rules(uid));
        mapper.markAnimeDefaultsSeeded(uid);
        invalidateDiscoverCache(uid);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("restored", outcome.restored());
        out.put("skipped", outcome.skipped());
        out.put("rules", mapper.rules(uid));
        return out;
    }

    public Map<String, Object> testRule(long uid, long id, String keyword) {
        AnimeRule rule = mapper.rule(id, uid);
        if (rule == null) throw new AppException(404, "片源不存在");
        return runProbe(rule, keyword);
    }

    public Map<String, Object> testDraftRule(long uid, JsonNode input, String keyword) {
        AnimeRule draft = parseRule(uid, input);
        if ((keyword == null || keyword.isBlank()) && input != null && input.has("testKeyword")) {
            keyword = text(input, "testKeyword");
        }
        return runProbe(draft, keyword);
    }

    private Map<String, Object> runProbe(AnimeRule rule, String keyword) {
        String sampleKw = (keyword == null || keyword.isBlank()) ? "药屋" : keyword.trim();

        Map<String, Object> discoverStage = new LinkedHashMap<>();
        long dStart = System.currentTimeMillis();
        boolean dOk = false;
        try {
            List<AnimeSearchItem> items = engine.discover(rule);
            dOk = !items.isEmpty();
            discoverStage.put("ok", true);
            discoverStage.put("count", items.size());
            discoverStage.put("samples", sampleTitles(items));
        } catch (Exception e) {
            discoverStage.put("ok", false);
            discoverStage.put("count", 0);
            discoverStage.put("error", AnimeSourceReport.describe(e));
        }
        discoverStage.put("elapsedMs", System.currentTimeMillis() - dStart);

        Map<String, Object> searchStage = new LinkedHashMap<>();
        long sStart = System.currentTimeMillis();
        boolean sOk = false;
        try {
            List<AnimeSearchItem> items = engine.search(rule, sampleKw);
            sOk = !items.isEmpty();
            searchStage.put("ok", true);
            searchStage.put("count", items.size());
            searchStage.put("samples", sampleTitles(items));
        } catch (Exception e) {
            searchStage.put("ok", false);
            searchStage.put("count", 0);
            searchStage.put("error", AnimeSourceReport.describe(e));
        }
        searchStage.put("elapsedMs", System.currentTimeMillis() - sStart);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("ok", dOk || sOk);
        result.put("ruleId", rule.id);
        result.put("name", rule.name);
        result.put("searchMode", rule.searchMode);
        result.put("chapterMode", rule.chapterMode);
        result.put("keyword", sampleKw);
        result.put("discover", discoverStage);
        result.put("search", searchStage);
        result.put("elapsedMs", ((Number) discoverStage.get("elapsedMs")).longValue()
                + ((Number) searchStage.get("elapsedMs")).longValue());
        return result;
    }

    private static List<String> sampleTitles(List<AnimeSearchItem> items) {
        List<String> titles = new ArrayList<>();
        for (AnimeSearchItem item : items) {
            if (item.title != null && !item.title.isBlank()) titles.add(item.title);
            if (titles.size() >= 3) break;
        }
        return titles;
    }

    public void deleteRule(long uid, long id) {
        if (mapper.deleteRule(id, uid) == 0) throw new AppException(404, "规则不存在");
        invalidateDiscoverCache(uid);
    }

    private void invalidateDiscoverCache(long uid) {
        String prefix = uid + "|";
        discoverCache.keySet().removeIf(k -> k.startsWith(prefix));
    }

    private static String discoverSignature(long uid, List<AnimeRule> rules) {
        StringBuilder sb = new StringBuilder().append(uid).append('|');
        for (AnimeRule r : rules) {
            sb.append(r.id).append(':').append(r.name).append(':').append(r.baseUrl).append(';');
        }
        return sb.toString();
    }

    public List<AnimeSearchItem> search(long uid, long ruleId, String keyword) {
        AnimeRule rule = mapper.rule(ruleId, uid);
        if (rule == null) throw new AppException(404, "规则不存在");
        List<AnimeSearchItem> items = engine.search(rule, keyword);
        for (AnimeSearchItem item : items) {
            item.ruleId = rule.id; item.ruleName = rule.name;
        }
        return items;
    }

    /** Multi-source aggregation: searches all enabled sources in parallel so one bad source never blocks the rest. */
    public Map<String, Object> searchAll(long uid, String keyword) {
        List<AnimeRule> allRules = mapper.rules(uid);
        if (allRules.isEmpty()) throw new AppException(404, "还没有导入片源");
        List<AnimeRule> rules = allRules.stream().filter(r -> r.enabled).toList();
        if (rules.isEmpty()) throw new AppException(400, "所有片源均已停用，请在「设置 → 番剧片源」启用至少一个片源");
        List<AnimeSearchItem> merged = Collections.synchronizedList(new ArrayList<>());
        List<AnimeSourceReport> reports = Collections.synchronizedList(new ArrayList<>());
        CompletableFuture<?>[] tasks = rules.stream().map(rule -> CompletableFuture.runAsync(() -> {
            AnimeSourceReport report = new AnimeSourceReport(rule.id, rule.name);
            report.stage = "search";
            long started = System.currentTimeMillis();
            try {
                List<AnimeSearchItem> items = engine.search(rule, keyword);
                for (AnimeSearchItem item : items) {
                    item.ruleId = rule.id; item.ruleName = rule.name;
                    merged.add(item);
                }
                report.ok = true;
                report.count = items.size();
                if (items.isEmpty()) report.error = "源站返回了页面，但搜索选择器没有匹配到条目";
            } catch (Exception e) {
                report.error = AnimeSourceReport.describe(e);
            } finally {
                report.elapsedMs = System.currentTimeMillis() - started;
                reports.add(report);
            }
        }, SOURCE_FETCH_POOL)).toArray(CompletableFuture[]::new);
        CompletableFuture.allOf(tasks).join();
        List<AnimeSearchItem> ordered = new ArrayList<>(merged);
        ordered.sort(Comparator.comparing(item -> item.title == null ? "" : item.title));
        if (ordered.size() > 80) ordered = new ArrayList<>(ordered.subList(0, 80));
        if (ordered.isEmpty() && reports.stream().noneMatch(r -> r.ok))
            throw new AppException(502, "所有片源都没有搜到结果：" + reports.stream()
                    .map(r -> r.ruleName + "（" + (r.error == null ? "无结果" : r.error) + "）")
                    .reduce((a, b) -> a + "；" + b).orElse("请换个关键词或检查片源"));
        return aggregate(ordered, reports);
    }

    public List<AnimeSearchItem> discover(long uid, long ruleId) {
        AnimeRule rule = mapper.rule(ruleId, uid);
        if (rule == null) throw new AppException(404, "规则不存在");
        return engine.discover(rule);
    }

    public Map<String, Object> discoverAll(long uid) {
        List<AnimeRule> rules = mapper.rules(uid).stream().filter(r -> r.enabled).toList();
        if (rules.isEmpty()) return aggregate(List.of(), List.of());
        String cacheKey = discoverSignature(uid, rules);
        long now = System.currentTimeMillis();
        CachedDiscover cached = discoverCache.get(cacheKey);
        if (cached != null && cached.expiresAt() > now) {
            return cached.payload();
        }
        int perSource = Math.max(8, Math.min(12, 60 / Math.max(1, rules.size())));
        int totalCap = Math.max(48, rules.size() * perSource);
        record DiscoverBucket(AnimeSourceReport report, List<AnimeSearchItem> items) {}
        List<DiscoverBucket> buckets = Collections.synchronizedList(new ArrayList<>());
        CompletableFuture<?>[] tasks = rules.stream().map(rule -> CompletableFuture.runAsync(() -> {
            AnimeSourceReport report = new AnimeSourceReport(rule.id, rule.name);
            report.stage = "discover";
            long started = System.currentTimeMillis();
            List<AnimeSearchItem> slice = List.of();
            try {
                List<AnimeSearchItem> items = engine.discover(rule);
                List<AnimeSearchItem> picked = new ArrayList<>(Math.min(perSource, items.size()));
                for (AnimeSearchItem item : items) {
                    if (picked.size() >= perSource) break;
                    item.ruleId = rule.id;
                    item.ruleName = rule.name;
                    picked.add(item);
                }
                slice = picked;
                report.ok = true;
                report.count = slice.size();
                if (items.isEmpty()) report.error = "首页打开了，但没有匹配到详情卡片（选择器或链接形态不符）";
            } catch (Exception e) {
                report.error = AnimeSourceReport.describe(e);
            } finally {
                report.elapsedMs = System.currentTimeMillis() - started;
                buckets.add(new DiscoverBucket(report, slice));
            }
        }, SOURCE_FETCH_POOL)).toArray(CompletableFuture[]::new);
        CompletableFuture.allOf(tasks).join();
        List<DiscoverBucket> ordered = new ArrayList<>(buckets);
        ordered.sort(Comparator.comparing(b -> b.report().ruleName == null ? "" : b.report().ruleName));
        List<AnimeSourceReport> orderedReports = ordered.stream().map(DiscoverBucket::report).toList();
        List<AnimeSearchItem> merged = new ArrayList<>();
        for (int idx = 0; idx < perSource && merged.size() < totalCap; idx++) {
            for (DiscoverBucket bucket : ordered) {
                if (idx < bucket.items().size()) {
                    merged.add(bucket.items().get(idx));
                    if (merged.size() >= totalCap) break;
                }
            }
        }
        Map<String, Object> result = aggregate(merged, orderedReports);
        if (discoverCache.size() >= DISCOVER_CACHE_LIMIT) discoverCache.clear();
        discoverCache.put(cacheKey, new CachedDiscover(result, System.currentTimeMillis() + DISCOVER_CACHE_TTL_MS));
        return result;
    }

    private static Map<String, Object> aggregate(List<AnimeSearchItem> items, List<AnimeSourceReport> reports) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", items);
        out.put("sources", reports);
        return out;
    }

    public List<AnimeSeries> series(long uid) { return mapper.series(uid); }

    public Map<String, Object> seriesDetail(long uid, long id) {
        AnimeSeries series = mapper.seriesById(id, uid);
        if (series == null) throw new AppException(404, "番剧不存在");
        List<AnimeEpisode> episodes = mapper.episodes(id, uid);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("series", series);
        result.put("episodes", episodes);
        return result;
    }

    /** Resolve episode ownership and local catalog context without contacting the media source. */
    public Map<String, Object> episodeContext(long uid, long episodeId) {
        AnimeEpisode episode = mapper.episode(episodeId);
        if (episode == null) throw new AppException(404, "剧集不存在");
        // seriesDetail checks ownership BEFORE loading the list and returns the
        // same not-found response for another account's series.
        Map<String, Object> detail = seriesDetail(uid, episode.seriesId);
        @SuppressWarnings("unchecked")
        List<AnimeEpisode> episodes = (List<AnimeEpisode>) detail.get("episodes");
        if (episodes.stream().noneMatch(e -> Objects.equals(e.id, episodeId)))
            throw new AppException(404, "剧集不存在");
        return detail;
    }

    @Transactional
    public Map<String, Object> openSeries(long uid, long ruleId, String title, String cover,
                                          String description, String sourceUrl) {
        AnimeRule rule = mapper.rule(ruleId, uid);
        if (rule == null) throw new AppException(404, "规则不存在");
        if (sourceUrl == null || sourceUrl.isBlank()) throw new AppException(400, "番剧地址为空");
        String key = sha256(sourceUrl.trim());
        AnimeSeries existing = mapper.seriesBySource(uid, ruleId, key);
        if (existing != null) {
            // The library may still hold rows created before the cover/title parser
            // was fixed (for example a card whose title came out as a rating).
            // The source url identifies the same series, so re-align its metadata.
            String freshTitle = usableSeriesTitle(title);
            String freshCover = usableSeriesCover(cover);
            boolean changed = false;
            if (freshTitle != null && !freshTitle.equals(existing.title)) {
                existing.title = freshTitle;
                changed = true;
            }
            if (freshCover != null && !freshCover.equals(existing.cover)) {
                existing.cover = freshCover;
                changed = true;
            }
            if (changed) mapper.updateSeriesMeta(existing.id, existing.title, existing.cover);
            mapper.touchSeries(existing.id);
            refreshEpisodes(existing, rule);
            return seriesDetail(uid, existing.id);
        }
        List<AnimeChapter> chapters = engine.chapters(rule, sourceUrl.trim());
        AnimeSeries series = new AnimeSeries();
        series.userId = uid; series.ruleId = ruleId; series.sourceKey = key;
        series.title = title == null || title.isBlank() ? "未命名番剧" : title.trim();
        if (series.title.length() > 300) series.title = series.title.substring(0, 300);
        series.cover = cover == null ? "" : cover.trim();
        if (series.cover.length() > 1600) series.cover = series.cover.substring(0, 1600);
        series.description = description == null ? "" : description.trim();
        series.sourceUrl = sourceUrl.trim();
        mapper.insertSeries(series);
        int index = 0;
        for (AnimeChapter chapter : chapters) {
            for (AnimeChapter.Item item : chapter.episodes) {
                AnimeEpisode episode = new AnimeEpisode();
                episode.seriesId = series.id;
                episode.roadName = chapter.name;
                episode.episodeName = item.name;
                episode.episodeIndex = index++;
                episode.pageUrl = item.pageUrl;
                mapper.insertEpisode(episode);
            }
        }
        return seriesDetail(uid, series.id);
    }

    public void deleteSeries(long uid, long id) {
        if (mapper.deleteSeries(id, uid) == 0) throw new AppException(404, "番剧不存在");
    }

    /** Manual "check for new episodes" from the detail page. */
    @Transactional
    public Map<String, Object> refreshSeries(long uid, long id) {
        AnimeSeries series = mapper.seriesById(id, uid);
        if (series == null) throw new AppException(404, "番剧不存在");
        AnimeRule rule = mapper.rule(series.ruleId, uid);
        if (rule == null) throw new AppException(404, "规则已被删除");
        int added = refreshEpisodes(series, rule);
        Map<String, Object> result = seriesDetail(uid, id);
        result.put("added", added);
        return result;
    }

    /**
     * Appends episodes that the source has published since the last visit.
     * Existing rows are never deleted or renumbered: their ids are what watch
     * progress points at, so a refresh must not be able to erase history.
     */
    private int refreshEpisodes(AnimeSeries series, AnimeRule rule) {
        List<AnimeChapter> chapters;
        try { chapters = engine.chapters(rule, series.sourceUrl); }
        catch (Exception e) { return 0; }
        List<AnimeEpisode> known = mapper.episodes(series.id, series.userId);
        Set<String> seen = new HashSet<>();
        for (AnimeEpisode episode : known) {
            seen.add(episodeKey(episode.roadName, episode.pageUrl));
            seen.add(episodeKey(episode.roadName, episode.episodeName));
        }
        int index = mapper.maxEpisodeIndex(series.id) + 1;
        int added = 0;
        for (AnimeChapter chapter : chapters) {
            for (AnimeChapter.Item item : chapter.episodes) {
                String byUrl = episodeKey(chapter.name, item.pageUrl);
                String byName = episodeKey(chapter.name, item.name);
                if (seen.contains(byUrl) || seen.contains(byName)) continue;
                seen.add(byUrl); seen.add(byName);
                AnimeEpisode episode = new AnimeEpisode();
                episode.seriesId = series.id;
                episode.roadName = chapter.name;
                episode.episodeName = item.name;
                episode.episodeIndex = index++;
                episode.pageUrl = item.pageUrl;
                mapper.insertEpisode(episode);
                added++;
            }
        }
        return added;
    }

    private static String episodeKey(String road, String value) {
        return (road == null ? "" : road.trim()) + '\u0000' + (value == null ? "" : value.trim());
    }

    /** Rejects the rating / episode-number strings the old card parser used to emit. */
    private static String usableSeriesTitle(String value) {
        if (value == null) return null;
        String title = value.replace('\u00a0', ' ').replace('\u3000', ' ').trim();
        if (title.length() < 2 || title.matches("^\\d+(\\.\\d+)?$")) return null;
        return title.length() > 300 ? title.substring(0, 300) : title;
    }

    private static String usableSeriesCover(String value) {
        if (value == null) return null;
        String cover = value.trim();
        if (cover.isEmpty() || cover.length() > 1600) return null;
        return cover.startsWith("http://") || cover.startsWith("https://") ? cover : null;
    }

    public Map<String, Object> resolve(long uid, long episodeId) {
        AnimeEpisode episode = mapper.episode(episodeId);
        if (episode == null) throw new AppException(404, "剧集不存在");
        AnimeSeries series = mapper.seriesById(episode.seriesId, uid);
        if (series == null) throw new AppException(403, "无权访问这个番剧");
        AnimeRule rule = mapper.rule(series.ruleId, uid);
        if (rule == null) throw new AppException(404, "规则已被删除");
        ResolvedStream resolved = resolver.resolve(episode, rule);
        mapper.resolved(episode.id, resolved.url, resolved.kind, null);
        String token = streams.open(resolved);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("streamUrl", "/yingku/api/anime/stream/" + token);
        result.put("kind", resolved.kind);
        result.put("pageUrl", episode.pageUrl);
        result.put("episode", episode);
        result.put("series", series);
        result.put("source", hostOf(resolved.url));
        return result;
    }

    public AnimeProgress progress(long uid, long episodeId, double position, double duration) {
        AnimeEpisode episode = mapper.episode(episodeId);
        if (episode == null) throw new AppException(404, "剧集不存在");
        AnimeSeries series = mapper.seriesById(episode.seriesId, uid);
        if (series == null) throw new AppException(403, "无权访问这个番剧");
        if (!Double.isFinite(position) || position < 0) position = 0;
        if (!Double.isFinite(duration) || duration < 0) duration = 0;
        position = Math.min(position, 24 * 3600);
        duration = Math.min(duration, 24 * 3600);
        AnimeProgress p = new AnimeProgress();
        p.userId = uid; p.seriesId = episode.seriesId; p.episodeId = episode.id;
        p.positionSec = position; p.durationSec = duration;
        mapper.upsertProgress(p);
        return mapper.progress(uid, episode.id);
    }

    private static String text(JsonNode node, String... keys) {
        for (String key : keys) {
            JsonNode value = node.get(key);
            if (value != null && !value.isNull()) return value.asText("").trim();
        }
        return "";
    }

    private static String normalizeMode(String mode) {
        if (mode == null || mode.isBlank()) return "";
        return switch (mode.trim().toLowerCase(Locale.ROOT)) {
            case "auto", "adaptive" -> "auto";
            case "css" -> "css";
            case "maccms", "vod" -> "maccms";
            case "api" -> "api";
            default -> "xpath";
        };
    }

    private static String inferSearchMode(String rawMode, String searchList, String searchApiConfig) {
        String norm = normalizeMode(rawMode);
        if (!norm.isEmpty()) return norm;
        if (searchApiConfig != null && !searchApiConfig.isBlank()) return "api";
        if (searchList == null || searchList.isBlank()) return "auto";
        String s = searchList.trim();
        return (s.startsWith("/") || s.startsWith("./") || s.startsWith("(")) ? "xpath" : "css";
    }

    private static String inferChapterMode(String rawMode, String chapterRoads, String chapterResult,
                                           String chapterApiConfig, String searchMode) {
        String norm = normalizeMode(rawMode);
        if (!norm.isEmpty()) return norm;
        if ("maccms".equals(searchMode)) return "maccms";
        if (chapterApiConfig != null && !chapterApiConfig.isBlank()) return "api";
        if ((chapterRoads == null || chapterRoads.isBlank()) && (chapterResult == null || chapterResult.isBlank())) {
            return "auto";
        }
        String sample = !chapterRoads.isBlank() ? chapterRoads.trim() : chapterResult.trim();
        return (sample.startsWith("/") || sample.startsWith("./") || sample.startsWith("(")) ? "xpath" : "css";
    }

    private static boolean isHttpUrl(String url) {
        if (url == null) return false;
        String t = url.trim().toLowerCase(Locale.ROOT);
        return t.startsWith("http://") || t.startsWith("https://");
    }

    private static String sha256(String value) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder out = new StringBuilder();
            for (byte b : hash) out.append(String.format("%02x", b));
            return out.toString();
        } catch (Exception e) {
            throw new AppException(500, "无法生成番剧标识");
        }
    }

    private static String hostOf(String url) {
        if (url == null || url.isBlank()) return "";
        try {
            String host = java.net.URI.create(url.trim()).getHost();
            return host == null ? "" : host;
        } catch (Exception e) { return ""; }
    }

    private static String normalizedHost(String url) {
        String host = hostOf(url).trim().toLowerCase(Locale.ROOT);
        return host.startsWith("www.") ? host.substring(4) : host;
    }
}
