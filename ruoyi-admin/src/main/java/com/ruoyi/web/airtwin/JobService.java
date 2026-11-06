package com.ruoyi.web.airtwin;
//面向普通用户：提交任务、查询任务、取消任务、删除任务
//面向Worker：领取任务、汇报进度、提交计算结果、获取计算所需的数据

import java.util.Map;
import java.util.UUID;
import com.ruoyi.web.airtwin.mapper.AirTwinJobMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.context.annotation.DependsOn;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;
import com.ruoyi.common.exception.ServiceException;

@Service
@DependsOn("airTwinFlyway")
public class JobService
{
    public enum Kind { VALIDATE_SCENE, IMPORT_BUILDINGS, PLAN_ROUTE, RADIO_MAP, FLEET_PLAN }
    private static final java.util.List<String> STATES=java.util.List.of("QUEUED","RUNNING","CANCEL_REQUESTED","SUCCEEDED","FAILED","CANCELLED");
    @org.springframework.beans.factory.annotation.Value("${AIRTWIN_RADIO_ENABLED:false}")
    private boolean radioEnabled;
    public boolean radioEnabled() { return radioEnabled; }
    //@NotNull:不能为null，但可以为空字符串，""
    //@NutBlank:非空白字符串
    public record Input(@NotNull String sceneId,@NotNull @Min(1) Integer sceneVersion,
                        @NotNull Kind kind,@NotNull Map<String,Object> options,
                        //使用正则表达式限制请求标识格式
                        // requestKey:幂等性，用来识别重复请求的
                        @Pattern(regexp="[A-Za-z0-9_-]{1,64}") String requestKey) {}
    //Worker心跳数据，Worker向后端汇报任务状态时使用的数据结构
    public record Heartbeat(@NotBlank String leaseToken,@Min(0) @Max(99) int progress) {}
    //Worker提交计算结果
    public record Completion(@NotBlank String leaseToken,@NotBlank String state,Map<String,Object> result,@Size(max=1000) String error) {}
    private final AirTwinJobMapper mapper;
    //JsonMapper负责Json与Java对象之间的转换
    private final JsonMapper json=JsonMapper.builder().build();
    private final SceneService scenes;
    public JobService(AirTwinJobMapper mapper,SceneService scenes) { this.mapper = mapper; this.scenes=scenes; }

