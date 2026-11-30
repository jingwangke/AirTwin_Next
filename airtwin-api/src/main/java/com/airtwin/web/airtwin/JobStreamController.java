package com.airtwin.web.airtwin;

import java.util.Map;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import jakarta.annotation.PreDestroy;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import com.airtwin.common.exception.ServiceException;
import com.airtwin.common.utils.SecurityUtils;
import tools.jackson.databind.json.JsonMapper;

/** Metadata-only SSE bridge. Python worker claim/heartbeat contracts are unchanged. */
@RestController
public class JobStreamController
{
    private final JobService jobs;
    private final JsonMapper json=JsonMapper.builder().build();
    //“许可证池”
    private final Semaphore slots=new Semaphore(64);
    //2个线程，跑所有连接的“每2秒查一次”
    private final ScheduledExecutorService scheduler=Executors.newScheduledThreadPool(2, runnable -> {
        Thread thread=new Thread(runnable,"airtwin-sse");thread.setDaemon(true);return thread;
    });

    public JobStreamController(JobService jobs) { this.jobs=jobs; }

    @GetMapping(value="/airtwin/projects/{projectId}/job-events",produces="text/event-stream")
    public SseEmitter stream(@PathVariable String projectId,
            @RequestParam(defaultValue="1") int page,
            @RequestParam(required=false) String sceneId, @RequestParam(required=false) Integer sceneVersion,
            @RequestParam(defaultValue="") String selectedId,HttpServletResponse response)
    {
        long owner=SecurityUtils.getUserId();
        // Authorize synchronously before committing event-stream headers.
        jobs.list(owner,projectId,page,20,null,null,sceneId,sceneVersion);
        if(!selectedId.isBlank()) jobs.get(owner,projectId,selectedId,false);
        if(!slots.tryAcquire()) throw new ServiceException("Too many event streams",429);
        response.setHeader("Cache-Control","no-cache, no-transform");
        response.setHeader("X-Accel-Buffering","no");
        SseEmitter emitter=new SseEmitter(65_000L);
        //无论多少线程同时清理，只有一个线程真正执行清理操作
        AtomicBoolean closed=new AtomicBoolean();//默认false，表示当前SSE连接尚未完成关闭和清理
        AtomicReference<ScheduledFuture<?>> future=new AtomicReference<>();
        //SSE连接生命周期管理的核心
        //CAS操作，Compare And Set
        Runnable cleanup=()->{if(closed.compareAndSet(false,true)){slots.release();var task=future.get();if(task!=null)task.cancel(false);}};
        //SSE连接的三种生命周期事件
        emitter.onCompletion(cleanup);//正常结束
        emitter.onTimeout(()->{cleanup.run();emitter.complete();});//超时结束
        emitter.onError(error->cleanup.run());//发生异常
        long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(60);//记录当前SSE连接允许运行到什么时候
        String[] previous={null};
        var task=scheduler.scheduleWithFixedDelay(()->{
            if(closed.get())return;
            if(System.nanoTime()>=deadline){cleanup.run();emitter.complete();return;}
            try {
                var list=jobs.list(owner,projectId,page,20,null,null,sceneId,sceneVersion);
                Map<String,Object> selected=Map.of();
                if(!selectedId.isBlank()) {
                    try { selected=jobs.get(owner,projectId,selectedId,false); }
                    catch(ServiceException ex) { if(!Integer.valueOf(404).equals(ex.getCode()))throw ex; }
                }
                String payload=json.writeValueAsString(Map.of("jobs",list,"selected",selected));
                if(!payload.equals(previous[0])) {
                    emitter.send(SseEmitter.event().name("snapshot").data(payload));previous[0]=payload;
                } else emitter.send(SseEmitter.event().comment("keepalive"));
            } catch(Exception error) { cleanup.run();emitter.completeWithError(error); }
        },0,2,TimeUnit.SECONDS);
        future.set(task);if(closed.get())task.cancel(false);
        return emitter;
    }

    @PreDestroy public void close() { scheduler.shutdownNow(); }
}
