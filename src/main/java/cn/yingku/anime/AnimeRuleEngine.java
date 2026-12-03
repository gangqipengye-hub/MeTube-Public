package cn.yingku.anime;

import cn.yingku.entity.AnimeRule;
import cn.yingku.exception.AppException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jayway.jsonpath.JsonPath;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.select.Elements;
import org.springframework.stereotype.Service;

import java.io.ByteArrayInputStream;
import java.net.URI;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.net.http.*;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Independent multi-protocol anime source engine for MeTube. Supports native
 * {@code auto} (zero-selector HTML), {@code css}, and {@code maccms} (standard
 * VOD JSON API) alongside backwards-compatible {@code xpath} and {@code api}
 * schemas. Rules are user-supplied data; no source site is hardcoded.
 */
@Service
public class AnimeRuleEngine {
    private static final String UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
            + "(KHTML, like Gecko) Chrome/131.0 Safari/537.36";
    private static final Pattern CHARSET = Pattern.compile("charset\\s*=\\s*['\"]?([^;'\"\\s]+)", Pattern.CASE_INSENSITIVE);
    private static final Pattern TEMPLATE = Pattern.compile("@([A-Za-z_][A-Za-z0-9_]*)");
    private static final Pattern DETAIL_LINK = Pattern.compile("/(?:[A-Za-z0-9]*(?:detail|bangumi|vod|show)|play|ac|video|movie|tv|info|subject|media|v)/", Pattern.CASE_INSENSITIVE);
    /** Detail pages only (no /play/): used to decide whether a node is one card or a whole list. */
    private static final Pattern CARD_DETAIL = Pattern.compile("/(?:[A-Za-z0-9]*(?:detail|bangumi|vod|show)|ac|video|movie|tv|info|subject|media|v)/", Pattern.CASE_INSENSITIVE);
    private static final Pattern EPISODE_HREF = Pattern.compile("(?:^|/)(?:play|watch|ep|episode|vodplay|vod[-_]?play|p|v)(?:/|\\b)|[-_]\\d+[-_]\\d+|[?&](?:ep|episode|nid|part)=\\d+", Pattern.CASE_INSENSITIVE);
    private static final Pattern EPISODE_LABEL = Pattern.compile("^(?:第?\\s*\\d{1,4}(?:\\.\\d+)?\\s*[集话話期回]?|EP\\s*\\d{1,4}|OVA\\d*|SP\\d*|OAD\\d*|剧场版.*|前篇|后篇|全集|特别篇|\\d{1,4})$", Pattern.CASE_INSENSITIVE);
    private final ObjectMapper mapper = new ObjectMapper();
    private final HttpClient client = HttpClient.newBuilder()
            .sslContext(AnimeTls.context())
            .connectTimeout(Duration.ofSeconds(12))
            .followRedirects(HttpClient.Redirect.NORMAL)
            .build();

    public List<AnimeSearchItem> search(AnimeRule rule, String keyword) {
        if (keyword == null || keyword.isBlank()) throw new AppException(400, "请输入番剧关键词");
        if (rule == null) throw new AppException(404, "片源不存在");
        String mode = modeOf(rule.searchMode);
        return switch (mode) {
            case "api" -> apiSearch(rule, keyword.trim());
            case "css" -> cssSearch(rule, keyword.trim());
            case "auto" -> autoSearch(rule, keyword.trim());
            case "maccms" -> maccmsSearch(rule, keyword.trim());
            default -> xpathSearch(rule, keyword.trim());
        };
    }

    /** Browses the source's homepage or catalog endpoint for a latest-update cover wall. */
    public List<AnimeSearchItem> discover(AnimeRule rule) {
        if (rule == null) throw new AppException(404, "片源不存在");
        if ("maccms".equals(modeOf(rule.searchMode))) {
            return maccmsDiscover(rule);
        }
        String home = rule.baseUrl == null || rule.baseUrl.isBlank() ? null : rule.baseUrl.trim();
        if (home == null) throw new AppException(400, "片源缺少站点地址 baseUrl，无法浏览首页更新");
        String html = fetch(home, "GET", rule, null, null, "text/html");
        Document doc = Jsoup.parse(html, home);
        List<AnimeSearchItem> out = extractCardsFromDoc(doc, home, rule, 30, true);
        if (out.isEmpty()) throw new AppException(502, "没有从源站首页解析到更新列表");
        return out;
    }

    private static long ruleIdOf(AnimeRule rule) {
        return rule != null && rule.id != null ? rule.id : 0L;
    }

    private List<AnimeSearchItem> extractCardsFromDoc(Document doc, String pageUrl, AnimeRule rule, int limit, boolean requireDetailLink) {
        List<AnimeSearchItem> out = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (Element a : doc.select("a[href]")) {
            String href = a.attr("href").trim();
            if (href.isBlank() || href.startsWith("#") || href.regionMatches(true, 0, "javascript:", 0, 11)) continue;
            if (requireDetailLink && !DETAIL_LINK.matcher(href).find()) continue;
            if (!requireDetailLink && isNavArea(a)) continue;
            String abs = absolute(pageUrl, href);
            if (abs.isBlank() || abs.equals(pageUrl) || abs.equals(rule.baseUrl) || seen.contains(abs)) continue;
            Element card = cardOf(a, pageUrl, abs, requireDetailLink);
            if (card == null) continue;
            // Title and cover must both come from this one card. The anchor itself
            // is often an empty hit-area, a rating ("7.3") or an episode label.
            String title = titleOf(card, a);
            if (title.isBlank()) continue;
            seen.add(abs);
            String cov = coverOf(card, pageUrl, title);
            if (!requireDetailLink && cov.isBlank()) continue;
            String ep = "";
            Element info = card.selectFirst(".video_item--info,.video_item-info,.note,.episode,.status,.continu,.new,.slide-info-tag,.vod-note,.pic-text,.desc");
            if (info != null) ep = clean(info.text());
            AnimeSearchItem item = new AnimeSearchItem(ruleIdOf(rule), rule.name, title, cov, abs);
            item.description = ep;
            out.add(item);
            if (out.size() >= limit) break;
        }
        return out;
    }

