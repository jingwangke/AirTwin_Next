package com.airtwin.web.airtwin;

import java.util.*;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Supplier;
import com.airtwin.web.airtwin.mapper.AirTwinJobMapper;
import io.micrometer.core.instrument.*;
import io.micrometer.core.instrument.Timer;
import org.springframework.stereotype.Component;
import org.springframework.context.annotation.DependsOn;
import org.springframework.scheduling.annotation.Scheduled;

/** Cached gauges keep every Prometheus scrape from issuing independent database scans. */
@Component
@DependsOn("airTwinFlyway")
public class QueueMetrics {
    private final AirTwinJobMapper mapper;private final MeterRegistry meters;
    private final Map<String,AtomicLong> sizes=new LinkedHashMap<>();
    private final AtomicLong oldest=new AtomicLong(),observed=new AtomicLong(),workers=new AtomicLong(),radioWorkers=new AtomicLong();
    public QueueMetrics(AirTwinJobMapper mapper,MeterRegistry meters){
        this.mapper=mapper;this.meters=meters;
        for(String state:List.of("QUEUED","RUNNING","CANCEL_REQUESTED")){var value=new AtomicLong();sizes.put(state,value);Gauge.builder("airtwin_queue_jobs",value,AtomicLong::doubleValue).tag("state",state).register(meters);}
        Gauge.builder("airtwin_queue_oldest_wait_seconds",oldest,AtomicLong::doubleValue).register(meters);
        Gauge.builder("airtwin_queue_observed_timestamp_seconds",observed,AtomicLong::doubleValue).register(meters);
        Gauge.builder("airtwin_compute_workers_online",workers,AtomicLong::doubleValue).register(meters);
        Gauge.builder("airtwin_radio_workers_online",radioWorkers,AtomicLong::doubleValue).register(meters);
    }
    @Scheduled(fixedDelay=5000,initialDelay=10000)
    public void sample(){
        var rows=mapper.activeQueueStats();long online=mapper.countOnlineWorkers(),radio=mapper.countOnlineRadioWorkers();
        var counts=new HashMap<String,Long>();long age=0;
        for(var row:rows){String state=(String)row.get("state");counts.put(state,((Number)row.get("n")).longValue());if("QUEUED".equals(state))age=((Number)row.get("oldest_seconds")).longValue();}
        sizes.forEach((state,value)->value.set(counts.getOrDefault(state,0L)));oldest.set(age);workers.set(online);radioWorkers.set(radio);observed.set(System.currentTimeMillis()/1000);
    }
    public Map<String,Object> claim(String queue,Supplier<Map<String,Object>> action){
        var sample=Timer.start(meters);String outcome="error";
        try{var result=action.get();outcome=result==null||result.isEmpty()?"empty":"claimed";return result;}
        finally{meters.counter("airtwin_claims","queue",queue,"outcome",outcome).increment();sample.stop(meters.timer("airtwin_claim_latency","queue",queue,"outcome",outcome));}
    }
}
