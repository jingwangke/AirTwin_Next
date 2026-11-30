package com.airtwin.web.airtwin;

import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import com.airtwin.common.core.domain.AjaxResult;
import com.airtwin.common.constant.Constants;
import com.airtwin.common.utils.SecurityUtils;

/** Authenticated capability endpoint; unimplemented computation is explicitly reported. */
@RestController
public class PlatformController
{
    private final JobService jobs;
    private final AgentService agent;
    public PlatformController(JobService jobs,AgentService agent) { this.jobs=jobs;this.agent=agent; }

    @GetMapping("/airtwin/permissions")
    public AjaxResult permissions()
    {
        var current=SecurityUtils.getLoginUser().getPermissions();
        return AjaxResult.success(current.stream().filter(p->p.startsWith("airtwin:") || Constants.ALL_PERMISSION.equals(p)).sorted().toList());
    }

    @GetMapping("/airtwin/capabilities")
    public AjaxResult capabilities()
    {
        var capabilities=new java.util.LinkedHashMap<String,Object>();
        for(String name:java.util.List.of("login","projects","sceneConfiguration","baseStationConfiguration","sceneRevisions","fileAssets","excelImportPreview","buildingImport","computeTasks","singleUavConstantAltitudePlanning")) capabilities.put(name,true);
        capabilities.put("platform","AirTwin"); capabilities.put("phase","static-radio-fleet");
        capabilities.put("agentEnabled",agent.enabled());
        var status=jobs.status();
        capabilities.put("publicRegistration",false); capabilities.put("radioMap",jobs.radioEnabled() && Boolean.TRUE.equals(status.get("radioWorkerOnline"))); capabilities.put("trajectoryPlanning",false);
        capabilities.put("radioMapEnabled",jobs.radioEnabled());
        capabilities.put("staticRadioMultiUavPlanning",true);
        capabilities.put("orderedWaypointPlanning",true);
        capabilities.put("fixedSectorActivityPlanning",true);
        capabilities.put("scheduledSectorActivityPlanning",true);
        capabilities.put("boundedWaypointAssignment",true);
        capabilities.put("fleetTaskTimeWindows",true);
        capabilities.put("dynamicLoadAwarePlanning",false);
        capabilities.put("radioWorkerOnline",status.get("radioWorkerOnline"));
        capabilities.put("workerOnline",status.get("workerOnline"));
        return AjaxResult.success(capabilities);
    }
}