    /**
     * Finds the card that belongs to this one title. Walking up until any ancestor
     * merely "has an img" used to land on the whole list container, and its first
     * image belongs to a different anime — that is what paired wrong covers with
     * titles. An ancestor is only accepted while it still points at exactly one
     * series, so the poster can only come from this title's own card.
     */
    private Element cardOf(Element anchor, String home, String self, boolean restrictDetail) {
        Element p = anchor;
        for (int depth = 0; depth < 6 && p != null; depth++) {
            p = p.parent();
            if (p == null || "body".equalsIgnoreCase(p.tagName())) break;
            Set<String> series = new HashSet<>();
            for (Element link : p.select("a[href]")) {
                String h = link.attr("href").trim();
                if (h.isBlank() || h.startsWith("#")) continue;
                if (restrictDetail) {
                    if (CARD_DETAIL.matcher(h).find()) series.add(absolute(home, h));
                } else if (!isNavArea(link)) {
                    series.add(absolute(home, h));
                }
            }
            if (restrictDetail && series.isEmpty()) {
                for (Element link : p.select("a[href]")) {
                    String h = link.attr("href").trim();
                    if (!h.isBlank() && DETAIL_LINK.matcher(h).find()) series.add(absolute(home, h));
                }
            }
            if (series.size() > 1) break;
            if (!series.isEmpty() && !series.contains(self)) break;
            if (hasCoverSource(p)) return p;
        }
        return null;
    }

    /** Many sources paint the poster as a CSS background instead of an <img>. */
    private static boolean hasCoverSource(Element node) {
        if (node.selectFirst("img") != null) return true;
        return node.selectFirst("[data-background],[data-bg],[data-original],[style*=background-image]") != null;
    }

    private static final Pattern BG_URL = Pattern.compile("url\\(\\s*['\"]?([^'\")]+)['\"]?\\s*\\)", Pattern.CASE_INSENSITIVE);
    private static final Pattern JUNK_TITLE = Pattern.compile(
            "^(?:[0-9]+(?:\\.[0-9]+)?|(?:更新至|全|共)?第?[0-9]+(?:[.\\-][0-9]+)?[集话話期季部]?|播放预告|立即播放|影片详情|更多|首页|排行|专题|留言|APP下载|观看历史)$");

    private static boolean usableTitle(String value) {
        if (value == null || value.isBlank() || value.length() < 2) return false;
        return !JUNK_TITLE.matcher(value).matches();
    }

    /** Picks the real series name out of the card, never a score or an episode label. */
    private static String titleOf(Element card, Element anchor) {
        for (Element node : card.select(".slide-info-title,.video_item--title,.video-title,.vod-name,.info-title,h3,h4,.title,.name,[class*=title]")) {
            String value = clean(node.text());
            if (usableTitle(value)) return value;
            String attr = clean(node.attr("title"));
            if (usableTitle(attr)) return attr;
        }
        String attr = clean(anchor.attr("title"));
        if (usableTitle(attr)) return attr;
        for (Element img : card.select("img")) {
            String alt = clean(img.attr("alt"));
            if (usableTitle(alt)) return alt;
            String t = clean(img.attr("title"));
            if (usableTitle(t)) return t;
        }
        String text = clean(anchor.text());
        return usableTitle(text) ? text : "";
    }

    /** Cover for this card only: matching alt first, then a real poster, then a CSS background. */
    private String coverOf(Element card, String home, String title) {
        Elements images = card.select("img");
        for (Element img : images) {
            String alt = clean(img.attr("alt")) + " " + clean(img.attr("title"));
            if (!title.isBlank() && alt.contains(title)) {
                String v = imgSrc(img);
                if (!v.isBlank()) return unwrapCover(absolute(home, v));
            }
        }
        for (Element img : images) {
            String v = imgSrc(img);
            if (v.isBlank()) continue;
            String lower = v.toLowerCase(Locale.ROOT);
            if (lower.contains("logo") || lower.contains("icon") || lower.contains("avatar") || lower.contains("loading")) continue;
            return unwrapCover(absolute(home, v));
        }
        for (Element node : card.select("[data-background],[data-bg],[data-original],[style*=background-image]")) {
            for (String attr : List.of("data-background", "data-bg", "data-original")) {
                String v = node.attr(attr).trim();
                if (!v.isBlank() && !v.startsWith("data:")) return unwrapCover(absolute(home, v));
            }
            Matcher matcher = BG_URL.matcher(node.attr("style"));
            if (matcher.find()) {
                String v = matcher.group(1).trim();
                if (!v.isBlank() && !v.startsWith("data:")) return unwrapCover(absolute(home, v));
            }
        }
        return "";
    }

    private static String imgSrc(Element img) {
        for (String at : List.of("data-src", "data-original", "src")) {
            String v = img.attr(at).trim();
            if (!v.isBlank() && !v.startsWith("data:")) return v;
        }
        return "";
    }

    /** Some sites wrap covers in a Baidu image proxy; unwrap to the real URL. */
    private static String unwrapCover(String url) {
        if (url == null) return "";
        int i = url.indexOf("src=");
        if (url.contains("gimg") && i >= 0) {
            String v = url.substring(i + 4);
            try { return URLDecoder.decode(v, StandardCharsets.UTF_8); } catch (Exception e) { return v; }
        }
        return url;
    }

    /** Fetches the episode page exactly as the rule's browser profile would. */
    public String page(AnimeRule rule, String sourceUrl) {
        return fetch(sourceUrl, "GET", rule, null, null, "text/html");
    }

    public List<AnimeChapter> chapters(AnimeRule rule, String sourceUrl) {
        if (sourceUrl == null || sourceUrl.isBlank()) throw new AppException(400, "番剧地址为空");
        if (rule == null) throw new AppException(404, "片源不存在");
        String mode = modeOf(rule.chapterMode);
        return switch (mode) {
            case "api" -> apiChapters(rule, sourceUrl);
            case "css" -> cssChapters(rule, sourceUrl);
            case "auto" -> autoChapters(rule, sourceUrl);
            case "maccms" -> maccmsChapters(rule, sourceUrl);
            default -> xpathChapters(rule, sourceUrl);
        };
    }

    private static String modeOf(String raw) {
        if (raw == null || raw.isBlank()) return "xpath";
        return switch (raw.trim().toLowerCase(Locale.ROOT)) {
            case "auto", "adaptive" -> "auto";
            case "css" -> "css";
            case "maccms", "vod" -> "maccms";
            case "api" -> "api";
            default -> "xpath";
        };
    }

    private static String docBase(AnimeRule rule, String url) {
        return rule.baseUrl == null || rule.baseUrl.isBlank() ? url : rule.baseUrl.trim();
    }

    private String searchUrlFor(AnimeRule rule, String keyword, String missingMessage) {
        String raw = required(rule.searchUrl, missingMessage);
        String rendered = raw.replace("@keyword", encode(keyword));
        return absolute(rule.baseUrl, rendered);
    }

