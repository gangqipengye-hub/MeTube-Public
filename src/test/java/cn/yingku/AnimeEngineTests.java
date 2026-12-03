package cn.yingku;

import cn.yingku.anime.*;
import cn.yingku.entity.AnimeRule;
import cn.yingku.entity.AnimeEpisode;
import cn.yingku.entity.AnimeSeries;
import cn.yingku.exception.AppException;
import cn.yingku.mapper.AnimeMapper;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;

import java.io.InputStream;
import java.io.OutputStream;
import java.lang.reflect.Proxy;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.*;

class AnimeEngineTests {
    private final ObjectMapper json = new ObjectMapper();

    private interface MapperHandler {
        Object handle(String method, Object[] args) throws Exception;
    }

    private AnimeMapper mapperProxy(MapperHandler handler) {
        return (AnimeMapper) Proxy.newProxyInstance(
                AnimeMapper.class.getClassLoader(),
                new Class<?>[]{AnimeMapper.class},
                (proxy, method, args) -> {
                    Object res = handler.handle(method.getName(), args == null ? new Object[0] : args);
                    if (res != null) return res;
                    Class<?> rt = method.getReturnType();
                    if (rt == int.class) return 0;
                    if (rt == boolean.class) return false;
                    if (rt == List.class) return List.of();
                    return null;
                });
    }

    private AnimeService serviceWithMapper(AnimeMapper mapper, AnimeRuleEngine engine) {
        return new AnimeService(mapper, engine, null, null);
    }

