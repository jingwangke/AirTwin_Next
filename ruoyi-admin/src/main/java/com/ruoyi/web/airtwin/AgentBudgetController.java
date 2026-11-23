package com.ruoyi.web.airtwin;
import org.springframework.web.bind.annotation.*;import com.ruoyi.common.core.domain.AjaxResult;import com.ruoyi.common.utils.SecurityUtils;
@RestController public class AgentBudgetController {
 private final AgentBudgetService budgets;public AgentBudgetController(AgentBudgetService budgets){this.budgets=budgets;}
 @GetMapping("/airtwin/agent/budget") public AjaxResult usage(){return AjaxResult.success(budgets.usage(SecurityUtils.getUserId()));}
}
