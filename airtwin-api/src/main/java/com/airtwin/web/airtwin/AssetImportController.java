package com.airtwin.web.airtwin;
import java.io.IOException;import org.springframework.web.bind.annotation.*;import org.springframework.web.multipart.MultipartFile;
import com.airtwin.common.core.domain.AjaxResult;import com.airtwin.common.utils.SecurityUtils;
@RestController
@RequestMapping("/airtwin/projects/{project}/asset-imports")
public class AssetImportController {
 private final AssetImportService imports;private final AssetImportStore store;
 public AssetImportController(AssetImportService imports,AssetImportStore store){this.imports=imports;this.store=store;}
 @PostMapping public AjaxResult upload(@PathVariable String project,@RequestParam String requestKey,@RequestParam MultipartFile file)throws IOException{return AjaxResult.success(imports.upload(SecurityUtils.getUserId(),project,requestKey,file));}
 @GetMapping public AjaxResult list(@PathVariable String project){return AjaxResult.success(store.list(SecurityUtils.getUserId(),project));}
 @GetMapping("/{id}") public AjaxResult get(@PathVariable String project,@PathVariable String id){return AjaxResult.success(store.get(SecurityUtils.getUserId(),project,id));}
 @PostMapping("/{id}/cancel") public AjaxResult cancel(@PathVariable String project,@PathVariable String id){store.cancel(SecurityUtils.getUserId(),project,id);return AjaxResult.success(store.get(SecurityUtils.getUserId(),project,id));}
}
