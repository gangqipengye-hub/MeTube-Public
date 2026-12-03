package cn.yingku.controller;

import cn.yingku.entity.User;
import cn.yingku.config.SessionGuard;
import cn.yingku.service.LibraryService;
import org.springframework.mock.web.MockHttpSession;
import cn.yingku.exception.AppException;
import cn.yingku.exception.ErrorHandler;
import cn.yingku.music.MusicHistory;
import cn.yingku.utils.BoundedJsonBody;
import java.io.*;
import java.lang.reflect.*;
import java.sql.SQLException;
import java.util.concurrent.atomic.AtomicInteger;
import javax.sql.DataSource;
import org.junit.jupiter.api.Test;
import org.springframework.core.MethodParameter;
import org.springframework.http.*;
import org.springframework.http.converter.json.MappingJackson2HttpMessageConverter;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

/** Actual Spring MVC message converter/advice integration; no live database. */
class BoundedJsonBodyMvcTests {
    private final BoundedJsonBodyAdvice advice = new BoundedJsonBodyAdvice();
    private final AtomicInteger dbCalls = new AtomicInteger();
    private final DataSource source = (DataSource) Proxy.newProxyInstance(DataSource.class.getClassLoader(), new Class<?>[]{DataSource.class}, (p,m,a)->{
        if (m.getName().equals("getConnection")) { dbCalls.incrementAndGet(); throw new SQLException("fixture unavailable"); }
        throw new UnsupportedOperationException(m.getName());
    });
    private static User user() { User u=new User();u.id=1L;u.enabled=true;u.role="USER";return u; }
    private MockMvc mvc() {
        return MockMvcBuilders.standaloneSetup(new MusicHistoryController(source),new VideoWorkspaceController(source),
            new PersonalCheckpointsController(source),new OriginalUploadFixture())
            .setControllerAdvice(advice,new ErrorHandler()).build();
    }
    private static final String VALID="{\"revision\":0,\"enabled\":true}";
    @Test void exactCapJsonConvertedAndControllerReached() throws Exception {
        int cap=BoundedJsonBody.limit("MusicHistoryController","configure");
        String json=VALID+" ".repeat(cap-VALID.length());
        assertEquals(503, mvc().perform(put("/api/music-history/setting").requestAttr("user",user()).contentType(MediaType.APPLICATION_JSON).content(json))
            .andReturn().getResponse().getStatus()); // deliberately unavailable datasource
        assertEquals(1,dbCalls.get());
    }
    @Test void oversizedMalformedJsonRejectedBeforeParsingOrDatabase() throws Exception {
        assertEquals(413, mvc().perform(put("/api/music-history/setting").requestAttr("user",user()).contentType(MediaType.APPLICATION_JSON)
            .content("{"+"x".repeat(8192))).andReturn().getResponse().getStatus());
        assertEquals(0,dbCalls.get());
    }
    @Test void malformedAndEmptyRemain400() throws Exception {
        MockMvc mvc=mvc();
        for(String value:new String[]{"{", ""}) assertEquals(400, mvc.perform(put("/api/music-history/setting").requestAttr("user",user())
            .contentType(MediaType.APPLICATION_JSON).content(value)).andReturn().getResponse().getStatus());
        assertEquals(0,dbCalls.get());
    }
    @Test void transferWireLimitBeforeParsing() throws Exception {
        assertEquals(413, mvc().perform(post("/api/video-workspace/transfer/preview").requestAttr("user",user()).contentType(MediaType.APPLICATION_JSON)
            .content(new byte[8*1024*1024+1])).andReturn().getResponse().getStatus());
        assertEquals(0,dbCalls.get());
    }
    @Test void chunkedOrMissingContentLengthStillBoundedByAdvice() throws Exception {
        Method method=MusicHistoryController.class.getMethod("configure",MusicHistory.SettingEdit.class,
            jakarta.servlet.http.HttpServletRequest.class,jakarta.servlet.http.HttpServletResponse.class);
        MethodParameter param=new MethodParameter(method,0);
        HttpInputMessage input=new HttpInputMessage(){
            private final HttpHeaders headers=new HttpHeaders();
            private final InputStream body=new ByteArrayInputStream(new byte[8193]);
            public HttpHeaders getHeaders(){return headers;}
            public InputStream getBody(){return body;}
        };
        AppException error=assertThrows(AppException.class,()->advice.beforeBodyRead(input,param,param.getGenericParameterType(),MappingJackson2HttpMessageConverter.class));
        assertEquals(413,error.status);
    }
    @Test void unrelatedMultipartAndJsonNotCappedByCandidateAdvice() throws Exception {
        MockMvc mvc=mvc();
        var uploaded=mvc.perform(multipart("/api/original-fixture").file("file",new byte[16384])).andReturn().getResponse();
        assertEquals(200, uploaded.getStatus());
        assertEquals("16384", uploaded.getContentAsString());
        assertEquals(200,mvc.perform(post("/api/original-fixture").contentType(MediaType.APPLICATION_JSON).content("\""+"x".repeat(16384)+"\"")).andReturn().getResponse().getStatus());
    }
    @Test void originalSessionGuardRunsBeforeBodyConversion() throws Exception {
        LibraryService service=(LibraryService) Proxy.newProxyInstance(LibraryService.class.getClassLoader(),new Class<?>[]{LibraryService.class},(p,m,a)->{
            if(m.getName().equals("user")) return user();
            throw new UnsupportedOperationException(m.getName());
        });
        MockMvc mvc=MockMvcBuilders.standaloneSetup(new MusicHistoryController(source))
            .setControllerAdvice(advice,new ErrorHandler()).addInterceptors(new SessionGuard(service)).build();
        MockHttpSession session=new MockHttpSession();session.setAttribute("csrf","fixture-csrf");
        session.setAttribute("uid",1L);session.setAttribute("version",0);
        byte[] oversized=new byte[8193];
        assertEquals(403,mvc.perform(put("/api/music-history/setting").session(session)
            .contentType(MediaType.APPLICATION_JSON).content(oversized)).andReturn().getResponse().getStatus());
        assertEquals(413,mvc.perform(put("/api/music-history/setting").session(session).header("X-CSRF-Token","fixture-csrf")
            .contentType(MediaType.APPLICATION_JSON).content(oversized)).andReturn().getResponse().getStatus());
        assertEquals(0,dbCalls.get());
    }
    @Test void everyNewTypedBodyHasAnExplicitControllerPolicy() {
        var types=BoundedJsonBodyAdvice.class.getAnnotation(RestControllerAdvice.class).assignableTypes();
        assertEquals(7,types.length);
        for(Class<?> type:types) for(Method method:type.getDeclaredMethods()) {
            var parameters=method.getParameters();
            for(int i=0;i<parameters.length;i++) if(parameters[i].isAnnotationPresent(RequestBody.class)) {
                MethodParameter parameter=new MethodParameter(method,i);
                assertTrue(advice.supports(parameter,parameter.getGenericParameterType(),MappingJackson2HttpMessageConverter.class),method.toString());
                assertTrue(BoundedJsonBody.limit(type.getSimpleName(),method.getName())>0);
            }
        }
    }
    @RestController static class OriginalUploadFixture {
        @PostMapping(value="/api/original-fixture",consumes="multipart/form-data") public String upload(@RequestParam("file") MultipartFile file) { return Long.toString(file.getSize()); }
        @PostMapping(value="/api/original-fixture",consumes="application/json") public String json(@RequestBody String json) { return "ok"; }
    }
}
