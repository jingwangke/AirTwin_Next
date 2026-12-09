package com.airtwin.web.airtwin;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import com.airtwin.common.exception.ServiceException;
import com.airtwin.framework.web.service.AuthorizationService;
import com.airtwin.identity.service.UserAccountService;
import com.airtwin.web.airtwin.mapper.AirTwinAgentMapper;
import com.airtwin.web.airtwin.mapper.AirTwinJobMapper;
import com.airtwin.web.airtwin.mapper.AirTwinProjectMapper;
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
    private static final String PROMPT_VERSION="airtwin-agent-v7";
    private static final Set<String> UI_CONTEXT_KEYS=Set.of("selectedStationId","activeHeightM","activeMetric","focusedUavId");
    public record Request(@NotBlank @Size(max=4000) String message,
        String sceneId,@Min(1) Integer sceneVersion,
        @Pattern(regexp="[0-9a-fA-F-]{36}") String sourceJobId,
        @NotBlank @Pattern(regexp="[A-Za-z0-9_-]{1,64}") String requestKey, @Size(max=20) List<@NotBlank String> assetIds,
        @Pattern(regexp="[0-9a-fA-F-]{36}") String conversationId,
        @Pattern(regexp="[a-z0-9_-]{1,40}") String modelProfile,Map<String,Object> uiContext) {}
    public record Reply(@NotBlank @Size(max=4000) String message) {}
    public record Confirm(@NotBlank @Pattern(regexp="[a-f0-9]{64}") String proposalHash,Boolean acknowledgeDeletion) {}
    public record Tool(@NotBlank String leaseToken,@NotBlank @Size(max=64) String name,@NotNull Map<String,Object> arguments) {}
    public record Checkpoint(@NotBlank String leaseToken,@NotBlank String state,
        @Valid JobService.Input proposal,@Size(max=4000) String answer,@Size(max=1000) String error,
        @NotNull Map<String,Object> telemetry, @Valid AgentPlatformTools.Operation operation) {}
    private final AirTwinAgentMapper mapper;
    private final AirTwinProjectMapper projects;
    private final AirTwinJobMapper jobMapper;
    private final SceneService scenes;
    private final JobService jobs;
    private final UserAccountService users;
    private final AuthorizationService permissions;
    private final JsonMapper json=JsonMapper.builder().build();
    private final boolean enabled;
    private final AgentPlatformTools platform;
    private final AgentExecutionStore execution;
    private final CapacityService capacity;
    private final AgentModelCatalog models;
    public AgentService(AirTwinAgentMapper mapper,AirTwinProjectMapper projects,AirTwinJobMapper jobMapper,
            SceneService scenes,JobService jobs,UserAccountService users,AuthorizationService permissions,AgentPlatformTools platform,AgentExecutionStore execution,CapacityService capacity,
            @Value("${AGENT_ENABLED:false}") boolean enabled,AgentModelCatalog models) {
        this.mapper=mapper;this.projects=projects;this.jobMapper=jobMapper;this.scenes=scenes;
        this.jobs=jobs;this.users=users;this.permissions=permissions;this.enabled=enabled;this.platform=platform;this.execution=execution;this.capacity=capacity;
        this.models=models;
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
        for(String name:List.of("request_json","proposal","operation","operation_result"))if(copy.get(name) instanceof String s)copy.put(name,json.readValue(s,Map.class));
        return copy;
    }
    private String encode(Object value) {
        String result=json.writeValueAsString(value);
        if(result.getBytes(StandardCharsets.UTF_8).length>64000)throw error("Agent 数据超过 64 KB",400);
        return result;
    }
    private void event(String id,String name,Object payload) {mapper.event(id,name,encode(payload));}
    static Map<String,Object> normalizeUiContext(Map<?,?> input,JsonMapper json) {
        if(input==null||input.isEmpty())return null;
        if(input.size()>UI_CONTEXT_KEYS.size())throw new ServiceException("uiContext 含不支持的字段",400);
        var result=new LinkedHashMap<String,Object>();
        for(var entry:input.entrySet()) {
            if(!(entry.getKey() instanceof String key)||!UI_CONTEXT_KEYS.contains(key))
                throw new ServiceException("uiContext 含不支持的字段",400);
            Object value=entry.getValue();
            if("activeHeightM".equals(key)) {
                if(!(value instanceof Number number)||!Double.isFinite(number.doubleValue()))
                    throw new ServiceException("uiContext 高度必须为有限数值",400);
                double height=number.doubleValue();
                result.put(key,height==0?0.0:height);
            } else {
                if(!(value instanceof String text)||text.length()>256||text.isBlank()||text.codePoints().anyMatch(Character::isISOControl))
                    throw new ServiceException("uiContext 文本格式无效或过长",400);
                result.put(key,text);
            }
        }
        if(json.writeValueAsString(result).getBytes(StandardCharsets.UTF_8).length>2048)
            throw new ServiceException("uiContext 数据超过 2048 字节",400);
        return result;
    }
    static void normalizeRequestUiContext(Map<String,Object> request,JsonMapper json) {
        Object context=request.get("uiContext");
        if(context!=null&&!(context instanceof Map<?,?>))throw new ServiceException("uiContext 格式无效",400);
        var normalized=normalizeUiContext((Map<?,?>)context,json);
        if(normalized==null)request.remove("uiContext");
        else request.put("uiContext",normalized);
    }
    static String auditStatus(Object value) {
        return value instanceof Boolean passed ? (passed ? "通过" : "未通过") : "暂无记录";
    }
    private long owner(Map<String,Object> r) {return ((Number)r.get("owner_id")).longValue();}
    private String project(Map<String,Object> r) {return (String)r.get("project_id");}
    private Integer version(Map<String,Object> r) {return r.get("scene_version") instanceof Number n?n.intValue():null;}
    public boolean enabled() {return enabled;}
    @Transactional
    public Map<String,Object> create(long owner,String project,Request input) {
        if(!enabled)throw error("AI 助手未启用；手动计算仍可使用",503);
        writable(owner,project);
        activeUser(owner,false);
        // Viewport hints are untrusted data. They never replace the pinned scene or authorization.
        var uiContext=normalizeUiContext(input.uiContext(),json);
        var pinned=json.readValue(encode(new Request(input.message(),input.sceneId(),input.sceneVersion(),input.sourceJobId(),
            input.requestKey(),input.assetIds(),input.conversationId(),input.modelProfile(),uiContext)),Map.class);
        if(uiContext==null)pinned.remove("uiContext");
        else pinned.put("uiContext",uiContext);
        var prior=mapper.byKey(owner,input.requestKey());
        if(!prior.isEmpty()) {
            var old=prior.get(0);
            Map<String,Object> previous=json.readValue((String)old.get("request_json"),Map.class);
            normalizeRequestUiContext(previous,json);
            previous.remove("modelBinding");
            previous.values().removeIf(Objects::isNull);pinned.values().removeIf(Objects::isNull);
            if(!project.equals(old.get("project_id")) || !previous.equals(pinned))throw error("请求标识已用于其他内容",409);
            return decoded(old);
        }
        pinned.put("modelBinding",models.bind(input.modelProfile()));
        String request=encode(pinned);
        String conversation=input.conversationId();int turn=1;
        if(conversation==null){conversation=UUID.randomUUID().toString();String title=input.message().strip();mapper.createConversation(conversation,owner,project,title.substring(0,Math.min(title.length(),160)));}
        else {
            conversation(owner,project,conversation,true);
            var latest=mapper.turns(conversation,owner,project,null,1);
            if(!latest.isEmpty()){
                var last=latest.get(0);
                if(!Set.of("SUCCEEDED","FAILED","CANCELLED").contains(last.get("state")))throw error("当前轮次尚未结束，请先完成、停止或补充当前任务",409);
                turn=((Number)last.get("turn_number")).intValue()+1;
            }
        }
        if(mapper.countActive(owner)>=3)throw error("每个用户最多三个未完成的 Agent 执行",429);
        if((input.sceneId()==null)!=(input.sceneVersion()==null))throw error("场景与版本必须同时指定",400);
        if(input.sceneId()!=null)scenes.get(owner,project,input.sceneId(),input.sceneVersion());
        if(input.assetIds()!=null)for(String asset:input.assetIds())platform.query(owner,project,input.sceneId(),"get_asset",Map.of("assetId",asset));
        if(input.sourceJobId()!=null) {
            var source=jobs.input(owner,project,input.sourceJobId());
            if(input.sceneId()==null || !input.sceneId().equals(source.get("scene_id")) || input.sceneVersion()!=((Number)source.get("scene_version")).intValue())throw error("参考任务必须属于所选场景版本",409);
        }
        String id=UUID.randomUUID().toString();
        mapper.insert(id,owner,project,input.sceneId(),input.sceneVersion(),input.requestKey(),request,conversation,turn);
        capacity.reserve("AGENT",id);
        mapper.touchConversation(conversation);
        event(id,"REQUEST_ACCEPTED",Map.of("promptVersion",PROMPT_VERSION,"toolVersion",6,"conversationId",conversation,"turn",turn));
        execution.state("QUEUED");
        return decoded(row(owner,project,id,false));
    }
    @Transactional(readOnly=true)
    public List<Map<String,Object>> list(long owner,String project) {owned(owner,project,false);return mapper.list(owner,project).stream().map(this::decoded).toList();}
    private Map<String,Object> conversation(long owner,String project,String id,boolean lock){
        owned(owner,project,false);var rows=mapper.conversation(id,owner,project,lock);
        if(rows.isEmpty()||rows.get(0).get("deleted_at")!=null)throw error("对话不存在",404);return rows.get(0);
    }
    @Transactional(readOnly=true)
    public Map<String,Object> conversationTurns(long owner,String project,String id,Integer before,int size){
        if(size<1||size>50||before!=null&&before<1)throw error("分页参数无效",400);
        var chat=conversation(owner,project,id,false);var rows=mapper.turns(id,owner,project,before,size+1);
        boolean more=rows.size()>size;var page=new ArrayList<Map<String,Object>>(rows.subList(0,Math.min(size,rows.size())));Collections.reverse(page);
        return Map.of("id",id,"title",chat.get("title"),"turns",page.stream().map(this::decoded).toList(),"hasEarlier",more);
    }
    private List<Map<String,Object>> conversationMemory(Map<String,Object> run){
        var recent=mapper.memory((String)run.get("conversation_id"),owner(run),project(run),((Number)run.get("turn_number")).intValue());
        var result=new ArrayList<Map<String,Object>>();int remaining=16000;
        for(var item:recent){
            var request=json.readValue((String)item.get("request_json"),Map.class);var memory=new LinkedHashMap<String,Object>();
            String user=Objects.toString(request.get("message"),""),answer=Objects.toString(item.get("answer"),"");
            user=user.substring(0,Math.min(user.length(),1000));answer=answer.substring(0,Math.min(answer.length(),900));
            memory.put("user",user);memory.put("assistant",answer);memory.put("state",item.get("state"));memory.put("runId",item.get("id"));
            if(request.get("clarifications") instanceof List<?> pairs){var visible=new ArrayList<Map<String,String>>();for(Object pair:pairs.subList(Math.max(0,pairs.size()-4),pairs.size()))if(pair instanceof Map<?,?> fields){String question=Objects.toString(fields.get("question"),""),reply=Objects.toString(fields.get("reply"),"");visible.add(Map.of("question",question.substring(0,Math.min(500,question.length())),"reply",reply.substring(0,Math.min(500,reply.length()))));}memory.put("clarifications",visible);}
            else if(request.get("replies") instanceof List<?> replies){var visible=new ArrayList<String>();for(Object reply:replies.subList(Math.max(0,replies.size()-4),replies.size())){String value=Objects.toString(reply,"");visible.add(value.substring(0,Math.min(500,value.length())));}memory.put("replies",visible);}
            for(String field:List.of("job_id","scene_id","scene_version"))if(item.get(field)!=null)memory.put(field,item.get(field));
            if(item.get("proposal") instanceof String raw){var proposal=json.readValue(raw,Map.class);memory.put("proposalKind",proposal.get("kind"));if(proposal.get("options") instanceof Map<?,?> options){var settings=new LinkedHashMap<String,Object>();for(String key:List.of("heightsM","gridResolutionM","altitudeLayersM","minSinrDb","maxDurationSeconds"))if(options.get(key)!=null)settings.put(key,options.get(key));memory.put("proposalOptions",settings);}}
            int length=json.writeValueAsString(memory).length();if(length>remaining)break;remaining-=length;
            result.add(memory);
        }
        Collections.reverse(result);return result;
    }
    @Transactional(readOnly=true)
    public Map<String,Object> get(long owner,String project,String id) {
        var result=decoded(row(owner,project,id,false));
        if(result.get("job_id") instanceof String job){
            var linked=jobs.find(owner,project,job,false);
            if(linked==null)result.put("executionUnavailable",true);else result.put("execution",linked);
        }
        result.put("steps",mapper.events(id).stream().map(step->{var copy=new LinkedHashMap<>(step);copy.put("payload",json.readValue((String)step.get("payload"),Map.class));return copy;}).toList());
        result.put("observability",execution.observations(id));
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
        var clarification=new ArrayList<Object>((List<?>)request.getOrDefault("clarifications",List.of()));
        clarification.add(Map.of("question",Objects.toString(r.get("answer"),""),"reply",input.message()));request.put("clarifications",clarification);
        mapper.resume(id,encode(request));event(id,"USER_REPLY",Map.of("message",input.message()));
        return decoded(row(owner,project,id,false));
    }
    @Transactional
    public Map<String,Object> confirm(long owner,String project,String id,Confirm input) {
        writable(owner,project);activeUser(owner,false);
        var r=row(owner,project,id,true);
        if(!Objects.equals(input.proposalHash(),r.get("proposal_hash")))throw error("方案已变化，请重新检查",409);
        if(r.get("operation_result")!=null)return decoded(r);
        if(r.get("operation") instanceof String operationJson) {
            if(!"WAITING_CONFIRMATION".equals(r.get("state")))throw error("当前操作不可执行",409);
            var operation=json.readValue(operationJson,AgentPlatformTools.Operation.class);
            if(operation.action().startsWith("delete_")&&!Boolean.TRUE.equals(input.acknowledgeDeletion()))throw error("删除操作需要明确确认不可恢复的影响",400);
            requirePermission(owner,AgentPlatformTools.permission(operation));
            event(id,"PLATFORM_OPERATION_CONFIRMED",Map.of("action",operation.action(),"hash",input.proposalHash()));
            Map<String,Object> outcome;
            try{outcome=platform.execute(owner,project,(String)r.get("scene_id"),id,operation);}
            catch(org.springframework.dao.DataIntegrityViolationException ex){throw error("资源仍被场景历史或计算任务引用，请先处理依赖后重试",409);}
            if(Boolean.TRUE.equals(outcome.get("projectDeleted"))) {
                execution.state("SUCCEEDED");
                var deleted=decoded(r);deleted.put("state","SUCCEEDED");deleted.put("operation_result",outcome);deleted.put("answer","项目及其内容已删除");return deleted;
            }
            String response="平台操作已完成："+operation.action();
            if(outcome.get("job") instanceof Map<?,?> job)response="取消请求已处理，任务实际状态："+job.get("state");
            if(outcome.get("download")!=null)response="导出或下载已准备好，请点击下载文件。";
            mapper.finishOperation(id,encode(outcome),response);
            if(outcome.get("submittedJob") instanceof Map<?,?> submitted) {
                String job=(String)submitted.get("id");mapper.linkJob(id,job);mapper.markJobSource(job,project,owner);mapper.startWait(id);execution.state("WAITING_JOB");
            }else execution.state("SUCCEEDED");
            event(id,"PLATFORM_OPERATION_COMPLETED",Map.of("action",operation.action()));
            return decoded(row(owner,project,id,false));
        }
        activeUser(owner,true);
        if(r.get("job_id")!=null)return decoded(r);
        if(!"WAITING_CONFIRMATION".equals(r.get("state")))throw error("当前方案不可执行",409);
        var current=scenes.get(owner,project,(String)r.get("scene_id"),null);
        if(version(r)!=((Number)current.get("current_version")).intValue())throw error("场景已更新，请基于新版本重新生成方案",409);
        var proposal=json.readValue((String)r.get("proposal"),JobService.Input.class);
        checkProposal(r,proposal);
        var submitted=jobs.submit(owner,project,new JobService.Input(proposal.sceneId(),proposal.sceneVersion(),proposal.kind(),proposal.options(),"agent_"+id));
        mapper.linkJob(id,(String)submitted.get("id"));
        mapper.startWait(id);execution.state("WAITING_JOB");
        if(mapper.markJobSource((String)submitted.get("id"),project,owner)!=1)throw error("计算来源保存失败",409);
        event(id,"COMPUTE_SUBMITTED",Map.of("jobId",submitted.get("id"),"proposalHash",input.proposalHash()));
        return decoded(row(owner,project,id,false));
    }
    @Transactional
    public void deleteConversation(long owner,String project,String id) {
        writable(owner,project);
        var member=row(owner,project,id,true);String conversation=(String)member.get("conversation_id");
        var chats=mapper.conversation(conversation,owner,project,true);
        if(chats.isEmpty()||chats.get(0).get("deleted_at")!=null)return;
        var turns=mapper.turns(conversation,owner,project,null,1);var r=turns.isEmpty()?member:turns.get(0);String active=(String)r.get("id");
        // A chat deletion never deletes/cancels a submitted computation or its provenance.
        // Unsubmitted work is stopped so hidden proposals cannot occupy the user's quota.
        if(r.get("job_id")==null&&!Set.of("SUCCEEDED","FAILED","CANCELLED").contains(r.get("state")))
            mapper.checkpoint(active,"CANCELLED",(String)r.get("proposal"),(String)r.get("proposal_hash"),"对话已删除",null);
        if(mapper.hideConversation(conversation,owner,project)==1){mapper.deleteConversation(conversation,owner,project);
            event(active,"CONVERSATION_DELETED",Map.of("submittedComputeContinues",r.get("job_id")!=null));}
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
    @Transactional(isolation=org.springframework.transaction.annotation.Isolation.READ_COMMITTED)
    public Map<String,Object> claim() {
        if(!enabled)return null;
        var rows=mapper.next();if(rows.isEmpty())return null;
        var r=rows.get(0);String id=(String)r.get("id");
        try {activeUser(owner(r),false);}catch(ServiceException ex){mapper.checkpoint(id,"FAILED",null,null,null,"账号不可用");return null;}
        String token=UUID.randomUUID().toString();mapper.claim(id,token);
        mapper.interruptSpans(id);execution.state("RUNNING");
        event(id,"AGENT_CLAIMED",Map.of("attempt",((Number)r.get("attempts")).intValue()+1));
        var result=decoded(r);result.putAll(execution.load(id));result.put("conversation_context",conversationMemory(r));result.put("leaseToken",token);return result;
    }
    @Transactional public void progress(String id,AgentExecutionStore.Progress input){var r=leased(id,input.leaseToken());execution.persist(r,input);}
    @Transactional public Object heartbeat(AgentExecutionStore.Heartbeat input){return execution.heartbeat(input);}
    private Map<String,Object> leased(String id,String token) {
        var rows=mapper.leased(id,token);if(rows.isEmpty())throw error("Agent 租约已失效",409);
        var r=rows.get(0);activeUser(owner(r),false);return r;
    }
    @Transactional
    public Object tool(String id,Tool input) {
        var r=leased(id,input.leaseToken());
        if(mapper.events(id).size()>=80)throw error("工具调用预算耗尽",429);
        long owner=owner(r);String project=project(r);Object result;
        if(Set.of("find_compatible_radio_map","get_mission_context","get_job_details","get_result_summary").contains(input.name())&&r.get("scene_id")==null)throw error("该工具需要先选择场景",400);
        switch(input.name()) {
            case "preview_platform_operation" -> {
                var args=json.readValue(AgentPlatformTools.text(input.arguments(),"argumentsJson"),Map.class);
                var operation=platform.preview(owner,project,(String)r.get("scene_id"),new AgentPlatformTools.Operation(AgentPlatformTools.text(input.arguments(),"action"),args));
                requirePermission(owner,AgentPlatformTools.permission(operation));result=operation;
            }
            case "platform_query" -> {
                String query=AgentPlatformTools.text(input.arguments(),"query");
                var args=json.readValue(AgentPlatformTools.text(input.arguments(),"argumentsJson"),Map.class);
                result=platform.query(owner,project,(String)r.get("scene_id"),query,args);
            }
            case "get_project_context" -> {
                if(r.get("scene_id")==null){result=Map.of("hasScene",false,"projectId",project,"worker",jobs.status());break;}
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
                if(source==null&&((Number)r.get("turn_number")).intValue()>1){
                    for(var previous:mapper.memory((String)r.get("conversation_id"),owner,project,((Number)r.get("turn_number")).intValue())){
                        if(!"SUCCEEDED".equals(previous.get("state"))||!(previous.get("job_id") instanceof String previousId))continue;
                        var candidate=jobs.find(owner,project,previousId,false);
                        if(candidate!=null&&"FLEET_PLAN".equals(candidate.get("kind"))&&Objects.equals(r.get("scene_id"),candidate.get("scene_id"))&&Objects.equals(version(r),candidate.get("scene_version"))){source=jobs.input(owner,project,previousId);break;}
                    }
                }
                if(source==null&&((Number)r.get("turn_number")).intValue()==1) {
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
    private void requirePermission(long owner,String permission) {
        activeUser(owner,false);if(permission==null)return;
        var grants=permissions.getMenuPermission(users.selectUserById(owner));
        if(!grants.contains("*:*:*")&&!grants.contains(permission))throw error("缺少操作权限："+permission,403);
    }
    private void checkProposal(Map<String,Object> r,JobService.Input input) {
        if(input==null || r.get("scene_id")==null || !r.get("scene_id").equals(input.sceneId()) || !Objects.equals(version(r),input.sceneVersion()))throw error("方案必须绑定当前执行的场景版本",400);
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
        if(input.operation()!=null) {
            if(!"WAITING_CONFIRMATION".equals(input.state())||input.proposal()!=null)throw error("操作方案状态无效",400);
            var operation=platform.preview(owner(r),project(r),(String)r.get("scene_id"),input.operation());
            requirePermission(owner(r),AgentPlatformTools.permission(operation));
            String encoded=encode(operation);
            String hash;
            try {hash=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(encoded.getBytes(StandardCharsets.UTF_8)));}catch(Exception ex){throw new IllegalStateException(ex);}
            event(id,"PLATFORM_OPERATION_PROPOSED",Map.of("action",operation.action(),"telemetry",input.telemetry()));
            mapper.saveOperation(id,encoded,hash,input.answer());execution.state("WAITING_CONFIRMATION");return;
        }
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
        execution.state(input.state());
    }
    public List<Map<String,Object>> pending() {return mapper.pending();}
    @Transactional
    public void refresh(String id,long owner,String project) {
        writable(owner,project);var r=row(owner,project,id,true);
        if(!Set.of("WAITING_JOB","CANCEL_REQUESTED").contains(r.get("state")))return;
        var job=jobs.find(owner,project,(String)r.get("job_id"),false);
        if(job==null){
            mapper.checkpoint(id,"FAILED",(String)r.get("proposal"),(String)r.get("proposal_hash"),"关联计算记录已删除，执行历史仍然保留。","COMPUTE_RECORD_MISSING");
            execution.finishWait(id,"FAILED");execution.state("FAILED");event(id,"COMPUTE_UNAVAILABLE",Map.of("jobId",r.get("job_id")));return;
        }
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
                answer="已生成 "+paths.size()+" 架无人机的真实航线，最晚完成时刻 "+last+" 秒。机间间隔审查："+auditStatus(data.get("continuousSeparationAuditPassed"))+"；几何与通信审查："+auditStatus(data.get("geometryAndRadioAuditPassed"))+"。可打开地图回放。来源：任务 "+job.get("id")+" 的 result.paths[].arrivalSeconds 与审查字段。";
            }
        }
        mapper.checkpoint(id,state,(String)r.get("proposal"),(String)r.get("proposal_hash"),answer,Objects.toString(job.get("error_message"),null));
        execution.finishWait(id,state);execution.state(state);
        event(id,"COMPUTE_"+state,Map.of("jobId",job.get("id")));
    }
    @Transactional public void reap() {mapper.reap();mapper.expire();}
}
