package com.airtwin.web.airtwin.mapper;

import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Param;

public interface AirTwinAgentMapper {
    List<Map<String,Object>> conversation(@Param("id") String id,@Param("owner") long owner,@Param("project") String project,@Param("lock") boolean lock);
    int createConversation(@Param("id") String id,@Param("owner") long owner,@Param("project") String project,@Param("title") String title);
    int touchConversation(@Param("id") String id);
    List<Map<String,Object>> turns(@Param("conversation") String conversation,@Param("owner") long owner,@Param("project") String project,@Param("before") Integer before,@Param("size") int size);
    List<Map<String,Object>> memory(@Param("conversation") String conversation,@Param("owner") long owner,@Param("project") String project,@Param("before") int before);
    int hideConversation(@Param("conversation") String conversation,@Param("owner") long owner,@Param("project") String project);
    Map<String,Object> runtime(@Param("id") String id);
    int saveRuntime(@Param("id") String id,@Param("seq") int seq,@Param("json") String json);
    List<Map<String,Object>> spans(@Param("id") String id);
    int writeSpan(@Param("id") String id,@Param("round") int round,@Param("span") Map<String,Object> span);
    int interruptSpans(@Param("id") String id);
    int startWait(@Param("id") String id);
    int finishWait(@Param("id") String id,@Param("status") String status,@Param("error") String error);
    int heartbeat(@Param("worker") String worker);
    int renew(@Param("id") String id,@Param("token") String token);
    int onlineWorkers();
    int deleteConversation(@Param("id") String id,@Param("owner") long owner,@Param("project") String project);
    int saveOperation(@Param("id") String id,@Param("operation") String operation,@Param("hash") String hash,@Param("answer") String answer);
    int finishOperation(@Param("id") String id,@Param("result") String result,@Param("answer") String answer);
    int markJobSource(@Param("job") String job,@Param("project") String project,@Param("owner") long owner);
    int countActive(@Param("owner") long owner);
    List<Map<String,Object>> pending();
    int expire();
    List<Map<String,Object>> find(@Param("id") String id, @Param("owner") long owner, @Param("project") String project, @Param("lock") boolean lock);
    List<Map<String,Object>> byKey(@Param("owner") long owner, @Param("key") String key);
    List<Map<String,Object>> list(@Param("owner") long owner, @Param("project") String project);
    int insert(@Param("id") String id,@Param("owner") long owner,@Param("project") String project,@Param("scene") String scene,@Param("version") Integer version,@Param("key") String key,@Param("request") String request,@Param("conversation") String conversation,@Param("turn") int turn);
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
