package com.airtwin.web.airtwin;
import org.springframework.web.bind.annotation.*;
import com.airtwin.common.core.domain.AjaxResult;
import com.airtwin.common.utils.SecurityUtils;

@RestController
@RequestMapping("/airtwin/projects/{projectId}/agent/conversations")
public class AgentConversationController {
    private final AgentService agent;
    public AgentConversationController(AgentService agent){this.agent=agent;}
    @GetMapping("/{id}") public AjaxResult get(@PathVariable String projectId,@PathVariable String id,@RequestParam(required=false) Integer beforeTurn,@RequestParam(defaultValue="30") int size){return AjaxResult.success(agent.conversationTurns(SecurityUtils.getUserId(),projectId,id,beforeTurn,size));}
}
