package com.airtwin.web.airtwin;

import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/** AirTwin schema and feature permissions; the base RuoYi system schema is initialized by Docker. */
@Configuration
public class DatabaseMigrations
{
    @Bean(name = "airTwinFlyway", initMethod = "migrate")
    public Flyway airTwinFlyway(DataSource source,
            @Value("${spring.datasource.druid.master.url}") String url,
            @Value("${spring.datasource.druid.master.username}") String username,
            @Value("${spring.datasource.druid.master.password}") String password)
    {
        // Refuse to silently baseline an arbitrary database without the expected system schema.
        Long admins = new JdbcTemplate(source).queryForObject("SELECT COUNT(*) FROM sys_user WHERE user_id=1", Long.class);
        if (admins == null || admins != 1) throw new IllegalStateException("Expected initialized AirTwin system schema");
        // Flyway probes optional performance_schema privileges. Druid invalidates the pooled
        // connection on that expected denial; use a dedicated unpooled connection, same low-privilege user.
        DataSource migrationSource = new DriverManagerDataSource(url, username, password);
        return Flyway.configure().dataSource(migrationSource).locations("classpath:db/airtwin")
                .table("at_schema_history").baselineOnMigrate(true).baselineVersion("0")
                .cleanDisabled(true).validateOnMigrate(true).load();
    }
}
