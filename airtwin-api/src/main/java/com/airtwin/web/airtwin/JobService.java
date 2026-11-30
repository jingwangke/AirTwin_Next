package com.airtwin.web.airtwin;
//面向普通用户：提交任务、查询任务、取消任务、删除任务
//面向Worker：领取任务、汇报进度、提交计算结果、获取计算所需的数据

import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import com.airtwin.web.airtwin.mapper.AirTwinJobMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.context.annotation.DependsOn;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;
import com.airtwin.common.exception.ServiceException;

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
    //DTO数据传输对象，用于在不同层之间传递数据
    public record Input(@NotNull String sceneId,@NotNull @Min(1) Integer sceneVersion,
                        @NotNull Kind kind,@NotNull Map<String,Object> options,
                        //使用正则表达式限制请求标识格式
                        // requestKey:幂等性，用来识别重复请求的
                        @Pattern(regexp="[A-Za-z0-9_-]{1,64}") String requestKey)
    {
        public boolean replan() { return kind==Kind.FLEET_PLAN && options!=null && options.containsKey("replanContext"); }
    }
    //Worker心跳数据，Worker向后端汇报任务状态时使用的数据结构，使用租约防止旧Worker提交结果
    //100%通常代表任务已经成功完成，应该通过Completion提交最终状态，而不是仅通过心跳报告
    public record Heartbeat(@NotBlank String leaseToken,@Min(0) @Max(99) int progress) {}
    //Worker提交计算结果
    public record Completion(@NotBlank String leaseToken,@NotBlank String state,Map<String,Object> result,@Size(max=1000) String error) {}
    private final AirTwinJobMapper mapper;
    private final CapacityService capacity;
    //JsonMapper负责Json与Java对象之间的转换
    private final JsonMapper json=JsonMapper.builder().build();
    private final SceneService scenes;
    public JobService(AirTwinJobMapper mapper,SceneService scenes,CapacityService capacity) { this.mapper = mapper; this.scenes=scenes;this.capacity=capacity; }

    private void project(long owner,String project,boolean lock)
    {
        //同时检查项目ID是否存在，项目的所有者是否是当前用户，数据权限隔离
        //404：资源不存在。403：资源存在，但当前用户没有权限访问，减少资源存在性信息泄露
        if(mapper.selectOwnedProject(project, owner, lock).isEmpty())
            throw new ServiceException("Job or project not found",404);
    }
    @Transactional
    //由Spring事务管理
    public Map<String,Object> submit(long owner,String project,Input input)
    {
        return submitRun(owner,project,input,null);
    }
    @Transactional
    public Map<String,Object> rerun(long owner,String project,String sourceId,Input input)
    {
        return submitRun(owner,project,input,sourceId);
    }
    private Map<String,Object> submitRun(long owner,String project,Input input,String sourceId)
    {
        //FOR UPDATE：悲观锁，并发控制设计，通过先锁定同一个用户记录，让同一个用户的任务提交事务串行执行，可以避免这种竞争
        //死锁预防：多个事务交叉加锁时，只要所有路径的加锁顺序一致，就不会出现循环等待，这里是先锁用户再锁项目
        mapper.lockOwner(owner);
        project(owner,project,true);
        String recordId=null;
        Map<String,Object> originalOptions=null;
        if(sourceId!=null)
        {
            var sources=mapper.selectInput(sourceId,project);
            if(sources.isEmpty() || Boolean.TRUE.equals(sources.get(0).get("internal_dependency"))
                || sources.get(0).get("internal_dependency") instanceof Number n && n.intValue()!=0)
                throw new ServiceException("计算记录不存在",404);
            var source=sources.get(0);
            if(!java.util.Set.of(Kind.RADIO_MAP,Kind.FLEET_PLAN,Kind.VALIDATE_SCENE).contains(input.kind())
                || input.options().containsKey("replanContext") || json.readTree((String)source.get("options")).has("replanContext")
                || !input.kind().name().equals(source.get("kind")) || !input.sceneId().equals(source.get("scene_id"))
                || input.sceneVersion()!=((Number)source.get("scene_version")).intValue())
                throw new ServiceException("重新计算必须沿用原任务类型和区域版本；航线重规划请从回放进入",409);
            recordId=recordId(source);
            originalOptions=json.readValue((String)source.get("options"),Map.class);
        }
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
                    || !input.kind().name().equals(old.get("kind")) || !java.util.Objects.equals(recordId,old.get("record_id"))
                    || !json.readTree((String)old.get("options")).equals(json.valueToTree(input.options())))
                    throw new ServiceException("requestKey was already used with different input",409);
                return get(owner,project,(String)old.get("id"),false);
            }
        }
        int runNumber=1;
        if(recordId!=null)
        {
            var runs=mapper.selectRecordRuns(recordId,project);
            if(runs.isEmpty()) throw new ServiceException("计算记录不存在",404);
            if(runs.stream().anyMatch(run->!terminal(run.get("state"))))
                throw new ServiceException("这条记录已有计算在运行，请等待完成或取消后再试",409);
            runNumber=((Number)runs.get(0).get("run_number")).intValue()+1;
        }
        var scene=scenes.get(owner,project,input.sceneId(),input.sceneVersion());
        var doc=(SceneModels.Document)scene.get("document");
        if(originalOptions!=null && JobOptionComparison.same(input.kind(),doc,originalOptions,input.options()))
            throw new ServiceException("计算参数未修改，请先修改参数",409);
        if(input.kind()==Kind.RADIO_MAP && (!radioEnabled || !Boolean.TRUE.equals(status().get("radioWorkerOnline"))))
            throw new ServiceException("Radio computation is not enabled or no capable worker is online",503);
        if((input.kind()==Kind.RADIO_MAP||input.kind()==Kind.FLEET_PLAN)&&doc.baseStations().isEmpty())
            throw new ServiceException("请先在场景数据中导入基站，再进行无线覆盖或多机航迹规划",400);
        scenes.validateComputeArea(owner,project,doc);
        String radioSource=null;
        if(input.kind()==Kind.FLEET_PLAN)
        {
            if(input.replan()) validateReplanContext(project,input,doc.bounds());
            Object requested=input.options().get("radioJobId");
            if(requested==null) radioSource=prepareRadio(owner,project,input,doc);
            else {
            if(!(requested instanceof String radioId) || !radioId.matches("[0-9a-fA-F-]{36}"))
                throw new ServiceException("FLEET_PLAN requires radioJobId",400);
            var sources=mapper.lockRadioSource(radioId, project);
            if(sources.isEmpty()) throw new ServiceException("Radio task not found in this project",404);
            var source=sources.get(0);
            if(!"RADIO_MAP".equals(source.get("kind")) || !"SUCCEEDED".equals(source.get("state")))
                throw new ServiceException("Radio source must be a successfully completed RADIO_MAP task",409);
            if(!input.sceneId().equals(source.get("scene_id")) || input.sceneVersion()!=((Number)source.get("scene_version")).intValue())
                throw new ServiceException("Radio source must use the exact same scene revision",409);
            var result=json.readValue((String)source.get("result"),Map.class);
            if(!scene.get("content_sha256").equals(result.get("sceneSha256")))
                throw new ServiceException("Radio source provenance does not match the scene",409);
            radioSource=radioId;
            }
        }
        if(input.kind()==Kind.IMPORT_BUILDINGS && doc.buildingAssetId()==null) throw new ServiceException("No building asset on this scene revision",400);
        //限制每个用户最多十个活动任务
        if(mapper.countOwnerActiveJobs(owner)>=10)
            throw new ServiceException("At most 10 active tasks per user",429);
        //先把Map转换成JSON字符串
        String options=json.writeValueAsString(input.options());
        //然后检查序列化后的UTF-8字节数是否超过64KB
        if(options.getBytes(java.nio.charset.StandardCharsets.UTF_8).length>64000) throw new ServiceException("Task options exceed 64 KB",400);
        String id=UUID.randomUUID().toString();
        mapper.insertJob(id, project, input.sceneId(), input.sceneVersion(), owner, input.kind().name(), options, input.requestKey(), false,recordId,runNumber);
        capacity.reserve("COMPUTE",id);if(input.kind()==Kind.RADIO_MAP)capacity.reserve("RADIO",id);
        if(radioSource!=null) mapper.insertDependency(id, radioSource);
        return get(owner,project,id,false);
    }
    private static String recordId(Map<String,Object> job)
    {
        return job.get("record_id") instanceof String record ? record : (String)job.get("id");
    }
    private static boolean terminal(Object state)
    {
        return java.util.Set.of("SUCCEEDED","FAILED","CANCELLED").contains(state);
    }
    @Transactional(readOnly=true)
    //只读事务，通常用于查询方法
    public Map<String,Object> get(long owner,String project,String id,boolean result)
    {
        var value=find(owner,project,id,result);
        if(value==null)throw new ServiceException("Job or project not found",404);
        return value;
    }
    /** Optional linkage lookup: a deleted computation is expected in retained Agent history. */
    @Transactional(readOnly=true)
    public Map<String,Object> find(long owner,String project,String id,boolean result)
    {
        project(owner,project,false);
        var rows=mapper.selectJob(id, project, result);
        if(rows.isEmpty())return null;
        var value=rows.get(0);//rows是List，一般情况下只有一条记录，value是Map
        normalizeJobTimes(value);
        value.put("stage","FLEET_PLAN".equals(value.get("kind"))?"PLANNING":"COMPUTING");
        if("FLEET_PLAN".equals(value.get("kind")) && "QUEUED".equals(value.get("state"))) {
            var dependencies=mapper.selectDependencyStatus(id);
            if(!dependencies.isEmpty()) {
                var dependency=dependencies.get(0);
                value.put("radioJobId",dependency.get("id"));
                if(!"SUCCEEDED".equals(dependency.get("state"))) {
                    value.put("stage","PREPARING_RADIO");
                    value.put("stageProgress",dependency.get("progress"));
                }
            }
        }
        if(result && value.get("result")!=null) value.put("result",json.readValue((String)value.get("result"),Map.class));
        return value;
    }
    // Send identical ISO instants through REST, SSE and export, regardless of JSON mapper settings.
    static void normalizeJobTimes(Map<String, Object> row)
    {
        row.put("created_at", Instant.ofEpochMilli(((Number)row.remove("created_epoch_ms")).longValue()).toString());
        row.put("updated_at", Instant.ofEpochMilli(((Number)row.remove("updated_epoch_ms")).longValue()).toString());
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
        //Map.of创建一个不可修改的Map
        var rows=mapper.selectJobs(project, kind, state, sceneId, sceneVersion, size, (long)(page-1)*size);
        rows.forEach(JobService::normalizeJobTimes);
        return Map.of("rows",rows,"total",total);
    }
    @Transactional(readOnly=true)
    public Map<String,Object> summary(long owner,String project)
    {
        project(owner,project,false);
        //LinkHashMap:保留插入顺序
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
        if(mapper.cancelJob(id, project)>0) mapper.cancelUnusedInternalRadio(id,project);
        return get(owner,project,id,false);
    }
    @Transactional
    public void delete(long owner,String project,String id)
    {
        project(owner,project,true);
        var job=get(owner,project,id,false);
        if(!terminal(job.get("state"))) throw new ServiceException("Cancel and wait for the task to stop before deleting",409);
        if(mapper.selectRecordRuns(recordId(job),project).size()>1)
            throw new ServiceException("此任务属于多版本记录，请删除整条记录",409);
        //如果当前任务被卡任务依赖，就不能删除，必须先删除依赖它的任务
        if(mapper.countDependents(id)>0)
            throw new ServiceException("Delete dependent fleet tasks before deleting this radio result",409);
        mapper.deleteJob(id, project);
    }
    @Transactional
    public void deleteVersion(long owner,String project,String id)
    {
        project(owner,project,true);
        var job=get(owner,project,id,false);
        String record=recordId(job);
        var runs=mapper.selectRecordRuns(record,project);
        if(runs.stream().noneMatch(run->id.equals(run.get("id"))))
            throw new ServiceException("计算版本不存在",404);
        if(!terminal(job.get("state")))
            throw new ServiceException("请先取消该版本的计算，待任务停止后再删除",409);
        if(runs.size()<2)
            throw new ServiceException("只剩一个计算版本，请使用删除记录",409);
        if(mapper.countDependents(id)>0 || mapper.countReplanReferences(id,project)>0)
            throw new ServiceException("该版本被航线规划或重规划引用，不能删除",409);
        mapper.deleteJob(id,project);
    }
    @Transactional
    public void deleteRecord(long owner,String project,String id)
    {
        project(owner,project,true);
        // The original run ID remains the group key even after that run is deleted.
        var selected=mapper.selectJob(id,project,false);
        String record=selected.isEmpty()?id:recordId(selected.get(0));
        var runs=mapper.selectRecordRuns(record,project);
        if(runs.isEmpty()) throw new ServiceException("计算记录不存在",404);
        if(runs.stream().anyMatch(run->!terminal(run.get("state"))))
            throw new ServiceException("请先取消运行中的计算，待任务停止后再删除记录",409);
        if(mapper.countRecordDependents(record,project)>0)
            throw new ServiceException("该记录有结果被航线规划引用，请先删除依赖的航线规划",409);
        mapper.deleteRecordRuns(record,project);
    }

    /** Expired leases are retried at most three times; the old worker's token can never commit. */
    @Transactional(isolation=org.springframework.transaction.annotation.Isolation.READ_COMMITTED)
    public Map<String,Object> claim(boolean radioCapable)
    {
        // Presence is committed separately; maintenance runs on its own schedule.
        //查找待执行的任务
        //SKIP LOCKED：如果某条记录已经被其他事务锁定，就跳过它，不要等待
        var rows=mapper.lockNextJob(radioCapable && radioEnabled);
        if(rows.isEmpty()) return Map.of();
        var job=rows.get(0); String id=(String)job.get("id"); String token=UUID.randomUUID().toString();
        //lease:后端临时授予Worker一段时间的任务执行权，lease_token:一种防止过期执行者提交结果的机制
        mapper.startJob(token, id);
        var snapshot=scenes.get(((Number)job.get("created_by")).longValue(),(String)job.get("project_id"),(String)job.get("scene_id"),((Number)job.get("scene_version")).intValue());
        var options=json.readValue((String)job.get("options"),Map.class);
        if("FLEET_PLAN".equals(job.get("kind"))) {
            var dependencies=mapper.selectDependencyStatus(id);
            if(!dependencies.isEmpty()) options.put("radioJobId",dependencies.get(0).get("id"));
        }
        return Map.of("id",id,"kind",job.get("kind"),"leaseToken",token,"snapshot",snapshot,"options",options);
    }
    @Transactional
    public void reap()
    {
        //处理超时任务
        mapper.cancelExpired();
        mapper.retryExpired();
        mapper.failDependencies();
        mapper.failQueued();
        mapper.pruneComputeWorkers();
    }
    @Transactional(readOnly=true)
    public Map<String,Object> status()
    {
        //查询Worker状态，通过数据库的最后活动时间判断Worker是否在线
        long workers=mapper.countOnlineWorkers(),radioWorkers=mapper.countOnlineRadioWorkers();
        return Map.of("workerOnline",workers>0,"onlineWorkers",workers,
                "radioWorkerOnline",radioWorkers>0,"onlineRadioWorkers",radioWorkers,
                "activeTasks",mapper.countActiveJobs());
    }
    @Transactional
    public Map<String,Object> heartbeat(String id,Heartbeat input,boolean radioCapable)
    {
        //Worker汇报进度
        var job=leased(id,input.leaseToken());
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
    private void validateReplanContext(String project,Input input,SceneModels.Bounds bounds)
    {
        Object context=input.options().get("replanContext");
        if(!(context instanceof Map<?,?> values)
            || !(values.get("sourceJobId") instanceof String source) || !source.matches("[0-9a-fA-F-]{36}")
            || !(values.get("eventTimeSeconds") instanceof Number event) || !Double.isFinite(event.doubleValue()) || event.doubleValue()<=0 || event.doubleValue()>600
            || !(values.get("eventKind") instanceof String eventKind))
            throw new ServiceException("重规划事件记录无效",400);
        var additions=FleetReplan.Additions.from(values,eventKind);
        var rows=mapper.selectJob(source,project,true);
        if(rows.isEmpty()) throw new ServiceException("未找到同项目原航线记录",404);
        var prior=rows.get(0);
        if(!"FLEET_PLAN".equals(prior.get("kind")) || !"SUCCEEDED".equals(prior.get("state"))
            || !input.sceneId().equals(prior.get("scene_id")) || input.sceneVersion()!=((Number)prior.get("scene_version")).intValue())
            throw new ServiceException("重规划必须引用同一区域版本的已完成航线",409);
        var radio=mapper.selectDependencyStatus(source);
        if(radio.isEmpty() || !radio.get(0).get("id").equals(input.options().get("radioJobId")))
            throw new ServiceException("重规划必须沿用原航线的无线图",409);
        var saved=mapper.selectInput(source,project);
        if(saved.isEmpty() || prior.get("result")==null)
            throw new ServiceException("原航线的任务快照不可用",409);
        FleetReplan.verify(json.readValue((String)saved.get(0).get("options"),Map.class),
            json.readValue((String)prior.get("result"),Map.class),input.options(),event.doubleValue(),additions,
            (String)radio.get(0).get("id"),bounds);
    }

    /** Dependency creation is in the same transaction as the fleet request. */
    private String prepareRadio(long owner,String project,Input input,SceneModels.Document doc)
    {
        Object raw=input.options().get("altitudeLayersM");
        if(!(raw instanceof java.util.List<?> layers) || layers.isEmpty() || layers.size()>8)
            throw new ServiceException("航线需要 1–8 个飞行高度层",400);
        var heights=new java.util.TreeSet<Double>();
        for(Object item:layers) {
            if(!(item instanceof Number n) || !Double.isFinite(n.doubleValue()) || n.doubleValue()<=0 || n.doubleValue()>doc.bounds().maxAltitudeM())
                throw new ServiceException("飞行高度超出区域范围",400);
            heights.add(n.doubleValue());
        }
        Object gridValue=input.options().getOrDefault("gridResolutionM",25);
        if(!(gridValue instanceof Number grid) || !Double.isFinite(grid.doubleValue()) || grid.doubleValue()<2 || grid.doubleValue()>100)
            throw new ServiceException("规划网格需在 2–100 米之间",400);
        double spacing=grid.doubleValue();
        double nodes=(Math.floor(doc.bounds().widthM()/spacing)+1)*(Math.floor(doc.bounds().lengthM()/spacing)+1)*heights.size();
        if(nodes>100000) throw new ServiceException("规划网格超过 10 万节点，请增大网格间距",400);
        boolean sectors=input.options().containsKey("sectorActivityFactors") || input.options().containsKey("sectorActivitySchedule");
        if(sectors && nodes*doc.baseStations().stream().mapToInt(s->s.sectors().size()).sum()>1000000)
            throw new ServiceException("分扇区采样超过安全上限，请增大网格间距",400);
        var options=Map.<String,Object>of("heightsM",new java.util.ArrayList<>(heights),"gridResolutionM",spacing,"includeSectorPower",sectors);
        for(var candidate:mapper.findRadioCandidates(project,input.sceneId(),input.sceneVersion())) {
            var saved=json.readValue((String)candidate.get("options"),Map.class);
            // Normalize numeric representation; allow a superset of height layers.
            if(saved.get("gridResolutionM") instanceof Number g && g.doubleValue()==spacing
                && saved.get("heightsM") instanceof java.util.List<?> savedLayers
                && (!sectors || Boolean.TRUE.equals(saved.get("includeSectorPower")))
                && java.util.Set.of("heightsM","gridResolutionM","includeSectorPower").containsAll(saved.keySet())
                && heights.stream().allMatch(z->savedLayers.stream().anyMatch(v->v instanceof Number n && n.doubleValue()==z)))
                return (String)candidate.get("id");
        }
        if(!radioEnabled || !Boolean.TRUE.equals(status().get("radioWorkerOnline")))
            throw new ServiceException("无线计算服务尚未就绪，无法自动准备航线所需无线覆盖",503);
        if(mapper.countOwnerActiveJobs(owner)>=9) throw new ServiceException("自动规划需要两个任务名额，请等待已有任务完成",429);
        String id=UUID.randomUUID().toString();
        mapper.insertJob(id,project,input.sceneId(),input.sceneVersion(),owner,"RADIO_MAP",json.writeValueAsString(options),null,true,null,1);
        capacity.reserve("COMPUTE",id);capacity.reserve("RADIO",id);
        return id;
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
        return scenes.computeAsset(rows.get(0));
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
