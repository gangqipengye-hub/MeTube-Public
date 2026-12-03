package cn.yingku.anime;

import cn.yingku.exception.AppException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Service;

import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.*;
import java.net.*;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Semaphore;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReadParam;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.ImageOutputStream;

/**
 * Keeps the browser on MeTube's origin while the bytes still come from the
 * user's own source. Tokens are random, scoped to one resolved stream, expire,
 * and only allow hosts that the stream itself references. The proxy never
 * accepts an arbitrary URL from the client.
 */
@Service
public class AnimeStreamService {
    private static final Pattern URI_ATTR = Pattern.compile("URI=\"([^\"]+)\"", Pattern.CASE_INSENSITIVE);
    private final HttpClient client = HttpClient.newBuilder()
            .sslContext(AnimeTls.context())
            .version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(10))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();
    private final Map<String, Session> sessions = new ConcurrentHashMap<>();
    private static final int MAX_COVER_WIDTH = 480;
    private static final int COVER_CACHE_LIMIT = 96;
    private static final long COVER_CACHE_TTL_MS = 30L * 60 * 1000;
    private static final Semaphore COVER_SCALE_PERMITS = new Semaphore(2);
    static { ImageIO.setUseCache(false); }
    private record CachedCover(byte[] bytes, String contentType, long expiresAt) { }
    private final Map<String, CachedCover> coverCache = Collections.synchronizedMap(new LinkedHashMap<>(COVER_CACHE_LIMIT + 1, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, CachedCover> eldest) {
            return size() > COVER_CACHE_LIMIT;
        }
    });
    private final boolean allowPrivateHosts;

    public AnimeStreamService(java.util.Properties settings) {
        this.allowPrivateHosts = Boolean.parseBoolean(settings.getProperty("anime.allow-private-hosts", "false"));
    }

    public static class Session {
        public final String token, masterUrl;
        public final Map<String, String> headers = new LinkedHashMap<>();
        public final Set<String> hosts = new LinkedHashSet<>();
        /** Sliding window: renewed on every segment so a 24-minute episode never dies mid-play. */
        public volatile Instant expires;
        /** Hard ceiling so an abandoned token cannot stay usable forever. */
        public final Instant hardExpires;
        Session(String token, String masterUrl, Map<String, String> headers, Instant expires) {
            this.token = token; this.masterUrl = masterUrl; this.expires = expires;
            this.hardExpires = Instant.now().plus(Duration.ofHours(8));
            if (headers != null) this.headers.putAll(headers);
        }
    }

    public String open(ResolvedStream stream) {
        if (stream == null || stream.url == null || stream.url.isBlank()) throw new AppException(502, "没有可代理的视频地址");
        cleanup();
        byte[] random = new byte[24];
        new java.security.SecureRandom().nextBytes(random);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(random);
        Session session = new Session(token, stream.url, stream.headers, Instant.now().plus(Duration.ofMinutes(30)));
        URI uri;
        try { uri = URI.create(stream.url); } catch (Exception e) { throw new AppException(502, "视频地址不合法"); }
        session.hosts.add(host(uri));
        sessions.put(token, session);
        return token;
    }

    public Session get(String token) {
        Session session = sessions.get(token);
        if (session == null) throw new AppException(404, "播放会话已过期，请重新解析");
        Instant now = Instant.now();
        if (session.expires.isBefore(now) || session.hardExpires.isBefore(now)) {
            sessions.remove(token);
            throw new AppException(404, "播放会话已过期，请重新解析");
        }
        Instant renewed = now.plus(Duration.ofMinutes(30));
        if (renewed.isBefore(session.hardExpires)) session.expires = renewed;
        return session;
    }

    public void proxy(String token, String upstream, HttpServletRequest request, HttpServletResponse response) throws IOException {
        Session session = get(token);
        String target = upstream == null || upstream.isBlank() ? session.masterUrl : upstream;
        URI uri;
        try { uri = URI.create(target); } catch (Exception e) { throw new AppException(400, "播放地址不合法"); }
        try {
            fetch(session, uri, request, response, 0);
        } catch (AppException e) {
            if (!response.isCommitted()) {
                response.setStatus(e.status);
                response.setContentType("text/plain;charset=UTF-8");
                response.getWriter().write(e.getMessage());
            }
        }
    }

    private void fetch(Session session, URI uri, HttpServletRequest request,
                       HttpServletResponse response, int redirect) throws IOException {
        validate(session, uri);
        HttpRequest.Builder builder = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(30));
        builder.header("User-Agent", session.headers.getOrDefault("User-Agent",
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"));
        session.headers.forEach((key, value) -> {
            if (key != null && value != null && !value.isBlank() && !key.equalsIgnoreCase("host")
                    && !key.equalsIgnoreCase("content-length") && !key.equalsIgnoreCase("accept-encoding")
                    && !key.equalsIgnoreCase("range")) {
                try { builder.setHeader(key, value); } catch (Exception ignored) {}
            }
        });
        builder.setHeader("Accept", "*/*");
        builder.setHeader("Accept-Encoding", "identity");
        String range = request.getHeader("Range");
        if (range != null && !range.isBlank()) builder.setHeader("Range", range);
        builder.method(request.getMethod().equals("HEAD") ? "HEAD" : "GET", HttpRequest.BodyPublishers.noBody());

        HttpResponse<InputStream> upstream;
        try { upstream = client.send(builder.build(), HttpResponse.BodyHandlers.ofInputStream()); }
        catch (Exception e) { throw new AppException(502, "源站暂时无法连接"); }

        int status = upstream.statusCode();
        if (status >= 300 && status < 400) {
            String location = upstream.headers().firstValue("location").orElse("");
            try (InputStream ignored = upstream.body()) {}
            if (location.isBlank() || redirect >= 4) throw new AppException(502, "源站重定向异常");
            URI next = uri.resolve(location);
            allow(session, next);
            fetch(session, next, request, response, redirect + 1);
            return;
        }
        if (status >= 400) {
            try (InputStream ignored = upstream.body()) {}
            throw new AppException(status == 416 ? 416 : 502, "源站返回 HTTP " + status);
        }

        String type = upstream.headers().firstValue("content-type").orElse("").toLowerCase(Locale.ROOT);
        String lower = uri.toString().toLowerCase(Locale.ROOT);
        boolean playlist = type.contains("mpegurl") || type.contains("application/vnd.apple")
                || lower.contains(".m3u8") || lower.contains("listres");
        // Disguised playlists: ezdmw-style sources serve #EXTM3U as image/webp.
        // Buffer those mimes and let the body magic, not the header, decide.
        boolean disguisedMime = type.contains("image/webp") || type.contains("octet-stream")
                || type.contains("text/plain");
        if (playlist || disguisedMime) {
            byte[] bytes;
            try (InputStream in = upstream.body()) { bytes = readLimited(in, 8 * 1024 * 1024); }
            String body = new String(bytes, StandardCharsets.UTF_8);
            if (body.startsWith("#EXTM3U")) {
                String rewritten = rewrite(body, uri, session);
                response.setStatus(200);
                response.setContentType("application/vnd.apple.mpegurl;charset=UTF-8");
                response.setHeader("Cache-Control", "no-store");
                response.setContentLength(rewritten.getBytes(StandardCharsets.UTF_8).length);
                if (!request.getMethod().equals("HEAD")) response.getOutputStream().write(rewritten.getBytes(StandardCharsets.UTF_8));
                return;
            }
            if (playlist) {
                throw new AppException(502, "源站没有返回有效的 m3u8 播放列表");
            }
            // Not a playlist after all: pass the buffered bytes through unchanged.
            response.setStatus(status);
            copyHeader(upstream, "content-type", response, "Content-Type");
            copyHeader(upstream, "content-range", response, "Content-Range");
            copyHeader(upstream, "accept-ranges", response, "Accept-Ranges");
            response.setHeader("Cache-Control", "no-store");
            response.setContentLength(bytes.length);
            if (!request.getMethod().equals("HEAD")) response.getOutputStream().write(bytes);
            return;
        }

        response.setStatus(status);
        copyHeader(upstream, "content-type", response, "Content-Type");
        copyHeader(upstream, "content-length", response, "Content-Length");
        copyHeader(upstream, "content-range", response, "Content-Range");
        copyHeader(upstream, "accept-ranges", response, "Accept-Ranges");
        response.setHeader("Cache-Control", "no-store");
        if (request.getMethod().equals("HEAD")) {
            try (InputStream ignored = upstream.body()) {}
            return;
        }
        try (InputStream in = upstream.body(); OutputStream out = response.getOutputStream()) {
            byte[] buffer = new byte[65536];
            int read;
            while ((read = in.read(buffer)) >= 0) {
                out.write(buffer, 0, read);
                out.flush();
            }
        } catch (IOException clientGone) {
            // The browser aborted the range/segment request (level switch, seek,
            // navigation). Closing the upstream body above releases the connection.
        }
    }

    private String rewrite(String body, URI base, Session session) {
        String[] lines = body.split("\\r?\\n", -1);
        StringBuilder out = new StringBuilder(body.length() + 256);
        for (int i = 0; i < lines.length; i++) {
            String line = lines[i];
            if (i > 0) out.append('\n');
            if (line.startsWith("#")) {
                Matcher matcher = URI_ATTR.matcher(line);
                StringBuffer replaced = new StringBuffer();
                while (matcher.find()) {
                    String absolute = base.resolve(matcher.group(1)).toString();
                    allow(session, URI.create(absolute));
                    matcher.appendReplacement(replaced, Matcher.quoteReplacement(
                            "URI=\"" + proxyUrl(session.token, absolute) + "\""));
                }
                matcher.appendTail(replaced);
                out.append(replaced);
            } else if (line.isBlank()) {
                out.append(line);
            } else {
                String absolute = base.resolve(line.trim()).toString();
                allow(session, URI.create(absolute));
                out.append(proxyUrl(session.token, absolute));
            }
        }
        return out.toString();
    }

    private String proxyUrl(String token, String target) {
        return "/yingku/api/anime/stream/" + token + "?u=" + URLEncoder.encode(target, StandardCharsets.UTF_8);
    }

    private void allow(Session session, URI uri) {
        String scheme = uri.getScheme();
        if (scheme == null || (!scheme.equalsIgnoreCase("http") && !scheme.equalsIgnoreCase("https")))
            throw new AppException(400, "只支持 http/https 播放地址");
        String host = host(uri);
        if (host.isBlank()) throw new AppException(400, "播放地址缺少主机名");
        if (!allowPrivateHosts && isPrivateHost(host)) throw new AppException(403, "出于安全考虑，不代理内网地址");
        session.hosts.add(host);
    }

    private void validate(Session session, URI uri) {
        String scheme = uri.getScheme();
        if (scheme == null || (!scheme.equalsIgnoreCase("http") && !scheme.equalsIgnoreCase("https")))
            throw new AppException(400, "只支持 http/https 播放地址");
        String host = host(uri);
        if (host.isBlank()) throw new AppException(400, "播放地址缺少主机名");
        if (!session.hosts.contains(host)) throw new AppException(403, "播放地址不在本次会话允许的范围内");
        if (!allowPrivateHosts && isPrivateHost(host)) throw new AppException(403, "出于安全考虑，不代理内网地址");
    }

    private static String host(URI uri) {
        String host = uri.getHost();
        return host == null ? "" : host.toLowerCase(Locale.ROOT);
    }

    private static boolean isPrivateHost(String host) {
        try {
            if (host.equals("localhost")) return true;
            for (InetAddress address : InetAddress.getAllByName(host)) {
                if (address.isAnyLocalAddress() || address.isLoopbackAddress()
                        || address.isLinkLocalAddress() || address.isSiteLocalAddress()
                        || address.isMulticastAddress()) return true;
            }
        } catch (Exception ignored) {}
        return false;
    }

    private static void copyHeader(HttpResponse<?> upstream, String from, HttpServletResponse response, String to) {
        upstream.headers().firstValue(from).ifPresent(value -> response.setHeader(to, value));
    }

    private static byte[] readLimited(InputStream in, int limit) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int total = 0, read;
        while ((read = in.read(buffer)) >= 0) {
            total += read;
            if (total > limit) throw new IOException("playlist too large");
            out.write(buffer, 0, read);
        }
        return out.toByteArray();
    }

    /** Same-origin cover proxy so remote artwork loads under img-src 'self', downscaling oversized posters cleanly. */
    public void cover(String rawUrl, HttpServletResponse response) throws IOException {
        URI uri;
        try { uri = new URI(rawUrl); } catch (Exception e) { throw new AppException(400, "封面地址无效"); }
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if (!scheme.equals("http") && !scheme.equals("https")) throw new AppException(400, "封面地址无效");
        String host = host(uri);
        if (host.isBlank()) throw new AppException(400, "封面地址无效");
        if (!allowPrivateHosts && isPrivateHost(host)) throw new AppException(403, "出于安全考虑，不代理内网地址");
        CachedCover cached = coverCache.get(rawUrl);
        if (cached != null && cached.expiresAt() > System.currentTimeMillis()) {
            response.setStatus(200);
            response.setContentType(cached.contentType());
            response.setHeader("Cache-Control", "public, max-age=86400");
            response.getOutputStream().write(cached.bytes());
            return;
        }
        HttpRequest request = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(12))
                .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36")
                .header("Accept", "image/avif,image/webp,image/*,*/*;q=0.8")
                .header("Accept-Encoding", "identity").GET().build();
        HttpResponse<InputStream> upstream;
        try { upstream = client.send(request, HttpResponse.BodyHandlers.ofInputStream()); }
        catch (InterruptedException e) { Thread.currentThread().interrupt(); throw new AppException(502, "封面获取中断"); }
        catch (IOException e) { throw new AppException(502, "封面源不可达"); }
        int status = upstream.statusCode();
        String contentType = upstream.headers().firstValue("content-type").orElse("image/jpeg");
        response.setStatus(status);
        response.setHeader("Cache-Control", "public, max-age=86400");
        byte[] rawBytes;
        try (InputStream in = upstream.body()) {
            rawBytes = readLimited(in, 6 * 1024 * 1024);
        } catch (IOException e) {
            if (e.getMessage() != null && e.getMessage().contains("too large")) throw new AppException(502, "封面过大");
            return;
        }
        byte[] outBytes = rawBytes;
        String outType = contentType;
        if (status >= 200 && status < 300 && rawBytes.length > 0) {
            byte[] scaled = downscaleCover(rawBytes);
            if (scaled != null) {
                outBytes = scaled;
                outType = "image/jpeg";
            }
            if (outBytes.length <= 512 * 1024) {
                coverCache.put(rawUrl, new CachedCover(outBytes, outType, System.currentTimeMillis() + COVER_CACHE_TTL_MS));
            }
        }
        response.setContentType(outType);
        try {
            response.getOutputStream().write(outBytes);
        } catch (IOException ignored) { }
    }

    private static byte[] downscaleCover(byte[] raw) {
        boolean acquired = false;
        ImageReader reader = null;
        BufferedImage src = null;
        BufferedImage dst = null;
        try {
            COVER_SCALE_PERMITS.acquire();
            acquired = true;
            try (ImageInputStream iis = ImageIO.createImageInputStream(new ByteArrayInputStream(raw))) {
                if (iis == null) return null;
                Iterator<ImageReader> readers = ImageIO.getImageReaders(iis);
                if (!readers.hasNext()) return null;
                reader = readers.next();
                reader.setInput(iis, true, true);
                int origW = reader.getWidth(0);
                int origH = reader.getHeight(0);
                if (origW <= MAX_COVER_WIDTH || origH <= 0) return null;
                ImageReadParam readParam = reader.getDefaultReadParam();
                int step = Math.max(1, origW / (MAX_COVER_WIDTH * 2));
                if (step > 1) readParam.setSourceSubsampling(step, step, 0, 0);
                src = reader.read(0, readParam);
            }
            if (src == null || src.getWidth() <= MAX_COVER_WIDTH || src.getHeight() <= 0) return null;
            int w = MAX_COVER_WIDTH;
            int h = Math.max(1, (int) Math.round((double) src.getHeight() * w / src.getWidth()));
            dst = new BufferedImage(w, h, BufferedImage.TYPE_INT_RGB);
            Graphics2D g = dst.createGraphics();
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
            g.setColor(java.awt.Color.WHITE);
            g.fillRect(0, 0, w, h);
            g.drawImage(src, 0, 0, w, h, null);
            g.dispose();
            src.flush();
            src = null;
            ByteArrayOutputStream out = new ByteArrayOutputStream(32768);
            Iterator<ImageWriter> writers = ImageIO.getImageWritersByFormatName("jpg");
            if (writers.hasNext()) {
                ImageWriter writer = writers.next();
                try (ImageOutputStream ios = ImageIO.createImageOutputStream(out)) {
                    writer.setOutput(ios);
                    ImageWriteParam param = writer.getDefaultWriteParam();
                    if (param.canWriteCompressed()) {
                        param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
                        param.setCompressionQuality(0.84f);
                    }
                    writer.write(null, new IIOImage(dst, null, null), param);
                } finally {
                    writer.dispose();
                }
                byte[] res = out.toByteArray();
                return res.length > 0 && res.length < raw.length ? res : null;
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (Throwable ignored) {
        } finally {
            if (src != null) src.flush();
            if (dst != null) dst.flush();
            if (reader != null) reader.dispose();
            if (acquired) COVER_SCALE_PERMITS.release();
        }
        return null;
    }

    private void cleanup() {
        Instant now = Instant.now();
        sessions.entrySet().removeIf(entry -> entry.getValue().expires.isBefore(now));
    }
}
