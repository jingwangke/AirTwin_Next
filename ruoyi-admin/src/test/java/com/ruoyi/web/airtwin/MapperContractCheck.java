package com.ruoyi.web.airtwin;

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
        for (String name : new String[]{"Project", "Scene", "Asset", "Job", "Health"})
        {
            String resource = "mapper/airtwin/AirTwin" + name + "Mapper.xml";
            try (InputStream stream = MapperContractCheck.class.getClassLoader().getResourceAsStream(resource))
            {
                if (stream == null) throw new AssertionError(resource);
                new XMLMapperBuilder(stream, CONFIG, resource, CONFIG.getSqlFragments()).parse();
            }
            Class<?> mapper = Class.forName("com.ruoyi.web.airtwin.mapper.AirTwin" + name + "Mapper");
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
                    require(parameters.containsKey(binding.getProperty()), "Unbound parameter: " + id + "/" + binding.getProperty());
                require(!sql.getSql().contains("${"), "Unsafe interpolation: " + id);
            }
        }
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
        require(!sql("Asset.selectAsset",Map.of("content",false)).contains(",content"), "Metadata must omit binary");
        require(sql("Asset.selectAsset",Map.of("content",true)).contains(",content"), "Binary requested");
        require(!sql("Job.selectJobs",Map.of()).contains("AND kind="), "Optional filters absent");
        for(String method:new String[]{"Job.selectJobs","Job.countJobs"}) {
            String current=sql(method,Map.of("sceneId","scene","sceneVersion",2));
            require(current.contains("AND scene_id=?") && current.contains("AND scene_version=?"),"Scope applies before pagination");
            String history=sql(method,Map.of("sceneId","scene"));
            require(history.contains("AND scene_id=?") && !history.contains("AND scene_version=?"),"Region history spans versions");
            require(!sql(method,Map.of()).contains("AND scene_id=?"),"Project scope remains available");
        }
        String filtered=sql("Job.selectJobs",Map.of("kind","RADIO_MAP","state","SUCCEEDED"));
        require(filtered.contains("AND kind=?") && filtered.contains("AND state=?"), "Optional filters included");
        System.out.println("AirTwin MyBatis contract checks passed: " + checks);
    }

    private static String sql(String name, Map<String,Object> parameters)
    {
        int dot=name.indexOf('.');
        String id="com.ruoyi.web.airtwin.mapper.AirTwin"+name.substring(0,dot)+"Mapper"+name.substring(dot);
        return CONFIG.getMappedStatement(id).getBoundSql(parameters).getSql().replaceAll("\\s+"," ").trim();
    }

    private static void require(boolean condition, String message)
    {
        checks++;
        if (!condition) throw new AssertionError(message);
    }
}
