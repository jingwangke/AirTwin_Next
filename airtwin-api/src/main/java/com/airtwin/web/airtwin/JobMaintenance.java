package com.airtwin.web.airtwin;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

@Configuration
@EnableScheduling//开启定时任务功能，启用Spring的定时调度机制，让Spring识别@Scheduled方法，并安排执行
public class JobMaintenance
{
    private final JobService jobs;
    public JobMaintenance(JobService jobs) { this.jobs=jobs; }
    @Scheduled(fixedDelay=5000,initialDelay=5000)
    public void reap() { jobs.reap(); }
}
