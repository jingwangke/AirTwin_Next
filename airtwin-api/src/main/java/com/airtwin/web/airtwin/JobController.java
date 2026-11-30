package com.airtwin.web.airtwin;
import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import com.airtwin.common.core.domain.AjaxResult;
import com.airtwin.common.utils.SecurityUtils;

@RestController//@Controller+@Responsnody
@RequestMapping("/airtwin/projects/{projectId}/jobs")//设置统一路径前缀
public class JobController
{
    private final JobService jobs;
    public JobController(JobService jobs) { this.jobs=jobs; }
    @PreAuthorize("@ss.hasPermi(#p1.replan() ? 'airtwin:job:replan' : 'airtwin:job:submit')")
    @PostMapping public AjaxResult submit(@PathVariable String projectId,@Valid @RequestBody JobService.Input input)
    { return AjaxResult.success(jobs.submit(SecurityUtils.getUserId(),projectId,input)); }//将Service的处理结果封装成统一的成功响应
    @PreAuthorize("@ss.hasPermi('airtwin:job:submit')")
    @PostMapping("/{id}/rerun") public AjaxResult rerun(@PathVariable String projectId,@PathVariable String id,@Valid @RequestBody JobService.Input input)
    { return AjaxResult.success(jobs.rerun(SecurityUtils.getUserId(),projectId,id,input)); }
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
    @PreAuthorize("@ss.hasPermi('airtwin:job:export')")
    @GetMapping("/{id}/export")
    public org.springframework.http.ResponseEntity<byte[]> export(@PathVariable String projectId,@PathVariable String id,
            @RequestParam(defaultValue="xlsx") String format,@RequestParam(defaultValue="") String sheets) throws java.io.IOException
    {
        if(!id.matches("[0-9a-fA-F-]{36}") || sheets.length()>120)
            throw new com.airtwin.common.exception.ServiceException("无效的导出请求",400);
        var job=jobs.get(SecurityUtils.getUserId(),projectId,id,true);
        var download=JobResultDownload.create(job,format,sheets);
        return org.springframework.http.ResponseEntity.ok()
                .header("Content-Disposition","attachment; filename=airtwin-"+("csv".equals(format)?"flight-":"")+id+"."+format)
                .header("Cache-Control","no-store")
                .contentType(org.springframework.http.MediaType.parseMediaType(download.contentType()))
                .body(download.bytes());
    }
    @PostMapping("/{id}/cancel") public AjaxResult cancel(@PathVariable String projectId,@PathVariable String id)
    { return AjaxResult.success(jobs.cancel(SecurityUtils.getUserId(),projectId,id)); }
    @com.airtwin.common.annotation.Log(title="AirTwin 计算记录删除", businessType=com.airtwin.common.enums.BusinessType.DELETE)
    @PreAuthorize("@ss.hasPermi('airtwin:job:delete')")
    @DeleteMapping("/{id}") public AjaxResult delete(@PathVariable String projectId,@PathVariable String id)
    { jobs.delete(SecurityUtils.getUserId(),projectId,id); return AjaxResult.success(); }
    @com.airtwin.common.annotation.Log(title="AirTwin 计算版本删除", businessType=com.airtwin.common.enums.BusinessType.DELETE)
    @PreAuthorize("@ss.hasPermi('airtwin:job:delete')")
    @DeleteMapping("/{id}/version") public AjaxResult deleteVersion(@PathVariable String projectId,@PathVariable String id)
    { jobs.deleteVersion(SecurityUtils.getUserId(),projectId,id); return AjaxResult.success(); }
    @com.airtwin.common.annotation.Log(title="AirTwin 计算记录删除", businessType=com.airtwin.common.enums.BusinessType.DELETE)
    @PreAuthorize("@ss.hasPermi('airtwin:job:delete')")
    @DeleteMapping("/{id}/record") public AjaxResult deleteRecord(@PathVariable String projectId,@PathVariable String id)
    { jobs.deleteRecord(SecurityUtils.getUserId(),projectId,id); return AjaxResult.success(); }
}
