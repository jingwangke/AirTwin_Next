package com.airtwin.web.airtwin;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import com.airtwin.common.exception.ServiceException;

/** Verifies that an event task is a continuation of the saved trajectory, not an unrelated plan. */
final class FleetReplan
{
    private static final int MAX_ZONES = 100;
    private static final Set<String> LEGACY_CONTEXT = Set.of("sourceJobId","eventTimeSeconds","eventKind");
    private static final Set<String> ZONE_CONTEXT = Set.of("sourceJobId","eventTimeSeconds","eventKind","addedRiskZones","addedNoFlyZones");
    private static final Set<String> ZONE_FIELDS = Set.of("xM","yM","radiusM","minAltitudeM","maxAltitudeM");

    private FleetReplan() {}

    record Additions(int risk, int noFly)
    {
        static Additions from(Map<?,?> context, String event)
        {
            if(context.keySet().equals(LEGACY_CONTEXT)) {
                return switch(event) {
                    case "normal" -> new Additions(0,0);
                    case "risk" -> new Additions(1,0);
                    case "nofly" -> new Additions(0,1);
                    default -> throw invalidContext();
                };
            }
            if(!context.keySet().equals(ZONE_CONTEXT)) throw invalidContext();
            int risk=count(context.get("addedRiskZones")), noFly=count(context.get("addedNoFlyZones"));
            String kind=risk>0?(noFly>0?"combined":"risk"):(noFly>0?"nofly":"normal");
            if(!kind.equals(event)) throw invalidContext();
            return new Additions(risk,noFly);
        }
        private static int count(Object value) {
            if(value instanceof Number n && n.doubleValue()>=0 && n.doubleValue()<=MAX_ZONES
                && n.doubleValue()==n.intValue()) return n.intValue();
            throw invalidContext();
        }
        private static ServiceException invalidContext() { return new ServiceException("重规划事件记录无效",400); }
    }

    static void verify(Map<String,Object> prior, Map<?,?> result, Map<String,Object> submitted,
                       double time, Additions additions, String radio, SceneModels.Bounds bounds)
    {
        if(!"mission-active".equals(prior.get("presenceMode")) || prior.containsKey("sectorActivitySchedule"))
            reject("仅支持静态无线图巡检任务的续规划");
        double step=number(prior.getOrDefault("timeStepSeconds",1));
        if(step<=0 || Math.abs(time/step-Math.rint(time/step))>1e-7) reject("事件时刻必须对齐原任务时间步长");
        var original=list(prior.get("tasks"));
        var paths=list(result.get("paths"));
        if(paths.size()!=original.size() || paths.isEmpty()) reject("原任务缺少可接续轨迹");
        var expected=new LinkedHashMap<String,Object>(prior);
        var remaining=new ArrayList<Map<Object,Object>>();
        var seen=new java.util.HashSet<>();
        for(Object raw:paths) {
            var path=map(raw);
            Object id=path.get("uavId");
            if(id==null||!seen.add(id)) reject("原任务轨迹编号无效");
            var task=original.stream().map(FleetReplan::map).filter(t->id.equals(t.get("uavId")))
                .findFirst().orElseThrow(()->new ServiceException("原任务缺少对应无人机",409));
            var times=list(path.get("timesSeconds"));
            var points=list(path.get("points"));
            if(times.isEmpty() || times.size()!=points.size()) reject("原任务轨迹不完整");
            if(time>=number(times.get(times.size()-1))) continue;
            var next=new LinkedHashMap<Object,Object>(task);
            next.put("start",position(times,points,time));
            if(prior.containsKey("autoDepotHeightM")) {
                var assigned=list(result.get("taskAssignments")).stream().map(FleetReplan::map)
                    .filter(t->id.equals(t.get("uavId"))).findFirst()
                    .orElseThrow(()->new ServiceException("原任务缺少返航基地",409));
                next.put("goal",list(assigned.get("goal")));
            }
            next.put("earliestDepartureSeconds",Math.max(time,number(times.get(0))));
            var visits=new ArrayList<Map<String,Object>>();
            for(Object v:list(path.get("waypointVisits"))) {
                var visit=map(v);
                double departure=number(visit.get("departureSeconds"));
                if(departure<=time) continue;
                visits.add(Map.of("id",visit.get("id"),"position",visit.get("position"),
                    "dwellSeconds",departure-Math.max(time,number(visit.get("arrivalSeconds")))));
            }
            next.put("waypoints",visits);
            remaining.add(next);
        }
        if(remaining.isEmpty()) reject("该时刻所有无人机均已完成任务");
        expected.put("tasks",remaining);
        expected.remove("unassignedWaypoints");
        expected.remove("autoDepotHeightM");
        expected.put("radioJobId",radio);
        appendZones(expected,submitted,"riskZones","风险区",additions.risk(),bounds);
        appendZones(expected,submitted,"noFlyZones","禁飞区",additions.noFly(),bounds);
        expected.put("replanContext",submitted.get("replanContext"));
        if(!equivalent(expected,submitted)) reject("续规划输入与原任务轨迹或约束不一致，请重新打开原记录");
    }

