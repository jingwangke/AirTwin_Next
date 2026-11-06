package com.ruoyi.web.airtwin;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import com.ruoyi.common.core.domain.AjaxResult;
import com.ruoyi.common.utils.SecurityUtils;

@RestController
@RequestMapping("/airtwin/projects/{projectId}/assets")
public class AssetController
{
    private final AssetService assets;
    public AssetController(AssetService assets) { this.assets=assets; }
    @PostMapping(consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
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
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_OCTET_STREAM)
                .header(HttpHeaders.CONTENT_DISPOSITION,ContentDisposition.attachment().filename((String)value.get("filename"),StandardCharsets.UTF_8).build().toString())
                .header("X-Content-Type-Options","nosniff").cacheControl(CacheControl.noStore()).body((byte[])value.get("content"));
    }
    @DeleteMapping("/{id}")
    public AjaxResult delete(@PathVariable String projectId,@PathVariable String id)
    {
        try { assets.delete(SecurityUtils.getUserId(),projectId,id); return AjaxResult.success(); }
        catch(DataIntegrityViolationException ex) { return AjaxResult.error(409,"Asset is referenced by scene history or a task"); }
    }
}
