package com.ruoyi.web.airtwin.mapper;

import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Param;

public interface AirTwinAgentMapper {
    int markJobSource(@Param("job") String job,@Param("project") String project,@Param("owner") long owner);
    int countActive(@Param("owner") long owner);
    List<Map<String,Object>> pending();
    int expire();
    List<Map<String,Object>> find(@Param("id") String id, @Param("owner") long owner, @Param("project") String project, @Param("lock") boolean lock);
    List<Map<String,Object>> byKey(@Param("owner") long owner, @Param("key") String key);
    List<Map<String,Object>> list(@Param("owner") long owner, @Param("project") String project);
    int insert(@Param("id") String id,@Param("owner") long owner,@Param("project") String project,@Param("scene") String scene,@Param("version") int version,@Param("key") String key,@Param("request") String request);
    List<Map<String,Object>> next();
    int claim(@Param("id") String id,@Param("token") String token);
    List<Map<String,Object>> leased(@Param("id") String id,@Param("token") String token);
    int checkpoint(@Param("id") String id,@Param("state") String state,@Param("proposal") String proposal,@Param("hash") String hash,@Param("answer") String answer,@Param("error") String error);
    int linkJob(@Param("id") String id,@Param("job") String job);
    int resume(@Param("id") String id,@Param("request") String request);
    int event(@Param("id") String id,@Param("name") String name,@Param("payload") String payload);
    List<Map<String,Object>> events(@Param("id") String id);
    int reap();
}
