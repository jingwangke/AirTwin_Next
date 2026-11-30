package com.airtwin.web.airtwin.mapper;

import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Param;

/** SQL is defined in mapper/airtwin/AirTwinJobMapper.xml. Transactions belong to the service. */
public interface AirTwinJobMapper
{
    List<Map<String,Object>> findRadioCandidates(@Param("projectId") String projectId, @Param("sceneId") String sceneId, @Param("version") int version);
    int failDependencies();
    List<Map<String,Object>> selectDependencyStatus(@Param("id") String id);
    List<Map<String, Object>> selectOwnedProject(@Param("projectId") String projectId, @Param("owner") long owner, @Param("lock") boolean lock);

    List<Map<String, Object>> lockOwner(@Param("owner") long owner);

    List<Map<String, Object>> selectByRequestKey(@Param("owner") long owner, @Param("requestKey") String requestKey);

    List<Map<String, Object>> lockRadioSource(@Param("id") String id, @Param("projectId") String projectId);

    long countOwnerActiveJobs(@Param("owner") long owner);

    int insertJob(@Param("id") String id, @Param("projectId") String projectId, @Param("sceneId") String sceneId, @Param("version") int version, @Param("owner") long owner, @Param("kind") String kind, @Param("options") String options, @Param("requestKey") String requestKey, @Param("internalDependency") boolean internalDependency,
            @Param("recordId") String recordId, @Param("runNumber") int runNumber);

    List<Map<String,Object>> selectRecordRuns(@Param("recordId") String recordId, @Param("projectId") String projectId);
    long countRecordDependents(@Param("recordId") String recordId, @Param("projectId") String projectId);
    int deleteRecordRuns(@Param("recordId") String recordId, @Param("projectId") String projectId);

    int insertDependency(@Param("jobId") String jobId, @Param("sourceId") String sourceId);

    List<Map<String, Object>> selectJob(@Param("id") String id, @Param("projectId") String projectId, @Param("result") boolean result);

    List<Map<String, Object>> selectInput(@Param("id") String id, @Param("projectId") String projectId);

    long countJobs(@Param("projectId") String projectId, @Param("kind") String kind, @Param("state") String state, @Param("sceneId") String sceneId, @Param("sceneVersion") Integer sceneVersion);

    List<Map<String, Object>> selectJobs(@Param("projectId") String projectId, @Param("kind") String kind, @Param("state") String state, @Param("sceneId") String sceneId, @Param("sceneVersion") Integer sceneVersion, @Param("size") int size, @Param("offset") long offset);

    List<Map<String, Object>> countByState(@Param("projectId") String projectId);

    int cancelJob(@Param("id") String id, @Param("projectId") String projectId);

    int cancelUnusedInternalRadio(@Param("id") String id, @Param("projectId") String projectId);

    long countDependents(@Param("sourceId") String sourceId);
    long countReplanReferences(@Param("sourceId") String sourceId, @Param("projectId") String projectId);

    int deleteJob(@Param("id") String id, @Param("projectId") String projectId);

    int touchWorker();
    int touchComputeWorker(@Param("worker") String worker,@Param("radio") boolean radio);
    int pruneComputeWorkers();
    List<Map<String,Object>> activeQueueStats();

    int touchRadioWorker();

    List<Map<String, Object>> lockNextJob(@Param("radioAllowed") boolean radioAllowed);

    int startJob(@Param("token") String token, @Param("id") String id);

    int cancelExpired();

    int retryExpired();

    int failQueued();

    long countOnlineWorkers();

    long countOnlineRadioWorkers();

    long countActiveJobs();

    int heartbeatWorker();

    int heartbeatJob(@Param("progress") int progress, @Param("id") String id);

    int completeJob(@Param("state") String state, @Param("progress") int progress, @Param("result") String result, @Param("error") String error, @Param("id") String id);

    List<Map<String, Object>> lockLease(@Param("id") String id, @Param("token") String token);

    List<Map<String, Object>> selectRevisionAsset(@Param("sceneId") String sceneId, @Param("version") int version);

    List<Map<String, Object>> selectRadioDependency(@Param("id") String id);
}