    private void project(long owner,String project,boolean lock)
    {
        //同时检查项目ID是否存在，项目的所有者是否是当前用户，数据权限隔离
        if(mapper.selectOwnedProject(project, owner, lock).isEmpty())
            throw new ServiceException("Job or project not found",404);
    }
    @Transactional
    //由Spring事务管理
    public Map<String,Object> submit(long owner,String project,Input input)
    {
        //FOR UPDATE：悲观锁，并发控制设计，通过先锁定同一个用户记录，让同一个用户的任务提交事务串行执行，可以避免这种竞争
        mapper.lockOwner(owner);
        project(owner,project,true);
        if(input.requestKey()!=null)
        {
            //处理请求唯一标识
            var existing=mapper.selectByRequestKey(owner, input.requestKey());
            //检查requestKey：实现幂等性
            if(!existing.isEmpty())
            {
                var old=existing.get(0);
                //比较之前的请求和当前请求，项目、场景、场景版本、任务、任务参数是否相同
                if(!project.equals(old.get("project_id")) || !input.sceneId().equals(old.get("scene_id")) || input.sceneVersion()!=((Number)old.get("scene_version")).intValue()
                    || !input.kind().name().equals(old.get("kind")) || !json.readTree((String)old.get("options")).equals(json.valueToTree(input.options())))
                    throw new ServiceException("requestKey was already used with different input",409);
                return get(owner,project,(String)old.get("id"),false);
            }
        }
        var scene=scenes.get(owner,project,input.sceneId(),input.sceneVersion());
        if(input.kind()==Kind.RADIO_MAP && (!radioEnabled || !Boolean.TRUE.equals(status().get("radioWorkerOnline"))))
            throw new ServiceException("Radio computation is not enabled or no capable worker is online",503);
        var doc=(SceneModels.Document)scene.get("document");
        String radioSource=null;
        if(input.kind()==Kind.FLEET_PLAN)
        {
            Object requested=input.options().get("radioJobId");
            if(!(requested instanceof String sourceId) || !sourceId.matches("[0-9a-fA-F-]{36}"))
                throw new ServiceException("FLEET_PLAN requires radioJobId",400);
            var sources=mapper.lockRadioSource(sourceId, project);
            if(sources.isEmpty()) throw new ServiceException("Radio task not found in this project",404);
            var source=sources.get(0);
            if(!"RADIO_MAP".equals(source.get("kind")) || !"SUCCEEDED".equals(source.get("state")))
                throw new ServiceException("Radio source must be a successfully completed RADIO_MAP task",409);
            if(!input.sceneId().equals(source.get("scene_id")) || input.sceneVersion()!=((Number)source.get("scene_version")).intValue())
                throw new ServiceException("Radio source must use the exact same scene revision",409);
            var result=json.readValue((String)source.get("result"),Map.class);
            if(!scene.get("content_sha256").equals(result.get("sceneSha256")))
                throw new ServiceException("Radio source provenance does not match the scene",409);
            radioSource=sourceId;
        }
        if(input.kind()==Kind.IMPORT_BUILDINGS && doc.buildingAssetId()==null) throw new ServiceException("No building asset on this scene revision",400);
        //限制每个用户最多十个活动任务
        if(mapper.countOwnerActiveJobs(owner)>=10)
            throw new ServiceException("At most 10 active tasks per user",429);
        String options=json.writeValueAsString(input.options());
        //先把Map转换成JSON字符串，然后检查序列化后的UTF-8字节数是否超过64KB
        if(options.getBytes(java.nio.charset.StandardCharsets.UTF_8).length>64000) throw new ServiceException("Task options exceed 64 KB",400);
        String id=UUID.randomUUID().toString();
        mapper.insertJob(id, project, input.sceneId(), input.sceneVersion(), owner, input.kind().name(), options, input.requestKey());
        if(radioSource!=null) mapper.insertDependency(id, radioSource);
        return get(owner,project,id,false);
    }
    @Transactional(readOnly=true)
    //只读事务，通常用于查询方法
    public Map<String,Object> get(long owner,String project,String id,boolean result)
    {
        project(owner,project,false);
        var rows=mapper.selectJob(id, project, result);
        if(rows.isEmpty()) throw new ServiceException("Job or project not found",404);
        var value=rows.get(0);
        if(result && value.get("result")!=null) value.put("result",json.readValue((String)value.get("result"),Map.class));
        return value;
    }
    @Transactional(readOnly=true)
    public Map<String,Object> input(long owner,String project,String id)
    {
        project(owner,project,false);
        var rows=mapper.selectInput(id, project);
        if(rows.isEmpty()) throw new ServiceException("Job or project not found",404);
        var value=rows.get(0);
        value.put("options",json.readValue((String)value.get("options"),Map.class));
        return value;
    }
    @Transactional(readOnly=true)
    public Map<String,Object> list(long owner,String project,int page,int size,String kind,String state,String sceneId,Integer sceneVersion)
    {
        project(owner,project,false);
        if(page<1 || size<1 || size>100) throw new ServiceException("Invalid pagination",400);
        if(kind!=null && java.util.Arrays.stream(Kind.values()).noneMatch(k->k.name().equals(kind)))
            throw new ServiceException("Invalid task kind filter",400);
        if(state!=null && !STATES.contains(state)) throw new ServiceException("Invalid task state filter",400);
        Long total=mapper.countJobs(project, kind, state, sceneId, sceneVersion);
        return Map.of("rows",mapper.selectJobs(project, kind, state, sceneId, sceneVersion, size, (long)(page-1)*size),"total",total);
    }
    @Transactional(readOnly=true)
    public Map<String,Object> summary(long owner,String project)
    {
        project(owner,project,false);
        var counts=new java.util.LinkedHashMap<String,Long>();
        STATES.forEach(state->counts.put(state,0L));
        for(var row:mapper.countByState(project))
            counts.put((String)row.get("state"),((Number)row.get("n")).longValue());
        return Map.of("counts",counts,"total",counts.values().stream().mapToLong(Long::longValue).sum(),
                "active",counts.get("QUEUED")+counts.get("RUNNING")+counts.get("CANCEL_REQUESTED"));
    }
    @Transactional
    public Map<String,Object> cancel(long owner,String project,String id)
    {
        project(owner,project,true);
        mapper.cancelJob(id, project);
        return get(owner,project,id,false);
    }
    @Transactional
    public void delete(long owner,String project,String id)
    {
        project(owner,project,true);
        var job=get(owner,project,id,false);
        if(!java.util.Set.of("SUCCEEDED","FAILED","CANCELLED").contains(job.get("state"))) throw new ServiceException("Cancel and wait for the task to stop before deleting",409);
        //如果当前任务被卡任务依赖，就不能删除，必须先删除依赖它的任务
        if(mapper.countDependents(id)>0)
            throw new ServiceException("Delete dependent fleet tasks before deleting this radio result",409);
        mapper.deleteJob(id, project);
    }

