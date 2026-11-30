package com.airtwin.web.airtwin;
import java.util.*;import org.springframework.stereotype.Service;import org.springframework.transaction.annotation.*;import org.springframework.beans.factory.annotation.Value;
import com.airtwin.web.airtwin.mapper.AirTwinBudgetMapper;import com.airtwin.common.exception.ServiceException;
@Service
public class AgentBudgetService {
 private final AirTwinBudgetMapper mapper;private final long calls,tokens,reservation;
 public AgentBudgetService(AirTwinBudgetMapper mapper,@Value("${AGENT_DAILY_CALLS:100}") long calls,@Value("${AGENT_DAILY_TOKENS:2000000}") long tokens,@Value("${AGENT_CALL_TOKEN_RESERVE:64000}") long reservation){this.mapper=mapper;this.calls=calls;this.tokens=tokens;this.reservation=reservation;if(calls<1||calls>1000000||tokens<1||tokens>1000000000000L||reservation<1||reservation>tokens)throw new IllegalArgumentException("Invalid Agent budget");}
 @Transactional(propagation=Propagation.MANDATORY) public void record(Map<String,Object> run,int round,int seq,Map<String,Object> span){
  if(!"model_call".equals(span.get("kind")))return;String id=(String)run.get("id");long owner=((Number)run.get("owner_id")).longValue();var old=mapper.call(id,round,seq);
  if("RUNNING".equals(span.get("status"))){if(!old.isEmpty())return;var day=java.time.LocalDate.now(java.time.ZoneOffset.UTC);mapper.init(owner,day);if(mapper.reserve(owner,day,calls,tokens,reservation)!=1)throw new ServiceException("AGENT_DAILY_BUDGET_EXCEEDED",429);mapper.insert(id,round,seq,owner,day,reservation);}
  else if(Boolean.TRUE.equals(span.get("tokensKnown"))&&!old.isEmpty()&&!Boolean.TRUE.equals(old.get(0).get("settled"))&&!Integer.valueOf(1).equals(old.get(0).get("settled"))){long actual=((Number)span.get("promptTokens")).longValue()+((Number)span.get("completionTokens")).longValue();var item=old.get(0);if(mapper.settle(id,round,seq,actual)==1)mapper.adjust(owner,item.get("day_utc"),actual-((Number)item.get("charged")).longValue());}
 }
 @Transactional(readOnly=true) public Map<String,Object> usage(long owner){var rows=mapper.usage(owner);var result=new LinkedHashMap<String,Object>();if(!rows.isEmpty())result.putAll(rows.get(0));else{result.put("calls",0);result.put("tokens",0);}result.put("maxCalls",calls);result.put("maxTokens",tokens);result.put("callReservation",reservation);return result;}
}
