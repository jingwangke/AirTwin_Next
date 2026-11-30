package com.airtwin.web.airtwin;

import com.airtwin.common.exception.ServiceException;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.zip.ZipInputStream;
import tools.jackson.databind.json.JsonMapper;

/** Imported city backdrop and named, authoritative simulation footprints share one immutable asset. */
final class CityMapArchive
{
    static final String KIND = "CITY_MAP_ZIP";
    static final String MAP_BOUNDS = "_map_bounds";
    static final SceneModels.GeometrySettings TILE_GEOMETRY = new SceneModels.GeometrySettings("WGS84","height_m");
    private static final double METERS_PER_DEGREE = 111320;
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final int MAX_EXPANDED = 30_000_000;
    record Region(String id, String name) {}
    record GeographicBounds(double west,double south,double east,double north) {}
    record MapInfo(String name, List<Region> regions, GeographicBounds extent) {}
    private final Map<String, byte[]> entries;
    private final MapInfo info;

    private CityMapArchive(Map<String, byte[]> entries, MapInfo info) { this.entries=entries; this.info=info; }
    MapInfo info() { return info; }
    boolean contains(SceneModels.Bounds bounds) { return contains(info,bounds); }
    static boolean contains(MapInfo info,SceneModels.Bounds bounds) {
        double lon=bounds.originLongitude(), lat=bounds.originLatitude();
        double scale=METERS_PER_DEGREE*Math.cos(Math.toRadians(lat));
        double east=lon+bounds.widthM()/scale,north=lat+bounds.lengthM()/METERS_PER_DEGREE;
        var e=info.extent();
        double tolerance=1e-8;
        return bounds.widthM()>=10 && bounds.lengthM()>=10 && scale>1
            && lon>=e.west()-tolerance && lat>=e.south()-tolerance
            && east<=e.east()+tolerance && north<=e.north()+tolerance;
    }
    byte[] region(String id) {
        if (id==null || info.regions().stream().noneMatch(region -> region.id().equals(id)))
            throw invalid("请选择地图包内的有效仿真区域");
        return entries.get("regions/"+id+".geojson");
    }

    static CityMapArchive read(byte[] bytes) {
        var files=new HashMap<String, byte[]>();
        try (var zip=new ZipInputStream(new ByteArrayInputStream(bytes))) {
            int total=0, count=0;
            for (var entry=zip.getNextEntry();entry!=null;entry=zip.getNextEntry()) {
                if (++count>120) throw invalid("条目过多");
                String path=entry.getName();
                if ((path.equals("tiles/") || path.equals("regions/")) && entry.isDirectory()) {
                    if (zip.read()!=-1) throw invalid("目录条目不能包含数据");
                    continue;
                }
                int max;
                if (path.equals("manifest.json") || path.equals("NOTICE.md")) max=64_000;
                else if (path.matches("tiles/[0-9]{1,6}_[0-9]{1,6}\\.bin")) max=2_000_000;
                else if (path.matches("regions/[a-z0-9_-]{1,40}\\.geojson")) max=5_000_000;
                else throw invalid("不支持的文件路径");
                byte[] content=zip.readNBytes(Math.min(max,MAX_EXPANDED-total)+1);
                total+=content.length;
                if (content.length==0 || content.length>max || total>MAX_EXPANDED || files.putIfAbsent(path,content)!=null)
                    throw invalid("文件为空、超出大小限制或路径重复");
            }
            byte[] metadata=files.get("manifest.json");
            if (metadata==null) throw invalid("缺少 manifest.json");
            var m=JSON.readTree(metadata);
            String name=m.path("mapName").asText("");
            var origin=m.path("origin_wgs84"); var tiles=m.path("tiles"); var regions=m.path("regions");
            if (!"airtwin-city-map-v1".equals(m.path("format").asText()) || m.path("version").asInt()!=2
                    || name.isBlank() || name.length()>100 || !tuple(origin,2) || Math.abs(origin.get(0).asDouble())>180
                    || Math.abs(origin.get(1).asDouble())>89 || !positive(m.path("meters_per_longitude_degree"))
                    || !positive(m.path("meters_per_latitude_degree")) || !tiles.isArray() || tiles.isEmpty()
                    || tiles.size()>96 || (m.has("regions")&&(!regions.isArray()||regions.size()>20)))
                throw invalid("无效的地图清单或投影参数");
            var expected=new HashSet<>(Set.of("manifest.json"));
            if (files.containsKey("NOTICE.md")) expected.add("NOTICE.md");
            double west=Double.POSITIVE_INFINITY,south=Double.POSITIVE_INFINITY,east=Double.NEGATIVE_INFINITY,north=Double.NEGATIVE_INFINITY;
            for (var tile:tiles) {
                String id=tile.path("id").asText("");
                String path="tiles/"+id+".bin";
                byte[] content=files.get(path);
                var bounds=tile.path("bounds_m");
                if (!id.matches("[0-9]{1,6}_[0-9]{1,6}") || !tuple(bounds,4)
                        || bounds.get(0).asDouble()>=bounds.get(2).asDouble() || bounds.get(1).asDouble()>=bounds.get(3).asDouble()
                        || content==null || content.length<16 || !new String(content,0,7,StandardCharsets.US_ASCII).equals("ATPNRM1")
                        || !expected.add(path)) throw invalid("无效、缺失或重复的建筑瓦片");
                west=Math.min(west,bounds.get(0).asDouble());south=Math.min(south,bounds.get(1).asDouble());
                east=Math.max(east,bounds.get(2).asDouble());north=Math.max(north,bounds.get(3).asDouble());
            }
            var choices=new ArrayList<Region>();
            for (var region:regions) {
                String id=region.path("id").asText(""), label=region.path("name").asText("");
                String path="regions/"+id+".geojson";
                if (!id.matches("[a-z0-9_-]{1,40}") || MAP_BOUNDS.equals(id) || label.isBlank() || label.length()>100
                        || !files.containsKey(path) || !expected.add(path)) throw invalid("无效、缺失或重复的仿真区域");
                choices.add(new Region(id,label));
            }
            if (!files.keySet().equals(expected)) throw invalid("存在未登记的地图文件");
            double lon=origin.get(0).asDouble(),lat=origin.get(1).asDouble();
            double sx=m.path("meters_per_longitude_degree").asDouble(),sy=m.path("meters_per_latitude_degree").asDouble();
            var extent=new GeographicBounds(lon+west/sx,lat+south/sy,lon+east/sx,lat+north/sy);
            if (extent.west() < -180 || extent.east()>180 || extent.south() < -89 || extent.north()>89
                    || !(extent.west()<extent.east() && extent.south()<extent.north())) throw invalid("地图地理范围无效");
            return new CityMapArchive(files,new MapInfo(name,List.copyOf(choices),extent));
        } catch (ServiceException e) { throw e; }
        catch (IOException | RuntimeException e) { throw invalid("无法读取 ZIP 或地图清单"); }
    }

    private static boolean tuple(tools.jackson.databind.JsonNode node,int size) {
        if (!node.isArray() || node.size()!=size) return false;
        for (var value:node) if (!value.isNumber() || !Double.isFinite(value.asDouble())) return false;
        return true;
    }
    private static boolean positive(tools.jackson.databind.JsonNode node) {
        return node.isNumber() && Double.isFinite(node.asDouble()) && node.asDouble()>0;
    }
    private static ServiceException invalid(String text) { return new ServiceException("城市地图包："+text,400); }
}