    private static boolean isNavArea(Element el) {
        return el.closest("header,nav,footer,.nav,.navbar,.menu,.crumb,.breadcrumb,.search,.comment,.comments,.reply,.footer,.sidebar") != null;
    }

    private List<AnimeSearchItem> cssSearch(AnimeRule rule, String keyword) {
        String listSel = required(rule.searchList, "CSS 片源缺少列表选择器 searchList");
        String url = searchUrlFor(rule, keyword, "CSS 片源缺少搜索地址 searchUrl");
        String html = fetch(url, "GET", rule, null, null, "text/html");
        Document doc = Jsoup.parse(html, docBase(rule, url));
        Elements nodes = cssSelect(doc, listSel);
        List<AnimeSearchItem> result = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (Element node : nodes) {
            Element anchor = firstCssElement(node, rule.searchResult);
            if (anchor == null) anchor = node.tagName().equalsIgnoreCase("a") ? node : node.selectFirst("a[href]");
            String href = anchor == null ? "" : anchor.attr("href").trim();
            if (href.isBlank() || href.startsWith("#") || href.regionMatches(true, 0, "javascript:", 0, 11)) continue;
            String abs = absolute(url, href);
            if (abs.isBlank() || seen.contains(abs)) continue;

            String name = "";
            if (rule.searchName != null && !rule.searchName.isBlank()) {
                Element nameEl = firstCssElement(node, rule.searchName);
                if (nameEl != null) {
                    name = clean(nameEl.text());
                    if (name.isBlank()) name = clean(nameEl.attr("title"));
                    if (name.isBlank()) name = clean(nameEl.attr("alt"));
                }
            }
            if (name.isBlank()) name = titleOf(node, anchor != null ? anchor : node);
            if (name.isBlank()) continue;

            seen.add(abs);
            String cov = coverOf(node, url, name);
            result.add(new AnimeSearchItem(ruleIdOf(rule), rule.name, name, cov, abs));
            if (result.size() >= 60) break;
        }
        if (result.isEmpty()) throw new AppException(502, "没有解析到搜索结果，请检查 CSS 列表与字段选择器");
        return result;
    }

    private List<AnimeChapter> cssChapters(AnimeRule rule, String sourceUrl) {
        String roadSel = required(rule.chapterRoads, "CSS 片源缺少线路选择器 chapterRoads");
        String epSel = (rule.chapterResult == null || rule.chapterResult.isBlank()) ? "a[href]" : rule.chapterResult.trim();
        String url = absolute(rule.baseUrl, sourceUrl);
        String html = fetch(url, "GET", rule, null, null, "text/html");
        Document doc = Jsoup.parse(html, docBase(rule, url));
        Elements roads = cssSelect(doc, roadSel);
        List<AnimeChapter> result = new ArrayList<>();
        int globalIndex = 0;
        for (Element road : roads) {
            Elements episodes = cssSelect(road, epSel);
            if (episodes.isEmpty() && road.tagName().equalsIgnoreCase("a")) {
                episodes = new Elements(road);
            }
            AnimeChapter chapter = new AnimeChapter();
            chapter.name = extractRoadName(road, result.size() + 1);
            Set<String> seenUrls = new HashSet<>();
            for (Element episode : episodes) {
                String href = episode.attr("href").trim();
                if (href.isBlank() && episode.parent() != null) href = episode.parent().attr("href").trim();
                if (href.isBlank() || href.startsWith("#") || href.regionMatches(true, 0, "javascript:", 0, 11)) continue;
                String abs = absolute(url, href);
                if (!seenUrls.add(abs)) continue;
                String label = clean(episode.text());
                if (label.isBlank()) label = clean(episode.attr("title"));
                if (label.isBlank()) label = "第" + (chapter.episodes.size() + 1) + "集";
                chapter.episodes.add(new AnimeChapter.Item(label, abs, globalIndex++));
            }
            if (!chapter.episodes.isEmpty()) result.add(chapter);
        }
        if (result.isEmpty()) throw new AppException(502, "没有解析到选集，请检查 CSS 线路与剧集选择器");
        return result;
    }

    private List<AnimeSearchItem> autoSearch(AnimeRule rule, String keyword) {
        String url = searchUrlFor(rule, keyword, "自适应片源缺少搜索地址 searchUrl");
        String html = fetch(url, "GET", rule, null, null, "text/html");
        Document doc = Jsoup.parse(html, docBase(rule, url));
        List<AnimeSearchItem> result = extractCardsFromDoc(doc, url, rule, 60, true);
        if (result.isEmpty()) {
            result = extractCardsFromDoc(doc, url, rule, 60, false);
        }
        if (result.isEmpty()) {
            throw new AppException(502, "自适应解析未找到搜索结果，可切换到 CSS 或 XPath 模式精确指定");
        }
        return result;
    }

    private List<AnimeChapter> autoChapters(AnimeRule rule, String sourceUrl) {
        String url = absolute(rule.baseUrl, sourceUrl);
        String html = fetch(url, "GET", rule, null, null, "text/html");
        Document doc = Jsoup.parse(html, docBase(rule, url));
        List<Element> candidates = new ArrayList<>();
        for (Element a : doc.select("a[href]")) {
            if (isNavArea(a)) continue;
            String href = a.attr("href").trim();
            if (href.isBlank() || href.startsWith("#") || href.regionMatches(true, 0, "javascript:", 0, 11)) continue;
            String abs = absolute(url, href);
            if (abs.isBlank() || abs.equals(url) || abs.equals(rule.baseUrl)) continue;
            String label = clean(a.text());
            if (label.length() > 48) continue;
            boolean hrefMatch = EPISODE_HREF.matcher(href).find();
            boolean textMatch = !label.isBlank() && EPISODE_LABEL.matcher(label).matches();
            if (hrefMatch || textMatch) {
                candidates.add(a);
            }
        }

        Map<Element, List<Element>> grouped = new LinkedHashMap<>();
        for (Element a : candidates) {
            Element box = findEpisodeContainer(a);
            if (box == null) continue;
            grouped.computeIfAbsent(box, k -> new ArrayList<>()).add(a);
        }

        List<Element> distinctContainers = new ArrayList<>();
        for (Element box : grouped.keySet()) {
            boolean wrapsOther = false;
            for (Element other : grouped.keySet()) {
                if (other != box && containsNode(box, other) && grouped.get(other).size() >= 1) {
                    wrapsOther = true;
                    break;
                }
            }
            if (!wrapsOther) distinctContainers.add(box);
        }

        List<AnimeChapter> result = new ArrayList<>();
        int globalIndex = 0;
        for (Element container : distinctContainers) {
            if (looksLikeRecommendationBox(container)) continue;
            List<Element> links = grouped.get(container);
            AnimeChapter chapter = new AnimeChapter();
            chapter.name = extractRoadName(container, result.size() + 1);
            Set<String> seenUrls = new HashSet<>();
            for (Element link : links) {
                String abs = absolute(url, link.attr("href").trim());
                if (!seenUrls.add(abs)) continue;
                String label = clean(link.text());
                if (label.isBlank()) label = "第" + (chapter.episodes.size() + 1) + "集";
                chapter.episodes.add(new AnimeChapter.Item(label, abs, globalIndex++));
            }
            if (!chapter.episodes.isEmpty()) result.add(chapter);
        }

        if (result.isEmpty() && !candidates.isEmpty()) {
            AnimeChapter fallback = new AnimeChapter();
            fallback.name = "播放线路1";
            Set<String> seenUrls = new HashSet<>();
            for (Element a : candidates) {
                String abs = absolute(url, a.attr("href").trim());
                if (!seenUrls.add(abs)) continue;
                String label = clean(a.text());
                if (label.isBlank()) label = "第" + (fallback.episodes.size() + 1) + "集";
                fallback.episodes.add(new AnimeChapter.Item(label, abs, globalIndex++));
            }
            if (!fallback.episodes.isEmpty()) result.add(fallback);
        }
        if (result.isEmpty()) throw new AppException(502, "自适应解析未找到选集链接，请切换到 CSS 或 XPath 模式精确指定");
        return result;
    }

