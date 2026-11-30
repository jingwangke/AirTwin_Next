package com.airtwin.web.airtwin;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Compare the parameters of a saved run, not their JSON spelling or default-field presence. */
final class JobOptionComparison
{
    private JobOptionComparison() {}

    static boolean same(JobService.Kind kind, SceneModels.Document document, Map<String,Object> original, Map<String,Object> submitted)
    {
        return canonical(effective(kind,document,original)).equals(canonical(effective(kind,document,submitted)));
    }

    private static Map<String,Object> effective(JobService.Kind kind, SceneModels.Document doc, Map<String,Object> options)
    {
        var copy=new LinkedHashMap<>(options);
        if(kind==JobService.Kind.RADIO_MAP || kind==JobService.Kind.VALIDATE_SCENE)
        {
            var geometry=doc.geometrySettings();
            defaults(copy,Map.of("inputCoordinates",geometry==null?"WGS84":geometry.inputCoordinates(),
                "heightField",geometry==null?"height_m":geometry.heightField(),"dbfEncoding","utf-8"));
        }
        if(kind==JobService.Kind.RADIO_MAP)
        {
            defaults(copy,Map.of("gridResolutionM",10,"includeSectorPower",false,"maxDepth",3,"seed",41));
            sortHeights(copy,"heightsM");
            if(copy.get("heightsM") instanceof List<?> heights && !heights.isEmpty())
            {
                long sectors=doc.baseStations().stream().mapToLong(station->station.sectors().size()).sum();
                if(sectors>0)copy.putIfAbsent("samplesPerTx",Math.min(1_000_000,8_000_000/(sectors*heights.size())));
            }
        }
        if(kind==JobService.Kind.FLEET_PLAN)
        {
            defaults(copy,Map.ofEntries(
                Map.entry("gridResolutionM",10),Map.entry("timeStepSeconds",1),Map.entry("speedMps",10),
                Map.entry("climbSpeedMps",3),Map.entry("descentSpeedMps",3),Map.entry("safetyMarginM",2),
                Map.entry("horizontalSeparationM",5),Map.entry("verticalSeparationM",3),Map.entry("minSinrDb",-8),
                Map.entry("communicationWeight",0),Map.entry("maxDurationSeconds",120),Map.entry("maxCbsNodes",80),
                Map.entry("maxLowLevelExpansions",30000),Map.entry("presenceMode","continuous"),Map.entry("centeredGrid",false)));
            sortHeights(copy,"altitudeLayersM");
            for(String name:List.of("noFlyZones","riskZones"))
            {
                copy.putIfAbsent(name,List.of());
                if(doc.bounds()!=null && copy.get(name) instanceof List<?> zones)
                    copy.put(name,zones.stream().map(zone->withDefaults(zone,Map.of("minAltitudeM",0,"maxAltitudeM",doc.bounds().maxAltitudeM()))).toList());
            }
            if(copy.get("tasks") instanceof List<?> tasks)
                copy.put("tasks",tasks.stream().map(task->{
                    Object duration=copy.get("maxDurationSeconds");
                    Object normalized=withDefaults(task,duration==null?Map.of("earliestDepartureSeconds",0):
                        Map.of("earliestDepartureSeconds",0,"latestArrivalSeconds",duration));
                    if(!(normalized instanceof Map<?,?> fields))return normalized;
                    var entry=new LinkedHashMap<Object,Object>(fields);
                    if(!options.containsKey("autoDepotHeightM"))entry.putIfAbsent("waypoints",List.of());
                    if(entry.get("waypoints") instanceof List<?> points)entry.put("waypoints",normalizePoints(points));
                    return entry;
                }).toList());
            if(copy.get("unassignedWaypoints") instanceof List<?> points)
                copy.put("unassignedWaypoints",points.stream().map(p->withDefaults(p,Map.of("dwellSeconds",0))).toList());
        }
        return copy;
    }

    private static List<Object> normalizePoints(List<?> points)
    {
        var result=new ArrayList<Object>();
        for(int i=0;i<points.size();i++)
            result.add(withDefaults(points.get(i),Map.of("id","P"+(i+1),"dwellSeconds",0)));
        return result;
    }

    private static void defaults(Map<String,Object> value,Map<String,Object> fallback)
    {
        fallback.forEach((key,entry)->{if(!value.containsKey(key))value.put(key,entry);});
    }

    private static Object withDefaults(Object value,Map<String,Object> fallback)
    {
        if(!(value instanceof Map<?,?> map))return value;
        var copy=new LinkedHashMap<Object,Object>(map);
        fallback.forEach((key,entry)->{if(!copy.containsKey(key))copy.put(key,entry);});
        return copy;
    }

    private static void sortHeights(Map<String,Object> value,String key)
    {
        if(value.get(key) instanceof List<?> list && list.stream().allMatch(v->v instanceof Number n && Double.isFinite(n.doubleValue())))
            value.put(key,list.stream().map(v->(BigDecimal)canonical(v)).sorted().toList());
    }

    private static Object canonical(Object value)
    {
        if(value instanceof Number n && Double.isFinite(n.doubleValue()))return new BigDecimal(n.toString()).stripTrailingZeros();
        if(value instanceof List<?> list)return list.stream().map(JobOptionComparison::canonical).toList();
        if(value instanceof Map<?,?> map)
        {
            var result=new LinkedHashMap<>();
            map.forEach((key,entry)->result.put(key,canonical(entry)));
            return result;
        }
        return value;
    }
}
