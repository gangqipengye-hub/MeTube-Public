package cn.yingku.anime;

import cn.yingku.entity.AnimeRule;
import cn.yingku.exception.AppException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.WebSocket;
import java.nio.file.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Resolves the final media URL cleanly inside a headless browser with a
 * persistent profile: load the real play page, let the site's own player run,
 * and watch the network for the request that actually carries the video. No
 * visible browser window is ever opened on the user's desktop.
 *
 * <p>Site isolation stays ON. Cross-origin player iframes therefore live in their
 * own targets, so this attaches to child targets through {@code Target.setAutoAttach}
 * and enables Network on each of them; disabling isolation would have changed the
 * browser's security posture just to make sniffing easier.
 *
 * <p>A URL is only accepted as the stream once the response confirms it, because a
 * player page whose query string contains {@code ?url=...index.m3u8} is a document,
 * not a playlist.
 */
@Service
public class EdgeSniffer {
    private static final String DEFAULT_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
            + "(KHTML, like Gecko) Chrome/131.0 Safari/537.36";
    private final ObjectMapper mapper = new ObjectMapper();

    public synchronized ResolvedStream sniff(String pageUrl, AnimeRule rule) {
        Path edge = findBrowser();
        if (edge == null) throw new AppException(502, "未找到 Edge 或 Chrome，暂时无法在站内解析这个源");
        Path profile = persistentProfile();
        Process process = null;
        WebSocket socket = null;
        try {
            Files.createDirectories(profile);
            int port = freePort();
            List<String> command = new ArrayList<>(List.of(
                    edge.toString(),
                    // Headless: sniffing must never pop a visible browser window on the user.
                    "--headless=new",
                    "--disable-gpu",
                    "--disable-dev-shm-usage",
                    "--no-first-run",
                    "--no-default-browser-check",
                    "--disable-extensions",
                    "--mute-audio",
                    "--disable-blink-features=AutomationControlled",
                    "--autoplay-policy=no-user-gesture-required",
                    "--window-position=0,0",
                    "--window-size=1100,720",
                    "--remote-debugging-port=" + port,
                    "--user-data-dir=" + profile,
                    "--profile-directory=Default",
                    "about:blank"));
            process = new ProcessBuilder(command).redirectErrorStream(true)
                    .redirectOutput(profile.resolve("browser.log").toFile()).start();
            String wsUrl = awaitWebSocket(port);
            CdpListener listener = new CdpListener(pageUrl, rule);
            socket = HttpClient.newHttpClient().newWebSocketBuilder()
                    .connectTimeout(Duration.ofSeconds(8))
                    .buildAsync(URI.create(wsUrl), listener)
                    .get(10, TimeUnit.SECONDS);
            listener.attach(socket);
            listener.send(null, "Network.enable", mapper.createObjectNode());
            listener.send(null, "Page.enable", mapper.createObjectNode());
            listener.send(null, "Runtime.enable", mapper.createObjectNode());
            listener.applyIdentity(null);
            // Flat auto-attach: every cross-origin frame reports its own network
            // events on its own session, with site isolation left intact.
            listener.autoAttach(null);
            // Warm up the source origin first so the site's cookies and any
            // clearance tokens exist before the play page loads.
            try {
                ObjectNode warm = mapper.createObjectNode();
                warm.put("url", originOf(pageUrl));
                listener.send(null, "Page.navigate", warm);
                Thread.sleep(3000);
            } catch (Exception ignored) {}
            listener.armed.set(true);
            ObjectNode navigate = mapper.createObjectNode();
            navigate.put("url", pageUrl);
            listener.send(null, "Page.navigate", navigate);
            // Ad pre-roll / "click to enter" pages often sit in front of the player,
            // so nudge repeatedly until the real media request is confirmed.
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(60);
            while (!listener.found.isDone() && System.nanoTime() < deadline) {
                listener.nudge();
                Thread.sleep(2500);
            }
            if (!listener.found.isDone()) {
                throw new AppException(502, "播放页没有发出可确认的视频请求，可以在浏览器中打开播放页");
            }
            ResolvedStream stream = listener.found.get(2, TimeUnit.SECONDS);
            if (stream == null || stream.url == null || stream.url.isBlank()) {
                throw new AppException(502, "页面里没有发现可播放的视频地址，可以在浏览器中打开播放页");
            }
            stream.pageUrl = pageUrl;
            stream.headers.put("User-Agent", listener.userAgent);
            if (rule.referer != null && !rule.referer.isBlank()) {
                stream.headers.put("Referer", rule.referer);
            } else if (stream.sessionId == null
                    && stream.headers.keySet().stream().noneMatch(k -> k.equalsIgnoreCase("referer"))) {
                stream.headers.put("Referer", pageUrl);
            }
            String cookies = listener.cookies(stream.sessionId, stream.url);
            if (cookies.isBlank()) cookies = listener.cookies(stream.sessionId, pageUrl);
            if (cookies.isBlank() && stream.sessionId != null) cookies = listener.cookies(null, pageUrl);
            if (!cookies.isBlank()) stream.headers.put("Cookie", cookies);
            return stream;
        } catch (AppException e) {
            throw e;
        } catch (Exception e) {
            throw new AppException(502, "视频地址解析失败：" + shortMessage(e));
        } finally {
            if (socket != null) try { socket.sendClose(WebSocket.NORMAL_CLOSURE, "done").get(1, TimeUnit.SECONDS); } catch (Exception ignored) {}
            if (process != null) {
                process.descendants().forEach(ProcessHandle::destroyForcibly);
                process.destroyForcibly();
            }
        }
    }

