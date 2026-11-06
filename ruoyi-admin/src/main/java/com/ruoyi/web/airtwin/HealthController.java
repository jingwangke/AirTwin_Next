package com.ruoyi.web.airtwin;

import java.util.Map;
import com.ruoyi.web.airtwin.mapper.AirTwinHealthMapper;
import org.springframework.data.redis.connection.RedisConnectionFactory;
import org.springframework.web.bind.annotation.*;
import com.ruoyi.common.core.domain.AjaxResult;

@RestController
public class HealthController
{
    private final AirTwinHealthMapper mapper;
    private final RedisConnectionFactory redis;
    private final JobService jobs;
    public HealthController(AirTwinHealthMapper mapper,RedisConnectionFactory redis,JobService jobs)
    { this.mapper=mapper;this.redis=redis;this.jobs=jobs; }
    @GetMapping("/health/live") public Map<String,String> live() { return Map.of("status","up"); }
    @GetMapping("/airtwin/health") public AjaxResult ready()
    {
        var checks=new java.util.LinkedHashMap<String,Object>(); boolean healthy=true;
        try { mapper.ping();checks.put("mysql","up"); }
        catch(Exception ex) { checks.put("mysql","down");healthy=false; }
        try(var connection=redis.getConnection()) { checks.put("redis","PONG".equals(connection.ping())?"up":"down"); }
        catch(Exception ex) { checks.put("redis","down");healthy=false; }
        try { checks.put("workerOnline",jobs.status().get("workerOnline")); }
        catch(Exception ex) { checks.put("workerOnline",false); }
        healthy=healthy && "up".equals(checks.get("redis")) && Boolean.TRUE.equals(checks.get("workerOnline"));
        return new AjaxResult(healthy?200:503,healthy?"ready":"degraded",checks);
    }
}
