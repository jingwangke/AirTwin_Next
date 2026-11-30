package com.airtwin.web.airtwin;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.web.bind.annotation.*;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.access.prepost.PreAuthorize;
import com.airtwin.common.core.domain.AjaxResult;
import com.airtwin.common.utils.SecurityUtils;

/** Personal projects; destructive operations also require the matching RuoYi grant. */
@RestController//RESTful风格的控制器，本质上相当于@Controller(负责处理web请求)
                // +@ResponseBody（返回值直接作为HTTP响应体返回，而不是跳转HTML页面）
@RequestMapping("/airtwin/projects")//设置请求映射路径
public class ProjectController
{
    //@NotBlank:字符串不能为空，也不能只包含空白字符
    //@Size：限制字符串长度
    //record：快速定义数据载体
    public record ProjectInput(@NotBlank @Size(max=100) String name,
                               @Size(max=2000) String description) {}

    private final ProjectStore store;

    public ProjectController(ProjectStore store) { this.store = store; }

    @GetMapping
    public AjaxResult list(@RequestParam(defaultValue="1") int page,
                           @RequestParam(defaultValue="20") int size)
    {
        if (page < 1 || size < 1 || size > 100) return AjaxResult.error(400, "page must be >=1; size must be 1..100");
        long owner = SecurityUtils.getUserId();//当前用户id
        return AjaxResult.success().put("rows", store.list(owner, page, size))
                .put("total", store.count(owner)).put("page", page).put("size", size);
    }

    @GetMapping("/{id}")
    public AjaxResult get(@PathVariable String id)
    {
        var project = store.get(SecurityUtils.getUserId(), id);
        return project == null ? missing() : AjaxResult.success(project);
    }

    @PostMapping
    //@Valid：参数校验触发注解
    //@RequestBody:将HTTP请求体中的数据转换为Java对象
    public AjaxResult create(@Valid @RequestBody ProjectInput input)
    {
        long owner = SecurityUtils.getUserId();
        String id = store.create(owner, input.name().strip(), description(input));
        return AjaxResult.success(store.get(owner, id));
    }

    @PutMapping("/{id}")
    public AjaxResult update(@PathVariable String id, @Valid @RequestBody ProjectInput input)
    {
        long owner = SecurityUtils.getUserId();
        if (store.update(owner, id, input.name().strip(), description(input)) == 0) return missing();
        return AjaxResult.success(store.get(owner, id));
    }

    @PreAuthorize("@ss.hasPermi('airtwin:project:delete')")
    @GetMapping("/{id}/deletion-summary")
    public AjaxResult deletionSummary(@PathVariable String id)
    { return AjaxResult.success(store.deletionSummary(SecurityUtils.getUserId(),id)); }

    public record DeleteInput(String confirmation) {}

    @com.airtwin.common.annotation.Log(title="AirTwin 项目删除", businessType=com.airtwin.common.enums.BusinessType.DELETE)
    @PreAuthorize("@ss.hasPermi('airtwin:project:delete')")
    @DeleteMapping("/{id}")
    public AjaxResult delete(@PathVariable String id, @RequestBody(required=false) DeleteInput input)
    {
        try
        {
            int changed=input==null ? store.delete(SecurityUtils.getUserId(),id) : store.deleteContents(SecurityUtils.getUserId(),id,input.confirmation());
            return changed == 0 ? missing() : AjaxResult.success();
        }
        catch (DataIntegrityViolationException ex)
        {
            return AjaxResult.error(409, "Delete the project's tasks, scenes and assets before deleting the project");
        }
    }

    private static String description(ProjectInput input)
    {
        return input.description() == null ? "" : input.description();
    }

    private static AjaxResult missing() { return AjaxResult.error(404, "Project not found"); }
}
