package com.airtwin.web.airtwin;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;
import com.airtwin.common.exception.ServiceException;
import io.micrometer.prometheusmetrics.PrometheusMeterRegistry;

/** Scrape-only credential deliberately differs from the Agent execution credential. */
@RestController
public class AgentMetricsController {
    private final PrometheusMeterRegistry registry;private final String secret;
    public AgentMetricsController(PrometheusMeterRegistry registry,@Value("${AGENT_METRICS_SECRET:}") String secret){this.registry=registry;this.secret=secret;}
    @GetMapping(value="/internal/agent/metrics",produces="text/plain;version=0.0.4")
    public String scrape(@RequestHeader(value="X-AirTwin-Metrics-Key",required=false) String key){
        if(secret.length()<32||key==null||!MessageDigest.isEqual(secret.getBytes(StandardCharsets.UTF_8),key.getBytes(StandardCharsets.UTF_8)))throw new ServiceException("Metrics authentication required",401);
        return registry.scrape();
    }
}
