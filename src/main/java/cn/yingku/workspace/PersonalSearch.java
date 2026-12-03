package cn.yingku.workspace;

import cn.yingku.personal.PersonalJdbc;
import cn.yingku.personal.PersonalJdbc.Rejected;
import java.util.*;
import static cn.yingku.personal.PersonalJdbc.*;

/** Search only the private, relational features. No web lookup or access to checkpoint blobs. */
public final class PersonalSearch {
    private PersonalSearch() {}
    public static final int MAX_PAGE = 30;
    public enum Kind { note, anime, collection }
    public record Cursor(Long id, String noteId) {}
    public record Input(String kind, String query, Cursor after, Integer limit) {}
    public record Query(Kind kind, String query, Cursor after, int limit) {}
    public record Hit(long id, String title, String subtitle, String excerpt,
                      String noteId, Integer start, Integer end, String status, Integer rating) {}
    public record Page(String kind, List<Hit> items, Cursor next) {
        public Page { items = List.copyOf(items); }
    }
    public static Query validate(Input raw) {
        if (raw == null || raw.kind() == null) throw bad("缺少检索类型");
        Kind kind;
        try { kind = Kind.valueOf(raw.kind()); }
        catch (IllegalArgumentException e) { throw bad("检索类型无效"); }
        String q = PersonalJdbc.text(raw.query(), 120, false, false);
        if (raw.limit() == null || raw.limit() < 1 || raw.limit() > MAX_PAGE) throw bad("页大小无效");
        Cursor c = raw.after();
        if (c != null) {
            if (c.id() == null) throw bad("游标编号无效");
            id(c.id());
            if (kind == Kind.note) {
                if (c.noteId() == null || !c.noteId().matches("[A-Za-z0-9_-]{8,64}")) throw bad("笔记游标无效");
            } else if (c.noteId() != null) throw bad("游标类型不匹配");
        }
        return new Query(kind, q, c, raw.limit());
    }
    static Rejected bad(String message) { return new Rejected(400,message); }
    static String excerpt(String source, String keyword) {
        if (source == null || source.isEmpty()) return "";
        String clean = source.replace('\r',' ').replace('\n',' ').replace('\t',' ');
        int position = keyword.isEmpty() ? -1 : clean.toLowerCase(Locale.ROOT).indexOf(keyword.toLowerCase(Locale.ROOT));
        // Case conversion can expand Unicode, so only use offsets as approximate context and never split a surrogate pair.
        int start = position < 0 ? 0 : Math.max(0,Math.min(clean.length(),position)-45);
        int end = Math.min(clean.length(),start+220);
        if (start>0 && start<clean.length() && Character.isLowSurrogate(clean.charAt(start))) start--;
        if (end>start && end<clean.length() && Character.isHighSurrogate(clean.charAt(end-1))) end--;
        return (start>0?"…":"")+clean.substring(start,end)+(end<clean.length()?"…":"");
    }
}
