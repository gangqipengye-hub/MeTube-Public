package cn.yingku;

import cn.yingku.config.WebInitializer;
import jakarta.servlet.Filter;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletRequest;
import jakarta.servlet.ServletResponse;
import java.io.IOException;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import static org.junit.jupiter.api.Assertions.*;

class OnlineMusicHeadersTests {
    @Test void musicDocumentAllowsAudiusAtRootAndUnderAContextPath() throws Exception {
        for (String context : List.of("", "/yingku")) {
            var request = request(context, "/static/online-music.html");
            var response = new MockHttpServletResponse();
            var reached = new boolean[1];
            new WebInitializer.HeadersFilter().doFilter(request, response, (req, res) -> reached[0] = true);

            assertTrue(reached[0]);
            String policy = response.getHeader("Content-Security-Policy");
            assertNotNull(policy);
            assertTrue(policy.contains("connect-src 'self' https://api.audius.co;"));
            assertTrue(policy.contains("media-src https:;"));
            assertTrue(policy.contains("img-src 'self' https:;"));
            assertTrue(policy.contains("script-src 'self';"));
            assertFalse(policy.contains("'unsafe-inline'"));
            assertEquals("no-referrer", response.getHeader("Referrer-Policy"));
            assertEquals("no-cache", response.getHeader("Cache-Control"));
        }
    }

    @Test void otherPagesAndLookalikePathsKeepTheLocalOnlyPolicy() throws Exception {
        for (String context : List.of("", "/yingku")) {
            for (String path : List.of("/", "/static/index.html", "/api/auth/me",
                    "/static/js/online-music.js", "/static/online-music.html.bak",
                    "/static/online-music.html/extra", "/other/static/online-music.html")) {
                var response = new MockHttpServletResponse();
                new WebInitializer.HeadersFilter().doFilter(request(context, path), response, (req, res) -> {});

                String policy = response.getHeader("Content-Security-Policy");
                assertNotNull(policy);
                assertTrue(policy.contains("media-src 'self' blob:;"), context + path);
                assertFalse(policy.contains("https:"), context + path);
                assertEquals("same-origin", response.getHeader("Referrer-Policy"));
                if (path.startsWith("/api/")) assertEquals("no-store", response.getHeader("Cache-Control"));
            }
        }
    }

    @Test void registeredFiltersStillBlockBundledAudioAndPassTheMusicPageInCleanMode() throws Exception {
        String previous = System.getProperty("yingku.cleanMode");
        try {
            System.setProperty("yingku.cleanMode", "true");
            Filter[] filters = new InspectableInitializer().filters();
            var blocked = new MockHttpServletResponse();
            var reached = new boolean[1];
            run(filters, 0, request("/yingku", "/static/audio/login-bgm.mp3"), blocked, reached);
            assertFalse(reached[0], "the registered clean filter must block bundled audio");
            assertEquals(404, blocked.getStatus());
            assertEquals("no-store", blocked.getHeader("Cache-Control"));
            assertEquals("nosniff", blocked.getHeader("X-Content-Type-Options"));

            var allowed = new MockHttpServletResponse();
            run(filters, 0, request("/yingku", "/static/online-music.html"), allowed, reached);
            assertTrue(reached[0], "the opt-in music document must reach the application");
            assertEquals("no-referrer", allowed.getHeader("Referrer-Policy"));
            assertTrue(allowed.getHeader("Content-Security-Policy").contains("https://api.audius.co"));
        } finally {
            if (previous == null) System.clearProperty("yingku.cleanMode");
            else System.setProperty("yingku.cleanMode", previous);
        }
    }

    private static MockHttpServletRequest request(String context, String path) {
        var request = new MockHttpServletRequest("GET", context + path);
        request.setContextPath(context);
        request.setServletPath(path);
        return request;
    }

    private static void run(Filter[] filters, int index, ServletRequest request,
                            ServletResponse response, boolean[] reached) throws IOException, ServletException {
        if (index == filters.length) { reached[0] = true; return; }
        filters[index].doFilter(request, response,
                (req, res) -> run(filters, index + 1, req, res, reached));
    }

    private static final class InspectableInitializer extends WebInitializer {
        Filter[] filters() { return getServletFilters(); }
    }
}
