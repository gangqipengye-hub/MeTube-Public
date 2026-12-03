package cn.yingku.controller;

import cn.yingku.entity.User;
import cn.yingku.exception.AppException;
import cn.yingku.utils.IntegrityReferences;
import cn.yingku.utils.LibraryIntegrity;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.bind.annotation.*;
import javax.sql.DataSource;
import java.nio.file.Path;
import java.util.Properties;
import java.util.concurrent.atomic.AtomicBoolean;

/** Explicit, CSRF-protected, single-flight admin audit; no path comes from the request. */
@RestController
@RequestMapping("/api/admin")
public final class MediaIntegrityController {
    private final DataSource source;
    private final Properties settings;
    private final AtomicBoolean active = new AtomicBoolean();
    public MediaIntegrityController(DataSource source, Properties settings) {
        this.source = source; this.settings = settings;
    }
    @PostMapping("/media-integrity")
    public LibraryIntegrity.Report inspect(@RequestParam(defaultValue="false") boolean deep,
            HttpServletRequest request, HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-store");
        if (!(request.getAttribute("user") instanceof User user) || !user.enabled)
            throw new AppException(401, "请先登录");
        if (!"ADMIN".equals(user.role)) throw new AppException(403, "需要管理员权限");
        if (!active.compareAndSet(false, true)) throw new AppException(429, "已有媒体检查正在运行");
        try {
            LibraryIntegrity.Limits limits = LibraryIntegrity.Limits.standard(deep);
            LibraryIntegrity.References references = IntegrityReferences.read(source, limits.maxReferences());
            Path root;
            try { root = Path.of(settings.getProperty("media.root")); }
            catch (RuntimeException invalid) { root = null; }
            return LibraryIntegrity.inspect(root, references, limits);
        } finally { active.set(false); }
    }
}
