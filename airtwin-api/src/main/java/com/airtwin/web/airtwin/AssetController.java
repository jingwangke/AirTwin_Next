package com.airtwin.web.airtwin;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import com.airtwin.common.core.domain.AjaxResult;
import com.airtwin.common.utils.SecurityUtils;

@RestController
@RequestMapping("/airtwin/projects/{projectId}/assets")
public class AssetController
{
    private final AssetService assets;
    public AssetController(AssetService assets) { this.assets=assets; }
    @PostMapping(consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    //@PathVariable
    public AjaxResult upload(@PathVariable String projectId,@RequestParam String kind,@RequestParam MultipartFile file) throws IOException
    { return AjaxResult.success(assets.upload(SecurityUtils.getUserId(),projectId,kind,file)); }
    @GetMapping
    public AjaxResult list(@PathVariable String projectId,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int size)
    { return AjaxResult.success(assets.list(SecurityUtils.getUserId(),projectId,page,size)); }
    @GetMapping("/{id}")
    public AjaxResult get(@PathVariable String projectId,@PathVariable String id)
    { return AjaxResult.success(assets.get(SecurityUtils.getUserId(),projectId,id,false)); }
    @GetMapping("/usage")
    public AjaxResult usage(@PathVariable String projectId)
    { return AjaxResult.success(assets.usage(SecurityUtils.getUserId(),projectId)); }
    @GetMapping("/{id}/content")
    public ResponseEntity<byte[]> content(@PathVariable String projectId,@PathVariable String id)
    {
        var value=assets.get(SecurityUtils.getUserId(),projectId,id,true);
        if(IndexedCityMap.indexed(value))throw IndexedCityMap.invalid("全景地图请通过清单及瓦片接口读取");
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_OCTET_STREAM)
                .header(HttpHeaders.CONTENT_DISPOSITION,ContentDisposition.attachment().filename((String)value.get("filename"),StandardCharsets.UTF_8).build().toString())
                .header("X-Content-Type-Options","nosniff").cacheControl(CacheControl.noStore()).body((byte[])value.get("content"));
    }
    @GetMapping("/{id}/map/manifest")
    public AjaxResult mapManifest(@PathVariable String projectId,@PathVariable String id){
        var asset=assets.get(SecurityUtils.getUserId(),projectId,id,true);
        if(!IndexedCityMap.indexed(asset))throw new com.airtwin.common.exception.ServiceException("Map index not found",404);
        return AjaxResult.success(IndexedCityMap.read((byte[])asset.get("content")).manifest());
    }
    @GetMapping("/{id}/map/overview")
    public ResponseEntity<byte[]> mapOverview(@PathVariable String projectId,@PathVariable String id){
        return mapData(projectId,id,"overview.bin");
    }
    @GetMapping("/{id}/map/tiles/{tile:[0-9]{1,6}_[0-9]{1,6}}")
    public ResponseEntity<byte[]> mapTile(@PathVariable String projectId,@PathVariable String id,@PathVariable String tile){
        return mapData(projectId,id,"tiles/"+tile+".bin");
    }
    @GetMapping("/{id}/map/regions/{region:[a-z0-9_-]{1,40}}")
    public ResponseEntity<byte[]> mapRegion(@PathVariable String projectId,@PathVariable String id,@PathVariable String region){
        return mapData(projectId,id,"regions/"+region+".geojson");
    }
    private ResponseEntity<byte[]> mapData(String project,String id,String entry){
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_OCTET_STREAM)
                .header("X-Content-Type-Options","nosniff").cacheControl(CacheControl.noStore())
                .body(assets.cityEntry(SecurityUtils.getUserId(),project,id,entry));
    }
    @DeleteMapping("/{id}")
    public AjaxResult delete(@PathVariable String projectId,@PathVariable String id)
    {
        try { assets.delete(SecurityUtils.getUserId(),projectId,id); return AjaxResult.success(); }
        catch(DataIntegrityViolationException ex) { return AjaxResult.error(409,"Asset is referenced by scene history or a task"); }
    }
}
