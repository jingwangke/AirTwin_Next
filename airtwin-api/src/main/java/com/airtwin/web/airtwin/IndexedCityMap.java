package com.airtwin.web.airtwin;

import com.airtwin.common.exception.ServiceException;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.function.BiConsumer;
import java.util.function.Function;
import java.util.zip.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Large archives are read one bounded entry at a time. The persisted index contains no meshes. */
final class IndexedCityMap {
    static final long MAX_UPLOAD = 350_000_000;
    private static final long MAX_EXPANDED = 420_000_000;
    private static final int META_LIMIT=2_000_000, TILE_LIMIT=2_000_000, OVERVIEW_LIMIT=12_000_000;
    private static final JsonMapper JSON=JsonMapper.builder().build();
    private static final String NATIVE_ROOT="guangzhou_exact/";
    private final JsonNode manifest;
    private final CityMapArchive.MapInfo info;

    private IndexedCityMap(JsonNode manifest,CityMapArchive.MapInfo info) { this.manifest=manifest;this.info=info; }
    CityMapArchive.MapInfo info(){ return info; }
    JsonNode manifest(){ return manifest; }
    boolean contains(SceneModels.Bounds bounds){ return CityMapArchive.contains(info,bounds); }
    String regionPath(String id){
        if(id==null||info.regions().stream().noneMatch(region->region.id().equals(id))) throw invalid("请选择有效仿真区域");
        return "regions/"+id+".geojson";
    }

    static boolean indexed(Map<String,Object> asset){
        return Boolean.TRUE.equals(asset.get("indexed_map"))||asset.get("indexed_map") instanceof Number n&&n.intValue()!=0;
    }
    static byte[] importZip(InputStream input,BiConsumer<String,byte[]> store) throws IOException {
        var sizes=new HashMap<String,Integer>();
        byte[] metadata=null;
        long total=0;
        var paths=new HashSet<String>();
        try(var zip=new ZipInputStream(input)) {
            for(var entry=zip.getNextEntry();entry!=null;entry=zip.getNextEntry()) {
                String path=entry.getName();
                if(path.startsWith(NATIVE_ROOT))path=path.substring(NATIVE_ROOT.length());
                if(paths.size()>=2080||!paths.add(path))throw invalid("条目过多或路径重复");
                if(entry.isDirectory() && (path.isEmpty()||path.equals("tiles/")||path.equals("regions/"))) {
                    if(zip.read()!=-1)throw invalid("目录不能包含数据");
                    continue;
                }
                int limit=switch(path){
                    case "manifest.json" -> META_LIMIT;
                    case "NOTICE.md" -> 64_000;
                    case "overview.bin" -> OVERVIEW_LIMIT;
                    default -> path.matches("tiles/[0-9]{1,6}_[0-9]{1,6}\\.bin")?TILE_LIMIT:
                        path.matches("regions/[a-z0-9_-]{1,40}\\.geojson")?5_000_000:0;
                };
                if(limit==0)throw invalid("不支持的文件路径");
                byte[] bytes=zip.readNBytes((int)Math.min(limit,MAX_EXPANDED-total)+1);
                total+=bytes.length;
                if(bytes.length==0||bytes.length>limit||total>MAX_EXPANDED)throw invalid("文件为空或超过解压大小限制");
                if(path.endsWith(".bin"))checkMesh(bytes);
                sizes.put(path,bytes.length);
                if(path.equals("manifest.json"))metadata=bytes;
                else store.accept(path,bytes);
            }
        }
        if(metadata==null)throw invalid("缺少 manifest.json");
        try {
            var original=JSON.readTree(metadata);
            boolean nativeMap=!original.has("format")&&"Guangzhou".equals(original.path("city").asText());
            if(!nativeMap&&!"airtwin-city-map-v1".equals(original.path("format").asText()))throw invalid("不支持的地图格式");
            var compact=JSON.createObjectNode();
            compact.put("format","airtwin-city-map-v1");
            compact.put("mapName", nativeMap?"广州市全景白模":original.path("mapName").asText(""));
            for(var key:List.of("version","origin_wgs84","meters_per_longitude_degree","meters_per_latitude_degree","dataset","license_note"))
                if(original.has(key))compact.set(key,original.get(key));
            var tiles=compact.putArray("tiles");
            var expected=new HashSet<>(Set.of("manifest.json"));
            if(sizes.containsKey("NOTICE.md"))expected.add("NOTICE.md");
            if(sizes.containsKey("overview.bin")){expected.add("overview.bin");compact.put("overview_url","overview.bin");}
            else if(nativeMap)throw invalid("原版全景包缺少 overview.bin");
            if(!original.path("tiles").isArray())throw invalid("缺少瓦片清单");
            for(var tile:original.path("tiles")){
                String id=tile.path("id").asText(""), path="tiles/"+id+".bin";
                Integer length=sizes.get(path);
                if(length==null||!expected.add(path))throw invalid("缺失或重复的建筑瓦片");
                var item=tiles.addObject();item.put("id",id);item.set("bounds_m",tile.path("bounds_m"));item.put("bytes",length);
            }
            if(original.has("regions")&&!original.path("regions").isArray())throw invalid("无效的预设区域清单");
            var regions=compact.putArray("regions");
            for(var region:original.path("regions")){
                String path="regions/"+region.path("id").asText("")+".geojson";
                if(!sizes.containsKey(path)||!expected.add(path))throw invalid("缺失或重复的预设区域");
                regions.add(region);
            }
            if(!expected.equals(sizes.keySet()))throw invalid("存在未登记的文件");
            return JSON.writeValueAsBytes(fromManifest(compact).manifest);
        }catch(ServiceException e){throw e;}catch(RuntimeException e){throw invalid("无法读取地图清单");}
    }

