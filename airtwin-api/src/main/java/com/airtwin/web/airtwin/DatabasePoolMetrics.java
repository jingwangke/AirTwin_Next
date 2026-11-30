package com.airtwin.web.airtwin;
import javax.sql.DataSource;import org.springframework.stereotype.Component;import io.micrometer.core.instrument.*;import com.alibaba.druid.pool.DruidDataSource;
/** Observe the actual RuoYi/Druid pool, rather than assuming a Hikari datasource. */
@Component public class DatabasePoolMetrics {
 public DatabasePoolMetrics(DataSource source,MeterRegistry meters){
  try{DruidDataSource pool=source.unwrap(DruidDataSource.class);
   Gauge.builder("airtwin_db_connections",pool,DruidDataSource::getActiveCount).tag("state","active").register(meters);
   Gauge.builder("airtwin_db_connections",pool,DruidDataSource::getPoolingCount).tag("state","idle").register(meters);
   Gauge.builder("airtwin_db_connections_max",pool,DruidDataSource::getMaxActive).register(meters);
  }catch(java.sql.SQLException e){org.slf4j.LoggerFactory.getLogger(DatabasePoolMetrics.class).warn("Datasource pool metrics unavailable");}
 }
}