    private static Element findEpisodeContainer(Element anchor) {
        Element p = anchor.parent();
        for (int depth = 0; depth < 4 && p != null; depth++) {
            String tag = p.tagName().toLowerCase(Locale.ROOT);
            if (tag.equals("ul") || tag.equals("ol") || tag.equals("tbody")) return p;
            if ((tag.equals("div") || tag.equals("section") || tag.equals("dd")) && p.select("a[href]").size() >= 2) {
                return p;
            }
            p = p.parent();
        }
        return anchor.parent();
    }

    private static boolean containsNode(Element outer, Element inner) {
        for (Element cur = inner.parent(); cur != null; cur = cur.parent()) {
            if (cur == outer) return true;
        }
        return false;
    }

    private static boolean looksLikeRecommendationBox(Element container) {
        String idCls = (container.id() + " " + container.className()).toLowerCase(Locale.ROOT);
        if (idCls.contains("recommend") || idCls.contains("related") || idCls.contains("hot")) {
            return container.select("img").size() >= 2;
        }
        return false;
    }

    private static String extractRoadName(Element road, int fallbackIndex) {
        for (String attr : List.of("data-name", "data-title", "data-line", "aria-label")) {
            String val = clean(road.attr(attr));
            if (!val.isBlank() && val.length() <= 32) return val;
        }
        Element prev = road.previousElementSibling();
        if (prev != null && prev.tagName().matches("h[1-6]|div|span|p|strong")) {
            String idCls = (prev.id() + " " + prev.className()).toLowerCase(Locale.ROOT);
            String heading = clean(prev.text());
            boolean isControl = idCls.contains("sort") || idCls.contains("tool") || idCls.contains("btn") || idCls.contains("control")
                    || heading.contains("正序") || heading.contains("倒序") || heading.contains("排序");
            if (!isControl && !heading.isBlank() && heading.length() <= 28 && prev.select("a[href]").isEmpty()) return heading;
        }
        return "播放线路" + fallbackIndex;
    }

    private Elements cssSelect(Element root, String selector) {
        try {
            return root.select(selector.trim());
        } catch (Exception e) {
            throw new AppException(502, "CSS 选择器不合法：" + shortMessage(e));
        }
    }

    private Element firstCssElement(Element root, String selector) {
        if (selector == null || selector.isBlank()) return null;
        try {
            return root.selectFirst(selector.trim());
        } catch (Exception e) {
            throw new AppException(502, "CSS 选择器不合法：" + shortMessage(e));
        }
    }

    private List<AnimeSearchItem> maccmsSearch(AnimeRule rule, String keyword) {
        String url;
        if (rule.searchUrl != null && rule.searchUrl.contains("@keyword")) {
            url = searchUrlFor(rule, keyword, "VOD API 缺少接口地址");
        } else {
            Map<String, String> params = new LinkedHashMap<>();
            params.put("ac", "detail");
            params.put("wd", keyword);
            url = buildMacCmsUrl(rule, params);
        }
        List<AnimeSearchItem> items = parseMacCmsCatalog(rule, url, 60);
        if (items.isEmpty()) throw new AppException(502, "VOD API 没有返回可用的搜索结果");
        return items;
    }

    private List<AnimeSearchItem> maccmsDiscover(AnimeRule rule) {
        Map<String, String> params = new LinkedHashMap<>();
        params.put("ac", "detail");
        params.put("pg", "1");
        String url = buildMacCmsUrl(rule, params);
        List<AnimeSearchItem> items = parseMacCmsCatalog(rule, url, 30);
        if (items.isEmpty()) throw new AppException(502, "VOD API 没有返回最近更新列表");
        return items;
    }

    private List<AnimeSearchItem> parseMacCmsCatalog(AnimeRule rule, String url, int limit) {
        String raw = fetch(url, "GET", rule, null, null, "application/json");
        JsonNode root;
        try {
            root = mapper.readTree(raw);
        } catch (Exception e) {
            throw new AppException(502, "VOD API 返回的不是有效 JSON");
        }
        JsonNode list = root.path("list");
        if (!list.isArray()) return List.of();
        List<AnimeSearchItem> out = new ArrayList<>();
        for (JsonNode item : list) {
            String title = clean(item.path("vod_name").asText(""));
            String id = clean(item.path("vod_id").asText(""));
            if (title.isBlank() || id.isBlank()) continue;
            String pic = absolute(rule.baseUrl, item.path("vod_pic").asText("").trim());
            String detailUrl = buildMacCmsUrl(rule, Map.of("ac", "detail", "ids", id));
            AnimeSearchItem entry = new AnimeSearchItem(ruleIdOf(rule), rule.name, title, pic, detailUrl);
            entry.description = clean(item.path("vod_remarks").asText(""));
            out.add(entry);
            if (out.size() >= limit) break;
        }
        return out;
    }

