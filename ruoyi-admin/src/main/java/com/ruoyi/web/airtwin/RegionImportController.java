package com.ruoyi.web.airtwin;

import java.util.*;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import com.ruoyi.common.core.domain.AjaxResult;
import com.ruoyi.common.exception.ServiceException;
import com.ruoyi.common.utils.SecurityUtils;

/** Read-only import preview. A scene is created only after the user confirms both inputs. */
@RestController
public class RegionImportController {
    private final AssetService assets;
    public RegionImportController(AssetService assets) { this.assets=assets; }

    @GetMapping("/airtwin/projects/{project}/imports/buildings/{asset}/preview")
    public AjaxResult preview(@PathVariable String project,@PathVariable String asset,
            @RequestParam(defaultValue="") String heightField) {
        var data=assets.get(SecurityUtils.getUserId(),project,asset,true);
        if(!"BUILDINGS_GEOJSON".equals(data.get("kind"))) throw bad("Automatic preview currently requires WGS84 GeoJSON; use advanced import for SHP ZIP");
        JsonNode root;
        try { root=JsonMapper.builder().build().readTree((byte[])data.get("content")); }
        catch(Exception e) { throw bad("Invalid GeoJSON JSON"); }
        if(!"FeatureCollection".equals(root.path("type").asText()) || !root.path("features").isArray()
                || root.path("features").size()<1 || root.path("features").size()>10000) throw bad("Expected 1..10000 building features");
        if(root.has("crs") && !root.path("crs").equals(JsonMapper.builder().build().readTree("{\"type\":\"name\",\"properties\":{\"name\":\"urn:ogc:def:crs:OGC:1.3:CRS84\"}}")))
            throw bad("Only explicit CRS84 or standard WGS84 GeoJSON is supported by automatic preview");
        double[] extent={180,90,-180,-90}; int[] count={0};
        Set<String> fields=null;
        for(var feature:root.path("features")) {
            var g=feature.path("geometry"); String type=g.path("type").asText();
            if(!type.equals("Polygon")&&!type.equals("MultiPolygon")) throw bad("Buildings must be Polygon or MultiPolygon");
            coordinates(g.path("coordinates"),extent,count,0);
            var props=feature.path("properties"); Set<String> numeric=new TreeSet<>();
            for(var p:props.properties()) if(p.getValue().isNumber() && Double.isFinite(p.getValue().asDouble())
                    && p.getValue().asDouble()>=0.1 && p.getValue().asDouble()<=20000) numeric.add(p.getKey());
            if(fields==null) fields=numeric; else fields.retainAll(numeric);
        }
        if(count[0]==0 || fields==null || fields.isEmpty()) throw bad("No coordinates or common numeric building-height field found");
        String chosen=heightField;
        if(chosen.isBlank()) for(String candidate:List.of("height_m","Height","height","HEIGHT")) if(fields.contains(candidate)) {chosen=candidate;break;}
        if(chosen.isBlank()) throw bad("Cannot identify height field; enter its property name explicitly");
        if(!fields.contains(chosen)) throw bad("Height field must be numeric and 0.1..20000 on every building");
        double lon=extent[0]-0.0001,lat=extent[1]-0.0001;
        double width=Math.ceil((extent[2]-lon)*111320*Math.cos(Math.toRadians(lat))+20);
        double length=Math.ceil((extent[3]-lat)*111320+20);
        if(lon < -180 || lat < -89 || lat>89 || width<=0 || width>100000 || length<=0 || length>100000) throw bad("Unsupported extent; verify WGS84 longitude/latitude coordinates");
        double maxHeight=500;
        for(var f:root.path("features")) maxHeight=Math.max(maxHeight,f.path("properties").path(chosen).asDouble());
        return AjaxResult.success(Map.of("bounds",new SceneModels.Bounds(lon,lat,width,length,maxHeight),
                "geometrySettings",new SceneModels.GeometrySettings("WGS84",chosen),"heightFields",fields,
                "buildingCount",root.path("features").size(),"warnings",List.of("请确认坐标为 WGS84 经度、纬度，高度单位为米。范围使用局部近似投影；完整几何有效性在计算校验时检查。")));
    }
    private static void coordinates(JsonNode n,double[] e,int[] count,int depth) {
        if(!n.isArray() || n.isEmpty() || depth>4) throw bad("Invalid polygon coordinates");
        if(n.get(0).isNumber()) {
            if(n.size()<2 || !n.get(1).isNumber()) throw bad("Invalid coordinate pair");
            double x=n.get(0).asDouble(),y=n.get(1).asDouble();
            if(!Double.isFinite(x)||!Double.isFinite(y)||x < -180||x>180||y < -90||y>90||++count[0]>100000) throw bad("Invalid WGS84 coordinate or excessive vertices");
            e[0]=Math.min(e[0],x);e[1]=Math.min(e[1],y);e[2]=Math.max(e[2],x);e[3]=Math.max(e[3],y);
        } else for(var child:n) coordinates(child,e,count,depth+1);
    }
    private static ServiceException bad(String message) {return new ServiceException(message,400);}
}
