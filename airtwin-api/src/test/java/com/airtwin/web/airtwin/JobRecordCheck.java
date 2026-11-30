package com.airtwin.web.airtwin;

import com.airtwin.common.exception.ServiceException;
import com.airtwin.web.airtwin.mapper.AirTwinJobMapper;
import java.lang.reflect.Proxy;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Checks the service rules for reruns without touching a live database. */
public final class JobRecordCheck
{
    public static void main(String[] args)
    {
        var rows = new HashMap<String,Map<String,Object>>();
        var keys = new HashMap<String,String>();
        long[] dependents = {0};
        var mapper = (AirTwinJobMapper)Proxy.newProxyInstance(AirTwinJobMapper.class.getClassLoader(),
            new Class<?>[]{AirTwinJobMapper.class}, (proxy, method, a) -> switch(method.getName())
        {
            case "lockOwner" -> List.of();
            case "selectOwnedProject" -> "p".equals(a[0]) && Long.valueOf(1).equals(a[1]) ? List.of(Map.of("id","p")) : List.of();
            case "selectByRequestKey" -> keys.containsKey(a[1]) ? List.of(rows.get(keys.get(a[1]))) : List.of();
            case "selectInput","selectJob" -> rows.containsKey(a[0]) ? List.of(new HashMap<>(rows.get(a[0]))) : List.of();
            case "selectRecordRuns" -> rows.values().stream()
                    .filter(r -> a[0].equals(r.get("id")) || a[0].equals(r.get("record_id")))
                    .sorted((x,y) -> Integer.compare((int)y.get("run_number"),(int)x.get("run_number"))).toList();
            case "countOwnerActiveJobs" -> 0L;
            case "insertJob" -> {
                var row = new HashMap<String,Object>();
                String id=(String)a[0];
                row.put("id",id); row.put("project_id",a[1]); row.put("scene_id",a[2]); row.put("scene_version",a[3]);
                row.put("kind",a[5]); row.put("options",a[6]); row.put("record_id",a[9]); row.put("run_number",a[10]);
                row.put("state","QUEUED"); row.put("created_epoch_ms",0L); row.put("updated_epoch_ms",0L);
                if(a[7]!=null) keys.put((String)a[7],id);
                rows.put(id,row);
                yield 1;
            }
            case "countRecordDependents","countDependents" -> dependents[0];
            case "countReplanReferences" -> "REPLAN_SOURCE".equals(rows.get(a[0]).get("test_reference")) ? 1L : 0L;
            case "deleteJob" -> rows.remove(a[0])!=null ? 1 : 0;
            case "deleteRecordRuns" -> {
                rows.values().removeIf(r -> a[0].equals(r.get("id")) || a[0].equals(r.get("record_id")));
                yield 1;
            }
            default -> throw new AssertionError("Unexpected mapper call: "+method);
        });
        var scenes=new SceneService(null,null) {
            @Override public Map<String,Object> get(long owner,String project,String id,Integer version) {
                return Map.of("document",new SceneModels.Document("test",null,null,List.of(),null,null));
            }
        };
        var service=new JobService(mapper,scenes,new CapacityService(null,100,8,32,8){@Override public void reserve(String lane,String id){}});
        var original=input(1,"original");
        String id=(String)service.submit(1,"p",original).get("id");
        String independent=(String)service.submit(1,"p",input(1,"independent")).get("id");
        expect(404,()->service.rerun(2,"p",id,input(1,"foreign")));
        expect(409,()->service.rerun(1,"p",id,input(2,"other-revision")));
        expect(409,()->service.rerun(1,"p",id,input(1,"active")));
        rows.get(id).put("state","SUCCEEDED");
        expect(409,()->service.rerun(1,"p",id,input(1,"unchanged")));
        expect(409,()->service.rerun(1,"p",id,new JobService.Input("scene",1,JobService.Kind.VALIDATE_SCENE,
            Map.of("heightField","height_m","inputCoordinates","WGS84"),"default-spelling")));
        var second=service.rerun(1,"p",id,input(1,"second"));
        String secondId=(String)second.get("id");
        require(id.equals(second.get("record_id")) && Integer.valueOf(2).equals(second.get("run_number")));
        require(secondId.equals(service.rerun(1,"p",id,input(1,"second")).get("id")));
        expect(409,()->service.submit(1,"p",input(1,"second")));
        expect(409,()->service.deleteRecord(1,"p",id));
        expect(409,()->service.deleteVersion(1,"p",secondId));
        expect(404,()->service.deleteVersion(2,"p",id));
        rows.get(secondId).put("state","FAILED");
        var third=service.rerun(1,"p",secondId,input(1,"third"));
        require(id.equals(third.get("record_id")) && Integer.valueOf(3).equals(third.get("run_number")));
        require("SUCCEEDED".equals(service.get(1,"p",id,false).get("state")));
        rows.get(third.get("id")).put("state","SUCCEEDED");
        expect(409,()->service.delete(1,"p",id));
        dependents[0]=1;
        expect(409,()->service.deleteRecord(1,"p",id));
        expect(409,()->service.deleteVersion(1,"p",id));
        dependents[0]=0;
        rows.get(id).put("test_reference","REPLAN_SOURCE");
        expect(409,()->service.deleteVersion(1,"p",id));
        rows.get(id).remove("test_reference");
        service.deleteVersion(1,"p",id);
        require(!rows.containsKey(id)&&id.equals(rows.get(secondId).get("record_id")));
        var fourth=service.rerun(1,"p",(String)third.get("id"),input(1,"fourth"));
        require(id.equals(fourth.get("record_id"))&&Integer.valueOf(4).equals(fourth.get("run_number")));
        rows.get(fourth.get("id")).put("state","FAILED");
        service.deleteVersion(1,"p",secondId);
        service.deleteVersion(1,"p",(String)fourth.get("id"));
        expect(409,()->service.deleteVersion(1,"p",(String)third.get("id")));
        service.deleteRecord(1,"p",id);
        require(rows.keySet().equals(java.util.Set.of(independent)));
        var doc=new SceneModels.Document("test",null,new SceneModels.Bounds(0d,0d,100d,100d,200d),List.of(),null,null);
        var radio=Map.<String,Object>of("heightsM",List.of(20,40));
        require(JobOptionComparison.same(JobService.Kind.RADIO_MAP,doc,radio,
            Map.of("heightsM",List.of(40d,20d),"gridResolutionM",10d,"includeSectorPower",false)));
        require(!JobOptionComparison.same(JobService.Kind.RADIO_MAP,doc,radio,Map.of("heightsM",List.of(20,40),"gridResolutionM",25)));
        var fleet=Map.<String,Object>of("altitudeLayersM",List.of(60,100),"tasks",List.of(Map.of("uavId","UAV1")),
            "noFlyZones",List.of(Map.of("xM",10,"yM",20,"radiusM",5)));
        var fleetDraft=new HashMap<>(fleet);
        fleetDraft.put("altitudeLayersM",List.of(100d,60d));
        fleetDraft.put("tasks",List.of(Map.of("uavId","UAV1","earliestDepartureSeconds",0d,"latestArrivalSeconds",120,"waypoints",List.of())));
        fleetDraft.put("noFlyZones",List.of(Map.of("xM",10d,"yM",20,"radiusM",5,"minAltitudeM",0,"maxAltitudeM",200)));
        require(JobOptionComparison.same(JobService.Kind.FLEET_PLAN,doc,fleet,fleetDraft));
        fleetDraft.put("speedMps",12d);
        require(!JobOptionComparison.same(JobService.Kind.FLEET_PLAN,doc,fleet,fleetDraft));
        System.out.println("AirTwin job record checks passed");
    }
    private static JobService.Input input(int revision,String key)
    {
        Map<String,Object> options=switch(key) {
            case "second" -> Map.of("inputCoordinates","LOCAL_ENU");
            case "third" -> Map.of("inputCoordinates","LOCAL_ENU","heightField","HEIGHT");
            default -> Map.of();
        };
        return new JobService.Input("scene",revision,JobService.Kind.VALIDATE_SCENE,options,key);
    }
    private static void expect(int code,Runnable action)
    {
        try { action.run(); }
        catch(ServiceException ex) { require(Integer.valueOf(code).equals(ex.getCode()));return; }
        throw new AssertionError("Expected service error "+code);
    }
    private static void require(boolean value)
    {
        if(!value)throw new AssertionError("Job record contract failed");
    }
}
