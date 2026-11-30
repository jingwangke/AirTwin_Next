package com.airtwin.web.airtwin;
import java.util.*;
import java.lang.reflect.Proxy;
import com.airtwin.web.airtwin.mapper.AirTwinAgentMapper;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;

/** Sequence, metric idempotency and immutable pricing checks without external services. */
public final class AgentExecutionStoreCheck {
    static int checks,version,writes;static String saved;static Map<String,Object> span;
    static void require(boolean value,String label){checks++;if(!value)throw new AssertionError(label);}
    static void rejected(Runnable action){try{action.run();}catch(com.airtwin.common.exception.ServiceException ex){require(true,"Rejected invalid progress");return;}throw new AssertionError("Expected rejection");}
    public static void main(String[] args){
        var mapper=(AirTwinAgentMapper)Proxy.newProxyInstance(AirTwinAgentMapper.class.getClassLoader(),new Class[]{AirTwinAgentMapper.class},(proxy,method,values)->switch(method.getName()){
            case "runtime" -> {var data=new HashMap<String,Object>();data.put("runtime_seq",version);data.put("execution_round",0);data.put("runtime_json",saved);yield data;}
            case "saveRuntime" -> {version=(int)values[1];saved=(String)values[2];yield 1;}
            case "spans" -> span==null?new ArrayList<>():new ArrayList<>(List.of(new LinkedHashMap<>(span)));
            case "writeSpan" -> {writes++;var input=(Map<?,?>)values[2];span=new LinkedHashMap<>();span.put("seq",input.get("seq"));span.put("execution_round",0);for(String key:List.of("kind","name","status","currency"))span.put(key,input.get(key));for(String[] field:new String[][]{{"duration_ms","durationMs"},{"prompt_tokens","promptTokens"},{"completion_tokens","completionTokens"},{"tokens_known","tokensKnown"},{"estimated_cost","estimatedCost"}})span.put(field[0],input.get(field[1]));yield 1;}
            case "onlineWorkers" -> 1;
            default -> throw new AssertionError(method.getName());
        });
        var meters=new SimpleMeterRegistry();var changedMeters=new SimpleMeterRegistry();
        try{
            var store=new AgentExecutionStore(mapper,meters,new AgentBudgetService(null,100,2000000,64000){@Override public void record(Map<String,Object> run,int round,int seq,Map<String,Object> span){}},2,8,"CNY");var run=Map.<String,Object>of("id","fixture");
            var running=new LinkedHashMap<String,Object>(Map.of("seq",1,"kind","model_call","name","chat_completion","status","RUNNING","durationMs",0,"promptTokens",0,"completionTokens",0,"tokensKnown",false));running.put("errorCode",null);
            var first=new AgentExecutionStore.Progress("lease",1,Map.of("schema",1),running);
            store.persist(run,first);store.persist(run,first);
            require(writes==1,"Lost acknowledgement replay is idempotent");
            var complete=new LinkedHashMap<>(running);complete.putAll(Map.of("status","SUCCEEDED","durationMs",1234,"promptTokens",1000,"completionTokens",200,"tokensKnown",true));
            store.persist(run,new AgentExecutionStore.Progress("lease",2,Map.of("schema",1,"modelCalls",1),complete));
            var observation=store.observations("fixture");var usage=(Map<?,?>)observation.get("usage");
            require(Math.abs(((Number)usage.get("estimatedCost")).doubleValue()-.0036)<1e-9,"Cost uses actual input/output usage");
            require(((Number)usage.get("inputTokens")).longValue()==1000,"Actual tokens exposed");
            require(meters.get("agent_tokens").tag("type","input").counter().count()==1000,"Acknowledgement replay does not duplicate metrics");
            require(((Map<?,?>)((List<?>)observation.get("spans")).get(0)).get("trace_id").equals("fixture:0:1"),"Stable cross-service trace identifier");
            require(!observation.containsKey("runtime_json"),"Observation omits internal checkpoint payload");
            var changedPrice=new AgentExecutionStore(mapper,changedMeters,new AgentBudgetService(null,100,2000000,64000){@Override public void record(Map<String,Object> run,int round,int seq,Map<String,Object> span){}},100,100,"CNY");
            require(Math.abs(((Number)((Map<?,?>)changedPrice.observations("fixture").get("usage")).get("estimatedCost")).doubleValue()-.0036)<1e-9,"Historical cost does not change with new rates");
            rejected(()->store.persist(run,new AgentExecutionStore.Progress("lease",4,Map.of("schema",1),null)));
            rejected(()->store.persist(run,new AgentExecutionStore.Progress("lease",3,Map.of("schema",2),complete)));
            require(new AgentWorkerHealthIndicator(store,true).health().getStatus().getCode().equals("UP"),"Worker heartbeat contributes to health");
            var other=Map.<String,Object>of("id","other-model","request_json",Map.of("modelBinding",Map.of("id","openai")));
            span=null;version=0;saved=null;
            store.persist(other,new AgentExecutionStore.Progress("lease",1,Map.of("schema",1),complete));
            var otherUsage=(Map<?,?>)store.observations("other-model").get("usage");
            require(otherUsage.get("estimatedCost")==null,"Other providers never inherit legacy provider pricing");
            require(Boolean.FALSE.equals(otherUsage.get("costConfigured")),"Other provider cost is explicitly unconfigured");
        }finally{meters.close();changedMeters.close();}
        System.out.println("Agent execution checks passed: "+checks);
    }
}
