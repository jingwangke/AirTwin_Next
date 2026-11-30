package com.airtwin.web.airtwin;

import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.session.Configuration;

/** Standalone contract checks: no database, accounts, or running worker required. */
public final class MapperContractCheck
{
    private static final Configuration CONFIG = new Configuration();
    private static int checks;

    public static void main(String[] args) throws Exception
    {
        for (String name : new String[]{"Project", "Scene", "Asset", "Job", "Health", "Agent", "Capacity", "Import", "Budget"})
        {
            String resource = "mapper/airtwin/AirTwin" + name + "Mapper.xml";
            try (InputStream stream = MapperContractCheck.class.getClassLoader().getResourceAsStream(resource))
            {
                if (stream == null) throw new AssertionError(resource);
                new XMLMapperBuilder(stream, CONFIG, resource, CONFIG.getSqlFragments()).parse();
            }
            Class<?> mapper = Class.forName("com.airtwin.web.airtwin.mapper.AirTwin" + name + "Mapper");
            for (var method : mapper.getDeclaredMethods())
            {
                String id = mapper.getName() + "." + method.getName();
                require(CONFIG.hasStatement(id), "Missing XML: " + id);
                Map<String,Object> parameters = new HashMap<>();
                for (var parameter : method.getParameters())
                {
                    String key = parameter.getAnnotation(org.apache.ibatis.annotations.Param.class).value();
                    parameters.put(key, parameter.getType() == boolean.class ? false : null);
                }
                BoundSql sql = CONFIG.getMappedStatement(id).getBoundSql(parameters);
                for (var binding : sql.getParameterMappings())
                    require(parameters.containsKey(binding.getProperty().split("\\.")[0]), "Unbound parameter: " + id + "/" + binding.getProperty());
                require(!sql.getSql().contains("${"), "Unsafe interpolation: " + id);
            }
        }
        require(sql("Agent.next",Map.of()).contains("FOR UPDATE SKIP LOCKED"),"Agent claim concurrency");
        for(Class<?> service:new Class<?>[]{JobService.class,AgentService.class}){
            var method=service==JobService.class?service.getMethod("claim",boolean.class):service.getMethod("claim");
            require(method.getAnnotation(org.springframework.transaction.annotation.Transactional.class).isolation()==org.springframework.transaction.annotation.Isolation.READ_COMMITTED,"Queue claim isolation: "+service.getSimpleName());
        }
        require(WorkerPresenceService.class.getMethod("seen",String.class,boolean.class).getAnnotation(org.springframework.transaction.annotation.Transactional.class).propagation()==org.springframework.transaction.annotation.Propagation.REQUIRES_NEW,"Presence commits outside queue transactions");
        require(sql("Job.touchComputeWorker",Map.of()).contains("VALUES(?,?,CURRENT_TIMESTAMP(3))"),"Presence row keyed by worker identity");
        require(sql("Agent.leased",Map.of()).contains("lease_until>CURRENT_TIMESTAMP(3) FOR UPDATE"),"Agent lease fencing");
        require(sql("Agent.find",Map.of("lock",true)).contains("owner_id=? AND project_id=? FOR UPDATE"),"Agent ownership and locks");
        for(String method:new String[]{"Job.selectJob","Job.selectJobs","Job.selectRecordRuns"})
            require(sql(method,Map.of()).contains("submission_source"),"Persisted submission provenance: "+method);
        require(sql("Agent.markJobSource",Map.of()).contains("WHERE id=? AND project_id=? AND created_by=?"),"Agent source update is owner scoped");
        require(sql("Agent.saveOperation",Map.of()).contains("lease_token=NULL"),"Operation preview releases lease");
        require(sql("Agent.finishOperation",Map.of()).contains("operation_result=?"),"Operation receipt persists for idempotent confirmation");
        require(sql("Agent.list",Map.of()).contains("deleted_at IS NULL"),"Deleted conversations remain hidden after refresh");
        require(sql("Agent.list",Map.of()).contains("newer.turn_number>at_agent_run.turn_number"),"List latest turn per conversation");
        for(String method:new String[]{"Agent.conversation","Agent.turns","Agent.memory"})
            require(sql(method,Map.of()).contains("owner_id=? AND project_id=?"),"Conversation ownership: "+method);
        require(sql("Agent.turns",Map.of("before",3)).contains("turn_number<?"),"History has bounded cursor pagination");
        require(sql("Agent.memory",Map.of()).contains("ORDER BY turn_number DESC LIMIT 8"),"Memory is bounded to recent scoped turns");
        String deleteChat=sql("Agent.deleteConversation",Map.of());
        require(deleteChat.startsWith("UPDATE at_agent_run SET deleted_at=")&&deleteChat.contains("conversation_id=? AND owner_id=? AND project_id=? AND deleted_at IS NULL"),"Conversation deletion is owner/project scoped, idempotent and retains computation provenance");
        String unlocked = sql("Job.selectOwnedProject", Map.of("lock",false));
        require(sql("Project.lockProject",Map.of()).contains("owner_id=? FOR UPDATE"), "Project delete ownership and lock");
        require(sql("Project.deletionSummary",Map.of()).contains("state NOT IN ('SUCCEEDED','FAILED','CANCELLED')"), "Deletion blocks non-terminal jobs");
        for(String name:new String[]{"deleteJobs","deleteScenes","deleteAssets"})
            require(sql("Project."+name,Map.of()).contains("WHERE project_id=?"), "Project scoped cleanup: "+name);
        require(sql("Project.deleteDependencies",Map.of()).contains("WHERE j.project_id=?"), "Dependency cleanup scoped to project");
        require(!unlocked.contains("FOR UPDATE"), "Read must not lock");
        require(sql("Job.selectOwnedProject",Map.of("lock",true)).contains("FOR UPDATE"), "Write must lock project");
        require(sql("Job.lockNextJob",Map.of("radioAllowed",false)).contains("kind<>'RADIO_MAP'"), "Non-radio worker filter");
        require(!sql("Job.lockNextJob",Map.of("radioAllowed",true)).contains("kind<>"), "Radio worker filter");
        require(sql("Job.lockNextJob",Map.of("radioAllowed",true)).contains("FOR UPDATE SKIP LOCKED"), "Claim must skip locks");
        require(sql("Job.lockLease",Map.of()).contains("lease_until>=CURRENT_TIMESTAMP(3) FOR UPDATE"), "Lease validation");
        require(!sql("Job.selectJob",Map.of("result",false)).contains(",result"), "Metadata must omit result payload");
        require(sql("Job.selectJob",Map.of("result",true)).contains(",result"), "Result payload requested");
        for(String method:new String[]{"Job.selectJob","Job.selectJobs"}) {
            String projection=sql(method,Map.of());
            require(projection.contains("CAST(UNIX_TIMESTAMP(created_at)*1000 AS SIGNED) AS created_epoch_ms")
                && projection.contains("CAST(UNIX_TIMESTAMP(updated_at)*1000 AS SIGNED) AS updated_epoch_ms"),"Time-zone-independent task projection: "+method);
        }
        require(sql("Job.selectJobs",Map.of()).contains("ORDER BY created_at DESC,id DESC"),"Task order still uses stored creation time");
        var times=new HashMap<String,Object>(Map.of("created_epoch_ms",1794483889058L,"updated_epoch_ms",1794483933602L));
        JobService.normalizeJobTimes(times);
        require(times.equals(Map.of("created_at","2026-11-12T11:44:49.058Z","updated_at","2026-11-12T11:45:33.602Z")),"REST/SSE task time is an explicit UTC instant");
        require(!sql("Asset.selectAsset",Map.of("content",false)).contains(",content"), "Metadata must omit binary");
        require(sql("Asset.selectAsset",Map.of("content",true)).contains(",content"), "Binary requested");
        require(sql("Asset.selectMapEntry",Map.of()).contains("WHERE asset_id=? AND entry_name=?"),"Indexed map lookup binds asset and path");
        require(sql("Asset.indexMap",Map.of()).contains("WHERE id=? AND project_id=?"),"Indexed map metadata remains project-scoped");
        String cityAsset=sql("Scene.selectBuildingAsset",Map.of());
        require(cityAsset.contains("s.id=? AND a.id=?") && cityAsset.contains("s.project_id=a.project_id")
            && cityAsset.contains("'CITY_MAP_ZIP'"),"City map is a project-owned building source");
        String revisionAsset=sql("Job.selectRevisionAsset",Map.of());
        require(revisionAsset.contains("r.version=ra.version") && revisionAsset.contains("$.cityMapRegion") && revisionAsset.contains("$.bounds")
            && revisionAsset.contains("ra.scene_id=? AND ra.version=?"),"Worker selects the immutable map region for the job revision");
        require(!sql("Job.selectJobs",Map.of()).contains("AND kind="), "Optional filters absent");
        for(String method:new String[]{"Job.selectJobs","Job.countJobs"}) {
            require(sql(method,Map.of()).contains("internal_dependency=FALSE"),"Internal coverage is excluded before pagination");
            String current=sql(method,Map.of("sceneId","scene","sceneVersion",2));
            require(current.contains("AND scene_id=?") && current.contains("AND scene_version=?"),"Scope applies before pagination");
            String history=sql(method,Map.of("sceneId","scene"));
            require(history.contains("AND scene_id=?") && !history.contains("AND scene_version=?"),"Region history spans versions");
            require(!sql(method,Map.of()).contains("AND scene_id=?"),"Project scope remains available");
        }
        String filtered=sql("Job.selectJobs",Map.of("kind","RADIO_MAP","state","SUCCEEDED"));
        require(!sql("Job.findRadioCandidates",Map.of()).contains("internal_dependency=FALSE"),"Internal coverage remains reusable");
        require(sql("Job.cancelUnusedInternalRadio",Map.of()).contains("j.id IS NULL"),"Do not cancel shared coverage");
        require(filtered.contains("AND kind=?") && filtered.contains("AND state=?"), "Optional filters included");
        require(sql("Job.insertJob",Map.of()).contains("internal_dependency,record_id,run_number"),"Persist grouping with the job insert");
        require(sql("Job.selectJobs",Map.of()).contains("record_id,run_number"),"List and SSE include version metadata");
        for(String method:new String[]{"Job.selectRecordRuns","Job.countRecordDependents","Job.deleteRecordRuns"})
            require(sql(method,Map.of()).contains("project_id=? AND internal_dependency=FALSE AND (id=? OR record_id=?)"),
                "Record scope includes only public runs in one project: "+method);
        require(sql("Job.selectRecordRuns",Map.of()).contains("ORDER BY run_number DESC"),"Stable run numbering");
        require(sql("Job.deleteJob",Map.of()).contains("WHERE id=? AND project_id=?"),"Version deletion removes one project-scoped run");
        require(sql("Job.countReplanReferences",Map.of()).contains("project_id=? AND kind='FLEET_PLAN' AND JSON_UNQUOTE(JSON_EXTRACT(options,'$.replanContext.sourceJobId'))=?"),
            "Keep source versions referenced by replan provenance");
        System.out.println("AirTwin MyBatis contract checks passed: " + checks);
    }

    private static String sql(String name, Map<String,Object> parameters)
    {
        int dot=name.indexOf('.');
        String id="com.airtwin.web.airtwin.mapper.AirTwin"+name.substring(0,dot)+"Mapper"+name.substring(dot);
        return CONFIG.getMappedStatement(id).getBoundSql(parameters).getSql().replaceAll("\\s+"," ").trim();
    }

    private static void require(boolean condition, String message)
    {
        checks++;
        if (!condition) throw new AssertionError(message);
    }
}
