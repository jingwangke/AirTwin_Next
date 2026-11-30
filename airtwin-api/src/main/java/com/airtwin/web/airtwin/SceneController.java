package com.airtwin.web.airtwin;

import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;
import com.airtwin.common.core.domain.AjaxResult;
import com.airtwin.common.exception.ServiceException;
import com.airtwin.common.utils.SecurityUtils;

@RestController
@RequestMapping("/airtwin/projects/{projectId}/scenes")
public class SceneController
{
    private final SceneService scenes;
    public SceneController(SceneService scenes) { this.scenes = scenes; }

    @GetMapping
    public AjaxResult list(@PathVariable String projectId, @RequestParam(defaultValue="1") int page, @RequestParam(defaultValue="20") int size)
    {
        pagination(page, size);
        return AjaxResult.success(scenes.list(SecurityUtils.getUserId(), projectId, page, size));
    }

    @PostMapping
    public AjaxResult create(@PathVariable String projectId, @Valid @RequestBody SceneModels.Document input)
    {
        return AjaxResult.success(scenes.create(SecurityUtils.getUserId(), projectId, input));
    }

    @GetMapping("/{id}")
    public AjaxResult get(@PathVariable String projectId, @PathVariable String id, @RequestParam(required=false) Integer version)
    {
        if (version != null && version < 1) throw new ServiceException("version must be positive", 400);
        return AjaxResult.success(scenes.get(SecurityUtils.getUserId(), projectId, id, version));
    }

    @PutMapping("/{id}")
    public AjaxResult update(@PathVariable String projectId, @PathVariable String id, @Valid @RequestBody SceneModels.Update input)
    {
        return AjaxResult.success(scenes.update(SecurityUtils.getUserId(), projectId, id, input));
    }

    @GetMapping("/{id}/revisions")
    public AjaxResult history(@PathVariable String projectId, @PathVariable String id, @RequestParam(defaultValue="1") int page, @RequestParam(defaultValue="20") int size)
    {
        pagination(page, size);
        return AjaxResult.success(scenes.history(SecurityUtils.getUserId(), projectId, id, page, size));
    }

    @DeleteMapping("/{id}")
    public AjaxResult delete(@PathVariable String projectId, @PathVariable String id, @RequestParam int expectedVersion)
    {
        if (expectedVersion < 1) throw new ServiceException("expectedVersion must be positive", 400);
        try { scenes.delete(SecurityUtils.getUserId(), projectId, id, expectedVersion); }
        catch (org.springframework.dao.DataIntegrityViolationException ex) { return AjaxResult.error(409,"Delete scene tasks before deleting the scene"); }
        return AjaxResult.success();
    }

    private static void pagination(int page, int size)
    {
        if (page < 1 || size < 1 || size > 100) throw new ServiceException("page must be >=1; size must be 1..100", 400);
    }
}