    private List<AnimeChapter> maccmsChapters(AnimeRule rule, String sourceUrl) {
        String target = sourceUrl.trim();
        String url;
        if (target.matches("^\\d+$")) {
            url = buildMacCmsUrl(rule, Map.of("ac", "detail", "ids", target));
        } else {
            url = absolute(rule.baseUrl, target);
        }
        String raw = fetch(url, "GET", rule, null, null, "application/json");
        JsonNode root;
        try {
            root = mapper.readTree(raw);
        } catch (Exception e) {
            throw new AppException(502, "VOD API 详情返回的不是有效 JSON");
        }
        JsonNode item = root.path("list").isArray() && root.path("list").size() > 0 ? root.path("list").get(0) : root;
        String fromRaw = item.path("vod_play_from").asText("");
        String urlRaw = item.path("vod_play_url").asText("");
        if (urlRaw.isBlank()) throw new AppException(502, "VOD API 没有返回播放地址 vod_play_url");
        String note = item.path("vod_play_note").asText("");
        String sep = note.isBlank() ? "$$$" : note;

        String[] roadNames = fromRaw.split(Pattern.quote(sep), -1);
        String[] roadGroups = urlRaw.split(Pattern.quote(sep), -1);
        List<AnimeChapter> result = new ArrayList<>();
        int globalIndex = 0;
        for (int i = 0; i < roadGroups.length; i++) {
            String group = roadGroups[i].trim();
            if (group.isEmpty()) continue;
            AnimeChapter chapter = new AnimeChapter();
            chapter.name = i < roadNames.length && !clean(roadNames[i]).isBlank()
                    ? clean(roadNames[i])
                    : "播放线路" + (result.size() + 1);
            String[] episodes = group.split("#", -1);
            for (String ep : episodes) {
                String trimmed = ep.trim();
                if (trimmed.isEmpty()) continue;
                String[] parts = trimmed.split("\\$", -1);
                String epName;
                String playUrl;
                if (parts.length >= 2) {
                    epName = clean(parts[0]);
                    playUrl = parts[1].trim();
                } else {
                    epName = "第" + (chapter.episodes.size() + 1) + "集";
                    playUrl = parts[0].trim();
                }
                if (playUrl.isBlank()) continue;
                if (epName.isBlank()) epName = "第" + (chapter.episodes.size() + 1) + "集";
                chapter.episodes.add(new AnimeChapter.Item(epName, absolute(rule.baseUrl, playUrl), globalIndex++));
            }
            if (!chapter.episodes.isEmpty()) result.add(chapter);
        }
        if (result.isEmpty()) throw new AppException(502, "VOD API 没有解析到有效剧集");
        return result;
    }

    private String buildMacCmsUrl(AnimeRule rule, Map<String, String> params) {
        String raw = (rule.searchUrl != null && !rule.searchUrl.isBlank()) ? rule.searchUrl.trim() : rule.baseUrl;
        if (raw == null || raw.isBlank()) throw new AppException(400, "VOD API 缺少站点地址 baseUrl");
        String resolved = absolute(rule.baseUrl, raw);
        int qIdx = resolved.indexOf('?');
        String basePart = qIdx >= 0 ? resolved.substring(0, qIdx) : resolved;
        StringBuilder query = new StringBuilder();
        params.forEach((k, v) -> {
            if (query.length() > 0) query.append('&');
            query.append(encode(k)).append('=').append(encode(v));
        });
        return basePart + "?" + query;
    }

    private List<AnimeSearchItem> xpathSearch(AnimeRule rule, String keyword) {
        String selector = required(rule.searchList, "规则缺少 SearchList");
        String nameSelector = required(rule.searchName, "规则缺少 SearchName");
        String linkSelector = required(rule.searchResult, "规则缺少 SearchResult");
        String url = absolute(rule.baseUrl, rule.searchUrl.replace("@keyword", encode(keyword)));
        String html = fetch(url, "GET", rule, null, null, "text/html");
        Document doc = Jsoup.parse(html, rule.baseUrl == null || rule.baseUrl.isBlank() ? url : rule.baseUrl);
        Elements nodes = select(doc, selector);
        List<AnimeSearchItem> result = new ArrayList<>();
        for (Element node : nodes) {
            String name = text(node, nameSelector);
            String href = href(node, linkSelector);
            if (name.isBlank() || href.isBlank()) continue;
            String cover = cover(node, url);
            result.add(new AnimeSearchItem(ruleIdOf(rule), rule.name, clean(name), cover, absolute(url, href)));
            if (result.size() >= 60) break;
        }
        if (result.isEmpty()) throw new AppException(502, "没有解析到搜索结果，请检查 SearchList / SearchName / SearchResult");
        return result;
    }

    private List<AnimeChapter> xpathChapters(AnimeRule rule, String sourceUrl) {
        String roadSelector = required(rule.chapterRoads, "规则缺少 ChapterRoads");
        String episodeSelector = required(rule.chapterResult, "规则缺少 ChapterResult");
        String url = absolute(rule.baseUrl, sourceUrl);
        String html = fetch(url, "GET", rule, null, null, "text/html");
        Document doc = Jsoup.parse(html, rule.baseUrl == null || rule.baseUrl.isBlank() ? url : rule.baseUrl);
        Elements roads = select(doc, roadSelector);
        List<AnimeChapter> result = new ArrayList<>();
        int globalIndex = 0;
        for (Element road : roads) {
            Elements episodes = select(road, episodeSelector);
            AnimeChapter chapter = new AnimeChapter();
            chapter.name = "播放线路" + (result.size() + 1);
            for (Element episode : episodes) {
                String href = episode.attr("href").trim();
                if (href.isBlank() && episode.parent() != null) href = episode.parent().attr("href").trim();
                if (href.isBlank()) continue;
                String label = clean(episode.text());
                if (label.isBlank()) label = "第" + (chapter.episodes.size() + 1) + "集";
                chapter.episodes.add(new AnimeChapter.Item(label, absolute(url, href), globalIndex++));
            }
            if (!chapter.episodes.isEmpty()) result.add(chapter);
        }
        if (result.isEmpty()) throw new AppException(502, "没有解析到选集，请检查 ChapterRoads / ChapterResult");
        return result;
    }

