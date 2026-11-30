package com.airtwin.web.airtwin;

import java.util.*;
import java.time.Duration;
import jakarta.validation.constraints.*;
import org.springframework.stereotype.Service;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import com.airtwin.common.exception.ServiceException;
import com.airtwin.web.airtwin.mapper.AirTwinAgentMapper;
import io.micrometer.core.instrument.MeterRegistry;
import tools.jackson.databind.json.JsonMapper;

/** Durable execution payloads stay internal; public observations contain no prompts or leases. */
@Service
public class AgentExecutionStore {
    public record Progress(@NotBlank String leaseToken,@Min(1) int seq,@NotNull Map<String,Object> runtime,Map<String,Object> span) {}
    public record Heartbeat(@NotBlank @Pattern(regexp="[0-9a-f-]{36}") String workerId,String runId,String leaseToken) {}
    private final AirTwinAgentMapper mapper;private final MeterRegistry meters;private final AgentBudgetService budgets;
    private final double inputRate,outputRate;private final String currency;
    private final JsonMapper json=JsonMapper.builder().build();
    public AgentExecutionStore(AirTwinAgentMapper mapper,MeterRegistry meters,AgentBudgetService budgets,
            @Value("${AGENT_INPUT_PER_MILLION:-1}") double inputRate,@Value("${AGENT_OUTPUT_PER_MILLION:-1}") double outputRate,
            @Value("${AGENT_COST_CURRENCY:CNY}") String currency){
        this.mapper=mapper;this.meters=meters;this.budgets=budgets;this.inputRate=inputRate;this.outputRate=outputRate;this.currency=currency;
        if(!Double.isFinite(inputRate)||!Double.isFinite(outputRate)||inputRate>1000000||outputRate>1000000||!currency.matches("[A-Z]{3,8}"))throw new IllegalArgumentException("Invalid Agent cost configuration");
        for(String state:List.of("QUEUED","RUNNING","WAITING_INPUT","WAITING_CONFIRMATION","WAITING_JOB","SUCCEEDED","FAILED","CANCELLED"))meters.counter("agent_runs_total","state",state);
        for(String kind:List.of("model_call","tool_call","wait_job"))meters.timer("agent_step_latency","kind",kind,"status","SUCCEEDED");
        meters.counter("agent_tokens","type","input");meters.counter("agent_tokens","type","output");meters.counter("agent_cost","currency",currency);
        meters.gauge("agent_worker_online",this,s->s.mapper.onlineWorkers());
    }
    private void committed(Runnable action){
        if(TransactionSynchronizationManager.isSynchronizationActive())TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){@Override public void afterCommit(){action.run();}});else action.run();
    }
    public void state(String state){committed(()->meters.counter("agent_runs_total","state",state).increment());}
    public Map<String,Object> load(String id){var data=mapper.runtime(id);var result=new LinkedHashMap<String,Object>();result.put("runtime_seq",data.get("runtime_seq"));result.put("execution_round",data.get("execution_round"));if(data.get("runtime_json") instanceof String raw)result.put("runtime_json",json.readValue(raw,Map.class));return result;}
    public void persist(Map<String,Object> run,Progress input){
        String id=(String)run.get("id");var saved=mapper.runtime(id);int version=((Number)saved.get("runtime_seq")).intValue();
        String encoded=json.writeValueAsString(input.runtime());if(encoded.getBytes(java.nio.charset.StandardCharsets.UTF_8).length>512000)throw new ServiceException("执行检查点超过512KB",400);
        if(input.seq()==version&&saved.get("runtime_json") instanceof String raw&&json.readTree(raw).equals(json.readTree(encoded)))return;
        if(input.seq()!=version+1)throw new ServiceException("执行检查点序号冲突",409);
        int round=((Number)saved.get("execution_round")).intValue();
        if(input.span()!=null){var span=new LinkedHashMap<>(input.span());
            Object request=run.get("request_json");
            if(request instanceof String raw)request=json.readValue(raw,Map.class);
            Object binding=request instanceof Map<?,?> r?r.get("modelBinding"):null;
            boolean legacyPricing=!(binding instanceof Map<?,?> b)||"default".equals(b.get("id"));
            double callInputRate=legacyPricing?inputRate:-1,callOutputRate=legacyPricing?outputRate:-1;
            String kind=Objects.toString(span.get("kind"),""),status=Objects.toString(span.get("status"),"");
            if(!Set.of("model_call","tool_call").contains(kind)||!Set.of("RUNNING","SUCCEEDED","FAILED").contains(status))throw new ServiceException("无效执行span",400);
            int seq=Math.toIntExact(number(span,"seq",99));if(seq<1)throw new ServiceException("无效span序号",400);
            String name=Objects.toString(span.get("name"),"");if(!name.matches("[A-Za-z0-9_.-]{1,64}"))throw new ServiceException("无效span名称",400);
            number(span,"durationMs",3600000);number(span,"promptTokens",1000000);number(span,"completionTokens",1000000);
            if(!(span.get("tokensKnown") instanceof Boolean))throw new ServiceException("无效token状态",400);
            if(span.get("errorCode")!=null&&!span.get("errorCode").toString().matches("[A-Z0-9_]{1,64}"))throw new ServiceException("无效错误码",400);
            span.put("currency",currency);span.put("estimatedCost","model_call".equals(kind)&&callInputRate>=0&&callOutputRate>=0&&Boolean.TRUE.equals(span.get("tokensKnown"))?(((Number)span.get("promptTokens")).doubleValue()*callInputRate+((Number)span.get("completionTokens")).doubleValue()*callOutputRate)/1000000:null);
            var old=mapper.spans(id).stream().filter(s->((Number)s.get("seq")).intValue()==seq&&((Number)s.get("execution_round")).intValue()==round).findFirst();
            if(old.isPresent()&&Set.of("SUCCEEDED","FAILED").contains(old.get().get("status")))throw new ServiceException("已结束span不可重写",409);
            budgets.record(run,round,seq,span);
            mapper.writeSpan(id,round,span);
            org.slf4j.LoggerFactory.getLogger(AgentExecutionStore.class).info("traceId={}:{}:{} kind={} name={} status={} durationMs={} errorCode={} promptTokens={} completionTokens={}",id,round,seq,kind,name,status,span.get("durationMs"),span.get("errorCode"),span.get("promptTokens"),span.get("completionTokens"));
            if(!"RUNNING".equals(status))committed(()->{
                meters.timer("agent_step_latency","kind",kind,"status",status).record(Duration.ofMillis(((Number)span.get("durationMs")).longValue()));
                if("model_call".equals(kind)){double in=((Number)span.get("promptTokens")).doubleValue(),out=((Number)span.get("completionTokens")).doubleValue();meters.counter("agent_tokens","type","input").increment(in);meters.counter("agent_tokens","type","output").increment(out);if(callInputRate>=0&&callOutputRate>=0)meters.counter("agent_cost","currency",currency).increment((in*callInputRate+out*callOutputRate)/1000000);}
            });
        }
        mapper.saveRuntime(id,input.seq(),encoded);
    }
    private long number(Map<String,Object> data,String key,long max){Object v=data.get(key);if(!(v instanceof Number n)||!Double.isFinite(n.doubleValue())||n.doubleValue()!=n.longValue()||n.longValue()<0||n.longValue()>max)throw new ServiceException("无效span字段："+key,400);return ((Number)v).longValue();}
    public Map<String,Object> observations(String id){
        var rows=mapper.spans(id);long input=0,output=0,unknown=0;double cost=0;boolean unpriced=inputRate<0||outputRate<0;var currencies=new HashSet<String>();
        for(var row:rows){row.put("trace_id",id+":"+row.get("execution_round")+":"+row.get("seq"));input+=((Number)row.get("prompt_tokens")).longValue();output+=((Number)row.get("completion_tokens")).longValue();if("model_call".equals(row.get("kind"))){if(!Boolean.TRUE.equals(row.get("tokens_known"))&&!Integer.valueOf(1).equals(row.get("tokens_known")))unknown++;if(row.get("estimated_cost") instanceof Number price){cost+=price.doubleValue();currencies.add(Objects.toString(row.get("currency")));}else unpriced=true;}}
        var totals=new LinkedHashMap<String,Object>();totals.put("inputTokens",input);totals.put("outputTokens",output);totals.put("unknownModelCalls",unknown);totals.put("currency",currency);totals.put("costConfigured",!unpriced);
        totals.put("estimatedCost",!unpriced&&currencies.size()<=1?cost:null);totals.put("knownCost",currencies.size()<=1?cost:null);totals.put("currency",currencies.size()==1?currencies.iterator().next():currency);
        return Map.of("spans",rows,"usage",totals,"recovery",Map.of("checkpointSeq",mapper.runtime(id).get("runtime_seq")));
    }
    public Map<String,Object> heartbeat(Heartbeat input){mapper.heartbeat(input.workerId());boolean valid=true;if(input.runId()!=null)valid=mapper.renew(input.runId(),input.leaseToken())==1;return Map.of("leaseValid",valid);}
    public int online(){return mapper.onlineWorkers();}
    public void finishWait(String id,String status){
        if(mapper.finishWait(id,status,"SUCCEEDED".equals(status)?null:"COMPUTE_"+status)==0)return;
        var rows=mapper.spans(id);rows.stream().filter(s->"wait_job".equals(s.get("kind"))&&status.equals(s.get("status"))).reduce((a,b)->b).ifPresent(s->{
            org.slf4j.LoggerFactory.getLogger(AgentExecutionStore.class).info("traceId={}:{}:1000 kind=wait_job status={} durationMs={}",id,s.get("execution_round"),status,s.get("duration_ms"));
            committed(()->meters.timer("agent_step_latency","kind","wait_job","status",status).record(Duration.ofMillis(((Number)s.get("duration_ms")).longValue())));
        });
    }
}
