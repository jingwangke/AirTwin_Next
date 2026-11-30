package com.airtwin.web.airtwin;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import com.airtwin.common.core.domain.AjaxResult;
import com.airtwin.common.exception.ServiceException;

/** Separate machine credential, never accepts a user's bearer token as worker authority. */
@RestController
@RequestMapping("/internal/worker")
public class WorkerController
{
    private final JobService jobs;
    private final WorkerPresenceService presence;
    private final QueueMetrics metrics;
    private final String secret;
    public WorkerController(JobService jobs,WorkerPresenceService presence,QueueMetrics metrics,@Value("${airtwin.worker-secret:}") String secret) { this.jobs=jobs;this.presence=presence;this.metrics=metrics; this.secret=secret; }
    private void check(String key)
    {
        if(secret.length()<32 || key==null || !MessageDigest.isEqual(secret.getBytes(StandardCharsets.UTF_8),key.getBytes(StandardCharsets.UTF_8)))
            throw new ServiceException("Worker authentication required",401);
    }
    @PostMapping("/claim") public AjaxResult claim(@RequestHeader(value="X-AirTwin-Worker-Key",required=false) String key,
            @RequestHeader(value="X-AirTwin-Radio-Capable",defaultValue="false") boolean radioCapable,
            @RequestHeader(value="X-AirTwin-Worker-Id",defaultValue="legacy") String worker)
    { check(key);return AjaxResult.success(metrics.claim("compute",()->{presence.seen(worker,radioCapable);return jobs.claim(radioCapable);})); }
    @GetMapping("/status") public AjaxResult status(@RequestHeader(value="X-AirTwin-Worker-Key",required=false) String key)
    { check(key); return AjaxResult.success(jobs.status()); }
    @PostMapping("/jobs/{id}/heartbeat") public AjaxResult heartbeat(@RequestHeader(value="X-AirTwin-Worker-Key",required=false) String key,@PathVariable String id,@Valid @RequestBody JobService.Heartbeat body,
            @RequestHeader(value="X-AirTwin-Radio-Capable",defaultValue="false") boolean radioCapable,
            @RequestHeader(value="X-AirTwin-Worker-Id",defaultValue="legacy") String worker)
    { check(key);presence.seen(worker,radioCapable); return AjaxResult.success(jobs.heartbeat(id,body,radioCapable)); }
    @PostMapping("/jobs/{id}/complete") public AjaxResult complete(@RequestHeader(value="X-AirTwin-Worker-Key",required=false) String key,@PathVariable String id,@Valid @RequestBody JobService.Completion body)
    { check(key); jobs.complete(id,body); return AjaxResult.success(); }
    @GetMapping("/jobs/{id}/asset") public ResponseEntity<byte[]> asset(@RequestHeader(value="X-AirTwin-Worker-Key",required=false) String key,@PathVariable String id,@RequestHeader("X-AirTwin-Lease") String lease)
    { check(key); return ResponseEntity.ok().contentType(MediaType.APPLICATION_OCTET_STREAM).cacheControl(CacheControl.noStore()).body(jobs.asset(id,lease)); }
    @GetMapping("/jobs/{id}/radio") public ResponseEntity<byte[]> radio(@RequestHeader(value="X-AirTwin-Worker-Key",required=false) String key,@PathVariable String id,@RequestHeader("X-AirTwin-Lease") String lease)
    { check(key); return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON).cacheControl(CacheControl.noStore()).body(jobs.radioDependency(id,lease)); }
}