    private List<AnimeSearchItem> apiSearch(AnimeRule rule, String keyword) {
        JsonNode config = json(rule.searchApiConfig, "搜索 API 规则为空");
        Map<String, String> vars = Map.of("keyword", keyword, "source", "");
        JsonNode request = config.path("request");
        String url = render(request.path("url").asText(""), vars, true);
        if (url.isBlank()) throw new AppException(400, "规则缺少搜索 API 地址");
        if (!hasScheme(url)) url = absolute(rule.baseUrl, url);
        String raw = requestJson(rule, request, url, vars, "application/json");
        JsonNode doc;
        try { doc = mapper.readTree(raw); }
        catch (Exception e) { throw new AppException(502, "API 返回的不是有效 JSON"); }
        List<JsonNode> nodes = readList(doc, config.path("listPath").asText("$.data[*]"));
        String namePath = config.path("namePath").asText("$.name");
        String sourcePath = config.path("sourcePath").asText("$.url");
        String sourceTemplate = config.path("sourceTemplate").asText("");
        List<AnimeSearchItem> result = new ArrayList<>();
        for (JsonNode node : nodes) {
            String name = value(node, namePath);
            String source = value(node, sourcePath);
            if (name.isBlank() || source.isBlank()) continue;
            String src = sourceTemplate.isBlank() ? source
                    : sourceTemplate.replace("@source", encode(source));
            result.add(new AnimeSearchItem(ruleIdOf(rule), rule.name, clean(name), absolute(rule.baseUrl, apiCover(node)), absolute(rule.baseUrl, src)));
            if (result.size() >= 60) break;
        }
        if (result.isEmpty()) throw new AppException(502, "API 没有返回可用的搜索结果");
        return result;
    }

    private List<AnimeChapter> apiChapters(AnimeRule rule, String sourceUrl) {
        JsonNode config = json(rule.chapterApiConfig, "选集 API 规则为空");
        Map<String, String> rootVars = new LinkedHashMap<>();
        rootVars.put("source", sourceUrl);
        JsonNode request = config.path("request");
        String url = render(request.path("url").asText(""), rootVars, true);
        if (url.isBlank()) throw new AppException(400, "规则缺少选集 API 地址");
        if (!hasScheme(url)) url = absolute(rule.baseUrl, url);
        String raw = requestJson(rule, request, url, rootVars, "application/json");
        JsonNode doc;
        try { doc = mapper.readTree(raw); }
        catch (Exception e) { throw new AppException(502, "选集 API 返回的不是有效 JSON"); }
        JsonNode variables = config.path("variables");
        if (variables.isObject()) {
            variables.fields().forEachRemaining(entry -> {
                String value = value(doc, entry.getValue().asText(""));
                if (!value.isBlank()) rootVars.put(entry.getKey(), value);
            });
        }
        String format = config.path("format").asText("nested");
        List<AnimeChapter> result = format.equals("delimited")
                ? apiDelimited(config, doc, rootVars, rule, sourceUrl)
                : apiNested(config, doc, rootVars, rule, sourceUrl);
        if (result.isEmpty()) throw new AppException(502, "API 没有返回可用的选集");
        return result;
    }

    private List<AnimeChapter> apiNested(JsonNode config, JsonNode doc, Map<String, String> vars,
                                        AnimeRule rule, String sourceUrl) {
        boolean hasRoads = !config.path("roadsPath").asText("").isBlank();
        List<JsonNode> roads = hasRoads ? readList(doc, config.path("roadsPath").asText()) : List.of(doc);
        List<AnimeChapter> result = new ArrayList<>();
        int global = 0;
        for (int roadIndex = 0; roadIndex < roads.size(); roadIndex++) {
            JsonNode road = roads.get(roadIndex);
            String roadName = hasRoads ? value(road, config.path("roadNamePath").asText("$.name")) : "";
            List<JsonNode> episodes = readList(road, config.path("episodesPath").asText("$.episodes[*]"));
            AnimeChapter chapter = new AnimeChapter();
            chapter.name = roadName.isBlank() ? "播放线路" + (result.size() + 1) : clean(roadName);
            for (int episodeIndex = 0; episodeIndex < episodes.size(); episodeIndex++) {
                JsonNode episode = episodes.get(episodeIndex);
                String name = value(episode, config.path("episodeNamePath").asText("$.name"));
                String rawUrl = config.path("episodeUrlPath").asText("").isBlank() ? ""
                        : value(episode, config.path("episodeUrlPath").asText());
                String page = episodePage(config, vars, rawUrl, roadIndex, episodeIndex, rule.baseUrl);
                if (page.isBlank()) page = absolute(rule.baseUrl, rawUrl);
                if (page.isBlank()) continue;
                chapter.episodes.add(new AnimeChapter.Item(
                        name.isBlank() ? "第" + (chapter.episodes.size() + 1) + "集" : clean(name), page, global++));
            }
            if (!chapter.episodes.isEmpty()) result.add(chapter);
        }
        return result;
    }

    private List<AnimeChapter> apiDelimited(JsonNode config, JsonNode doc, Map<String, String> vars,
                                            AnimeRule rule, String sourceUrl) {
        String names = value(doc, config.path("roadNamesPath").asText(""));
        String groups = value(doc, config.path("roadEpisodesPath").asText(""));
        if (groups.isBlank()) return List.of();
        String roadSep = config.path("roadSeparator").asText("$$$");
        String episodeSep = config.path("episodeSeparator").asText("#");
        String fieldSep = config.path("fieldSeparator").asText("$");
        String[] roadNames = names.split(Pattern.quote(roadSep), -1);
        String[] roadGroups = groups.split(Pattern.quote(roadSep), -1);
        List<AnimeChapter> result = new ArrayList<>();
        int global = 0;
        for (int roadIndex = 0; roadIndex < roadGroups.length; roadIndex++) {
            AnimeChapter chapter = new AnimeChapter();
            chapter.name = roadIndex < roadNames.length && !roadNames[roadIndex].isBlank()
                    ? clean(roadNames[roadIndex]) : "播放线路" + (result.size() + 1);
            String[] entries = roadGroups[roadIndex].split(Pattern.quote(episodeSep), -1);
            for (int episodeIndex = 0; episodeIndex < entries.length; episodeIndex++) {
                String entry = entries[episodeIndex].trim();
                if (entry.isEmpty()) continue;
                int cut = entry.indexOf(fieldSep);
                if (cut < 0) continue;
                String name = entry.substring(0, cut).trim();
                String rawUrl = entry.substring(cut + fieldSep.length()).trim();
                String page = episodePage(config, vars, rawUrl, roadIndex, episodeIndex, rule.baseUrl);
                if (page.isBlank()) page = absolute(rule.baseUrl, rawUrl);
                if (page.isBlank()) continue;
                chapter.episodes.add(new AnimeChapter.Item(
                        name.isBlank() ? "第" + (chapter.episodes.size() + 1) + "集" : clean(name), page, global++));
            }
            if (!chapter.episodes.isEmpty()) result.add(chapter);
        }
        return result;
    }

