package com.ruoyi.web.airtwin;

import java.util.Map;
import com.ruoyi.common.core.domain.AjaxResult;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/airtwin/agent/models")
public class AgentModelsController {
    private final AgentModelCatalog models;
    public AgentModelsController(AgentModelCatalog models){this.models=models;}
    @GetMapping public AjaxResult list(){return AjaxResult.success(Map.of("models",models.list(),"defaultId",models.defaultId()));}
}
