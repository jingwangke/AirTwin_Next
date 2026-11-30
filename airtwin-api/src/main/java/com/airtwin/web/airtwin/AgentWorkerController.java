package com.airtwin.web.airtwin;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;
import com.airtwin.common.core.domain.AjaxResult;
import com.airtwin.common.exception.ServiceException;

/** Dedicated credential: neither compute-worker keys nor user tokens authorize agent calls. */
@RestController
@RequestMapping("/internal/agent")
public class AgentWorkerController {
    private final AgentService agent;
    private final QueueMetrics metrics;
    private final String secret;
    public AgentWorkerController(AgentService agent,QueueMetrics metrics,@Value("${AGENT_SECRET:}") String secret) {this.agent=agent;this.metrics=metrics;this.secret=secret;}
    private void check(String key) {
        if(secret.length()<32 || key==null || !MessageDigest.isEqual(secret.getBytes(StandardCharsets.UTF_8),key.getBytes(StandardCharsets.UTF_8)))throw new ServiceException("Agent authentication required",401);
    }
    @PostMapping("/claim") public AjaxResult claim(@RequestHeader(value="X-AirTwin-Agent-Key",required=false) String key) {check(key);return AjaxResult.success(metrics.claim("agent",agent::claim));}
    @PostMapping("/heartbeat") public AjaxResult heartbeat(@RequestHeader(value="X-AirTwin-Agent-Key",required=false) String key,@Valid @RequestBody AgentExecutionStore.Heartbeat input){check(key);return AjaxResult.success(agent.heartbeat(input));}
    @PostMapping("/runs/{id}/progress") public AjaxResult progress(@RequestHeader(value="X-AirTwin-Agent-Key",required=false) String key,@PathVariable String id,@Valid @RequestBody AgentExecutionStore.Progress input){check(key);agent.progress(id,input);return AjaxResult.success();}
    @PostMapping("/runs/{id}/tools") public AjaxResult tool(@RequestHeader(value="X-AirTwin-Agent-Key",required=false) String key,@PathVariable String id,@Valid @RequestBody AgentService.Tool request) {check(key);return AjaxResult.success(agent.tool(id,request));}
    @PostMapping("/runs/{id}/checkpoint") public AjaxResult checkpoint(@RequestHeader(value="X-AirTwin-Agent-Key",required=false) String key,@PathVariable String id,@Valid @RequestBody AgentService.Checkpoint request) {check(key);agent.checkpoint(id,request);return AjaxResult.success();}
}
