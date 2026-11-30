package com.airtwin.web.airtwin;

import java.util.*;
import jakarta.validation.Validation;

/** Domain contract checks without a database, model or external services. */
public final class AgentPlatformToolsCheck {
    private static int checks;
    static class Projects extends ProjectStore {
        Projects(){super(null);}
        @Override public Map<String,Object> get(long owner,String project){return Map.of("name","Fixture");}
        @Override public Map<String,Object> deletionSummary(long owner,String project){return Map.of("jobs",0L,"records",0L,"scenes",1L,"assets",0L,"activeJobs",0L);}
    }
    static class Scenes extends SceneService {
        SceneModels.Document document;int version=1;
        Scenes(){super(null,null);document=new SceneModels.Document("Fixture","original",
            new SceneModels.Bounds(113.0,23.0,100.0,100.0,100.0),List.of(new SceneModels.BaseStation("BS1","Station",50.0,50.0,20.0,
            List.of(new SceneModels.Sector("S1",SceneModels.AntennaPattern.SECTOR,0.0,1.0,2.0,30.0,0.0,3500.0,100.0,4)))),null,null);}
        @Override public Map<String,Object> get(long owner,String project,String scene,Integer selected){require(owner==7&&project.equals("p1"),"Owner/project passed to scene service");return Map.of("document",document,"current_version",version);}
        @Override public Map<String,Object> update(long owner,String project,String scene,SceneModels.Update update){document=update.document();version++;return Map.of("id",scene,"current_version",version);}
    }
    public static void main(String[] args) {
        try(var factory=Validation.buildDefaultValidatorFactory()){
            var scenes=new Scenes();var tools=new AgentPlatformTools(new Projects(),scenes,null,null,null,factory.getValidator(),null);
            var deletion=new AgentPlatformTools.Operation("delete_project",Map.of("confirmation","Fixture","impact",Map.of("jobs",0,"records",0,"scenes",1,"assets",0,"activeJobs",0)));
            require(tools.preview(7,"p1",null,deletion).arguments().containsKey("impact"),"JDBC Long and JSON Integer impact are equivalent");
            rejected(()->tools.preview(7,"p1",null,new AgentPlatformTools.Operation("delete_project",Map.of("confirmation","Fixture","impact",Map.of("jobs",1,"records",0,"scenes",1,"assets",0,"activeJobs",0)))),"Changed deletion impact rejected");
            var operation=new AgentPlatformTools.Operation("update_station",Map.of("sceneId","s1","expectedVersion",1,"stationId","BS1","sectorId","S1","patch",Map.of("txPowerDbm",32)));
            tools.preview(7,"p1","s1",operation);
            require(scenes.version==1,"Preview must not write");
            tools.execute(7,"p1","s1","run1",operation);
            require(scenes.version==2,"Update creates new scene revision");
            var sector=scenes.document.baseStations().get(0).sectors().get(0);
            require(sector.txPowerDbm()==32,"Changed only requested power");
            require(sector.mechanicalTiltDeg()==1&&sector.electricalTiltDeg()==2,"Mechanical and electrical tilt preserved separately");
            require(scenes.document.description().equals("original"),"Unrelated scene fields preserved");
            rejected(()->tools.preview(7,"p1","s1",operation),"Stale version rejected");
            rejected(()->tools.preview(7,"p1","s1",new AgentPlatformTools.Operation("run_sql",Map.of())),"Arbitrary operations rejected");
            rejected(()->tools.query(7,"p1","s1","worker_status",Map.of("owner",1)),"Caller identity fields rejected");
            require(AgentPlatformTools.permission(new AgentPlatformTools.Operation("delete_job",Map.of())).equals("airtwin:job:delete"),"Delete permission");
            require(AgentPlatformTools.permission(new AgentPlatformTools.Operation("export_job",Map.of())).equals("airtwin:job:export"),"Export permission");
            require(AgentPlatformTools.permission(new AgentPlatformTools.Operation("update_station",Map.of()))==null,"Match current scene endpoint ownership permission");
            rejected(()->tools.preview(7,"p1","s1",new AgentPlatformTools.Operation("update_station",Map.of("sceneId","s1","expectedVersion",2,"stationId","BS1","sectorId","S1","patch",Map.of("txPowerDbm",200)))),"Invalid power rejected");
        }
        System.out.println("Agent platform checks passed: "+checks);
    }
    static void require(boolean value,String message){checks++;if(!value)throw new AssertionError(message);}
    static void rejected(Runnable action,String message){try{action.run();}catch(com.airtwin.common.exception.ServiceException ex){require(true,message);return;}throw new AssertionError(message);}
}
