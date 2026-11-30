package com.airtwin.web.airtwin;

import java.util.*;
import jakarta.validation.Validator;
import jakarta.validation.constraints.*;
import org.springframework.stereotype.Service;
import com.airtwin.common.exception.ServiceException;
import tools.jackson.databind.json.JsonMapper;

/** Explicit business allowlist; never accepts SQL, URLs, user identity or worker credentials. */
@Service
public class AgentPlatformTools {
    public record Operation(@NotBlank String action,@NotNull Map<String,Object> arguments) {}
    public static final Set<String> QUERIES=Set.of("list_projects","get_project","list_scenes","get_scene","scene_history",
        "list_assets","get_asset","asset_usage","preview_base_stations","preview_buildings","list_map_regions","map_manifest",
        "list_jobs","job_summary","get_job","get_job_result","get_job_input","worker_status","health");
    public static final Set<String> ACTIONS=Set.of("create_project","update_project","delete_project","create_scene","update_scene",
        "update_station","import_base_stations","delete_scene","delete_asset","cancel_job","delete_job","delete_job_version",
        "delete_job_record","rerun_job","submit_job","export_job","download_asset","download_template");
    private final ProjectStore projects;private final SceneService scenes;private final AssetService assets;
    private final JobService jobs;private final BaseStationImport importer;private final Validator validator;
    private final HealthStatusService health;
    private final JsonMapper json=JsonMapper.builder().build();
    public AgentPlatformTools(ProjectStore projects,SceneService scenes,AssetService assets,JobService jobs,BaseStationImport importer,Validator validator,HealthStatusService health) {
        this.projects=projects;this.scenes=scenes;this.assets=assets;this.jobs=jobs;this.importer=importer;this.validator=validator;this.health=health;
    }
    static ServiceException bad(String text){return new ServiceException(text,400);}
    static String text(Map<String,Object> a,String key){Object value=a.get(key);if(!(value instanceof String s)||s.isBlank()||s.length()>4000)throw bad("缺少有效字段："+key);return s;}
    static int integer(Map<String,Object> a,String key,int fallback){Object v=a.get(key);if(v==null)return fallback;if(!(v instanceof Number n)||!Double.isFinite(n.doubleValue())||n.doubleValue()!=n.intValue())throw bad("字段必须为整数："+key);return n.intValue();}
    static String optional(Map<String,Object> a,String key){return a.get(key)==null?null:text(a,key);}
    static void keys(Map<String,Object> a,String... allowed){if(!Set.of(allowed).containsAll(a.keySet()))throw bad("存在未开放的参数字段");}
    private <T>T checked(T value){if(value==null)throw bad("缺少必填对象");var errors=validator.validate(value);if(!errors.isEmpty())throw bad(errors.iterator().next().getPropertyPath()+" "+errors.iterator().next().getMessage());return value;}
    private String scene(Map<String,Object> a,String current){String id=optional(a,"sceneId");if(id==null)id=current;if(id==null)throw bad("请先选择场景或指定 sceneId");return id;}
    @SuppressWarnings("unchecked") private Map<String,Object> map(Object value){if(!(value instanceof Map))throw bad("参数必须为对象");return (Map<String,Object>)value;}
    public Object query(long owner,String project,String current,String name,Map<String,Object> a) {
        if(!QUERIES.contains(name))throw bad("查询工具未开放");
        // Project/scene/asset/job services recheck ownership on every call.
        int page=integer(a,"page",1),size=integer(a,"size",20);
        if(page<1||size<1||size>100)throw bad("分页范围无效");
        return switch(name) {
            case "list_projects" -> {keys(a,"page","size");yield Map.of("rows",projects.list(owner,page,size),"total",projects.count(owner));}
            case "get_project" -> {keys(a);yield projects.get(owner,project);}
            case "list_scenes" -> {keys(a,"page","size");yield scenes.list(owner,project,page,size);}
            case "get_scene" -> {keys(a,"sceneId","version");yield scenes.get(owner,project,scene(a,current),a.get("version")==null?null:integer(a,"version",0));}
            case "scene_history" -> {keys(a,"sceneId","page","size");yield scenes.history(owner,project,scene(a,current),page,size);}
            case "list_assets" -> {keys(a,"page","size");yield assets.list(owner,project,page,size);}
            case "get_asset" -> {keys(a,"assetId");yield assets.get(owner,project,text(a,"assetId"),false);}
            case "asset_usage" -> {keys(a);yield assets.usage(owner,project);}
            case "preview_base_stations" -> {keys(a,"assetId","sceneId");yield importer.preview(owner,project,scene(a,current),text(a,"assetId"));}
            case "list_map_regions" -> {keys(a,"assetId");yield assets.cityInfo(assets.get(owner,project,text(a,"assetId"),true));}
            case "map_manifest" -> {keys(a,"assetId");var asset=assets.get(owner,project,text(a,"assetId"),true);if(!IndexedCityMap.indexed(asset))throw bad("不是索引地图包");yield IndexedCityMap.read((byte[])asset.get("content")).manifest();}
            case "preview_buildings" -> {
                keys(a,"assetId","heightField","region");var asset=assets.get(owner,project,text(a,"assetId"),true);
                byte[] content=(byte[])asset.get("content");
                if(CityMapArchive.KIND.equals(asset.get("kind")))content=assets.cityRegion(asset,optional(a,"region"));
                else if(!"BUILDINGS_GEOJSON".equals(asset.get("kind"))||a.get("region")!=null)throw bad("预览需要建筑 GeoJSON 或地图包内区域");
                yield BuildingImportPreview.preview(content,Objects.toString(a.get("heightField"),""));
            }
            case "list_jobs" -> {keys(a,"page","size","kind","state","sceneId","sceneVersion");yield jobs.list(owner,project,page,size,optional(a,"kind"),optional(a,"state"),optional(a,"sceneId"),a.get("sceneVersion")==null?null:integer(a,"sceneVersion",0));}
            case "job_summary" -> {keys(a);yield jobs.summary(owner,project);}
            case "get_job","get_job_result" -> {keys(a,"jobId");var data=jobs.get(owner,project,text(a,"jobId"),"get_job_result".equals(name));
                if(data.get("result") instanceof Map<?,?> result){var summary=new LinkedHashMap<String,Object>();for(var entry:result.entrySet())if(entry.getValue()==null||entry.getValue() instanceof String||entry.getValue() instanceof Number||entry.getValue() instanceof Boolean)summary.put((String)entry.getKey(),entry.getValue());
                    for(String key:List.of("paths","layers","riskRecords"))if(result.get(key) instanceof List<?> list)summary.put(key+"Count",list.size());data.put("result",summary);data.put("fullResultAvailableViaExport",true);}yield data;}
            case "get_job_input" -> {keys(a,"jobId");yield jobs.input(owner,project,text(a,"jobId"));}
            case "worker_status" -> {keys(a);yield jobs.status();}
            case "health" -> {keys(a);yield health.status();}
            default -> throw bad("查询工具未开放");
        };
    }
    public static String permission(Operation op) {
        return switch(op.action()) {
            case "delete_project" -> "airtwin:project:delete";
            case "delete_job","delete_job_version","delete_job_record" -> "airtwin:job:delete";
            case "export_job" -> "airtwin:job:export";
            case "rerun_job" -> "airtwin:job:submit";
            case "submit_job" -> op.arguments().get("input") instanceof Map<?,?> input&&input.get("options") instanceof Map<?,?> options&&options.containsKey("replanContext")?"airtwin:job:replan":"airtwin:job:submit";
            default -> null;
        };
    }
    public Operation preview(long owner,String project,String current,Operation op) {
        checked(op);if(!ACTIONS.contains(op.action()))throw bad("操作未开放");
        var a=new LinkedHashMap<>(op.arguments());
        switch(op.action()) {
            case "create_project","update_project" -> {keys(a,"name","description");checked(new ProjectController.ProjectInput(text(a,"name"),optional(a,"description")));}
            case "delete_project" -> {
                keys(a,"confirmation","impact");var target=projects.get(owner,project);if(!Objects.equals(target.get("name"),text(a,"confirmation")))throw bad("删除项目必须准确填写项目名称");
                var impact=projects.deletionSummary(owner,project);
                // Normalize both numeric representations through JSON: JDBC COUNT returns Long,
                // while a model/checkpoint round trip commonly decodes the same value as Integer.
                if(a.get("impact")!=null&&!json.readTree(json.writeValueAsString(a.get("impact"))).equals(json.readTree(json.writeValueAsString(impact))))throw new ServiceException("项目内容已变化，请重新生成删除方案",409);
                a.put("impact",impact);
            }
            case "create_scene" -> {keys(a,"document");document(a.get("document"));}
            case "update_scene","update_station","import_base_stations" -> {
                if("update_scene".equals(op.action()))keys(a,"sceneId","expectedVersion","patch");
                if("update_station".equals(op.action()))keys(a,"sceneId","expectedVersion","stationId","sectorId","patch");
                if("import_base_stations".equals(op.action()))keys(a,"sceneId","expectedVersion","assetId");
                a.put("sceneId",scene(a,current));sceneUpdate(owner,project,op.action(),a);
            }
            case "delete_scene" -> {keys(a,"sceneId","expectedVersion");a.put("sceneId",scene(a,current));var target=scenes.get(owner,project,text(a,"sceneId"),null);if(integer(a,"expectedVersion",-1)!=((Number)target.get("current_version")).intValue())throw bad("场景版本不匹配");}
            case "delete_asset","download_asset" -> {keys(a,"assetId");assets.get(owner,project,text(a,"assetId"),false);}
            case "cancel_job","delete_job","delete_job_version","delete_job_record" -> {keys(a,"jobId");jobs.get(owner,project,text(a,"jobId"),false);}
            case "rerun_job","submit_job" -> {
                if(op.action().equals("rerun_job")){keys(a,"jobId","input");jobs.get(owner,project,text(a,"jobId"),false);}else keys(a,"input");
                var input=checked(json.convertValue(a.get("input"),JobService.Input.class));
                if(input.requestKey()!=null)throw bad("幂等键由服务器生成");
                scenes.get(owner,project,input.sceneId(),input.sceneVersion());
            }
            case "export_job" -> {keys(a,"jobId","format","sheets");jobs.get(owner,project,text(a,"jobId"),false);String format=Objects.toString(a.get("format"),"xlsx");if(!Set.of("xlsx","json","csv").contains(format))throw bad("导出格式无效");a.put("format",format);if(a.get("sheets")!=null&&!(a.get("sheets") instanceof List<?>))throw bad("sheets 必须为数组");}
            case "download_template" -> keys(a);
            default -> throw bad("操作未开放");
        }
        return new Operation(op.action(),a);
    }
    private Map<String,Object> sceneReceipt(Map<String,Object> scene){
        var receipt=new LinkedHashMap<String,Object>();for(String field:List.of("id","version","current_version","content_sha256"))if(scene.get(field)!=null)receipt.put(field,scene.get(field));return receipt;
    }
    private SceneModels.Document document(Object raw){var doc=checked(json.convertValue(raw,SceneModels.Document.class));SceneModels.validate(doc);return doc;}
    @SuppressWarnings("unchecked") private SceneModels.Update sceneUpdate(long owner,String project,String action,Map<String,Object> a) {
        int expected=integer(a,"expectedVersion",-1);if(expected<1)throw bad("修改必须包含 expectedVersion");
        var current=scenes.get(owner,project,text(a,"sceneId"),null);
        if(expected!=((Number)current.get("current_version")).intValue())throw new ServiceException("场景版本已更新，请重新生成方案",409);
        var data=(Map<String,Object>)json.readValue(json.writeValueAsString(current.get("document")),Map.class);
        if(action.equals("import_base_stations")) {
            var preview=importer.preview(owner,project,text(a,"sceneId"),text(a,"assetId"));
            // Importer returns the fully validated candidate document.
            if(preview.get("document")==null)throw bad("导入预览未返回可保存文档");
            return new SceneModels.Update(expected,document(preview.get("document")));
        }
        var patch=map(a.get("patch"));
        if(action.equals("update_scene")){keys(patch,"name","description","bounds","baseStations","buildingAssetId","geometrySettings","cityMapRegion");data.putAll(patch);}
        else {
            String stationId=text(a,"stationId");var stations=(List<Map<String,Object>>)data.get("baseStations");
            var station=stations.stream().filter(s->stationId.equals(s.get("id"))).findFirst().orElseThrow(()->bad("基站不存在"));
            if(a.get("sectorId")==null){keys(patch,"name","xM","yM","heightM","sectors");station.putAll(patch);}
            else {keys(patch,"pattern","azimuthDeg","mechanicalTiltDeg","electricalTiltDeg","txPowerDbm","antennaGainDbi","frequencyMhz","bandwidthMhz","txPorts");String sectorId=text(a,"sectorId");var sectors=(List<Map<String,Object>>)station.get("sectors");sectors.stream().filter(s->sectorId.equals(s.get("id"))).findFirst().orElseThrow(()->bad("扇区不存在")).putAll(patch);}
        }
        return new SceneModels.Update(expected,document(data));
    }
    /** Invoked inside AgentService's locked confirmation transaction. */
    public Map<String,Object> execute(long owner,String project,String current,String runId,Operation op) {
        var a=preview(owner,project,current,op).arguments();
        return switch(op.action()) {
            case "create_project" -> {String id=projects.create(owner,text(a,"name").strip(),optional(a,"description"));yield Map.of("project",projects.get(owner,id));}
            case "update_project" -> {if(projects.update(owner,project,text(a,"name").strip(),optional(a,"description"))!=1)throw bad("项目更新失败");yield Map.of("project",projects.get(owner,project));}
            case "delete_project" -> {if(projects.deleteContents(owner,project,text(a,"confirmation"))!=1)throw bad("项目删除失败");yield Map.of("projectDeleted",true);}
            case "create_scene" -> Map.of("scene",sceneReceipt(scenes.create(owner,project,document(a.get("document")))));
            case "update_scene","update_station","import_base_stations" -> Map.of("scene",sceneReceipt(scenes.update(owner,project,text(a,"sceneId"),sceneUpdate(owner,project,op.action(),a))));
            case "delete_scene" -> {scenes.delete(owner,project,text(a,"sceneId"),integer(a,"expectedVersion",-1));yield Map.of("sceneDeleted",a.get("sceneId"));}
            case "delete_asset" -> {assets.delete(owner,project,text(a,"assetId"));yield Map.of("assetDeleted",a.get("assetId"));}
            case "cancel_job" -> Map.of("job",jobs.cancel(owner,project,text(a,"jobId")));
            case "delete_job" -> {jobs.delete(owner,project,text(a,"jobId"));yield Map.of("jobDeleted",a.get("jobId"));}
            case "delete_job_version" -> {jobs.deleteVersion(owner,project,text(a,"jobId"));yield Map.of("jobDeleted",a.get("jobId"));}
            case "delete_job_record" -> {jobs.deleteRecord(owner,project,text(a,"jobId"));yield Map.of("recordDeleted",a.get("jobId"));}
            case "submit_job","rerun_job" -> {
                var raw=checked(json.convertValue(a.get("input"),JobService.Input.class));
                var input=new JobService.Input(raw.sceneId(),raw.sceneVersion(),raw.kind(),raw.options(),"agent_"+runId);
                yield Map.of("submittedJob",op.action().equals("rerun_job")?jobs.rerun(owner,project,text(a,"jobId"),input):jobs.submit(owner,project,input));
            }
            case "export_job" -> Map.of("download",Map.of("type","job","jobId",a.get("jobId"),"format",a.get("format"),"sheets",a.getOrDefault("sheets",List.of())));
            case "download_asset" -> Map.of("download",Map.of("type","asset","assetId",a.get("assetId"),"filename",assets.get(owner,project,text(a,"assetId"),false).get("filename")));
            case "download_template" -> Map.of("download",Map.of("type","template"));
            default -> throw bad("操作未开放");
        };
    }
}