    private static void respond(com.sun.net.httpserver.HttpExchange ex, String contentType, String body)
            throws java.io.IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().set("Content-Type", contentType + "; charset=UTF-8");
        ex.sendResponseHeaders(200, bytes.length);
        try (OutputStream os = ex.getResponseBody()) {
            os.write(bytes);
        }
    }

    @Test
    void animeMapperXmlContainsEnabledSql() throws Exception {
        Configuration c = new Configuration();
        try (InputStream is = getClass().getClassLoader().getResourceAsStream("mapper/AnimeMapper.xml")) {
            assertNotNull(is);
            new XMLMapperBuilder(is, c, "mapper/AnimeMapper.xml", c.getSqlFragments()).parse();
        }
        AnimeRule rule = new AnimeRule();
        rule.id = 1L;
        rule.userId = 2L;
        rule.name = "Demo";
        rule.searchMode = "auto";
        rule.chapterMode = "auto";
        rule.enabled = true;
        BoundSql insertSql = c.getMappedStatement("cn.yingku.mapper.AnimeMapper.insertRule").getBoundSql(rule);
        assertTrue(insertSql.getSql().toLowerCase(Locale.ROOT).contains("enabled"));
        BoundSql toggleSql = c.getMappedStatement("cn.yingku.mapper.AnimeMapper.setRuleEnabled")
                .getBoundSql(Map.of("id", 1L, "uid", 2L, "enabled", false));
        assertTrue(toggleSql.getSql().contains("UPDATE anime_rule SET enabled=?"));
    }

    @Test
    void supportsAutoCssMaccmsAndLegacyXpathAgainstLocalHttp() throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        try {
            int port = server.getAddress().getPort();
            String base = "http://127.0.0.1:" + port;

            server.createContext("/html/", ex -> {
                String path = ex.getRequestURI().getPath();
                if (path.endsWith("/detail/101.html")) {
                    respond(ex, "text/html", """
                            <html><body>
                              <h1>星穹番剧</h1>
                              <h3>主线通道</h3>
                              <ul class="playlist-one">
                                <li><a href="/html/play/101-1.html">第01集</a></li>
                                <li><a href="/html/play/101-2.html">第02集</a></li>
                              </ul>
                              <h3>备用线路</h3>
                              <ul class="playlist-two">
                                <li><a href="/html/play/101-1-b.html">第01集</a></li>
                              </ul>
                            </body></html>""");
                } else {
                    respond(ex, "text/html", """
                            <html><body>
                              <nav><a href="/html/">首页</a></nav>
                              <div class="cards">
                                <article class="vod-card">
                                  <a class="thumb" href="/html/detail/101.html"><img src="/img/101.jpg" alt="星穹番剧"></a>
                                  <h3 class="vod-title"><a href="/html/detail/101.html">星穹番剧</a></h3>
                                  <span class="note">更新至02集</span>
                                </article>
                              </div>
                            </body></html>""");
                }
            });

            server.createContext("/vod/api.php", ex -> {
                String q = ex.getRequestURI().getRawQuery();
                if (q != null && q.contains("ids=77")) {
                    respond(ex, "application/json", """
                            {"list":[{"vod_id":77,"vod_name":"测试新番","vod_pic":"/pic/77.jpg","vod_play_from":"主源m3u8$$$备用mp4","vod_play_url":"第01集$https://cdn.example/1.m3u8#第02集$https://cdn.example/2.m3u8$$$全集$https://cdn.example/full.mp4"}]}""");
                } else {
                    respond(ex, "application/json", """
                            {"list":[{"vod_id":77,"vod_name":"测试新番","vod_pic":"/pic/77.jpg","vod_remarks":"连载中"}]}""");
                }
            });

            server.createContext("/xpath/detail", ex -> respond(ex, "text/html", """
                    <html><body>
                      <section class="anthology">
                        <div class="line_button1"></div>
                        <a class="circuit_switch1" href="/play/9-1.html">01</a>
                        <div class="line_button2"></div>
                        <a class="circuit_switch2" href="/play/9-2.html">02</a>
                      </section>
                    </body></html>"""));

            server.start();
            AnimeRuleEngine engine = new AnimeRuleEngine();

            // 1. Auto zero-selector HTML mode
            AnimeRule autoRule = new AnimeRule();
            autoRule.id = 1L;
            autoRule.name = "Auto源";
            autoRule.searchMode = "auto";
            autoRule.chapterMode = "auto";
            autoRule.baseUrl = base + "/html/";
            autoRule.searchUrl = base + "/html/search?wd=@keyword";

            List<AnimeSearchItem> autoDiscover = engine.discover(autoRule);
            assertEquals(1, autoDiscover.size());
            assertEquals("星穹番剧", autoDiscover.get(0).title);
            List<AnimeSearchItem> autoSearch = engine.search(autoRule, "星穹");
            assertEquals(1, autoSearch.size());
            List<AnimeChapter> autoChapters = engine.chapters(autoRule, autoSearch.get(0).sourceUrl);
            assertEquals(2, autoChapters.size());
            assertEquals("主线通道", autoChapters.get(0).name);
            assertEquals(2, autoChapters.get(0).episodes.size());
            assertEquals("备用线路", autoChapters.get(1).name);

            // 2. CSS selector mode
            AnimeRule cssRule = new AnimeRule();
            cssRule.id = 2L;
            cssRule.name = "CSS源";
            cssRule.searchMode = "css";
            cssRule.chapterMode = "css";
            cssRule.baseUrl = base + "/html/";
            cssRule.searchUrl = base + "/html/search?wd=@keyword";
            cssRule.searchList = "article.vod-card";
            cssRule.searchName = ".vod-title a";
            cssRule.searchResult = "a.thumb";
            cssRule.chapterRoads = "ul.playlist-one, ul.playlist-two";
            cssRule.chapterResult = "li a";

            List<AnimeSearchItem> cssSearch = engine.search(cssRule, "星穹");
            assertEquals(1, cssSearch.size());
            List<AnimeChapter> cssChapters = engine.chapters(cssRule, cssSearch.get(0).sourceUrl);
            assertEquals(2, cssChapters.size());
            assertEquals("第02集", cssChapters.get(0).episodes.get(1).name);

            // 3. MacCMS standard VOD JSON API mode
            AnimeRule vodRule = new AnimeRule();
            vodRule.id = 3L;
            vodRule.name = "VOD源";
            vodRule.searchMode = "maccms";
            vodRule.chapterMode = "maccms";
            vodRule.baseUrl = base + "/vod/api.php";
            vodRule.searchUrl = base + "/vod/api.php";

            List<AnimeSearchItem> vodDiscover = engine.discover(vodRule);
            assertEquals(1, vodDiscover.size());
            assertEquals("连载中", vodDiscover.get(0).description);
            List<AnimeSearchItem> vodSearch = engine.search(vodRule, "测试");
            assertEquals(1, vodSearch.size());
            List<AnimeChapter> vodChapters = engine.chapters(vodRule, vodSearch.get(0).sourceUrl);
            assertEquals(2, vodChapters.size());
            assertEquals("主源m3u8", vodChapters.get(0).name);
            assertEquals(2, vodChapters.get(0).episodes.size());
            assertEquals("https://cdn.example/1.m3u8", vodChapters.get(0).episodes.get(0).pageUrl);
            assertEquals("备用mp4", vodChapters.get(1).name);

            // 4. Legacy XPath multi-branch /self:: union compatibility
            AnimeRule xpRule = new AnimeRule();
            xpRule.id = 4L;
            xpRule.name = "XPath源";
            xpRule.searchMode = "xpath";
            xpRule.chapterMode = "xpath";
            xpRule.baseUrl = base;
            xpRule.chapterRoads = "//section[@class='anthology']/div[contains(@class,'line_button')]";
            xpRule.chapterResult = "/self::*[@class='line_button1']/following-sibling::a[@class='circuit_switch1'] | /self::*[@class='line_button2']/following-sibling::a[@class='circuit_switch2']";
            List<AnimeChapter> xpChapters = engine.chapters(xpRule, base + "/xpath/detail");
            assertEquals(2, xpChapters.size());
            assertTrue(xpChapters.get(0).episodes.get(0).pageUrl.endsWith("/play/9-1.html"));

            // 5. Reject non-HTTP/HTTPS URL schemes cleanly
            AnimeRule badScheme = new AnimeRule();
            badScheme.searchMode = "auto";
            badScheme.baseUrl = "file:///C:/Windows/win.ini";
            AppException ex = assertThrows(AppException.class, () -> engine.discover(badScheme));
            assertEquals(400, ex.status);
        } finally {
            server.stop(0);
        }
    }

    @Test
    void serviceHandlesNativeAndLegacySchemasTogglesDefaultsAndHealthProbe() throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        try {
            int port = server.getAddress().getPort();
            String base = "http://127.0.0.1:" + port;
            server.createContext("/api.php", ex -> respond(ex, "application/json",
                    "{\"list\":[{\"vod_id\":5,\"vod_name\":\"药屋少女\",\"vod_pic\":\"\",\"vod_remarks\":\"第12集\"}]}"));
            server.start();

            Map<Long, AnimeRule> store = new LinkedHashMap<>();
            AtomicLong seq = new AtomicLong(10);
            AnimeMapper mapper = mapperProxy((method, args) -> switch (method) {
                case "rules" -> new ArrayList<>(store.values());
                case "rule" -> {
                    long id = (Long) args[0];
                    long uid = (Long) args[1];
                    AnimeRule r = store.get(id);
                    yield (r != null && r.userId == uid) ? r : null;
                }
                case "insertRule" -> {
                    AnimeRule r = (AnimeRule) args[0];
                    r.id = seq.incrementAndGet();
                    store.put(r.id, r);
                    yield 1;
                }
                case "setRuleEnabled" -> {
                    AnimeRule r = store.get((Long) args[0]);
                    if (r == null || r.userId != (Long) args[1]) yield 0;
                    r.enabled = (Boolean) args[2];
                    yield 1;
                }
                case "markAnimeDefaultsSeeded" -> 1;
                default -> null;
            });

            AnimeService svc = serviceWithMapper(mapper, new AnimeRuleEngine());

            // Native metube-anime-source/v1 JSON
            AnimeRule created = svc.importRule(1L, json.readTree("""
                    {"schema":"metube-anime-source/v1","name":"原生VOD","mode":"maccms","baseUrl":"%s/api.php"}
                    """.formatted(base)));
            assertTrue(created.enabled);
            assertEquals("maccms", created.searchMode);

            // Draft health probe succeeds without saving to store
            Map<String, Object> draftProbe = svc.testDraftRule(1L, json.readTree("""
                    {"name":"临时检测","mode":"maccms","baseUrl":"%s/api.php","testKeyword":"药屋"}
                    """.formatted(base)), null);
            assertEquals(Boolean.TRUE, draftProbe.get("ok"));
            assertNull(draftProbe.get("ruleId"));

            // Saved health probe succeeds
            Map<String, Object> savedProbe = svc.testRule(1L, created.id, "药屋");
            assertEquals(Boolean.TRUE, savedProbe.get("ok"));

            // Disabled rules are excluded from searchAll & discoverAll
            svc.setRuleEnabled(1L, created.id, false);
            assertFalse(store.get(created.id).enabled);
            Map<String, Object> discDisabled = svc.discoverAll(1L);
            assertTrue(((List<?>) discDisabled.get("items")).isEmpty());
            AppException disabledErr = assertThrows(AppException.class, () -> svc.searchAll(1L, "药屋"));
            assertEquals(400, disabledErr.status);

            // Re-enable works and searches cleanly
            svc.setRuleEnabled(1L, created.id, true);
            Map<String, Object> searchOk = svc.searchAll(1L, "药屋");
            assertEquals(1, ((List<?>) searchOk.get("items")).size());

            // Restore defaults seeds all bundled rules (including native CSS DM84) and stays idempotent on repeat
            assertEquals(6, AnimeService.bundledDefaultCount());
            if (cn.yingku.config.CleanPreview.class.getResource("/metube-clean-template.flag") != null) {
                var before = List.copyOf(store.values());
                assertEquals(403, assertThrows(AppException.class, () -> svc.restoreDefaults(1L)).status);
                assertEquals(before, List.copyOf(store.values()));
                assertEquals(403, assertThrows(AppException.class, () -> svc.restoreDefaults(1L)).status);
            } else {
                Map<String, Object> restored1 = svc.restoreDefaults(1L);
                assertEquals(AnimeService.bundledDefaultCount(), ((List<?>) restored1.get("restored")).size());
                Map<String, Object> restored2 = svc.restoreDefaults(1L);
                assertEquals(0, ((List<?>) restored2.get("restored")).size());
            }
        } finally {
            server.stop(0);
        }
    }

    @Test
    void supportsDataBgCoversVideoDetailPathsAndSortSiblingGuard() throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        try {
            int port = server.getAddress().getPort();
            String base = "http://127.0.0.1:" + port;
            server.createContext("/dm/", ex -> {
                String path = ex.getRequestURI().getPath();
                if (path.endsWith("/v/42.html")) {
                    respond(ex, "text/html", """
                            <html><body>
                              <div id="play_list">
                                <div class="play_list_sort" id="play_list_sort">⇅ 正序/倒序</div>
                                <ul class="play_list"><li><a href="/dm/p/42-1-1.html">1</a></li></ul>
                                <ul class="play_list"><li><a href="/dm/p/42-2-1.html">01</a></li></ul>
                              </div>
                            </body></html>""");
                } else {
                    respond(ex, "text/html", """
                            <html><body>
                              <ul class="v_list">
                                <li><div class="item"><a href="/dm/v/42.html" class="cover lazy" data-bg="/img/bg42.jpg" title="药屋少女的呢喃"></a><a class="title" href="/dm/v/42.html">药屋少女的呢喃</a><span class="desc">第8话</span></div></li>
                              </ul>
                            </body></html>""");
                }
            });
            server.start();

            AnimeRuleEngine engine = new AnimeRuleEngine();
            AnimeRule cssRule = new AnimeRule();
            cssRule.id = 88L;
            cssRule.name = "DM84-Local";
            cssRule.searchMode = "css";
            cssRule.chapterMode = "css";
            cssRule.baseUrl = base + "/dm/";
            cssRule.searchUrl = base + "/dm/s.html?wd=@keyword";
            cssRule.searchList = "ul.v_list > li";
            cssRule.searchName = "a.title";
            cssRule.searchResult = "a.title";
            cssRule.chapterRoads = "#play_list > ul.play_list";
            cssRule.chapterResult = "li a";

            List<AnimeSearchItem> discovered = engine.discover(cssRule);
            assertEquals(1, discovered.size());
            assertEquals("药屋少女的呢喃", discovered.get(0).title);
            assertEquals(base + "/img/bg42.jpg", discovered.get(0).cover);
            assertEquals("第8话", discovered.get(0).description);

            List<AnimeSearchItem> searched = engine.search(cssRule, "药屋");
            assertEquals(1, searched.size());
            assertEquals(base + "/img/bg42.jpg", searched.get(0).cover);

            List<AnimeChapter> chapters = engine.chapters(cssRule, searched.get(0).sourceUrl);
            assertEquals(2, chapters.size());
            assertEquals("播放线路1", chapters.get(0).name);
            assertEquals("1", chapters.get(0).episodes.get(0).name);
        } finally {
            server.stop(0);
        }
    }

    @Test
    void rulesWithDefaultsSeedsAllBundledSourcesForFreshAndUpgradedOneRuleAccounts() {
        Map<Long, List<AnimeRule>> rulesByUser = new LinkedHashMap<>();
        Map<Long, Boolean> seededByUser = new LinkedHashMap<>();
        AtomicLong seq = new AtomicLong(100);

        AnimeMapper mapper = mapperProxy((method, args) -> switch (method) {
            case "rules" -> new ArrayList<>(rulesByUser.getOrDefault((Long) args[0], List.of()));
            case "rule" -> {
                long id = (Long) args[0];
                long uid = (Long) args[1];
                yield rulesByUser.getOrDefault(uid, List.of()).stream().filter(r -> r.id == id).findFirst().orElse(null);
            }
            case "insertRule" -> {
                AnimeRule r = (AnimeRule) args[0];
                r.id = seq.incrementAndGet();
                rulesByUser.computeIfAbsent(r.userId, k -> new ArrayList<>()).add(r);
                yield 1;
            }
            case "deleteRule" -> {
                long id = (Long) args[0];
                long uid = (Long) args[1];
                List<AnimeRule> list = rulesByUser.getOrDefault(uid, List.of());
                yield list.removeIf(r -> r.id == id) ? 1 : 0;
            }
            case "animeDefaultsSeeded" -> seededByUser.getOrDefault((Long) args[0], false);
            case "markAnimeDefaultsSeeded" -> {
                seededByUser.put((Long) args[0], true);
                yield 1;
            }
            default -> null;
        });

        AnimeService svc = serviceWithMapper(mapper, new AnimeRuleEngine());
        int bundledCount = AnimeService.bundledDefaultCount();
        assertEquals(6, bundledCount);

        // 1. Upgraded account with 1 pre-existing AGE rule and animeDefaultsSeeded = false
        AnimeRule legacy = new AnimeRule();
        legacy.id = 7L;
        legacy.userId = 101L;
        legacy.name = "AGE";
        legacy.baseUrl = "https://catalog.example.test/";
        legacy.searchUrl = "https://catalog.example.test/search?query=@keyword";
        legacy.searchMode = "xpath";
        legacy.chapterMode = "xpath";
        legacy.enabled = true;
        rulesByUser.put(101L, new ArrayList<>(List.of(legacy)));
        seededByUser.put(101L, false);

        List<AnimeRule> upgraded = svc.rulesWithDefaults(101L);
        if (cn.yingku.config.CleanPreview.class.getResource("/metube-clean-template.flag") != null) {
            assertEquals(List.of(legacy), upgraded);
            assertFalse(seededByUser.get(101L));
            assertTrue(svc.rulesWithDefaults(103L).isEmpty());
            assertEquals(403, assertThrows(AppException.class, () -> svc.restoreDefaults(103L)).status);
            assertTrue(svc.rulesWithDefaults(103L).isEmpty());
            assertFalse(seededByUser.containsKey(103L));
            assertNull(AnimeService.class.getResource("/anime-default-rules/AGE.json"));
            assertNull(AnimeService.class.getResource("/anime-default-rules/DM84.json"));
            return;
        }
        assertEquals(bundledCount, upgraded.size());
        assertTrue(seededByUser.get(101L));
        assertTrue(upgraded.stream().anyMatch(r -> r.id == 7L && "AGE".equals(r.name)));

        // 2. Upgraded account with 1 renamed same-host rule must not duplicate host
        AnimeRule renamed = new AnimeRule();
        renamed.id = 9L;
        renamed.userId = 102L;
        renamed.name = "AGE动漫";
        renamed.baseUrl = "https://catalog.example.test/";
        renamed.searchMode = "xpath";
        renamed.chapterMode = "xpath";
        renamed.enabled = true;
        rulesByUser.put(102L, new ArrayList<>(List.of(renamed)));
        seededByUser.put(102L, false);

        List<AnimeRule> deduped = svc.rulesWithDefaults(102L);
        assertEquals(bundledCount, deduped.size());
        assertEquals(1, deduped.stream().filter(r -> r.baseUrl != null && r.baseUrl.contains("catalog.example.test")).count());

        // 3. Fresh account receives all bundled sources including native CSS DM84, and deletions stay deleted
        List<AnimeRule> fresh = svc.rulesWithDefaults(103L);
        assertEquals(bundledCount, fresh.size());
        AnimeRule dm84 = fresh.stream().filter(r -> "DM84".equals(r.name)).findFirst().orElse(null);
        assertNotNull(dm84);
        assertEquals("css", dm84.searchMode);
        assertEquals("css", dm84.chapterMode);

        for (AnimeRule r : new ArrayList<>(fresh)) svc.deleteRule(103L, r.id);
        assertEquals(0, svc.rulesWithDefaults(103L).size());

        Map<String, Object> restored = svc.restoreDefaults(103L);
        assertEquals(bundledCount, ((List<?>) restored.get("restored")).size());
    }

    @Test
    void discoverAllBalancesMultipleEnabledSourcesWithoutStarvation() throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        try {
            int port = server.getAddress().getPort();
            String base = "http://127.0.0.1:" + port;
            for (int s = 1; s <= 6; s++) {
                final int src = s;
                StringBuilder html = new StringBuilder("<html><body>");
                for (int i = 1; i <= 15; i++) {
                    html.append("<div class='card'><a href='/s").append(src).append("/detail/").append(i).append(".html'>")
                        .append("<img src='/img/").append(src).append("-").append(i).append(".jpg' alt='番剧").append(src).append("-").append(i).append("'>")
                        .append("番剧").append(src).append("-").append(i).append("</a></div>");
                }
                html.append("</body></html>");
                server.createContext("/s" + src + "/", ex -> respond(ex, "text/html", html.toString()));
            }
            server.start();

            List<AnimeRule> sixRules = new ArrayList<>();
            for (int s = 1; s <= 6; s++) {
                AnimeRule r = new AnimeRule();
                r.id = (long) s;
                r.userId = 1L;
                r.name = "源" + s;
                r.searchMode = "auto";
                r.chapterMode = "auto";
                r.baseUrl = base + "/s" + s + "/";
                r.searchUrl = base + "/s" + s + "/search?wd=@keyword";
                r.enabled = true;
                sixRules.add(r);
            }
            AnimeMapper mapper = mapperProxy((method, args) -> "rules".equals(method) ? sixRules : null);
            AnimeService svc = serviceWithMapper(mapper, new AnimeRuleEngine());

            Map<String, Object> result = svc.discoverAll(1L);
            @SuppressWarnings("unchecked")
            List<AnimeSearchItem> items = (List<AnimeSearchItem>) result.get("items");
            @SuppressWarnings("unchecked")
            List<AnimeSourceReport> sources = (List<AnimeSourceReport>) result.get("sources");

            assertEquals(6, sources.size());
            assertEquals(60, items.size());
            for (AnimeSourceReport report : sources) {
                assertTrue(report.ok);
                assertEquals(10, report.count);
                long present = items.stream().filter(it -> report.ruleId == it.ruleId).count();
                assertEquals(10, present);
            }
        } finally {
            server.stop(0);
        }
    }
    @Test
    void episodeContextLoadsOwnerCatalogOnlyWithoutResolver() {
        AnimeEpisode episode = new AnimeEpisode();
        episode.id = 11L; episode.seriesId = 7L;
        AnimeSeries series = new AnimeSeries();
        series.id = 7L; series.userId = 1L;
        List<String> calls = new ArrayList<>();
        AnimeMapper mapper = mapperProxy((method, args) -> {
            calls.add(method);
            return switch (method) {
                case "episode" -> Objects.equals(args[0], 11L) ? episode : null;
                case "seriesById" -> Objects.equals(args[0], 7L) && Objects.equals(args[1], 1L) ? series : null;
                case "episodes" -> {
                    assertEquals(7L, args[0]); assertEquals(1L, args[1]);
                    yield List.of(episode);
                }
                default -> throw new AssertionError("Unexpected mapper call: " + method);
            };
        });
        AnimeService service = serviceWithMapper(mapper, new AnimeRuleEngine());
        Map<String,Object> detail = service.episodeContext(1L, 11L);
        assertSame(series, detail.get("series"));
        assertEquals(List.of(episode), detail.get("episodes"));
        assertEquals(List.of("episode", "seriesById", "episodes"), calls);
        calls.clear();
        assertThrows(AppException.class, () -> service.episodeContext(2L, 11L));
        assertEquals(List.of("episode", "seriesById"), calls);
        calls.clear();
        assertThrows(AppException.class, () -> service.episodeContext(1L, 999L));
        assertEquals(List.of("episode"), calls);
    }
}
