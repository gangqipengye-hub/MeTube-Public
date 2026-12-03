package cn.yingku.config;

import jakarta.servlet.*;
import jakarta.servlet.http.*;
import org.springframework.web.servlet.support.AbstractAnnotationConfigDispatcherServletInitializer;
import org.springframework.web.filter.CharacterEncodingFilter;
import java.io.IOException;

public class WebInitializer extends AbstractAnnotationConfigDispatcherServletInitializer {
    @Override protected Class<?>[] getRootConfigClasses(){return new Class[]{AppConfig.class};}
    @Override protected Class<?>[] getServletConfigClasses(){return new Class[]{WebConfig.class};}
    @Override protected String[] getServletMappings(){return new String[]{"/"};}
    @Override protected void customizeRegistration(ServletRegistration.Dynamic r){r.setMultipartConfig(new MultipartConfigElement("",1073741824L,1084227584L,0));}
    @Override protected Filter[] getServletFilters(){return new Filter[]{new CharacterEncodingFilter("UTF-8",true),new HeadersFilter(),new CleanPreview.AssetFilter(CleanPreview.enabled())};}
    @Override public void onStartup(ServletContext c)throws ServletException{
        c.setSessionTrackingModes(java.util.Set.of(SessionTrackingMode.COOKIE));
        c.getSessionCookieConfig().setHttpOnly(true);c.setSessionTimeout(60);super.onStartup(c);
    }
    public static class HeadersFilter implements Filter {
        @Override public void doFilter(ServletRequest req,ServletResponse res,FilterChain chain)throws IOException,ServletException{
            var r=(HttpServletResponse)res;
            r.setHeader("X-Content-Type-Options","nosniff");r.setHeader("X-Frame-Options","DENY");
            r.setHeader("Referrer-Policy","same-origin");
            // Only the independent opt-in page needs external network/media access.
            // Audius returns dynamic HTTPS content-node URLs; the main SPA policy remains unchanged.
            var request=(HttpServletRequest)req;
            if(request.getRequestURI().equals(request.getContextPath()+"/static/online-music.html")){
                r.setHeader("Referrer-Policy","no-referrer");
                r.setHeader("Content-Security-Policy","default-src 'self'; img-src 'self' https:; media-src https:; connect-src 'self' https://api.audius.co; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
            }else{
                r.setHeader("Content-Security-Policy","default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
            }
            if(((HttpServletRequest)req).getRequestURI().contains("/api/"))r.setHeader("Cache-Control","no-store");
            // index.html is the only URL whose name never changes, so heuristic caching would keep serving the previous entry document and its old ?v= assets.
            else {var p=((HttpServletRequest)req).getRequestURI(); if(p.endsWith("/")||p.endsWith(".html"))r.setHeader("Cache-Control","no-cache");}
            chain.doFilter(req,res);
        }
    }
}
