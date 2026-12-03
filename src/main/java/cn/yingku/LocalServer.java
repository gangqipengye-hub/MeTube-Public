package cn.yingku;

import org.apache.catalina.startup.Tomcat;
import java.nio.file.Path;
import cn.yingku.config.WebInitializer;

/** Local convenience launcher; yingku.war can also be deployed in external Tomcat 10.1. */
public class LocalServer {
    static int resolvePort(String configured) {
        if (configured == null || configured.isBlank()) return 8080;
        final int port;
        try { port = Integer.parseInt(configured.trim()); }
        catch (NumberFormatException invalid) { throw new IllegalArgumentException("yingku.port must be an integer from 1 to 65535", invalid); }
        if (port < 1 || port > 65535) throw new IllegalArgumentException("yingku.port must be an integer from 1 to 65535");
        return port;
    }

    static String startupDiagnostic(Throwable failure) {
        String message = failure == null ? "unknown startup failure" : failure.getMessage();
        String detail = message == null || message.isBlank() ? (failure == null ? "unknown startup failure" : failure.getClass().getSimpleName()) : message;
        String lower = detail.toLowerCase(java.util.Locale.ROOT);
        if (lower.contains("address already in use") || lower.contains("bind failed") || lower.contains("cannot assign requested address"))
            return "Local web server port is unavailable. Check whether another application owns the configured loopback port. " + detail;
        if (lower.contains("application.properties") || lower.contains("configuration") || lower.contains("properties"))
            return "Local web server configuration could not be loaded. Check application.properties and the .local setup files. " + detail;
        return "Local web server initialization failed. Check JDK/Tomcat compatibility, webapp resources and .local/tomcat logs. " + detail;
    }

    public static void main(String[] args) throws Exception {
        int port;
        try { port = resolvePort(System.getProperty("yingku.port")); }
        catch (IllegalArgumentException invalid) {
            System.err.println("MeTube startup configuration error: " + invalid.getMessage());
            throw invalid;
        }
        var tomcat = new Tomcat();
        tomcat.setBaseDir(".local/tomcat");
        tomcat.setPort(port);
        tomcat.getConnector().setProperty("address", "127.0.0.1");
        tomcat.getConnector().setMaxPostSize(1084227584);
        var ctx = tomcat.addWebapp("/yingku", Path.of("src/main/webapp").toAbsolutePath().toString());
        ctx.setParentClassLoader(LocalServer.class.getClassLoader());
        ctx.setCookieProcessor(new org.apache.tomcat.util.http.Rfc6265CookieProcessor());
        ((org.apache.tomcat.util.http.Rfc6265CookieProcessor) ctx.getCookieProcessor()).setSameSiteCookies("lax");
        String instance = System.getProperty("yingku.source.instance", "");
        if (instance.matches("[a-f0-9]{32}")) {
            ctx.getPipeline().addValve(new org.apache.catalina.valves.ValveBase() {
                @Override public void invoke(org.apache.catalina.connector.Request request, org.apache.catalina.connector.Response response)
                        throws java.io.IOException, jakarta.servlet.ServletException {
                    if ("/yingku/api/auth/me".equals(request.getRequestURI())) response.setHeader("X-MeTube-Source-Instance", instance);
                    getNext().invoke(request, response);
                }
            });
        }
        Runtime.getRuntime().addShutdownHook(new Thread(() -> { try { tomcat.stop(); tomcat.destroy(); } catch (Exception ignored) { } }));
        try {
            tomcat.start();
        } catch (Exception failure) {
            System.err.println("MeTube startup failed on 127.0.0.1:" + port + ": " + startupDiagnostic(failure));
            try { tomcat.destroy(); } catch (Exception cleanup) {
                System.err.println("MeTube startup cleanup also failed: " + cleanup.getClass().getSimpleName());
            }
            throw failure;
        }
        if (instance.matches("[a-f0-9]{32}")) {
            Path stop = Path.of(".local", "server-stop-" + instance + ".request");
            Thread watcher = new Thread(() -> {
                try {
                    while (!Thread.currentThread().isInterrupted()) {
                        if (SourceStopRequest.matches(stop, instance)) System.exit(0);
                        Thread.sleep(250);
                    }
                } catch (InterruptedException stopped) { Thread.currentThread().interrupt(); }
                catch (java.io.IOException unreadable) { System.err.println("Source stop request could not be read; no shutdown was requested."); }
            }, "metube-source-stop");
            watcher.setDaemon(true);
            watcher.start();
        }
        System.out.println("METUBE_READY http://127.0.0.1:" + port + "/yingku/");
        tomcat.getServer().await();
    }
}
