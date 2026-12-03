package cn.yingku.config;

import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

/** Private clean-preview mode. A runtime fallback, NOT a redistribution license. */
public final class CleanPreview {
 private CleanPreview(){}
 public static boolean enabled(){
  // A sanitized package has no original media/rules, so this profile cannot be disabled.
  if(CleanPreview.class.getResource("/metube-clean-template.flag")!=null)return true;
  String flag=System.getProperty("yingku.cleanMode",System.getenv("METUBE_CLEAN_MODE"));
  return "1".equals(flag)||"true".equalsIgnoreCase(flag);
 }
 private static final byte[] ART=("""
  <svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900">
   <defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#162e38"/><stop offset="1" stop-color="#365e58"/></linearGradient></defs>
   <rect width="1600" height="900" fill="url(#g)"/>
   <circle cx="1130" cy="260" r="170" fill="#77aca0" opacity=".28"/>
   <path d="M0 710L400 370 780 730 1100 480 1600 850V900H0Z" fill="#1b4146"/>
   <rect x="710" y="365" width="180" height="130" rx="24" fill="#e8faf4" opacity=".9"/>
   <path d="M774 394L846 430 774 466Z" fill="#254d4d"/>
  </svg>
  """).getBytes(StandardCharsets.UTF_8);
 private static final byte[] LOGO=("""
  <svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
   <rect x="4" y="4" width="120" height="120" rx="26" fill="#264c4d"/>
   <path d="M49 32L98 64 49 96Z" fill="#e8faf4"/>
  </svg>
  """).getBytes(StandardCharsets.UTF_8);
 public static class AssetFilter implements Filter {
  private final boolean clean;
  public AssetFilter(boolean clean){this.clean=clean;}
  @Override public void doFilter(ServletRequest request,ServletResponse response,FilterChain chain)throws IOException,ServletException{
   if(!clean){chain.doFilter(request,response);return;}
   var req=(HttpServletRequest)request;var res=(HttpServletResponse)response;
   // Use the container's decoded/normalized servlet path, not a raw URL or a user-supplied disk path.
   String path=req.getServletPath();
   if(path==null){chain.doFilter(request,response);return;}
   // A browser may have cached theme bytes from an earlier private session.
   // This is cache-only, not cookie or storage deletion. Use a fresh browser profile for demos.
   if(path.equals("/")||path.equals("/static/index.html"))res.setHeader("Clear-Site-Data","\"cache\"");
   if(path.startsWith("/static/audio/")){
    res.setHeader("Cache-Control","no-store");res.setStatus(404);return;
   }
   byte[] replacement=path.equals("/static/images/logo.svg")?LOGO:
    path.startsWith("/static/images/metube/")||path.equals("/static/images/cover.svg")?ART:null;
   if(replacement==null){chain.doFilter(request,response);return;}
   if(!"GET".equals(req.getMethod())&&!"HEAD".equals(req.getMethod())){res.setStatus(405);return;}
   res.setHeader("Cache-Control","no-store");res.setContentType("image/svg+xml");res.setContentLength(replacement.length);
   if(!"HEAD".equals(req.getMethod()))res.getOutputStream().write(replacement);
  }
 }
}
