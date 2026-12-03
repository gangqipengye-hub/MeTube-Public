package cn.yingku.controller;

import cn.yingku.exception.AppException;
import cn.yingku.utils.BoundedJsonBody;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.lang.reflect.Type;
import org.springframework.core.MethodParameter;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpInputMessage;
import org.springframework.http.converter.HttpMessageConverter;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.mvc.method.annotation.RequestBodyAdviceAdapter;

/** Applied by Spring MVC after SessionGuard and before @RequestBody conversion.
 * Scope by the resolved controller, not by user-controlled URL spelling.
 * Original multipart/video/audio endpoints are not selected. The raw checkpoint
 * upload is bounded separately in PersonalCheckpoint.read, without Jackson. */
@Order(Ordered.HIGHEST_PRECEDENCE)
@RestControllerAdvice(assignableTypes = {
    AnimeWatchPlanController.class, ClipCollectionsController.class,
    MusicCollectionsController.class, MusicHistoryController.class,
    PersonalCheckpointsController.class, PersonalSearchController.class,
    VideoWorkspaceController.class
})
public final class BoundedJsonBodyAdvice extends RequestBodyAdviceAdapter {
    private static int limit(MethodParameter parameter) {
        return BoundedJsonBody.limit(parameter.getContainingClass().getSimpleName(),
            parameter.getMethod() == null ? "" : parameter.getMethod().getName());
    }

    @Override public boolean supports(MethodParameter parameter, Type targetType,
            Class<? extends HttpMessageConverter<?>> converterType) {
        return limit(parameter) > 0;
    }

    private static long declared(HttpHeaders headers) {
        try { return headers.getContentLength(); }
        catch (IllegalArgumentException invalid) { throw new AppException(400, "请求体长度无效"); }
    }

    private static void reject(BoundedJsonBody.Refused refused) {
        throw new AppException(refused.status, refused.getMessage());
    }

    @Override public HttpInputMessage beforeBodyRead(HttpInputMessage input, MethodParameter parameter,
            Type targetType, Class<? extends HttpMessageConverter<?>> converterType) {
        final HttpHeaders headers = input.getHeaders();
        final byte[] bytes;
        try {
            long declared = declared(headers);
            int limit = limit(parameter);
            // Fail from the header before opening/reading the remainder of the stream.
            BoundedJsonBody.checkLength(declared, limit);
            bytes = BoundedJsonBody.read(input.getBody(), declared, limit);
        } catch (BoundedJsonBody.Refused refused) {
            throw new AppException(refused.status, refused.getMessage());
        } catch (IOException unavailable) {
            throw new AppException(400, "请求体读取失败");
        }
        // Preserve the same header and byte content, including UTF-8 and escapes.
        // A replay stream is used only for this one message conversion.
        return new HttpInputMessage() {
            private final InputStream body = new ByteArrayInputStream(bytes);
            @Override public InputStream getBody() { return body; }
            @Override public HttpHeaders getHeaders() { return headers; }
        };
    }

    @Override public Object handleEmptyBody(Object body, HttpInputMessage input, MethodParameter parameter,
            Type targetType, Class<? extends HttpMessageConverter<?>> converterType) {
        // Spring checks emptiness before beforeBodyRead. Keep required-body handling
        // unchanged, but do not accept a contradictory declared length.
        try { BoundedJsonBody.read(new ByteArrayInputStream(new byte[0]), declared(input.getHeaders()), limit(parameter)); }
        catch (BoundedJsonBody.Refused refused) { reject(refused); }
        catch (IOException impossible) { throw new AppException(400, "请求体读取失败"); }
        return body;
    }
}
