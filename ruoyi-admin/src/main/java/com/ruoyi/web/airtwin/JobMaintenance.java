package com.ruoyi.web.airtwin;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

@Configuration
@EnableScheduling
public class JobMaintenance
{
    private final JobService jobs;
    public JobMaintenance(JobService jobs) { this.jobs=jobs; }
    @Scheduled(fixedDelay=5000,initialDelay=5000)
    public void reap() { jobs.reap(); }
}
