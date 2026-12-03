package cn.yingku.config;

import org.springframework.context.annotation.*;
import org.springframework.web.servlet.config.annotation.*;
import org.springframework.web.multipart.support.StandardServletMultipartResolver;
import cn.yingku.service.LibraryService;

@Configuration @EnableWebMvc
@ComponentScan(basePackages={"cn.yingku.controller","cn.yingku.exception","cn.yingku.anime"})
public class WebConfig implements WebMvcConfigurer {
    private final LibraryService service;
    public WebConfig(LibraryService service){this.service=service;}
    @Bean public StandardServletMultipartResolver multipartResolver(){return new StandardServletMultipartResolver();}
    @Override public void addResourceHandlers(ResourceHandlerRegistry r){r.addResourceHandler("/static/**").addResourceLocations("/static/");}
    @Override public void addViewControllers(ViewControllerRegistry r){r.addViewController("/").setViewName("forward:/static/index.html");}
    @Override public void addInterceptors(InterceptorRegistry r){r.addInterceptor(new SessionGuard(service)).addPathPatterns("/api/**");}
}
