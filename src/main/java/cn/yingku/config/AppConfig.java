package cn.yingku.config;

import com.zaxxer.hikari.HikariDataSource;
import org.apache.ibatis.session.SqlSessionFactory;
import org.mybatis.spring.SqlSessionFactoryBean;
import org.mybatis.spring.annotation.MapperScan;
import org.springframework.context.annotation.*;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.annotation.EnableTransactionManagement;
import javax.sql.DataSource;
import java.io.*;
import java.nio.file.*;
import java.util.Properties;

@Configuration
@ComponentScan(basePackages={"cn.yingku.service", "cn.yingku.utils"})
@MapperScan("cn.yingku.mapper")
@EnableTransactionManagement
public class AppConfig {
    @Bean public Properties settings() throws IOException {
        Properties p=new Properties();
        try(var in=getClass().getResourceAsStream("/application.properties")){p.load(in);}
        Path local=Path.of(System.getProperty("yingku.config", ".local/application.properties"));
        if(Files.exists(local)) try(var in=Files.newInputStream(local)){p.load(in);}
        for(String key:p.stringPropertyNames()) {
            String value=System.getenv("METUBE_"+key.toUpperCase().replace('.', '_'));
            if(value!=null)p.setProperty(key,value);
        }
        return p;
    }
    @Bean(destroyMethod="close") public HikariDataSource dataSource(Properties settings){
        var d=new HikariDataSource(); d.setJdbcUrl(settings.getProperty("db.url"));
        d.setUsername(settings.getProperty("db.username")); d.setPassword(settings.getProperty("db.password"));
        d.setMaximumPoolSize(8); d.setConnectionTimeout(10000); return d;
    }
    @Bean public SqlSessionFactory sqlSessionFactory(DataSource d)throws Exception{
        var f=new SqlSessionFactoryBean(); f.setDataSource(d);
        f.setMapperLocations(new PathMatchingResourcePatternResolver().getResources("classpath:mapper/*.xml"));
        var c=new org.apache.ibatis.session.Configuration(); c.setMapUnderscoreToCamelCase(true); f.setConfiguration(c);return f.getObject();
    }
    @Bean public DataSourceTransactionManager transactionManager(DataSource d){return new DataSourceTransactionManager(d);}
}