    /** Expired leases are retried at most three times; the old worker's token can never commit. */
    @Transactional
    public Map<String,Object> claim(boolean radioCapable)
    {
        //INSERT ... ON DUPLICATE KEY UPDATE，插入时如果发生主键或唯一键冲突，就执行更新
        mapper.touchWorker();
        if(radioCapable) mapper.touchRadioWorker();
        reap();
        //查找待执行的任务
        //SKIP LOCKED：如果某条记录已经被其他事务锁定，就跳过它，不要等待
        var rows=mapper.lockNextJob(radioCapable && radioEnabled);
        if(rows.isEmpty()) return Map.of();
        var job=rows.get(0); String id=(String)job.get("id"); String token=UUID.randomUUID().toString();
        //lease:后端临时授予Worker一段时间的任务执行权，lease_token:一种防止过期执行者提交结果的机制
        mapper.startJob(token, id);
        var snapshot=scenes.get(((Number)job.get("created_by")).longValue(),(String)job.get("project_id"),(String)job.get("scene_id"),((Number)job.get("scene_version")).intValue());
        return Map.of("id",id,"kind",job.get("kind"),"leaseToken",token,"snapshot",snapshot,"options",json.readValue((String)job.get("options"),Map.class));
    }
    @Transactional
    public void reap()
    {
        //处理超时任务
        mapper.cancelExpired();
        mapper.retryExpired();
        mapper.failQueued();
    }
    @Transactional(readOnly=true)
    public Map<String,Object> status()
    {
        //查询Worker状态，通过数据库的最后活动时间判断Worker是否在线
        return Map.of("workerOnline",mapper.countOnlineWorkers()>0,
                "radioWorkerOnline",mapper.countOnlineRadioWorkers()>0,
                "activeTasks",mapper.countActiveJobs());
    }
    @Transactional
    public Map<String,Object> heartbeat(String id,Heartbeat input,boolean radioCapable)
    {
        //Worker汇报进度
        mapper.heartbeatWorker();
        var job=leased(id,input.leaseToken());
        if(radioCapable) mapper.touchRadioWorker();
        mapper.heartbeatJob(input.progress(), id);
        return Map.of("cancelRequested","CANCEL_REQUESTED".equals(job.get("state")));
    }
    @Transactional
    public void complete(String id,Completion input)
    {
        //检查任务租约是否有效
        var job=leased(id,input.leaseToken());
        //限制Worker提交的最终状态
        if(!java.util.Set.of("SUCCEEDED","FAILED","CANCELLED").contains(input.state())) throw new ServiceException("Invalid terminal state",400);
        String state="CANCEL_REQUESTED".equals(job.get("state"))?"CANCELLED":input.state();
        String result=state.equals("SUCCEEDED")?json.writeValueAsString(input.result()):null;
        if(state.equals("SUCCEEDED") && (input.result()==null || result.getBytes(java.nio.charset.StandardCharsets.UTF_8).length>32_000_000)) throw new ServiceException("Missing or oversized task result (maximum 32 MB)",400);
        mapper.completeJob(state, state.equals("SUCCEEDED")?100:((Number)job.get("progress")).intValue(), result, input.error(), id);
    }
    private Map<String,Object> leased(String id,String token)
    {
        var rows=mapper.lockLease(id, token);
        if(rows.isEmpty()) throw new ServiceException("Worker lease is no longer valid",409);
        return rows.get(0);
    }
    @Transactional
    public byte[] asset(String id,String token)
    {
        //获取场景关联的建筑资源
        var job=leased(id,token);
        var rows=mapper.selectRevisionAsset((String)job.get("scene_id"), ((Number)job.get("scene_version")).intValue());
        if(rows.isEmpty()) throw new ServiceException("No building asset",404);
        return (byte[])rows.get(0).get("content");
    }

    @Transactional
    public byte[] radioDependency(String id,String token)
    {
        //获取无线电地图依赖数据
        leased(id,token);
        var rows=mapper.selectRadioDependency(id);
        if(rows.isEmpty()) throw new ServiceException("Task has no radio dependency",404);
        var source=rows.get(0);
        return json.writeValueAsBytes(Map.of("jobId",source.get("id"),"sourceOptions",json.readValue((String)source.get("options"),Map.class),
                "result",json.readValue((String)source.get("result"),Map.class)));
    }
}
