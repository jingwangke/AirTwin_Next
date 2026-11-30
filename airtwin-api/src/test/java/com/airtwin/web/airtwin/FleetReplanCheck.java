package com.airtwin.web.airtwin;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import com.airtwin.common.exception.ServiceException;

public final class FleetReplanCheck
{
    private static final SceneModels.Bounds BOUNDS = new SceneModels.Bounds(0d,0d,100d,100d,50d);
    private static final FleetReplan.Additions NONE = new FleetReplan.Additions(0,0);

    public static void main(String[] args)
    {
        var a=List.of(0,0,20);var b=List.of(20,0,20);
        var task=Map.of("uavId","UAV1","start",a,"goal",b,"waypoints",List.of());
        var prior=Map.<String,Object>of("tasks",List.of(task),"presenceMode","mission-active","minSinrDb",-8);
        var result=Map.of("paths",List.of(Map.of("uavId","UAV1","points",List.of(a,b),
            "timesSeconds",List.of(0,10),"waypointVisits",List.of())));
        var next=new LinkedHashMap<String,Object>(prior);
        var tail=new LinkedHashMap<String,Object>(task);
        tail.put("start",List.of(10,0,20));tail.put("earliestDepartureSeconds",5);
        next.put("tasks",List.of(tail));next.put("radioJobId","radio");next.put("replanContext",Map.of());
        FleetReplan.verify(prior,result,next,5,NONE,"radio",BOUNDS);
        tail.put("start",List.of(11,0,20));
        reject(()->FleetReplan.verify(prior,result,next,5,NONE,"radio",BOUNDS));
        tail.put("start",List.of(10,0,20));next.put("minSinrDb",-40);
        reject(()->FleetReplan.verify(prior,result,next,5,NONE,"radio",BOUNDS));
        next.put("minSinrDb",-8);
        reject(()->FleetReplan.verify(prior,result,next,10,NONE,"radio",BOUNDS));
        var zone=Map.of("xM",1,"yM",2,"radiusM",3);
        next.put("riskZones",List.of(zone));
        var legacy=Map.of("sourceJobId","source","eventTimeSeconds",5,"eventKind","risk");
        var riskOnly=FleetReplan.Additions.from(legacy,"risk");
        FleetReplan.verify(prior,result,next,5,riskOnly,"radio",BOUNDS);
        reject(()->FleetReplan.verify(prior,result,next,5,NONE,"radio",BOUNDS));
        var combined=Map.of("sourceJobId","source","eventTimeSeconds",5,"eventKind","combined","addedRiskZones",2,"addedNoFlyZones",1);
        var additions=FleetReplan.Additions.from(combined,"combined");
        reject(()->FleetReplan.Additions.from(combined,"risk"));
        reject(()->FleetReplan.Additions.from(legacy,"combined"));
        var withOriginal=new LinkedHashMap<>(prior);
        withOriginal.put("riskZones",List.of(zone));
        var both=new LinkedHashMap<>(next);
        var risk2=Map.of("xM",5,"yM",6,"radiusM",3);
        var risk3=Map.of("xM",7,"yM",8,"radiusM",3);
        both.put("replanContext",combined);
        both.put("riskZones",List.of(zone,risk2,risk3));
        both.put("noFlyZones",List.of(zone));
        FleetReplan.verify(withOriginal,result,both,5,additions,"radio",BOUNDS);
        reject(()->FleetReplan.verify(withOriginal,result,both,5,riskOnly,"radio",BOUNDS));
        both.put("riskZones",List.of(risk3,risk2,zone));
        reject(()->FleetReplan.verify(withOriginal,result,both,5,additions,"radio",BOUNDS));
        both.put("riskZones",List.of(zone,risk2,risk3));
        both.put("noFlyZones",List.of());
        reject(()->FleetReplan.verify(withOriginal,result,both,5,additions,"radio",BOUNDS));
        both.put("noFlyZones",List.of(Map.of("xM",1000,"yM",10,"radiusM",3)));
        reject(()->FleetReplan.verify(withOriginal,result,both,5,additions,"radio",BOUNDS));
        var auto=new LinkedHashMap<>(prior);
        auto.put("tasks",List.of(Map.of("uavId","UAV1")));
        auto.put("autoDepotHeightM",20);
        auto.put("unassignedWaypoints",List.of(Map.of("id","P1","position",b)));
        var resolved=new LinkedHashMap<>(result);
        resolved.put("taskAssignments",List.of(Map.of("uavId","UAV1","start",a,"goal",a)));
        var autoNext=new LinkedHashMap<>(next);
        autoNext.remove("riskZones");
        tail.put("goal",a);
        FleetReplan.verify(auto,resolved,autoNext,5,NONE,"radio",BOUNDS);
        tail.put("goal",b);
        reject(()->FleetReplan.verify(auto,resolved,autoNext,5,NONE,"radio",BOUNDS));
        System.out.println("AirTwin fleet replan checks passed");
    }
    private static void reject(Runnable action) {
        try { action.run(); } catch(ServiceException expected) { return; }
        throw new AssertionError("Unsafe continuation accepted");
    }
}
