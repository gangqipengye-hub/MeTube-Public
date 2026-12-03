package cn.yingku.anime;

import java.util.LinkedHashMap;
import java.util.Map;

public class ResolvedStream {
    public String url, kind, pageUrl;
    /** CDP session that saw the media request; cookies must be read from that frame. */
    public String sessionId;
    public Map<String, String> headers = new LinkedHashMap<>();

    public ResolvedStream() {}
    public ResolvedStream(String url, String kind, String pageUrl, Map<String, String> headers) {
        this.url = url; this.kind = kind; this.pageUrl = pageUrl;
        if (headers != null) this.headers.putAll(headers);
    }
}
