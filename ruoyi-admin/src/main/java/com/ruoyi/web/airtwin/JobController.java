package com.ruoyi.web.airtwin;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;
import com.ruoyi.common.core.domain.AjaxResult;
import com.ruoyi.common.utils.SecurityUtils;

@RestController//@Controller+@Responsnody
@RequestMapping("/airtwin/projects/{projectId}/jobs")//设置统一路径前缀
public class JobController
{
    private final JobService jobs;
    public JobController(JobService jobs) { this.jobs=jobs; }
    @PostMapping public AjaxResult submit(@PathVariable String projectId,@Valid @RequestBody JobService.Input input)
    { return AjaxResult.success(jobs.submit(SecurityUtils.getUserId(),projectId,input)); }//将Service的处理结果封装成统一的成功响应
    @GetMapping public AjaxResult list(@PathVariable String projectId,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int size,
                                     @RequestParam(required=false) String kind,@RequestParam(required=false) String state,@RequestParam(required=false) String sceneId,@RequestParam(required=false) Integer sceneVersion)
    { return AjaxResult.success(jobs.list(SecurityUtils.getUserId(),projectId,page,size,kind,state,sceneId,sceneVersion)); }
    @GetMapping("/summary") public AjaxResult summary(@PathVariable String projectId)
    { return AjaxResult.success(jobs.summary(SecurityUtils.getUserId(),projectId)); }
    @GetMapping("/{id}") public AjaxResult get(@PathVariable String projectId,@PathVariable String id)
    { return AjaxResult.success(jobs.get(SecurityUtils.getUserId(),projectId,id,false)); }
    @GetMapping("/{id}/result") public AjaxResult result(@PathVariable String projectId,@PathVariable String id)
    { return AjaxResult.success(jobs.get(SecurityUtils.getUserId(),projectId,id,true)); }
    @GetMapping("/{id}/input") public AjaxResult input(@PathVariable String projectId,@PathVariable String id)
    { return AjaxResult.success(jobs.input(SecurityUtils.getUserId(),projectId,id)); }
    @PostMapping("/{id}/cancel") public AjaxResult cancel(@PathVariable String projectId,@PathVariable String id)
    { return AjaxResult.success(jobs.cancel(SecurityUtils.getUserId(),projectId,id)); }
    @com.ruoyi.common.annotation.Log(title="AirTwin 计算记录删除", businessType=com.ruoyi.common.enums.BusinessType.DELETE)
    @DeleteMapping("/{id}") public AjaxResult delete(@PathVariable String projectId,@PathVariable String id)
    { jobs.delete(SecurityUtils.getUserId(),projectId,id); return AjaxResult.success(); }
}
