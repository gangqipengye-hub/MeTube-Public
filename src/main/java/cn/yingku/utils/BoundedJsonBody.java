package cn.yingku.utils;

import java.io.IOException;
import java.io.InputStream;
import java.util.Map;
import java.util.Objects;

/** Wire-byte limits, independent of the servlet, Jackson and semantic/domain quotas. */
public final class BoundedJsonBody {
    public static final int KIB = 1024, MIB = 1024 * KIB;
    private static final int MAX_LIMIT = 8 * MIB;
    private static final Map<String, Integer> DEFAULTS = Map.of(
        "AnimeWatchPlanController", 256 * KIB,
        "ClipCollectionsController", 256 * KIB,
        "MusicCollectionsController", 128 * KIB,
        "MusicHistoryController", 8 * KIB,
        "PersonalCheckpointsController", 8 * KIB,
        "PersonalSearchController", 8 * KIB,
        "VideoWorkspaceController", 64 * KIB
    );
    private BoundedJsonBody() {}

    /** Zero means outside the new JSON APIs. Unknown methods in a covered controller
     * still receive its bounded default, rather than silently losing protection. */
    public static int limit(String controller, String method) {
        Objects.requireNonNull(controller);
        Objects.requireNonNull(method);
        if (controller.equals("VideoWorkspaceController")) {
            if (method.equals("save")) return 2 * MIB;
            if (method.equals("previewTransfer") || method.equals("commitTransfer")) return 8 * MIB;
        }
        return DEFAULTS.getOrDefault(controller, 0);
    }

    public static final class Refused extends RuntimeException {
        public final int status;
        private Refused(int status, String message) { super(message); this.status = status; }
    }

    public static void checkLength(long declared, int limit) {
        if (limit <= 0 || limit > MAX_LIMIT) throw new IllegalArgumentException("Invalid body limit");
        if (declared < -1) throw new Refused(400, "请求体长度无效");
        if (declared > limit) throw tooLarge();
    }

    private static Refused tooLarge() { return new Refused(413, "JSON 请求体超过字节容量限制"); }

    /** Read no more than limit+1 bytes, regardless of Content-Length, including
     * chunked/unknown lengths. Return exactly the original bytes; never decode,
     * normalize or silently truncate. Transport errors do not expose private text. */
    public static byte[] read(InputStream input, long declared, int limit) throws IOException {
        checkLength(declared, limit);
        if (input == null) throw new Refused(400, "缺少请求体");
        byte[] bytes = input.readNBytes(limit + 1);
        if (bytes.length > limit) throw tooLarge();
        if (declared >= 0 && declared != bytes.length) throw new Refused(400, "请求体传输长度不符");
        return bytes;
    }
}