    private String episodePage(JsonNode config, Map<String, String> root, String rawUrl,
                               int roadIndex, int episodeIndex, String baseUrl) {
        JsonNode page = config.path("episodePage");
        if (page.isMissingNode() || page.isNull()) return "";
        String template = page.path("url").asText("").trim();
        if (template.isEmpty()) return "";
        Map<String, String> vars = new LinkedHashMap<>(root);
        vars.put("episodeUrl", rawUrl);
        vars.put("roadIndex", String.valueOf(roadIndex));
        vars.put("roadNumber", String.valueOf(roadIndex + 1));
        vars.put("episodeIndex", String.valueOf(episodeIndex));
        vars.put("episodeNumber", String.valueOf(episodeIndex + 1));
        String path = render(template, vars, true);
        JsonNode query = page.path("query");
        if (query.isObject()) {
            StringBuilder tail = new StringBuilder();
            query.fields().forEachRemaining(entry -> {
                tail.append(tail.length() == 0 ? '?' : '&').append(encode(render(entry.getKey(), vars, false)))
                        .append('=').append(encode(render(entry.getValue().asText(""), vars, false)));
            });
            path += tail;
        }
        return absolute(baseUrl, path);
    }

    private String requestJson(AnimeRule rule, JsonNode request, String url,
                               Map<String, String> vars, String contentType) {
        String method = request.path("method").asText("GET").toUpperCase(Locale.ROOT);
        Map<String, String> headers = new LinkedHashMap<>();
        JsonNode headerNode = request.path("headers");
        if (headerNode.isObject()) headerNode.fields().forEachRemaining(e ->
                headers.put(e.getKey(), render(e.getValue().asText(""), vars, false)));
        JsonNode query = request.path("query");
        if (query.isObject() && query.size() > 0) {
            StringBuilder tail = new StringBuilder();
            query.fields().forEachRemaining(e -> tail.append(tail.length() == 0 ? '?' : '&')
                    .append(encode(render(e.getKey(), vars, false))).append('=')
                    .append(encode(render(e.getValue().asText(""), vars, false))));
            url += tail;
        }
        String body = null;
        String bodyType = request.path("bodyType").asText("none");
        if ("POST".equals(method) && !"none".equals(bodyType)) {
            JsonNode bodyNode = request.path("body");
            if ("json".equals(bodyType)) {
                body = renderNode(bodyNode, vars).toString();
                contentType = "application/json";
            } else if ("form".equals(bodyType) && bodyNode.isObject()) {
                StringBuilder form = new StringBuilder();
                bodyNode.fields().forEachRemaining(e -> form.append(form.length() == 0 ? "" : "&")
                        .append(encode(e.getKey())).append('=').append(encode(render(e.getValue().asText(""), vars, false))));
                body = form.toString();
                contentType = "application/x-www-form-urlencoded";
            }
        }
        return fetch(url, method, rule, headers, body, contentType);
    }

    private JsonNode renderNode(JsonNode node, Map<String, String> vars) {
        if (node == null || node.isNull()) return mapper.createObjectNode();
        if (node.isTextual()) {
            String text = node.asText();
            String exact = text.matches("@[A-Za-z_][A-Za-z0-9_]*") ? text.substring(1) : null;
            if (exact != null && vars.containsKey(exact)) return mapper.getNodeFactory().textNode(vars.get(exact));
            return mapper.getNodeFactory().textNode(render(text, vars, false));
        }
        if (node.isArray()) {
            var array = mapper.createArrayNode();
            node.forEach(item -> array.add(renderNode(item, vars)));
            return array;
        }
        if (node.isObject()) {
            var object = mapper.createObjectNode();
            node.fields().forEachRemaining(e -> object.set(e.getKey(), renderNode(e.getValue(), vars)));
            return object;
        }
        return node;
    }

    private String render(String template, Map<String, String> vars, boolean encode) {
        if (template == null) return "";
        Matcher matcher = TEMPLATE.matcher(template);
        StringBuilder out = new StringBuilder();
        while (matcher.find()) {
            String name = matcher.group(1);
            String value = vars.getOrDefault(name, "");
            matcher.appendReplacement(out, Matcher.quoteReplacement(encode ? encode(value) : value));
        }
        matcher.appendTail(out);
        return out.toString();
    }