    static IndexedCityMap read(byte[] bytes){ return fromManifest(JSON.readTree(bytes)); }

    private static IndexedCityMap fromManifest(JsonNode node) {
        String name=node.path("mapName").asText("");
        var origin=node.path("origin_wgs84");var tiles=node.path("tiles");var regions=node.path("regions");
        double sx=node.path("meters_per_longitude_degree").asDouble(),sy=node.path("meters_per_latitude_degree").asDouble();
        if(node.path("version").asInt()!=2||name.isBlank()||name.length()>100||!tuple(origin,2)||!
                (Double.isFinite(sx)&&Double.isFinite(sy)&&sx>0&&sy>0)||!tiles.isArray()||tiles.isEmpty()||tiles.size()>2048||!regions.isArray()||regions.size()>20)
            throw invalid("无效的地图清单或投影参数");
        double west=Double.POSITIVE_INFINITY,south=west,east=Double.NEGATIVE_INFINITY,north=east;
        for(var tile:tiles){
            var b=tile.path("bounds_m");
            if(!tile.path("id").asText("").matches("[0-9]{1,6}_[0-9]{1,6}")||!tuple(b,4)||
                    b.get(0).asDouble()>=b.get(2).asDouble()||b.get(1).asDouble()>=b.get(3).asDouble())throw invalid("无效的瓦片范围");
            west=Math.min(west,b.get(0).asDouble());south=Math.min(south,b.get(1).asDouble());
            east=Math.max(east,b.get(2).asDouble());north=Math.max(north,b.get(3).asDouble());
        }
        var choices=new ArrayList<CityMapArchive.Region>();
        for(var region:regions){
            String id=region.path("id").asText(""),label=region.path("name").asText("");
            if(!id.matches("[a-z0-9_-]{1,40}")||CityMapArchive.MAP_BOUNDS.equals(id)||label.isBlank()||label.length()>100)
                throw invalid("无效的预设区域");
            choices.add(new CityMapArchive.Region(id,label));
        }
        double x=origin.get(0).asDouble(),y=origin.get(1).asDouble();
        var extent=new CityMapArchive.GeographicBounds(x+west/sx,y+south/sy,x+east/sx,y+north/sy);
        if(extent.west() < -180||extent.east()>180||extent.south() < -89||extent.north()>89||
                !(extent.west()<extent.east()&&extent.south()<extent.north()))throw invalid("地图地理范围无效");
        return new IndexedCityMap(node,new CityMapArchive.MapInfo(name,List.copyOf(choices),extent));
    }

    List<JsonNode> computeTiles(SceneModels.Bounds bounds){
        var origin=manifest.path("origin_wgs84");
        double sx=manifest.path("meters_per_longitude_degree").asDouble(), sy=manifest.path("meters_per_latitude_degree").asDouble();
        double x0=(bounds.originLongitude()-origin.get(0).asDouble())*sx;
        double y0=(bounds.originLatitude()-origin.get(1).asDouble())*sy;
        double x1=x0+bounds.widthM()*sx/(111320*Math.cos(Math.toRadians(bounds.originLatitude())));
        double y1=y0+bounds.lengthM()*sy/111320;
        var selection=new ArrayList<JsonNode>();
        long bytes=0;
        for(var tile:manifest.path("tiles")){
            var b=tile.path("bounds_m");
            if(b.get(2).asDouble()<=x0||b.get(3).asDouble()<=y0||b.get(0).asDouble()>=x1||b.get(1).asDouble()>=y1)continue;
            selection.add(tile);bytes+=tile.path("bytes").asLong();
            if(selection.size()>96||bytes>29_000_000)throw invalid("当前选区的建筑数据过大，请缩小仿真范围再计算；全景地图仍可浏览");
        }
        if(selection.isEmpty())throw invalid("仿真区域内没有可用瓦片");
        return selection;
    }

    byte[] computeArchive(SceneModels.Bounds bounds,Function<String,byte[]> read){
        var selection=computeTiles(bounds);
        var cropped=JSON.createObjectNode();
        for(var key:List.of("version","format","mapName","origin_wgs84","meters_per_longitude_degree","meters_per_latitude_degree"))cropped.set(key,manifest.get(key));
        var tiles=cropped.putArray("tiles");selection.forEach(tiles::add);cropped.putArray("regions");
        var out=new ByteArrayOutputStream();
        try(var zip=new ZipOutputStream(out)){
            zip.setLevel(Deflater.BEST_SPEED);
            put(zip,"manifest.json",JSON.writeValueAsBytes(cropped));
            for(var tile:selection){String path="tiles/"+tile.path("id").asText()+".bin";put(zip,path,read.apply(path));}
        }catch(IOException e){throw new UncheckedIOException(e);}
        return out.toByteArray();
    }

    private static void put(ZipOutputStream zip,String name,byte[] bytes) throws IOException {
        zip.putNextEntry(new ZipEntry(name));zip.write(bytes);zip.closeEntry();
    }
    private static void checkMesh(byte[] bytes){
        if(bytes.length<16||!new String(bytes,0,7,StandardCharsets.US_ASCII).equals("ATPNRM1"))throw invalid("瓦片或总览模型格式无效");
        var header=ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
        int vertices=header.getInt(8),indices=header.getInt(12);
        if(vertices<=0||indices<=0||indices%3!=0||16L+vertices*12L+indices*4L!=bytes.length)throw invalid("瓦片或总览模型长度无效");
    }
    private static boolean tuple(JsonNode node,int n){
        if(!node.isArray()||node.size()!=n)return false;
        for(var v:node)if(!v.isNumber()||!Double.isFinite(v.asDouble()))return false;
        return true;
    }
    static ServiceException invalid(String text){ return new ServiceException("城市地图包："+text,400); }
}
