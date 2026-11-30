package com.airtwin.web.airtwin;
import java.util.*;
import com.airtwin.web.airtwin.mapper.AirTwinCapacityMapper;
import com.airtwin.common.exception.ServiceException;
import org.springframework.stereotype.Service;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.transaction.annotation.*;
@Service
public class CapacityService {
 private final AirTwinCapacityMapper mapper;private final Map<String,Integer> limits;
 public CapacityService(AirTwinCapacityMapper mapper,@Value("${QUEUE_MAX_ACTIVE:100}") int compute,@Value("${QUEUE_MAX_RADIO:8}") int radio,@Value("${QUEUE_MAX_AGENT:32}") int agent,@Value("${QUEUE_MAX_IMPORTS:8}") int imports){
  this.mapper=mapper;limits=Map.of("COMPUTE",compute,"RADIO",radio,"AGENT",agent,"IMPORT",imports);
  if(limits.values().stream().anyMatch(v->v<1||v>400))throw new IllegalArgumentException("Capacity limits must be 1..400");
 }
 @Transactional(propagation=Propagation.MANDATORY)
 public void reserve(String lane,String id){
  var rows=mapper.available(lane,limits.get(lane));if(rows.isEmpty())throw new ServiceException("系统任务容量已满",429);
  mapper.occupy(lane,((Number)rows.get(0).get("position")).intValue(),Set.of("COMPUTE","RADIO").contains(lane)?id:null,"AGENT".equals(lane)?id:null,"IMPORT".equals(lane)?id:null);
 }
}
