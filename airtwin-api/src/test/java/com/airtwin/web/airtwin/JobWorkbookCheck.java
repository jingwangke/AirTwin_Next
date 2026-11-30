package com.airtwin.web.airtwin;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.WorkbookFactory;
import com.airtwin.common.exception.ServiceException;
import tools.jackson.databind.json.JsonMapper;

public final class JobWorkbookCheck
{
    public static void main(String[] args) throws Exception
    {
        var grid=Map.of("heightM",20,"cellCenters",List.of(List.of(5,5,20),List.of(15,5,20),List.of(25,5,20)),
            "rssDbm",Arrays.asList(-75,-91,null),"sinrDb",Arrays.asList(10,3,null),
            "interferencePowerW",Arrays.asList(1e-12,0,null),"communicationRisk",Arrays.asList(0,1,null));
        var buffer=new ByteArrayOutputStream();
        JobWorkbook.write(Map.of("id","=1+1","state","SUCCEEDED","kind","RADIO_MAP","scene_version",2,
            "result",Map.of("layers",List.of(grid,grid))),Set.of("interference","communicationRisk"),buffer);
        try(var book=WorkbookFactory.create(new ByteArrayInputStream(buffer.toByteArray()))) {
            require(book.getNumberOfSheets()==3,"Only requested sheets plus provenance");
            require(book.getSheet("无线覆盖")==null,"Omitted coverage");
            var source=book.getSheet("任务信息").getRow(1).getCell(1);
            require(source.getCellType()==CellType.STRING && source.getStringCellValue().equals("=1+1"),"Identifiers are text");
            var sheet=book.getSheet("干扰功率");
            require(sheet.getLastRowNum()==6,"All heights exported");
            require(sheet.getRow(1).getCell(4).getNumericCellValue()==-90,"dBm conversion");
            require(sheet.getRow(2).getCell(4)==null && sheet.getRow(2).getCell(5).getNumericCellValue()==0,"Zero differs from no sample");
            require(sheet.getRow(3).getCell(5)==null,"Unknown power blank");
            require(book.getSheet("通信风险").getRow(3).getCell(4).getStringCellValue().equals("未知"),"Unknown risk category");
        }
        buffer.reset();
        JobWorkbook.write(Map.of("state","SUCCEEDED","result",Map.of("paths",List.of(Map.of("uavId","UAV1",
            "points",List.of(List.of(1,2,60)),"timesSeconds",List.of(0))),"riskRecords",List.of(),
            "taskAssignments",List.of(Map.of("uavId","UAV1","start",List.of(1,2,60),"goal",List.of(3,4,60),
                "waypoints",List.of(Map.of("id","P1","position",List.of(2,3,60),"dwellSeconds",3)))),
            "replanContext",Map.of("sourceJobId","original","eventKind","nofly","eventTimeSeconds",5),
            "noFlyZones",List.of(Map.of("xM",10,"yM",20,"radiusM",5,"minAltitudeM",0,"maxAltitudeM",100)))),
            Set.of("tracks","routeRisk","assignments","events"),buffer);
        try(var book=WorkbookFactory.create(new ByteArrayInputStream(buffer.toByteArray()))) {
            require(book.getSheet("无人机轨迹").getRow(1).getCell(4).getNumericCellValue()==60,"Numeric track altitude");
            require(book.getSheet("航段风险").getLastRowNum()==0,"Empty risk list has headers only");
            require(book.getSheet("任务分配").getRow(2).getCell(3).getStringCellValue().equals("P1"),"Assigned waypoint");
            require(book.getSheet("重规划事件").getRow(1).getCell(2).getStringCellValue().equals("新增禁飞区"),"No-fly event label");
            require(book.getSheet("重规划事件").getRow(1).getCell(5).getNumericCellValue()==5,"Event radius");
        }
        buffer.reset();
        JobWorkbook.write(Map.of("state","SUCCEEDED","result",Map.of("paths",List.of(),
            "replanContext",Map.of("sourceJobId","original","eventKind","combined","eventTimeSeconds",10,
                "addedRiskZones",2,"addedNoFlyZones",1),
            "riskZones",List.of(Map.of("xM",99),Map.of("xM",10),Map.of("xM",20)),
            "noFlyZones",List.of(Map.of("xM",98),Map.of("xM",30)))),Set.of("events"),buffer);
        try(var book=WorkbookFactory.create(new ByteArrayInputStream(buffer.toByteArray()))) {
            var events=book.getSheet("重规划事件");
            require(events.getLastRowNum()==3,"Export all additions and omit inherited areas");
            require(events.getRow(1).getCell(3).getNumericCellValue()==10 && events.getRow(2).getCell(3).getNumericCellValue()==20,"Both risks exported");
            require(events.getRow(3).getCell(2).getStringCellValue().equals("新增禁飞区")
                && events.getRow(3).getCell(3).getNumericCellValue()==30,"Combined no-fly event exported");
        }
        var tracks=Map.of("paths",List.of(
            Map.of("uavId","UAV1","points",List.of(List.of(1.5,2,60),List.of(5,6,80)),"timesSeconds",List.of(0,3.5)),
            Map.of("uavId","=1+1","points",List.of(List.of(-2,8,60)),"timesSeconds",List.of(12))));
        Map<String,Object> job=Map.of("id","job","state","SUCCEEDED","result",tracks);
        var csv=JobResultDownload.create(job,"csv","");
        require(csv.contentType().startsWith("text/csv"),"CSV content type");
        String content=new String(csv.bytes(),StandardCharsets.UTF_8);
        require(content.startsWith("\uFEFF无人机"),"Excel-readable UTF-8 CSV header");
        require(content.endsWith("\"UAV1\",1,0,1.5,2,60\r\n\"UAV1\",2,3.5,5,6,80\r\n\"'=1+1\",1,12,-2,8,60\r\n"),"CSV tracks and formula protection");
        var json=JobResultDownload.create(job,"json","");
        var mapper=JsonMapper.builder().build();
        require(mapper.readTree(json.bytes()).equals(mapper.valueToTree(job)),"JSON download keeps the complete task and trajectory");
        try {
            JobResultDownload.create(Map.of("state","SUCCEEDED","result",Map.of("layers",List.of(grid))),"csv","");
            throw new AssertionError("Must not export empty CSV");
        } catch(ServiceException expected) { require(expected.getCode()==400,"No tracks rejected"); }
        System.out.println("AirTwin workbook export checks passed");
    }
    private static void require(boolean condition,String message) {
        if(!condition)throw new AssertionError(message);
    }
}
