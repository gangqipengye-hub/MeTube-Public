package cn.yingku.anime;

/**
 * Per-source outcome of an aggregated search/discover run. Aggregation keeps
 * going when one source fails, but the failure is reported instead of silently
 * turning into an empty list, so a blank wall can be told apart from a timeout.
 */
public class AnimeSourceReport {
    public long ruleId;
    public String ruleName;
    public boolean ok;
    public int count;
    public long elapsedMs;
    public String stage;
    public String error;

    public AnimeSourceReport(long ruleId, String ruleName) {
        this.ruleId = ruleId;
        this.ruleName = ruleName;
    }

    static String describe(Exception e) {
        if (e instanceof java.net.http.HttpTimeoutException || e instanceof java.util.concurrent.TimeoutException)
            return "源站超时";
        if (e instanceof java.net.ConnectException) return "连不上源站";
        if (e instanceof javax.net.ssl.SSLException) return "源站证书校验失败";
        if (e instanceof java.nio.channels.UnresolvedAddressException) return "域名解析失败";
        String message = e.getMessage();
        if (message == null || message.isBlank()) return e.getClass().getSimpleName();
        return message.length() > 200 ? message.substring(0, 200) : message;
    }
}