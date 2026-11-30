package com.airtwin.web.airtwin;

import java.util.Map;
import com.airtwin.common.core.domain.AjaxResult;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/airtwin/agent/models")
public class AgentModelsController {
    private final AgentModelCatalog models;
    public AgentModelsController(AgentModelCatalog models){this.models=models;}
    @GetMapping public AjaxResult list(){return AjaxResult.success(Map.of("models",models.list(),"defaultId",models.defaultId()));}
}
