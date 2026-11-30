package com.airtwin.web.airtwin;

import com.airtwin.common.exception.ServiceException;
import com.airtwin.web.airtwin.mapper.AirTwinJobMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** Presence commits before queue/lease transactions; one worker cannot lock another's heartbeat. */
@Service
public class WorkerPresenceService {
    private final AirTwinJobMapper mapper;
    public WorkerPresenceService(AirTwinJobMapper mapper){this.mapper=mapper;}
    @Transactional(propagation=Propagation.REQUIRES_NEW)
    public void seen(String worker,boolean radio){
        if(worker==null||!worker.matches("[A-Za-z0-9_-]{1,64}"))throw new ServiceException("Invalid worker identity",400);
        mapper.touchComputeWorker("legacy".equals(worker)?(radio?"legacy-radio":"legacy-compute"):worker,radio);
    }
}