    private String fetch(String url, String method, AnimeRule rule, Map<String, String> headers,
                         String body, String contentType) {
        URI uri = uri(url);
        HttpRequest.Builder builder = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(22));
        String ua = rule.userAgent == null || rule.userAgent.isBlank() ? UA : rule.userAgent;
        builder.header("User-Agent", ua);
        builder.header("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.6");
        if (rule.referer != null && !rule.referer.isBlank()) builder.header("Referer", rule.referer);
        if (headers != null) headers.forEach((k, v) -> { if (k != null && v != null && !v.isBlank()) builder.header(k, v); });
        if ("POST".equals(method)) {
            builder.header("Content-Type", contentType == null ? "application/json" : contentType);
            builder.POST(HttpRequest.BodyPublishers.ofString(body == null ? "" : body, StandardCharsets.UTF_8));
        } else {
            builder.GET();
        }
        try {
            HttpResponse<byte[]> response = client.send(builder.build(), HttpResponse.BodyHandlers.ofByteArray());
            if (response.statusCode() >= 400) throw new AppException(502, "源站返回 HTTP " + response.statusCode());
            byte[] bytes = response.body();
            if (bytes.length > 12 * 1024 * 1024) throw new AppException(502, "源站返回内容过大");
            String charset = "UTF-8";
            String type = response.headers().firstValue("content-type").orElse("");
            Matcher m = CHARSET.matcher(type);
            if (m.find()) {
                try { charset = Charset.forName(m.group(1)).name(); } catch (Exception ignored) {}
            }
            return new String(bytes, Charset.forName(charset));
        } catch (AppException e) {
            throw e;
        } catch (Exception e) {
            throw new AppException(502, "无法访问源站：" + shortMessage(e));
        }
    }

    private Elements select(Element root, String selector) {
        String s = selector == null ? "" : selector.trim();
        if (s.isEmpty()) return new Elements();
        try {
            if (root instanceof Document) return ((Document) root).selectXpath(s);
            return root.selectXpath(relativize(s));
        } catch (Exception e) {
            throw new AppException(502, "XPath 规则不合法：" + shortMessage(e));
        }
    }

    /**
     * Source XPath rules scope every union branch to the current node with a
     * leading {@code /self::...}. Jsoup reads a leading slash as the document
     * root, so each top-level branch needs its own "." prefix; prefixing only
     * the first branch silently empties multi-line chapter selectors. Brackets
     * and quotes are tracked so a "|" inside a predicate stays intact.
     */
    private static String relativize(String selector) {
        StringBuilder out = new StringBuilder();
        StringBuilder branch = new StringBuilder();
        int depth = 0;
        char quote = 0;
        for (int i = 0; i < selector.length(); i++) {
            char c = selector.charAt(i);
            if (quote != 0) { branch.append(c); if (c == quote) quote = 0; continue; }
            if (c == '\'' || c == '"') { quote = c; branch.append(c); continue; }
            if (c == '[') depth++;
            else if (c == ']') depth = Math.max(0, depth - 1);
            if (c == '|' && depth == 0) {
                out.append(relativizeBranch(branch.toString())).append(" | ");
                branch.setLength(0);
                continue;
            }
            branch.append(c);
        }
        out.append(relativizeBranch(branch.toString()));
        return out.toString();
    }

    private static String relativizeBranch(String branch) {
        String b = branch.trim();
        return b.startsWith("/") ? "." + b : b;
    }

    private String text(Element node, String selector) {
        Elements nodes = select(node, selector);
        return nodes.isEmpty() ? "" : clean(nodes.first().text());
    }

    private String href(Element node, String selector) {
        Elements nodes = select(node, selector);
        if (nodes.isEmpty()) return "";
        String href = nodes.first().attr("href").trim();
        if (href.isEmpty() && nodes.first().parent() != null) href = nodes.first().parent().attr("href").trim();
        return href;
    }

    private String cover(Element node, String base) {
        Element img = node.selectFirst("img");
        if (img == null) return "";
        for (String attr : List.of("data-src", "data-original", "src")) {
            String value = img.attr(attr).trim();
            if (!value.isBlank() && !value.startsWith("data:")) return unwrapCover(absolute(base, value));
        }
        return "";
    }

    private String apiCover(JsonNode node) {
        for (String path : List.of("$.cover", "$.pic", "$.image", "$.img", "$.poster", "$.coverUrl")) {
            String value = value(node, path);
            if (!value.isBlank()) return value;
        }
        return "";
    }

    private List<JsonNode> readList(JsonNode document, String path) {
        if (path == null || path.isBlank()) return List.of();
        try {
            Object value = JsonPath.read(document, path);
            if (value instanceof List<?> list) {
                List<JsonNode> result = new ArrayList<>();
                for (Object item : list) result.add(mapper.valueToTree(item));
                return result;
            }
            return List.of(mapper.valueToTree(value));
        } catch (Exception e) {
            throw new AppException(502, "JSONPath 不合法或没有匹配：" + path);
        }
    }

    private String value(JsonNode node, String path) {
        if (path == null || path.isBlank()) return "";
        try {
            Object value = JsonPath.read(node, path);
            if (value == null) return "";
            if (value instanceof List<?> list) return list.isEmpty() ? "" : String.valueOf(list.get(0)).trim();
            return String.valueOf(value).trim();
        } catch (Exception e) {
            return "";
        }
    }

    private JsonNode json(String raw, String message) {
        if (raw == null || raw.isBlank()) throw new AppException(400, message);
        try { return mapper.readTree(raw); }
        catch (Exception e) { throw new AppException(400, message + "（JSON 格式错误）"); }
    }

    private String required(String value, String message) {
        if (value == null || value.isBlank()) throw new AppException(400, message);
        return value.trim();
    }

    private static String clean(String value) {
        if (value == null) return "";
        // &nbsp; and zero-width characters are not \s in Java, and String.isBlank()
        // does not treat them as whitespace either, so an "empty" anchor used to
        // pass the blank check and produce a titleless card.
        String normalized = value.replace('\u00a0', ' ').replace('\u3000', ' ')
                .replaceAll("[\\u200b-\\u200f\\u2028\\u2029\\ufeff]", "");
        return normalized.replaceAll("\\s+", " ").trim();
    }

    private static String encode(String value) {
        return URLEncoder.encode(value == null ? "" : value, StandardCharsets.UTF_8);
    }

    private static boolean hasScheme(String url) {
        return url != null && (url.startsWith("http://") || url.startsWith("https://"));
    }

    private static String absolute(String baseUrl, String url) {
        if (url == null || url.isBlank()) return "";
        String value = url.trim();
        String resolved;
        if (hasScheme(value)) resolved = value;
        else if (value.startsWith("//")) resolved = "https:" + value;
        else {
            try {
                URI base = baseUrl == null || baseUrl.isBlank() ? null : URI.create(baseUrl);
                resolved = base != null ? base.resolve(value).toString() : value;
            } catch (Exception e) { resolved = value; }
        }
        return alignScheme(baseUrl, resolved);
    }

    /** Source sites often emit http:// links while only serving https; align same-host scheme. */
    private static String alignScheme(String baseUrl, String resolved) {
        try {
            if (baseUrl == null || baseUrl.isBlank()) return resolved;
            URI b = URI.create(baseUrl), r = URI.create(resolved);
            if (b.getHost() != null && b.getHost().equalsIgnoreCase(r.getHost())
                    && b.getScheme() != null && r.getScheme() != null
                    && !b.getScheme().equalsIgnoreCase(r.getScheme())) {
                return new URI(b.getScheme(), r.getUserInfo(), r.getHost(), r.getPort(),
                        r.getPath(), r.getQuery(), r.getFragment()).toString();
            }
        } catch (Exception ignored) {}
        return resolved;
    }

    private static URI uri(String url) {
        try {
            URI u = URI.create(url == null ? "" : url.trim());
            String scheme = u.getScheme();
            if (scheme == null || (!scheme.equalsIgnoreCase("http") && !scheme.equalsIgnoreCase("https"))) {
                throw new AppException(400, "规则中的 URL 必须以 http:// 或 https:// 开头");
            }
            if (u.getHost() == null || u.getHost().isBlank()) {
                throw new AppException(400, "规则中的 URL 缺少有效主机名");
            }
            return u;
        } catch (AppException e) {
            throw e;
        } catch (Exception e) {
            throw new AppException(400, "规则中的 URL 不合法");
        }
    }

    private static String shortMessage(Throwable error) {
        String message = error.getMessage();
        if (message == null || message.isBlank()) return error.getClass().getSimpleName();
        return message.length() > 160 ? message.substring(0, 160) : message;
    }
}
