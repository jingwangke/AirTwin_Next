package com.airtwin.web.airtwin;
import java.util.Map;
import org.springframework.web.bind.annotation.*;
import com.airtwin.common.core.domain.AjaxResult;

@RestController
public class HealthController {
    private final HealthStatusService health;
    public HealthController(HealthStatusService health){this.health=health;}
    @GetMapping("/health/live") public Map<String,String> live(){return Map.of("status","up");}
    @GetMapping("/airtwin/health") public AjaxResult ready(){var checks=health.status();boolean ready=Boolean.TRUE.equals(checks.get("ready"));return new AjaxResult(ready?200:503,ready?"ready":"degraded",checks);}
}
