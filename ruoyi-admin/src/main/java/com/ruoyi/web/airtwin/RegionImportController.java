package com.ruoyi.web.airtwin;

import org.springframework.web.bind.annotation.*;
import com.ruoyi.common.core.domain.AjaxResult;
import com.ruoyi.common.exception.ServiceException;
import com.ruoyi.common.utils.SecurityUtils;

/** Read-only import preview. A scene is created only after the user confirms both inputs. */
@RestController
public class RegionImportController {
    private final AssetService assets;
    public RegionImportController(AssetService assets) { this.assets=assets; }

    @GetMapping("/airtwin/projects/{project}/imports/city-maps/{asset}/regions")
    public AjaxResult regions(@PathVariable String project,@PathVariable String asset) {
        var data=assets.get(SecurityUtils.getUserId(),project,asset,true);
        if (!CityMapArchive.KIND.equals(data.get("kind"))) throw bad("请选择城市地图包");
        return AjaxResult.success(CityMapArchive.read((byte[])data.get("content")).info());
    }

    @GetMapping("/airtwin/projects/{project}/imports/buildings/{asset}/preview")
    public AjaxResult preview(@PathVariable String project,@PathVariable String asset,
            @RequestParam(defaultValue="") String heightField,@RequestParam(required=false) String region) {
        var data=assets.get(SecurityUtils.getUserId(),project,asset,true);
        byte[] content=(byte[])data.get("content");
        if (CityMapArchive.KIND.equals(data.get("kind"))) content=CityMapArchive.read(content).region(region);
        else if(!"BUILDINGS_GEOJSON".equals(data.get("kind")) || region!=null)
            throw bad("请选择 WGS84 建筑 GeoJSON 或地图包内的仿真区域");
        return AjaxResult.success(BuildingImportPreview.preview(content,heightField));
    }
    private static ServiceException bad(String message) { return new ServiceException(message,400); }
}
