package com.airtwin.web.airtwin;

import com.airtwin.common.exception.ServiceException;
import java.util.LinkedHashMap;
import java.util.Map;
import tools.jackson.databind.json.JsonMapper;

/** DB-free validation and idempotency checks for the viewport hint envelope. */
public final class AgentUiContextCheck {
    private static final JsonMapper JSON=JsonMapper.builder().build();
    private static int checks;

    private static void require(boolean value,String reason) {
        checks++;
        if(!value)throw new AssertionError(reason);
    }

    private static void rejected(Map<?,?> context) {
        try {AgentService.normalizeUiContext(context,JSON);}
        catch(ServiceException failure) {require(Integer.valueOf(400).equals(failure.getCode()),"Bad viewport data must return 400");return;}
        throw new AssertionError("Expected malformed context to be rejected");
    }

    public static void main(String[] args) {
        require(AgentService.normalizeUiContext(null,JSON)==null,"Optional context may be absent");
        require(AgentService.normalizeUiContext(Map.of(),JSON)==null,"Empty context normalizes to absent");
        var active=Map.of("selectedStationId","BS-03","activeHeightM",40,"activeMetric","sinrDb","focusedUavId","UAV1");
        var normalized=AgentService.normalizeUiContext(active,JSON);
        require(normalized.equals(Map.of("selectedStationId","BS-03","activeHeightM",40.0,"activeMetric","sinrDb","focusedUavId","UAV1")),"All four fields are retained with canonical height");
        rejected(Map.of("ownerId",17));
        rejected(Map.of("activeHeightM","40"));
        rejected(Map.of("activeHeightM",Double.NaN));
        rejected(Map.of("activeHeightM",Double.POSITIVE_INFINITY));
        rejected(Map.of("focusedUavId",Map.of("id","UAV1")));
        rejected(Map.of("selectedStationId","\nBS-03"));
        rejected(Map.of("selectedStationId","   "));
        rejected(Map.of("activeMetric","x".repeat(257)));
        rejected(Map.of("activeMetric","测".repeat(256),"focusedUavId","测".repeat(256),"selectedStationId","测".repeat(256)));

        Map<String,Object> omitted=new LinkedHashMap<>(Map.of("message","解释 SINR"));
        Map<String,Object> empty=new LinkedHashMap<>(omitted);
        empty.put("uiContext",Map.of());
        AgentService.normalizeRequestUiContext(empty,JSON);
        require(empty.equals(omitted),"Omitted and empty UI context must compare equally on requestKey retry");
        Map<String,Object> stored=new LinkedHashMap<>(Map.of("uiContext",active));
        AgentService.normalizeRequestUiContext(stored,JSON);
        require(stored.equals(Map.of("uiContext",normalized)),"Integral and decimal height representations compare equally");
        require(!stored.equals(Map.of("uiContext",AgentService.normalizeUiContext(Map.of("activeHeightM",60),JSON))),"A different context remains distinct on requestKey retry");
        require("通过".equals(AgentService.auditStatus(Boolean.TRUE))&&"未通过".equals(AgentService.auditStatus(Boolean.FALSE)),"Audit booleans format in Chinese");
        require("暂无记录".equals(AgentService.auditStatus(null)),"Missing audit evidence remains unknown");
        System.out.println("Agent UI context checks passed: "+checks);
    }
}
