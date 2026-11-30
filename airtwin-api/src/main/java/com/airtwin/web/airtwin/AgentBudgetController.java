package com.airtwin.web.airtwin;
import org.springframework.web.bind.annotation.*;import com.airtwin.common.core.domain.AjaxResult;import com.airtwin.common.utils.SecurityUtils;
@RestController public class AgentBudgetController {
 private final AgentBudgetService budgets;public AgentBudgetController(AgentBudgetService budgets){this.budgets=budgets;}
 @GetMapping("/airtwin/agent/budget") public AjaxResult usage(){return AjaxResult.success(budgets.usage(SecurityUtils.getUserId()));}
}
