package com.airtwin.web.airtwin.mapper;
import java.util.*;import org.apache.ibatis.annotations.Param;
public interface AirTwinImportMapper {
 List<Map<String,Object>> internal(@Param("id") String id);
 List<Map<String,Object>> find(@Param("id") String id,@Param("project") String project,@Param("owner") long owner,@Param("lock") boolean lock);
 List<Map<String,Object>> byKey(@Param("owner") long owner,@Param("key") String key);
 List<Map<String,Object>> list(@Param("owner") long owner,@Param("project") String project);
 int insert(@Param("id") String id,@Param("project") String project,@Param("owner") long owner,@Param("key") String key,@Param("filename") String filename,@Param("size") long size);
 int queued(@Param("id") String id,@Param("hash") String hash);
 List<Map<String,Object>> next();
 int claim(@Param("id") String id,@Param("token") String token);
 List<Map<String,Object>> leased(@Param("id") String id,@Param("token") String token);
 int progress(@Param("id") String id,@Param("token") String token,@Param("progress") int progress);
 int finish(@Param("id") String id,@Param("state") String state,@Param("asset") String asset,@Param("path") String path,@Param("error") String error);
 int cancel(@Param("id") String id);
 int reap();
}
