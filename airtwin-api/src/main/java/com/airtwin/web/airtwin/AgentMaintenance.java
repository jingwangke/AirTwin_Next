package com.airtwin.web.airtwin;

import org.springframework.stereotype.Component;
import org.springframework.scheduling.annotation.Scheduled;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

@Component
public class AgentMaintenance {
    private static final Logger LOG=LoggerFactory.getLogger(AgentMaintenance.class);
    private final AgentService agent;
    public AgentMaintenance(AgentService agent) {this.agent=agent;}
    @Scheduled(fixedDelay=5000,initialDelay=10000)
    public void tick() {
        agent.reap();
        for(var run:agent.pending())try {
            agent.refresh((String)run.get("id"),((Number)run.get("owner_id")).longValue(),(String)run.get("project_id"));
        }catch(Exception ex) {LOG.warn("Agent task reconciliation failed runId={} type={}",run.get("id"),ex.getClass().getSimpleName());}
    }
}