    private static String originOf(String url) {
        try {
            URI uri = URI.create(url);
            return uri.getScheme() + "://" + uri.getHost() + (uri.getPort() > 0 ? ":" + uri.getPort() : "") + "/";
        } catch (Exception e) {
            return url;
        }
    }

    private Path persistentProfile() {
        return profileRoot().resolve("profile");
    }

    private String awaitWebSocket(int port) throws Exception {
        HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
        for (int i = 0; i < 70; i++) {
            try {
                HttpResponse<String> response = client.send(
                        HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/json/list"))
                                .timeout(Duration.ofSeconds(2)).GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                if (response.statusCode() == 200) {
                    JsonNode list = mapper.readTree(response.body());
                    for (JsonNode item : list) {
                        if ("page".equals(item.path("type").asText()) && item.path("webSocketDebuggerUrl").asText("").startsWith("ws")) {
                            return item.path("webSocketDebuggerUrl").asText();
                        }
                    }
                }
            } catch (Exception ignored) {}
            Thread.sleep(120);
        }
        throw new AppException(502, "无头浏览器没有启动成功，请确认 Edge 可用");
    }

    private Path findBrowser() {
        String local = System.getenv("LOCALAPPDATA");
        String pf = System.getenv("PROGRAMFILES");
        String pf86 = System.getenv("PROGRAMFILES(X86)");
        List<Path> candidates = new ArrayList<>();
        if (pf86 != null) candidates.add(Path.of(pf86, "Microsoft/Edge/Application/msedge.exe"));
        if (pf != null) candidates.add(Path.of(pf, "Microsoft/Edge/Application/msedge.exe"));
        if (local != null) candidates.add(Path.of(local, "Microsoft/Edge/Application/msedge.exe"));
        if (pf != null) candidates.add(Path.of(pf, "Google/Chrome/Application/chrome.exe"));
        if (pf86 != null) candidates.add(Path.of(pf86, "Google/Chrome/Application/chrome.exe"));
        if (local != null) candidates.add(Path.of(local, "Google/Chrome/Application/chrome.exe"));
        for (Path candidate : candidates) if (Files.isRegularFile(candidate)) return candidate;
        return null;
    }

    private Path profileRoot() {
        String local = System.getenv("LOCALAPPDATA");
        if (local != null && !local.isBlank()) return Path.of(local, "MeTube", "data", "anime-browser");
        return Path.of(System.getProperty("java.io.tmpdir"), "MeTube", "anime-browser");
    }

    private static int freePort() throws IOException {
        try (ServerSocket socket = new ServerSocket(0, 0, InetAddress.getLoopbackAddress())) {
            return socket.getLocalPort();
        }
    }

    private static String shortMessage(Throwable error) {
        String message = error.getMessage();
        if (message == null || message.isBlank()) return error.getClass().getSimpleName();
        return message.length() > 180 ? message.substring(0, 180) : message;
    }

    /** A media-looking request that still waits for its response to be confirmed. */
    private static final class Candidate {
        final String url, sessionId, kind;
        final JsonNode headers;
        Candidate(String url, String sessionId, String kind, JsonNode headers) {
            this.url = url; this.sessionId = sessionId; this.kind = kind; this.headers = headers;
        }
    }

    private class CdpListener implements WebSocket.Listener {
        private final ObjectMapper json = mapper;
        private final StringBuilder buffer = new StringBuilder();
        private final AtomicLong ids = new AtomicLong();
        private final Map<Long, CompletableFuture<JsonNode>> pending = new ConcurrentHashMap<>();
        private final Map<String, JsonNode> requestHeaders = new ConcurrentHashMap<>();
        private final Map<String, Candidate> candidates = new ConcurrentHashMap<>();
        private final Set<String> sessions = ConcurrentHashMap.newKeySet();
        final CompletableFuture<ResolvedStream> found = new CompletableFuture<>();
        final AtomicBoolean armed = new AtomicBoolean();
        private final AtomicBoolean fallbackScheduled = new AtomicBoolean();
        private volatile WebSocket socket;
        private final String pageUrl;
        private final AnimeRule rule;
        final String userAgent;

        CdpListener(String pageUrl, AnimeRule rule) {
            this.pageUrl = pageUrl;
            this.rule = rule;
            this.userAgent = rule.userAgent == null || rule.userAgent.isBlank() ? DEFAULT_UA : rule.userAgent;
        }

        void attach(WebSocket socket) { this.socket = socket; }

        void applyIdentity(String sessionId) {
            ObjectNode ua = json.createObjectNode();
            ua.put("userAgent", userAgent);
            send(sessionId, "Network.setUserAgentOverride", ua);
            if (rule.referer != null && !rule.referer.isBlank()) {
                ObjectNode headers = json.createObjectNode();
                headers.put("Referer", rule.referer);
                send(sessionId, "Network.setExtraHTTPHeaders", headers);
            }
        }

        void autoAttach(String sessionId) {
            ObjectNode params = json.createObjectNode();
            params.put("autoAttach", true);
            params.put("waitForDebuggerOnStart", false);
            params.put("flatten", true);
            send(sessionId, "Target.setAutoAttach", params);
        }

        CompletableFuture<JsonNode> send(String sessionId, String method, JsonNode params) {
            long id = ids.incrementAndGet();
            ObjectNode command = json.createObjectNode();
            command.put("id", id); command.put("method", method);
            if (sessionId != null && !sessionId.isBlank()) command.put("sessionId", sessionId);
            if (params != null) command.set("params", params);
            CompletableFuture<JsonNode> result = new CompletableFuture<>();
            pending.put(id, result);
            if (socket == null) {
                result.completeExceptionally(new IllegalStateException("CDP socket is not ready"));
                return result;
            }
            socket.sendText(command.toString(), true).exceptionally(error -> {
                pending.remove(id); result.completeExceptionally(error); return null;
            });
            return result;
        }

        @Override public void onOpen(WebSocket webSocket) { this.socket = webSocket; webSocket.request(1); }

        @Override public java.util.concurrent.CompletionStage<?> onText(WebSocket webSocket, CharSequence data, boolean last) {
            buffer.append(data);
            if (last) {
                String message = buffer.toString();
                buffer.setLength(0);
                try { handle(json.readTree(message)); } catch (Exception ignored) {}
            }
            webSocket.request(1);
            return null;
        }

        @Override public void onError(WebSocket webSocket, Throwable error) {
            if (!found.isDone()) found.completeExceptionally(error);
        }

        private void handle(JsonNode message) {
            if (message.has("id")) {
                CompletableFuture<JsonNode> future = pending.remove(message.path("id").asLong());
                if (future != null) future.complete(message);
                return;
            }
            String method = message.path("method").asText("");
            JsonNode params = message.path("params");
            String sessionId = message.path("sessionId").asText(null);
            if (method.equals("Target.attachedToTarget")) {
                String child = params.path("sessionId").asText("");
                if (!child.isBlank()) {
                    sessions.add(child);
                    send(child, "Network.enable", json.createObjectNode());
                    send(child, "Runtime.enable", json.createObjectNode());
                    applyIdentity(child);
                    autoAttach(child);
                }
                return;
            }
            if (method.equals("Target.detachedFromTarget")) {
                sessions.remove(params.path("sessionId").asText(""));
                return;
            }
            if (method.equals("Network.requestWillBeSent")) {
                String requestId = params.path("requestId").asText("");
                JsonNode headers = params.path("request").path("headers");
                String key = (sessionId == null ? "" : sessionId) + '|' + requestId;
                if (!requestId.isBlank() && headers.isObject()) requestHeaders.put(key, headers);
                String url = params.path("request").path("url").asText("");
                String type = params.path("type").asText("");
                String kind = mediaKindByPath(url, type);
                if (kind != null) {
                    candidates.put(key, new Candidate(url, sessionId, kind, headers));
                    scheduleFallback();
                }
            } else if (method.equals("Network.responseReceived")) {
                String requestId = params.path("requestId").asText("");
                String key = (sessionId == null ? "" : sessionId) + '|' + requestId;
                JsonNode response = params.path("response");
                String url = response.path("url").asText("");
                String mime = response.path("mimeType").asText("").toLowerCase(Locale.ROOT);
                String type = params.path("type").asText("");
                int status = response.path("status").asInt(0);
                JsonNode headers = requestHeaders.getOrDefault(key, mapper.createObjectNode());
                Candidate candidate = candidates.get(key);
                String kind = null;
                if (mime.contains("mpegurl") || mime.contains("m3u8")) kind = "hls";
                else if (mime.contains("video/mp4")) kind = "mp4";
                else if (candidate != null && status >= 200 && status < 300
                        && !mime.contains("text/html") && !mime.contains("application/json")) kind = candidate.kind;
                if (kind == null && status >= 200 && status < 300
                        && !mime.contains("text/html") && !mime.contains("application/json")
                        && MEDIA_TYPES.contains(type)) {
                    // Some sources serve #EXTM3U playlists with an image/webp content type:
                    // trust the body magic, never the extension or the mime.
                    confirmByBody(requestId, url, headers, sessionId);
                    return;
                }
                if (kind == null) return;
                if (status >= 400) return;
                complete(url, kind, headers, sessionId);
            }
        }

        private static final Set<String> MEDIA_TYPES = Set.of("Media", "XHR", "Fetch", "Other");

        private void confirmByBody(String requestId, String url, JsonNode headers, String sessionId) {
            ObjectNode params = json.createObjectNode();
            params.put("requestId", requestId);
            send(sessionId, "Network.getResponseBody", params).thenAccept(response -> {
                try {
                    String body = response.path("result").path("body").asText("");
                    if (body.isBlank()) return;
                    byte[] bytes = response.path("result").path("base64Encoded").asBoolean(false)
                            ? Base64.getDecoder().decode(body)
                            : body.getBytes(java.nio.charset.StandardCharsets.UTF_8);
                    if (bytes.length < 8) return;
                    String head = new String(bytes, 0, Math.min(bytes.length, 64), java.nio.charset.StandardCharsets.UTF_8).trim();
                    if (head.startsWith("#EXTM3U")) complete(url, "hls", headers, sessionId);
                    else if (bytes[4] == 'f' && bytes[5] == 't' && bytes[6] == 'y' && bytes[7] == 'p') complete(url, "mp4", headers, sessionId);
                } catch (Exception ignored) {}
            }).exceptionally(error -> null);
        }

        /** Path-only check; documents and iframes are never the stream itself. */
        private String mediaKindByPath(String url, String resourceType) {
            if (!armed.get()) return null;
            if (url == null || url.isBlank() || !(url.startsWith("http://") || url.startsWith("https://"))) return null;
            if ("Document".equalsIgnoreCase(resourceType) || "IFrame".equalsIgnoreCase(resourceType)) return null;
            String path = AnimeResolver.pathOf(url);
            if (path.endsWith(".m3u8")) return "hls";
            if (path.endsWith(".mp4")) return "mp4";
            return null;
        }

        /** If a media request never reports a response, still try the best candidate. */
        private void scheduleFallback() {
            if (!fallbackScheduled.compareAndSet(false, true)) return;
            CompletableFuture.delayedExecutor(8, TimeUnit.SECONDS).execute(() -> {
                if (found.isDone()) return;
                Candidate hls = null, mp4 = null;
                for (Candidate candidate : candidates.values()) {
                    if (candidate.kind.equals("hls") && hls == null) hls = candidate;
                    if (candidate.kind.equals("mp4") && mp4 == null) mp4 = candidate;
                }
                Candidate chosen = hls != null ? hls : mp4;
                if (chosen != null) complete(chosen.url, chosen.kind, chosen.headers, chosen.sessionId);
            });
        }

        private void complete(String url, String kind, JsonNode headers, String sessionId) {
            if (found.isDone()) return;
            Map<String, String> map = new LinkedHashMap<>();
            if (headers != null && headers.isObject()) {
                headers.fields().forEachRemaining(entry -> {
                    String key = entry.getKey();
                    if (key != null && !key.startsWith(":") && !key.equalsIgnoreCase("host")
                            && !key.equalsIgnoreCase("content-length") && !key.equalsIgnoreCase("range")) {
                        map.put(key, entry.getValue().asText(""));
                    }
                });
            }
            ResolvedStream stream = new ResolvedStream(url, kind, pageUrl, map);
            stream.sessionId = sessionId;
            found.complete(stream);
        }

        void nudge() {
            String script = "(()=>{try{document.querySelectorAll('video').forEach(v=>{v.muted=true;const p=v.play();if(p&&p.catch)p.catch(()=>{});});"
                    + "const s=['.dplayer-video','.prism-player','#playleft','.play-btn','.vjs-big-play-button','.dplayer-play-icon','button[title=\"播放\"]'];"
                    + "for(const q of s){const e=document.querySelector(q);if(e&&e.click){e.click();break;}}"
                    + "const words=['立即播放','继续播放','进入播放','跳过广告','跳过','播放'];"
                    + "for(const w of words){for(const e of document.querySelectorAll('button,a,span,div')){"
                    + "if(e.children.length===0&&e.textContent.trim()===w){e.click();return;}}}"
                    + "}catch(e){}})()";
            nudgeSession(null, script);
            for (String session : sessions) nudgeSession(session, script);
        }

        private void nudgeSession(String sessionId, String script) {
            try {
                ObjectNode params = mapper.createObjectNode();
                params.put("expression", script);
                params.put("userGesture", true);
                send(sessionId, "Runtime.evaluate", params);
            } catch (Exception ignored) {}
        }

        String cookies(String sessionId, String url) {
            try {
                ObjectNode params = mapper.createObjectNode();
                params.putArray("urls").add(url);
                JsonNode response = send(sessionId, "Network.getCookies", params).get(3, TimeUnit.SECONDS);
                JsonNode cookies = response.path("result").path("cookies");
                StringBuilder out = new StringBuilder();
                if (cookies.isArray()) {
                    for (JsonNode cookie : cookies) {
                        if (out.length() > 0) out.append("; ");
                        out.append(cookie.path("name").asText("")).append('=').append(cookie.path("value").asText(""));
                    }
                }
                return out.toString();
            } catch (Exception e) {
                return "";
            }
        }
    }
}
