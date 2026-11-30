package com.airtwin.web.airtwin;

import java.util.Map;
import org.springframework.stereotype.Service;
import org.springframework.data.redis.connection.RedisConnectionFactory;
import com.airtwin.web.airtwin.mapper.AirTwinHealthMapper;

/** Shared by authenticated HTTP health and the scoped Agent query gateway. */
@Service
public class HealthStatusService {
    private final AirTwinHealthMapper mapper;private final RedisConnectionFactory redis;private final JobService jobs;
    public HealthStatusService(AirTwinHealthMapper mapper,RedisConnectionFactory redis,JobService jobs){this.mapper=mapper;this.redis=redis;this.jobs=jobs;}
    public Map<String,Object> status(){
        var checks=new java.util.LinkedHashMap<String,Object>();
        try{mapper.ping();checks.put("mysql","up");}catch(Exception ex){checks.put("mysql","down");}
        try(var connection=redis.getConnection()){checks.put("redis","PONG".equals(connection.ping())?"up":"down");}catch(Exception ex){checks.put("redis","down");}
        try{checks.put("workerOnline",jobs.status().get("workerOnline"));}catch(Exception ex){checks.put("workerOnline",false);}
        checks.put("ready","up".equals(checks.get("mysql"))&&"up".equals(checks.get("redis"))&&Boolean.TRUE.equals(checks.get("workerOnline")));
        return checks;
    }
}
