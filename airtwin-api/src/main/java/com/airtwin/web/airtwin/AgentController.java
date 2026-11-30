package com.airtwin.web.airtwin;

import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import com.airtwin.common.core.domain.AjaxResult;
import com.airtwin.common.utils.SecurityUtils;

@RestController
@RequestMapping("/airtwin/projects/{projectId}/agent/runs")
public class AgentController {
    private final AgentService agent;
    public AgentController(AgentService agent) {this.agent=agent;}
    @GetMapping public AjaxResult list(@PathVariable String projectId) {return AjaxResult.success(agent.list(SecurityUtils.getUserId(),projectId));}
    @PostMapping public AjaxResult create(@PathVariable String projectId,@Valid @RequestBody AgentService.Request request) {return AjaxResult.success(agent.create(SecurityUtils.getUserId(),projectId,request));}
    @GetMapping("/{id}") public AjaxResult get(@PathVariable String projectId,@PathVariable String id) {return AjaxResult.success(agent.get(SecurityUtils.getUserId(),projectId,id));}
    @PostMapping("/{id}/reply") public AjaxResult reply(@PathVariable String projectId,@PathVariable String id,@Valid @RequestBody AgentService.Reply request) {return AjaxResult.success(agent.reply(SecurityUtils.getUserId(),projectId,id,request));}
    @com.airtwin.common.annotation.Log(title="AirTwin Agent 操作确认",businessType=com.airtwin.common.enums.BusinessType.OTHER)
    @PostMapping("/{id}/confirm") public AjaxResult confirm(@PathVariable String projectId,@PathVariable String id,@Valid @RequestBody AgentService.Confirm request) {return AjaxResult.success(agent.confirm(SecurityUtils.getUserId(),projectId,id,request));}
    @PostMapping("/{id}/cancel") public AjaxResult cancel(@PathVariable String projectId,@PathVariable String id) {return AjaxResult.success(agent.cancel(SecurityUtils.getUserId(),projectId,id));}
    @com.airtwin.common.annotation.Log(title="AirTwin 对话删除",businessType=com.airtwin.common.enums.BusinessType.DELETE)
    @DeleteMapping("/{id}") public AjaxResult delete(@PathVariable String projectId,@PathVariable String id) {agent.deleteConversation(SecurityUtils.getUserId(),projectId,id);return AjaxResult.success();}
}
