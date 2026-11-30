package com.airtwin.web.airtwin;

import java.io.IOException;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import com.airtwin.common.core.domain.AjaxResult;
import com.airtwin.common.utils.SecurityUtils;

@RestController
public class ImportController
{
    private final BaseStationImport importer;
    public ImportController(BaseStationImport importer) { this.importer=importer; }
    @GetMapping("/airtwin/templates/base-stations.xlsx")
    public ResponseEntity<byte[]> template() throws IOException
    {
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_OCTET_STREAM)
                .header(HttpHeaders.CONTENT_DISPOSITION,"attachment; filename=base-stations.xlsx")
                .header("X-Content-Type-Options","nosniff").body(importer.template());
    }
    @PostMapping("/airtwin/projects/{projectId}/scenes/{sceneId}/imports/base-stations/{assetId}/preview")
    public AjaxResult preview(@PathVariable String projectId,@PathVariable String sceneId,@PathVariable String assetId)
    { return AjaxResult.success(importer.preview(SecurityUtils.getUserId(),projectId,sceneId,assetId)); }
    @PostMapping("/airtwin/projects/{projectId}/imports/base-stations/{assetId}/preview")
    public AjaxResult previewDraft(@PathVariable String projectId,@PathVariable String assetId,
            @jakarta.validation.Valid @RequestBody SceneModels.Document document)
    { return AjaxResult.success(importer.preview(SecurityUtils.getUserId(),projectId,document,assetId)); }
}
