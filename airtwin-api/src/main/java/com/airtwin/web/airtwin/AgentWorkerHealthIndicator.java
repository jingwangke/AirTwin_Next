package com.airtwin.web.airtwin;
import org.springframework.stereotype.Component;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.HealthIndicator;
@Component("agentWorker")
public class AgentWorkerHealthIndicator implements HealthIndicator {
    private final AgentExecutionStore store;private final boolean enabled;
    public AgentWorkerHealthIndicator(AgentExecutionStore store,@Value("${AGENT_ENABLED:false}") boolean enabled){this.store=store;this.enabled=enabled;}
    @Override public Health health(){if(!enabled)return Health.up().withDetail("enabled",false).build();int count=store.online();return (count>0?Health.up():Health.down()).withDetail("onlineWorkers",count).withDetail("heartbeatTimeoutSeconds",45).build();}
}
