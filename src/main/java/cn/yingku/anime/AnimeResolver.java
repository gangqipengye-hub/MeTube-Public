package cn.yingku.anime;

import cn.yingku.entity.AnimeEpisode;
import cn.yingku.entity.AnimeRule;
import cn.yingku.exception.AppException;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
public class AnimeResolver {
    private static final Pattern MEDIA = Pattern.compile(
            "(?i)https?://[^\\s\"'<>\\\\)]+?\\.(?:m3u8|mp4)(?:\\?[^\\s\"'<>\\\\)]*)?");
    private static final Pattern IFRAME = Pattern.compile(
            "(?i)<iframe[^>]+src\\s*=\\s*[\"']([^\"']+)[\"']");
    private static final Pattern VIDEO_SRC = Pattern.compile(
            "(?i)<(?:video|source)[^>]+src\\s*=\\s*[\"']([^\"']+)[\"']");
    private static final Pattern LISTRES = Pattern.compile(
            "(?i)[\"']((?:https?:)?//[^\\s\"'<>]+?listres[^\\s\"'<>]*)[\"']");
    private final AnimeRuleEngine engine;
    private final EdgeSniffer sniffer;
    private final HttpClient probe = HttpClient.newBuilder()
            .version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(8))
            .followRedirects(HttpClient.Redirect.NEVER)
            .sslContext(AnimeTls.context())
            .build();
    private final HttpClient probeFollow = HttpClient.newBuilder()
            .version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(8))
            .followRedirects(HttpClient.Redirect.NORMAL)
            .sslContext(AnimeTls.context())
            .build();

    public AnimeResolver(AnimeRuleEngine engine, EdgeSniffer sniffer) {
        this.engine = engine;
        this.sniffer = sniffer;
    }

    public ResolvedStream resolve(AnimeEpisode episode, AnimeRule rule) {
        String page = episode.pageUrl == null ? "" : episode.pageUrl.trim();
        if (page.isBlank()) throw new AppException(400, "这一集没有播放页地址");
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("User-Agent", rule.userAgent == null || rule.userAgent.isBlank()
                ? "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
                : rule.userAgent);
        headers.put("Referer", rule.referer == null || rule.referer.isBlank() ? page : rule.referer);

        if (isMedia(page)) return new ResolvedStream(page, kindOf(page), page, headers);

        String html = "";
        try { html = engine.page(rule, page); } catch (Exception ignored) {}
        List<String> links = mediaLinks(html, page);
        if (!links.isEmpty()) {
            String chosen = links.get(0);
            // Many sources embed the mp4 but protect the CDN with a cookie that only
            // the browser holds. A bare HTTP probe returning 401/403 means "don't
            // hand this URL to the proxy", not "this page has no video".
            if (reachable(chosen, headers)) {
                return new ResolvedStream(chosen, kindOf(chosen), page, headers);
            }
        }
        // AGE-style sites put the player in a cross-origin iframe whose own HTML
        // carries the real playlist; following it over HTTP avoids driving a
        // browser for every episode.
        for (String frame : iframeSources(html, page)) {
            try {
                String frameHtml = engine.page(rule, frame);
                List<String> frameLinks = mediaLinks(frameHtml, frame);
                if (!frameLinks.isEmpty()) {
                    String chosen = frameLinks.get(0);
                    if (reachable(chosen, headers)) {
                        return new ResolvedStream(chosen, kindOf(chosen), page, headers);
                    }
                }
                ResolvedStream framed = confirmedDisguised(disguisedLinks(frameHtml, frame), headers, page);
                if (framed != null) return framed;
            } catch (Exception ignored) {}
        }
        // ezdmw-style players hide the playlist behind a .webp / listres URL whose
        // mime says image but whose body is #EXTM3U; extensions cannot be trusted.
        ResolvedStream disguised = confirmedDisguised(disguisedLinks(html, page), headers, page);
        if (disguised != null) return disguised;
        return sniffer.sniff(page, rule);
    }

    /** Video/source src attributes and listres-style player URLs, deduped in order. */
    static List<String> disguisedLinks(String html, String page) {
        if (html == null || html.isBlank()) return List.of();
        LinkedHashSet<String> out = new LinkedHashSet<>();
        for (Pattern pattern : new Pattern[]{VIDEO_SRC, LISTRES}) {
            Matcher matcher = pattern.matcher(html);
            while (matcher.find()) {
                try {
                    String value = matcher.group(1).replace("&amp;", "&");
                    URI resolved = URI.create(page).resolve(value);
                    String url = resolved.toASCIIString();
                    if (url.startsWith("http://") || url.startsWith("https://")) out.add(url);
                } catch (Exception ignored) {}
            }
        }
        return new ArrayList<>(out);
    }

    private ResolvedStream confirmedDisguised(List<String> urls, Map<String, String> headers, String page) {
        for (String url : urls) {
            String kind = probeKind(url, headers);
            if (kind != null) return new ResolvedStream(url, kind, page, headers);
        }
        return null;
    }

    /**
     * Content magic, not extension or mime: a ranged GET whose first bytes are
     * {@code #EXTM3U} is an HLS playlist even when served as image/webp, and an
     * {@code ftyp} box at offset 4 is an mp4 even when served as octet-stream.
     */
    private String probeKind(String url, Map<String, String> headers) {
        try {
            HttpRequest.Builder get = HttpRequest.newBuilder(URI.create(url))
                    .timeout(Duration.ofSeconds(10))
                    .header("Range", "bytes=0-1023").GET();
            headers.forEach((k, v) -> { if (v != null && !v.isBlank()) get.header(k, v); });
            HttpResponse<byte[]> res = probeFollow.send(get.build(), HttpResponse.BodyHandlers.ofByteArray());
            if (res.statusCode() < 200 || res.statusCode() >= 400) return null;
            byte[] body = res.body();
            if (body == null || body.length < 8) return null;
            String head = new String(body, 0, Math.min(body.length, 64), java.nio.charset.StandardCharsets.UTF_8).trim();
            if (head.startsWith("#EXTM3U")) return "hls";
            if (body.length > 8 && body[4] == 'f' && body[5] == 't' && body[6] == 'y' && body[7] == 'p') return "mp4";
            return null;
        } catch (Exception e) {
            return null;
        }
    }

    static List<String> iframeSources(String html, String page) {
        if (html == null || html.isBlank()) return List.of();
        LinkedHashSet<String> out = new LinkedHashSet<>();
        Matcher matcher = IFRAME.matcher(html);
        while (matcher.find()) {
            try {
                URI resolved = URI.create(page).resolve(matcher.group(1).replace("&amp;", "&"));
                out.add(resolved.toASCIIString());
            } catch (Exception ignored) {}
        }
        return new ArrayList<>(out);
    }

    /** HEAD first, then a 1KB ranged GET for CDNs that refuse HEAD. */
    private boolean reachable(String url, Map<String, String> headers) {
        try {
            HttpRequest.Builder head = HttpRequest.newBuilder(URI.create(url))
                    .timeout(Duration.ofSeconds(10)).method("HEAD", HttpRequest.BodyPublishers.noBody());
            headers.forEach((k, v) -> { if (v != null && !v.isBlank()) head.header(k, v); });
            HttpResponse<Void> res = probe.send(head.build(), HttpResponse.BodyHandlers.discarding());
            if (res.statusCode() == 405) {
                HttpRequest.Builder get = HttpRequest.newBuilder(URI.create(url))
                        .timeout(Duration.ofSeconds(10))
                        .header("Range", "bytes=0-1023").GET();
                headers.forEach((k, v) -> { if (v != null && !v.isBlank()) get.header(k, v); });
                HttpResponse<Void> ranged = probe.send(get.build(), HttpResponse.BodyHandlers.discarding());
                return ranged.statusCode() >= 200 && ranged.statusCode() < 400;
            }
            return res.statusCode() >= 200 && res.statusCode() < 400;
        } catch (Exception e) {
            return false;
        }
    }

    static boolean isMedia(String url) {
        String path = pathOf(url);
        return path.endsWith(".m3u8") || path.endsWith(".mp4");
    }

    static String kindOf(String url) {
        return pathOf(url).endsWith(".m3u8") ? "hls" : "mp4";
    }

    /**
     * Only the path decides. A player page such as
     * {@code https://player.example/?url=https://cdn/.../index.m3u8} merely carries
     * a media address in its query string; treating it as a direct stream is what
     * made the proxy fetch an HTML document and report "no valid m3u8".
     */
    static String pathOf(String url) {
        if (url == null) return "";
        String value = url.trim().toLowerCase(Locale.ROOT);
        int hash = value.indexOf('#');
        if (hash >= 0) value = value.substring(0, hash);
        int query = value.indexOf('?');
        if (query >= 0) value = value.substring(0, query);
        return value;
    }

    static List<String> mediaLinks(String html, String page) {
        if (html == null || html.isBlank()) return List.of();
        String cleaned = decodeEscapes(html.replace("\\/", "/"));
        LinkedHashSet<String> hls = new LinkedHashSet<>();
        LinkedHashSet<String> mp4 = new LinkedHashSet<>();
        Matcher matcher = MEDIA.matcher(cleaned);
        while (matcher.find()) {
            String value = matcher.group();
            if (value.isBlank()) continue;
            try {
                URI resolved = URI.create(page).resolve(value);
                String url = resolved.toASCIIString();
                if (!isMedia(url)) continue;
                if (kindOf(url).equals("hls")) hls.add(url); else mp4.add(url);
            } catch (Exception ignored) {}
        }
        List<String> ordered = new ArrayList<>(hls);
        ordered.addAll(mp4);
        return ordered;
    }

    /**
     * Source pages often embed the media address inside a JSON blob, where Chinese
     * path segments arrive as JSON unicode escapes. Left encoded, the regex
     * finds a URL full of backslashes and throws it away, so a perfectly good HLS
     * playlist falls through to the slow browser sniffer.
     */
    static String decodeEscapes(String value) {
        Matcher matcher = java.util.regex.Pattern.compile("\\\\" + "u([0-9a-fA-F]{4})").matcher(value);
        StringBuffer out = new StringBuffer();
        while (matcher.find()) {
            matcher.appendReplacement(out, Matcher.quoteReplacement(
                    String.valueOf((char) Integer.parseInt(matcher.group(1), 16))));
        }
        matcher.appendTail(out);
        return out.toString();
    }
}
