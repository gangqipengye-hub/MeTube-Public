package cn.yingku.personal;

import java.io.IOException;
import cn.yingku.utils.BoundedJsonBody;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.charset.*;
import java.security.*;
import java.util.HexFormat;
import java.util.Base64;
import static cn.yingku.personal.PersonalJdbc.*;

/** Opaque private UTF-8 snapshots; only the browser interprets and validates module JSON. */
public final class PersonalCheckpoint {
    public static final int MAX_BYTES = 2 * 1024 * 1024;
    public static final int MAX_CHECKPOINTS = 5;
    private PersonalCheckpoint() {}

    public record Summary(long id, String label, String sha256, int bytes, String createdAt) {}
    public record Detail(Summary summary, String raw) {}
    public record Upload(String label, String sha256, byte[] payload) {
        public Upload { payload = payload.clone(); }
        @Override public byte[] payload() { return payload.clone(); }
    }

    public static String hash(byte[] bytes) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)); }
        catch (NoSuchAlgorithmException impossible) { throw new IllegalStateException(impossible); }
    }

    public static String digest(String value) {
        if (value == null || !value.matches("[a-f0-9]{64}")) throw new Rejected(400, "校验值无效");
        return value;
    }

    public static String decode(byte[] payload) {
        if (payload == null || payload.length == 0 || payload.length > MAX_BYTES)
            throw new Rejected(413, "检查点最大 2 MiB，且不能为空");
        try {
            String raw = StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(payload)).toString();
            for (int i = 0; i < raw.length(); i++) {
                char ch = raw.charAt(i);
                if (Character.isISOControl(ch) && ch != '\t' && ch != '\n' && ch != '\r')
                    throw new Rejected(400, "检查点含非法字符");
            }
            // This is a bounded opaque document, not a server-side JSON parser. The original
            // browser validators must parse the full schema before any local restoration.
            String trimmed = raw.strip();
            if (!trimmed.startsWith("{") || !trimmed.endsWith("}"))
                throw new Rejected(400, "检查点必须是 JSON 对象文本");
            return raw;
        } catch (CharacterCodingException e) { throw new Rejected(400, "检查点必须使用 UTF-8 编码"); }
    }

    /** Keep the private user-entered label out of request URLs and ordinary access logs. */
    public static String decodeLabel(String encoded) {
        if (encoded == null || !encoded.matches("[A-Za-z0-9_-]{1,400}")) throw new Rejected(400, "检查点名称编码无效");
        try {
            byte[] bytes = Base64.getUrlDecoder().decode(encoded);
            if (!Base64.getUrlEncoder().withoutPadding().encodeToString(bytes).equals(encoded))
                throw new Rejected(400, "检查点名称编码无效");
            String value = StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString();
            return text(value, 100, true, false);
        } catch (IllegalArgumentException | CharacterCodingException e) { throw new Rejected(400, "检查点名称编码无效"); }
    }

    public static Upload read(String label, String expected, InputStream input, long contentLength) throws IOException {
        if (contentLength > MAX_BYTES) throw new Rejected(413, "检查点最大 2 MiB");
        if (input == null) throw new Rejected(400, "缺少检查点内容");
        String cleanLabel = text(label, 100, true, false), sha = digest(expected);
        byte[] bytes;
        try { bytes = BoundedJsonBody.read(input, contentLength, MAX_BYTES); }
        catch (BoundedJsonBody.Refused refused) {
            throw new Rejected(refused.status, refused.status == 413 ? "检查点最大 2 MiB" : refused.getMessage());
        }
        decode(bytes);
        if (!sha.equals(hash(bytes))) throw new Rejected(400, "检查点内容校验失败");
        return new Upload(cleanLabel, sha, bytes);
    }

    public static Upload validate(Upload input) {
        if (input == null) throw new Rejected(400, "缺少检查点内容");
        byte[] bytes = input.payload();
        decode(bytes);
        if (!digest(input.sha256()).equals(hash(bytes))) throw new Rejected(400, "检查点内容校验失败");
        return new Upload(text(input.label(), 100, true, false), input.sha256(), bytes);
    }

    public static Detail checked(Summary summary, byte[] bytes) {
        if (summary == null || bytes == null || bytes.length != summary.bytes() || !hash(bytes).equals(summary.sha256()))
            throw new Rejected(409, "检查点校验不一致，拒绝恢复");
        return new Detail(summary, decode(bytes));
    }
}
