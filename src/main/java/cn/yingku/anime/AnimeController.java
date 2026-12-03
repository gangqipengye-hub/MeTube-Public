package cn.yingku.anime;

import cn.yingku.entity.AnimeProgress;
import cn.yingku.entity.AnimeRule;
import cn.yingku.entity.AnimeSeries;
import cn.yingku.entity.User;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/anime")
public class AnimeController {
    private final AnimeService service;
    private final AnimeStreamService streams;

    public AnimeController(AnimeService service, AnimeStreamService streams) {
        this.service = service; this.streams = streams;
    }

    private User user(HttpServletRequest request) { return (User) request.getAttribute("user"); }

    @GetMapping("/rules")
    public List<AnimeRule> rules(HttpServletRequest request) { return service.rules(user(request).id); }

    @PostMapping("/rules")
    @ResponseStatus(HttpStatus.CREATED)
    public AnimeRule importRule(@RequestBody JsonNode rule, HttpServletRequest request) {
        return service.importRule(user(request).id, rule);
    }

    @PutMapping("/rules/{id}")
    public AnimeRule updateRule(@PathVariable long id, @RequestBody JsonNode rule, HttpServletRequest request) {
        return service.updateRule(user(request).id, id, rule);
    }

    @GetMapping("/rules/{id}/impact")
    public Map<String, Object> ruleImpact(@PathVariable long id, HttpServletRequest request) {
        return service.ruleImpact(user(request).id, id);
    }

    @DeleteMapping("/rules/{id}")
    public Map<String, String> deleteRule(@PathVariable long id, HttpServletRequest request) {
        service.deleteRule(user(request).id, id);
        return Map.of("message", "片源已删除");
    }

    @PutMapping("/rules/{id}/enabled")
    public AnimeRule setRuleEnabled(@PathVariable long id, @RequestBody EnabledInput input,
                                    HttpServletRequest request) {
        return service.setRuleEnabled(user(request).id, id, input != null && input.enabled);
    }

    @PostMapping("/rules/{id}/test")
    public Map<String, Object> testRule(@PathVariable long id,
                                        @RequestBody(required = false) TestInput input,
                                        HttpServletRequest request) {
        return service.testRule(user(request).id, id, input == null ? null : input.keyword);
    }

    @PostMapping("/rules/test")
    public Map<String, Object> testDraftRule(@RequestBody JsonNode input, HttpServletRequest request) {
        return service.testDraftRule(user(request).id, input, null);
    }

    @PostMapping("/rules/restore-defaults")
    public Map<String, Object> restoreDefaults(HttpServletRequest request) {
        return service.restoreDefaults(user(request).id);
    }

    @PostMapping("/search")
    public List<AnimeSearchItem> search(@RequestBody SearchInput input, HttpServletRequest request) {
        return service.search(user(request).id, input.ruleId, input.keyword);
    }

    @GetMapping("/discover")
    public List<AnimeSearchItem> discover(@RequestParam("ruleId") long ruleId, HttpServletRequest request) {
        return service.discover(user(request).id, ruleId);
    }

    @GetMapping("/search-all")
    public Map<String, Object> searchAll(@RequestParam("keyword") String keyword, HttpServletRequest request) {
        return service.searchAll(user(request).id, keyword);
    }

    @GetMapping("/discover-all")
    public Map<String, Object> discoverAll(HttpServletRequest request) {
        return service.discoverAll(user(request).id);
    }

    @GetMapping("/series")
    public List<AnimeSeries> series(HttpServletRequest request) {
        return service.series(user(request).id);
    }

    @PostMapping("/series")
    public Map<String, Object> openSeries(@RequestBody OpenInput input, HttpServletRequest request) {
        return service.openSeries(user(request).id, input.ruleId, input.title, input.cover,
                input.description, input.sourceUrl);
    }

    @GetMapping("/series/{id}")
    public Map<String, Object> seriesDetail(@PathVariable long id, HttpServletRequest request) {
        return service.seriesDetail(user(request).id, id);
    }

    @PostMapping("/series/{id}/refresh")
    public Map<String, Object> refreshSeries(@PathVariable long id, HttpServletRequest request) {
        return service.refreshSeries(user(request).id, id);
    }

    @DeleteMapping("/series/{id}")
    public Map<String, String> deleteSeries(@PathVariable long id, HttpServletRequest request) {
        service.deleteSeries(user(request).id, id);
        return Map.of("message", "番剧已移除");
    }

    @GetMapping("/episodes/{id}/context")
    public Map<String, Object> episodeContext(@PathVariable long id, HttpServletRequest request) {
        return service.episodeContext(user(request).id, id);
    }

    @PostMapping("/episodes/{id}/resolve")
    public Map<String, Object> resolve(@PathVariable long id, HttpServletRequest request) {
        return service.resolve(user(request).id, id);
    }

    @PutMapping("/progress")
    public AnimeProgress progress(@RequestBody ProgressInput input, HttpServletRequest request) {
        return service.progress(user(request).id, input.episodeId, input.position, input.duration);
    }

    @RequestMapping(value = "/stream/{token}", method = {RequestMethod.GET, RequestMethod.HEAD})
    public void stream(@PathVariable String token,
                       @RequestParam(value = "u", required = false) String upstream,
                       HttpServletRequest request, HttpServletResponse response) throws IOException {
        streams.proxy(token, upstream, request, response);
    }

    @GetMapping("/cover")
    public void cover(@RequestParam("u") String upstream, HttpServletResponse response) throws IOException {
        streams.cover(upstream, response);
    }

    public static class SearchInput {
        public long ruleId;
        public String keyword;
    }

    public static class OpenInput {
        public long ruleId;
        public String title, cover, description, sourceUrl;
    }

    public static class ProgressInput {
        public long episodeId;
        public double position, duration;
    }

    public static class EnabledInput {
        public boolean enabled = true;
    }

    public static class TestInput {
        public String keyword;
    }
}
