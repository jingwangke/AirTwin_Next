package com.ruoyi.web.airtwin;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import com.ruoyi.common.exception.ServiceException;
import com.ruoyi.framework.web.service.SysPermissionService;
import com.ruoyi.system.service.ISysUserService;
import com.ruoyi.web.airtwin.mapper.AirTwinAgentMapper;
import com.ruoyi.web.airtwin.mapper.AirTwinJobMapper;
import com.ruoyi.web.airtwin.mapper.AirTwinProjectMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.DependsOn;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/** Java is the durable authority. Python holds only an expiring run-scoped lease. */
@Service
@DependsOn("airTwinFlyway")
public class AgentService {
    public record Request(@NotBlank @Size(max=4000) String message,
        @NotBlank String sceneId,@NotNull @Min(1) Integer sceneVersion,
        @Pattern(regexp="[0-9a-fA-F-]{36}") String sourceJobId,
        @NotBlank @Pattern(regexp="[A-Za-z0-9_-]{1,64}") String requestKey) {}
    public record Reply(@NotBlank @Size(max=4000) String message) {}
    public record Confirm(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String proposalHash) {}
    public record Tool(@NotBlank String leaseToken,@NotBlank @Size(max=64) String name,@NotNull Map<String,Object> arguments) {}
    public record Checkpoint(@NotBlank String leaseToken,@NotBlank String state,
        @Valid JobService.Input proposal,@Size(max=4000) String answer,@Size(max=1000) String error,
        @NotNull Map<String,Object> telemetry) {}
    private final AirTwinAgentMapper mapper;
    private final AirTwinProjectMapper projects;
    private final AirTwinJobMapper jobMapper;
    private final SceneService scenes;
    private final JobService jobs;
    private final ISysUserService users;
    private final SysPermissionService permissions;
    private final JsonMapper json=JsonMapper.builder().build();
    private final boolean enabled;
    public AgentService(AirTwinAgentMapper mapper,AirTwinProjectMapper projects,AirTwinJobMapper jobMapper,
            SceneService scenes,JobService jobs,ISysUserService users,SysPermissionService permissions,
            @Value("${AGENT_ENABLED:false}") boolean enabled) {
        this.mapper=mapper;this.projects=projects;this.jobMapper=jobMapper;this.scenes=scenes;
        this.jobs=jobs;this.users=users;this.permissions=permissions;this.enabled=enabled;
    }
    private ServiceException error(String message,int code) {return new ServiceException(message,code);}
    private void owned(long owner,String project,boolean lock) {
        if((lock?projects.lockProject(project,owner):projects.selectProject(project,owner)).isEmpty())throw error("项目不存在",404);
    }
    private void writable(long owner,String project) {jobMapper.lockOwner(owner);owned(owner,project,true);}
    private void activeUser(long owner,boolean submit) {
        var user=users.selectUserById(owner);
        if(user==null || !"0".equals(user.getStatus()) || !"0".equals(user.getDelFlag()))throw error("账号不可用",403);
        if(submit) {
            var grants=permissions.getMenuPermission(user);
            if(!grants.contains("*:*:*")&&!grants.contains("airtwin:job:submit"))throw error("缺少计算提交权限",403);
        }
    }
    private Map<String,Object> row(long owner,String project,String id,boolean lock) {
        owned(owner,project,false);
        var rows=mapper.find(id,owner,project,lock);
        if(rows.isEmpty())throw error("Agent 执行不存在",404);
        return rows.get(0);
    }
    private Map<String,Object> decoded(Map<String,Object> row) {
        var copy=new LinkedHashMap<>(row);
        for(String name:List.of("request_json","proposal"))if(copy.get(name) instanceof String s)copy.put(name,json.readValue(s,Map.class));
        return copy;
    }
    private String encode(Object value) {
        String result=json.writeValueAsString(value);
        if(result.getBytes(StandardCharsets.UTF_8).length>64000)throw error("Agent 数据超过 64 KB",400);
        return result;
    }
    private void event(String id,String name,Object payload) {mapper.event(id,name,encode(payload));}
    private long owner(Map<String,Object> r) {return ((Number)r.get("owner_id")).longValue();}
    private String project(Map<String,Object> r) {return (String)r.get("project_id");}
    private int version(Map<String,Object> r) {return ((Number)r.get("scene_version")).intValue();}
    public boolean enabled() {return enabled;}
    @Transactional
    public Map<String,Object> create(long owner,String project,Request input) {
        if(!enabled)throw error("AI 助手未启用；手动计算仍可使用",503);
        writable(owner,project);
        activeUser(owner,false);
        String request=encode(input);
        var prior=mapper.byKey(owner,input.requestKey());
        if(!prior.isEmpty()) {
            var old=prior.get(0);
            if(!project.equals(old.get("project_id")) || !json.readTree((String)old.get("request_json")).equals(json.readTree(request)))throw error("请求标识已用于其他内容",409);
            return decoded(old);
        }
        if(mapper.countActive(owner)>=3)throw error("每个用户最多三个未完成的 Agent 执行",429);
        scenes.get(owner,project,input.sceneId(),input.sceneVersion());
        if(input.sourceJobId()!=null) {
            var source=jobs.input(owner,project,input.sourceJobId());
            if(!input.sceneId().equals(source.get("scene_id")) || input.sceneVersion()!=((Number)source.get("scene_version")).intValue())throw error("参考任务必须属于所选场景版本",409);
        }
        String id=UUID.randomUUID().toString();
        mapper.insert(id,owner,project,input.sceneId(),input.sceneVersion(),input.requestKey(),request);
        event(id,"REQUEST_ACCEPTED",Map.of("promptVersion","airtwin-agent-v2","toolVersion",2));
        return decoded(row(owner,project,id,false));
    }
    @Transactional(readOnly=true)
    public List<Map<String,Object>> list(long owner,String project) {owned(owner,project,false);return mapper.list(owner,project).stream().map(this::decoded).toList();}
    @Transactional(readOnly=true)
    public Map<String,Object> get(long owner,String project,String id) {
        var result=decoded(row(owner,project,id,false));
        if(result.get("job_id") instanceof String job)result.put("execution",jobs.get(owner,project,job,false));
        result.put("steps",mapper.events(id).stream().map(step->{var copy=new LinkedHashMap<>(step);copy.put("payload",json.readValue((String)step.get("payload"),Map.class));return copy;}).toList());
        return result;
    }
    @Transactional
    public Map<String,Object> reply(long owner,String project,String id,Reply input) {
        writable(owner,project);
        var r=row(owner,project,id,true);
        if(!"WAITING_INPUT".equals(r.get("state")))throw error("当前执行不在等待补充信息",409);
        var request=new LinkedHashMap<String,Object>(json.readValue((String)r.get("request_json"),Map.class));
        var replies=new ArrayList<Object>((List<?>)request.getOrDefault("replies",List.of()));
        if(replies.size()>=8)throw error("补充轮数已达上限，请新建执行",429);
        replies.add(input.message());request.put("replies",replies);
        mapper.resume(id,encode(request));event(id,"USER_REPLY",Map.of("message",input.message()));
        return decoded(row(owner,project,id,false));
    }
    @Transactional
    public Map<String,Object> confirm(long owner,String project,String id,Confirm input) {
        writable(owner,project);activeUser(owner,true);
        var r=row(owner,project,id,true);
        if(!Objects.equals(input.proposalHash(),r.get("proposal_hash")))throw error("方案已变化，请重新检查",409);
        if(r.get("job_id")!=null)return decoded(r);
        if(!"WAITING_CONFIRMATION".equals(r.get("state")))throw error("当前方案不可执行",409);
        var current=scenes.get(owner,project,(String)r.get("scene_id"),null);
        if(version(r)!=((Number)current.get("current_version")).intValue())throw error("场景已更新，请基于新版本重新生成方案",409);
        var proposal=json.readValue((String)r.get("proposal"),JobService.Input.class);
        checkProposal(r,proposal);
        var submitted=jobs.submit(owner,project,new JobService.Input(proposal.sceneId(),proposal.sceneVersion(),proposal.kind(),proposal.options(),"agent_"+id));
        mapper.linkJob(id,(String)submitted.get("id"));
        if(mapper.markJobSource((String)submitted.get("id"),project,owner)!=1)throw error("计算来源保存失败",409);
        event(id,"COMPUTE_SUBMITTED",Map.of("jobId",submitted.get("id"),"proposalHash",input.proposalHash()));
        return decoded(row(owner,project,id,false));
    }
    @Transactional
    public Map<String,Object> cancel(long owner,String project,String id) {
        writable(owner,project);var r=row(owner,project,id,true);
        if(Set.of("SUCCEEDED","FAILED","CANCELLED").contains(r.get("state")))return decoded(r);
        String state="CANCELLED";
        if(r.get("job_id") instanceof String job) {
            jobs.cancel(owner,project,job);state="CANCEL_REQUESTED";
        }
        mapper.checkpoint(id,state,(String)r.get("proposal"),(String)r.get("proposal_hash"),"用户取消执行",null);
        event(id,state,Map.of());return decoded(row(owner,project,id,false));
    }
    @Transactional
    public Map<String,Object> claim() {
        if(!enabled)return null;
        var rows=mapper.next();if(rows.isEmpty())return null;
        var r=rows.get(0);String id=(String)r.get("id");
        try {activeUser(owner(r),false);}catch(ServiceException ex){mapper.checkpoint(id,"FAILED",null,null,null,"账号不可用");return null;}
        String token=UUID.randomUUID().toString();mapper.claim(id,token);
        event(id,"AGENT_CLAIMED",Map.of("attempt",((Number)r.get("attempts")).intValue()+1));
        var result=decoded(r);result.put("leaseToken",token);return result;
    }
    private Map<String,Object> leased(String id,String token) {
        var rows=mapper.leased(id,token);if(rows.isEmpty())throw error("Agent 租约已失效",409);
        var r=rows.get(0);activeUser(owner(r),false);return r;
    }
    @Transactional
    public Object tool(String id,Tool input) {
        var r=leased(id,input.leaseToken());
        if(mapper.events(id).size()>=80)throw error("工具调用预算耗尽",429);
        long owner=owner(r);String project=project(r);Object result;
        switch(input.name()) {
            case "get_project_context" -> {
                var scene=scenes.get(owner,project,(String)r.get("scene_id"),version(r));
                var doc=(SceneModels.Document)scene.get("document");
                result=Map.of("sceneId",r.get("scene_id"),"sceneVersion",version(r),"bounds",doc.bounds(),"baseStations",doc.baseStations(),
                    "sceneSha256",scene.get("content_sha256"),"worker",jobs.status());
            }
            case "find_compatible_radio_map" -> result=jobs.list(owner,project,1,20,"RADIO_MAP","SUCCEEDED",(String)r.get("scene_id"),version(r));
            case "get_mission_context" -> {
                var request=json.readValue((String)r.get("request_json"),Map.class);
                Map<String,Object> source=null;
                if(request.get("sourceJobId") instanceof String sourceId) {
                    var candidate=jobs.input(owner,project,sourceId);
                    if("FLEET_PLAN".equals(candidate.get("kind")))source=candidate;
                }
                if(source==null) {
                    var recent=jobs.list(owner,project,1,1,"FLEET_PLAN","SUCCEEDED",(String)r.get("scene_id"),version(r));
                    if(recent.get("rows") instanceof List<?> rows&&!rows.isEmpty()&&rows.get(0) instanceof Map<?,?> item)
                        source=jobs.input(owner,project,(String)item.get("id"));
                }
                result=source==null?Map.of("options",Map.of(),"needsExplicitMission",true):source;
            }
            case "get_job_details", "get_result_summary" -> {
                String job=Objects.toString(input.arguments().get("jobId"),"");
                if(!job.matches("[0-9a-fA-F-]{36}"))throw error("无效任务编号",400);
                var meta=jobs.get(owner,project,job,false);
                if(!r.get("scene_id").equals(meta.get("scene_id")) || version(r)!=((Number)meta.get("scene_version")).intValue())throw error("任务不属于本次执行的场景版本",409);
                if("get_result_summary".equals(input.name())) {
                    var facts=new LinkedHashMap<String,Object>();
                    facts.put("metadata.state",meta.get("state"));
                    var full=jobs.get(owner,project,job,true);
                    if(full.get("result") instanceof Map<?,?> data) {
                        for(String field:List.of("engine","continuousSeparationAuditPassed","geometryAndRadioAuditPassed","cbsExpandedNodes","totalLowLevelExpandedNodes","gridResolutionM"))
                            if(data.get(field)!=null)facts.put("result."+field,data.get(field));
                        if(data.get("paths") instanceof List<?> paths) {
                            facts.put("result.paths.length",paths.size());
                            for(int index=0;index<Math.min(paths.size(),8);index++)if(paths.get(index) instanceof Map<?,?> path)
                                for(String field:List.of("uavId","arrivalSeconds","minSinrDb"))if(path.get(field)!=null)facts.put("result.paths["+index+"]."+field,path.get(field));
                        }
                    }
                    result=Map.of("jobId",job,"facts",facts);
                } else result=Map.of("metadata",meta,"input",jobs.input(owner,project,job));
            }
            default -> throw error("未开放该工具",400);
        }
        event(id,"TOOL_"+input.name(),Map.of("arguments",input.arguments()));
        return result;
    }
    private void checkProposal(Map<String,Object> r,JobService.Input input) {
        if(input==null || !r.get("scene_id").equals(input.sceneId()) || version(r)!=input.sceneVersion())throw error("方案必须绑定当前执行的场景版本",400);
        if(!Set.of(JobService.Kind.RADIO_MAP,JobService.Kind.FLEET_PLAN,JobService.Kind.VALIDATE_SCENE).contains(input.kind()) || input.replan())throw error("该任务类型不允许由 Agent 创建",400);
        if(input.requestKey()!=null)throw error("任务幂等键由服务端生成",400);
        encode(input.options());
        if(input.kind()==JobService.Kind.FLEET_PLAN && !input.options().containsKey("radioJobId")) {
            if(!(input.options().get("altitudeLayersM") instanceof List<?> heights)||heights.isEmpty()||heights.size()>5)
                throw error("自动无线准备需要 1–5 个高度层",400);
            if(!(input.options().get("gridResolutionM") instanceof Number))throw error("自动无线准备必须明确网格间距",400);
        }
    }
    @Transactional
    public void checkpoint(String id,Checkpoint input) {
        var r=leased(id,input.leaseToken());
        if(!Set.of("WAITING_INPUT","WAITING_CONFIRMATION","SUCCEEDED","FAILED").contains(input.state()))throw error("无效检查点状态",400);
        String proposal=null,hash=null;
        if("WAITING_CONFIRMATION".equals(input.state())) {
            checkProposal(r,input.proposal());proposal=encode(input.proposal());
            try {hash=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(proposal.getBytes(StandardCharsets.UTF_8)));}catch(Exception ex){throw new IllegalStateException(ex);}
            if(input.proposal().kind()==JobService.Kind.FLEET_PLAN)
                event(id,"WORKFLOW_PLANNED",Map.of("stages",List.of("读取真实巡检任务","校验参数","复用或计算无线覆盖","多机航线规划","几何、通信与机间约束审查","地图轨迹回放"),"maximumComputeJobs",input.proposal().options().containsKey("radioJobId")?1:2));
        } else if(input.proposal()!=null)throw error("当前状态不能附带执行方案",400);
        if("WAITING_INPUT".equals(input.state())&&(input.answer()==null||input.answer().isBlank()))throw error("请提供待补充信息",400);
        event(id,"MODEL_CHECKPOINT",Map.of("state",input.state(),"telemetry",input.telemetry()));
        mapper.checkpoint(id,input.state(),proposal,hash,input.answer(),input.error());
    }
    public List<Map<String,Object>> pending() {return mapper.pending();}
    @Transactional
    public void refresh(String id,long owner,String project) {
        writable(owner,project);var r=row(owner,project,id,true);
        if(!Set.of("WAITING_JOB","CANCEL_REQUESTED").contains(r.get("state")))return;
        var job=jobs.get(owner,project,(String)r.get("job_id"),false);
        String state=(String)job.get("state");
        String stage=Objects.toString(job.get("stage"),"COMPUTING");
        var recorded=mapper.events(id);
        boolean seen=recorded.stream().anyMatch(e->("STAGE_"+stage).equals(e.get("name")));
        if(!seen)event(id,"STAGE_"+stage,Map.of("jobId",job.get("id"),"stage",stage));
        if(!Set.of("SUCCEEDED","FAILED","CANCELLED").contains(state))return;
        String answer="计算任务 "+job.get("id")+"："+state+"。请打开计算结果查看轨迹、指标与约束验证。";
        if("SUCCEEDED".equals(state)&&"FLEET_PLAN".equals(job.get("kind"))) {
            var full=jobs.get(owner,project,(String)job.get("id"),true);
            if(full.get("result") instanceof Map<?,?> data&&data.get("paths") instanceof List<?> paths) {
                double last=paths.stream().filter(p->p instanceof Map<?,?>).map(p->((Map<?,?>)p).get("arrivalSeconds"))
                    .filter(v->v instanceof Number).mapToDouble(v->((Number)v).doubleValue()).max().orElse(0);
                answer="已生成 "+paths.size()+" 架无人机的真实航线，最晚完成时刻 "+last+" 秒。机间间隔审查："+data.get("continuousSeparationAuditPassed")+"；几何与通信审查："+data.get("geometryAndRadioAuditPassed")+"。可打开地图回放。来源：任务 "+job.get("id")+" 的 result.paths[].arrivalSeconds 与审查字段。";
            }
        }
        mapper.checkpoint(id,state,(String)r.get("proposal"),(String)r.get("proposal_hash"),answer,Objects.toString(job.get("error_message"),null));
        event(id,"COMPUTE_"+state,Map.of("jobId",job.get("id")));
    }
    @Transactional public void reap() {mapper.reap();mapper.expire();}
}