    private static void appendZones(Map<String,Object> expected, Map<String,Object> submitted, String key,
                                    String label, int count, SceneModels.Bounds bounds)
    {
        if(count==0) return; // The full comparison below still checks that unselected zones are unchanged.
        var before=list(expected.getOrDefault(key,List.of()));
        if(!(submitted.get(key) instanceof List<?> after) || after.size()>MAX_ZONES
            || after.size()!=before.size()+count || !equivalent(before,after.subList(0,before.size())))
            throw new ServiceException(label+"新增数量与事件不符，或修改了原有约束",409);
        for(int i=before.size();i<after.size();i++) {
            if(!(after.get(i) instanceof Map<?,?> zone) || !ZONE_FIELDS.containsAll(zone.keySet())
                || !between(zone.get("xM"),0,bounds.widthM()) || !between(zone.get("yM"),0,bounds.lengthM())
                || !between(zone.get("radiusM"),.1,100000))
                throw new ServiceException(label+"的中心或半径无效",400);
            Object floor=zone.containsKey("minAltitudeM")?zone.get("minAltitudeM"):0;
            Object ceiling=zone.containsKey("maxAltitudeM")?zone.get("maxAltitudeM"):bounds.maxAltitudeM();
            if(!between(floor,0,bounds.maxAltitudeM()) || !between(ceiling,0,bounds.maxAltitudeM())
                || ((Number)ceiling).doubleValue()<=((Number)floor).doubleValue())
                throw new ServiceException(label+"的高度范围无效",400);
        }
        expected.put(key,after);
    }

    private static boolean between(Object value,double min,double max) {
        return value instanceof Number n && n.doubleValue()>=min && n.doubleValue()<=max;
    }

    private static Object position(List<?> times,List<?> points,double time)
    {
        if(time<=number(times.get(0))) return points.get(0);
        for(int i=1;i<times.size();i++) {
            double end=number(times.get(i));
            if(time>=end) continue;
            double start=number(times.get(i-1)), f=(time-start)/(end-start);
            var a=list(points.get(i-1));var b=list(points.get(i));
            var xyz=new ArrayList<Double>(3);
            for(int j=0;j<3;j++) xyz.add(number(a.get(j))+f*(number(b.get(j))-number(a.get(j))));
            return xyz;
        }
        return points.get(points.size()-1);
    }

    private static boolean equivalent(Object a,Object b)
    {
        if(a instanceof Number x && b instanceof Number y) return Math.abs(x.doubleValue()-y.doubleValue())<=1e-8;
        if(a instanceof Map<?,?> x && b instanceof Map<?,?> y)
            return x.keySet().equals(y.keySet())&&x.entrySet().stream().allMatch(e->equivalent(e.getValue(),y.get(e.getKey())));
        if(a instanceof List<?> x && b instanceof List<?> y) {
            if(x.size()!=y.size())return false;
            for(int i=0;i<x.size();i++) if(!equivalent(x.get(i),y.get(i)))return false;
            return true;
        }
        return java.util.Objects.equals(a,b);
    }
    private static Map<?,?> map(Object value) {
        if(value instanceof Map<?,?> m)return m;
        throw new ServiceException("原任务数据格式不完整",409);
    }
    private static List<?> list(Object value) {
        if(value instanceof List<?> l)return l;
        throw new ServiceException("原任务数据格式不完整",409);
    }
    private static double number(Object value) {
        if(value instanceof Number n && Double.isFinite(n.doubleValue()))return n.doubleValue();
        throw new ServiceException("原任务轨迹时间或坐标无效",409);
    }
    private static void reject(String message) { throw new ServiceException(message,409); }
}
