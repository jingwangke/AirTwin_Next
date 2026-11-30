package com.airtwin.web.airtwin;

import java.io.IOException;
import java.io.OutputStream;
import java.util.List;
import java.util.Map;
import java.util.Set;
import com.airtwin.common.exception.ServiceException;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.xssf.streaming.SXSSFWorkbook;

/** Numeric samples stay numeric, missing data stays blank, and text is never interpreted as formulas. */
final class JobWorkbook
{
    static final String MIME="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    private final SXSSFWorkbook book;
    private final CellStyle header;

    private JobWorkbook(SXSSFWorkbook book)
    {
        this.book=book;
        header=book.createCellStyle();
        var font=book.createFont();
        font.setBold(true);
        header.setFont(font);
        header.setFillForegroundColor(IndexedColors.GREY_25_PERCENT.getIndex());
        header.setFillPattern(FillPatternType.SOLID_FOREGROUND);
    }

    static void write(Map<String,Object> job, Set<String> selected, OutputStream out) throws IOException
    {
        if(!"SUCCEEDED".equals(job.get("state")) || !(job.get("result") instanceof Map<?,?> result))
            throw new ServiceException("仅已完成且有结果的任务可以导出",409);
        var layers=list(result.get("layers"));
        var paths=list(result.get("paths"));
        if(selected.isEmpty() || !Set.of("summary","coverage","interference","communicationRisk","tracks","visits","routeRisk","assignments","events").containsAll(selected))
            throw new ServiceException("请选择有效的导出内容",400);
        if((selected.contains("coverage") && layers.isEmpty())
            || (selected.contains("interference") && !hasLayer(layers,"interferencePowerW"))
            || (selected.contains("communicationRisk") && !hasLayer(layers,"communicationRisk"))
            || ((selected.contains("tracks") || selected.contains("visits")) && paths.isEmpty())
            || (selected.contains("routeRisk") && !(result.get("riskRecords") instanceof List<?>))
            || (selected.contains("assignments") && list(result.get("taskAssignments")).isEmpty())
            || (selected.contains("events") && !(result.get("replanContext") instanceof Map<?,?>)))
            throw new ServiceException("当前任务没有所选数据，请重新选择",400);
        try(var book=new SXSSFWorkbook(100)) {
            book.setCompressTempFiles(true);
            try {
                var export=new JobWorkbook(book);
                var info=export.sheet("任务信息","字段","值");
                for(String key:List.of("id","kind","scene_id","scene_version","created_at","updated_at"))
                    row(info,switch(key){case "id" -> "任务编号";case "kind" -> "任务类型";case "scene_id" -> "区域编号";case "scene_version" -> "区域版本";case "created_at" -> "提交时间";default -> "更新时间";},job.get(key));
                row(info,"计算引擎",result.get("engine"));
                row(info,"坐标约定","区域局部坐标，东／北／高，单位米");
                row(info,"缺失值","空白表示未知、未采样或不适用；不是数值零");
                if(result.containsKey("gridResolutionM")) row(info,"网格间距 (m)",result.get("gridResolutionM"));
                if(result.containsKey("radioJobId")) row(info,"源无线图任务编号",result.get("radioJobId"));
                if(selected.contains("summary")) {
                    map(result.get("settings")).forEach((key,value)->row(info,key,value));
                    map(result.get("communicationRiskRule")).forEach((key,value)->row(info,"风险规则 "+key,value));
                    list(result.get("warnings")).forEach(v->row(info,"警告",v));
                    list(result.get("limitations")).forEach(v->row(info,"适用范围",v));
                    for(String key:List.of("valid","buildingCount","stationCount","continuousSeparationAuditPassed","geometryAndRadioAuditPassed"))
                        if(result.containsKey(key)) row(info,key,result.get(key));
                }
                if(selected.contains("coverage")) export.grid(layers,"无线覆盖","rssDbm","RSS (dBm)","SINR (dB)");
                if(selected.contains("interference")) export.grid(layers,"干扰功率","interferencePowerW","干扰 (dBm)","干扰 (W)");
                if(selected.contains("communicationRisk")) export.grid(layers,"通信风险","communicationRisk","通信风险等级");
                if(selected.contains("tracks")) {
                    var sheet=export.sheet("无人机轨迹","无人机","时间 (s)","东 (m)","北 (m)","高 (m)");
                    for(Object value:paths) {
                        var path=map(value); var points=list(path.get("points")); var times=list(path.get("timesSeconds"));
                        for(int i=0;i<points.size();i++) {
                            var p=list(points.get(i));row(sheet,path.get("uavId"),at(times,i),at(p,0),at(p,1),at(p,2));
                        }
                    }
                }
                if(selected.contains("visits")) {
                    var sheet=export.sheet("巡检记录","无人机","巡检点","到达 (s)","离开 (s)","停留 (s)");
                    for(Object value:paths) for(Object item:list(map(value).get("waypointVisits"))) {
                        var visit=map(item);row(sheet,map(value).get("uavId"),visit.get("id"),visit.get("arrivalSeconds"),visit.get("departureSeconds"),visit.get("dwellSeconds"));
                    }
                }
                if(selected.contains("routeRisk")) {
                    var sheet=export.sheet("航段风险","无人机","风险类型","开始 (s)","结束 (s)","最低 SINR (dB)","门限 (dB)","起点东 (m)","起点北 (m)","起点高 (m)","终点东 (m)","终点北 (m)","终点高 (m)");
                    for(Object value:list(result.get("riskRecords"))) {
                        var risk=map(value);var a=list(risk.get("start"));var b=list(risk.get("end"));
                        row(sheet,risk.get("uavId"),"LOW_SINR_MARGIN".equals(risk.get("kind"))?"SINR 裕量不足":risk.get("kind"),risk.get("startSeconds"),risk.get("endSeconds"),risk.get("minSinrDb"),risk.get("thresholdDb"),at(a,0),at(a,1),at(a,2),at(b,0),at(b,1),at(b,2));
                    }
                }
                if(selected.contains("assignments")) {
                    var sheet=export.sheet("任务分配","无人机","顺序","类型","巡检点","东 (m)","北 (m)","高 (m)","停留 (s)");
                    for(Object raw:list(result.get("taskAssignments"))) {
                        var task=map(raw); Object uid=task.get("uavId");
                        var start=list(task.get("start"));var goal=list(task.get("goal"));
                        int order=0;
                        row(sheet,uid,order++,"起点",null,at(start,0),at(start,1),at(start,2));
                        for(Object v:list(task.get("waypoints"))) {
                            var visit=map(v);var point=list(visit.get("position"));
                            row(sheet,uid,order++,"巡检",visit.get("id"),at(point,0),at(point,1),at(point,2),visit.get("dwellSeconds"));
                        }
                        row(sheet,uid,order,"终点",null,at(goal,0),at(goal,1),at(goal,2));
                    }
                }
                if(selected.contains("events")) {
                    var sheet=export.sheet("重规划事件","原任务编号","事件时刻 (s)","事件类型","中心东 (m)","中心北 (m)","半径 (m)","下限 (m)","上限 (m)");
                    var context=map(result.get("replanContext"));
                    String kind=String.valueOf(context.get("eventKind"));
                    if(kind.equals("normal"))
                        row(sheet,context.get("sourceJobId"),context.get("eventTimeSeconds"),"正常续规划");
                    else {
                        eventZones(sheet,context,list(result.get("riskZones")),"addedRiskZones",kind.equals("risk"),"新增风险区");
                        eventZones(sheet,context,list(result.get("noFlyZones")),"addedNoFlyZones",kind.equals("nofly"),"新增禁飞区");
                    }
                }
                book.write(out);
            } finally { book.dispose(); }
        }
    }

    private static void eventZones(Sheet sheet,Map<?,?> context,List<?> zones,String countKey,boolean legacy,String label)
    {
        int count=context.get(countKey) instanceof Number n?Math.max(0,n.intValue()):(legacy?1:0);
        for(int i=Math.max(0,zones.size()-count);i<zones.size();i++) {
            var zone=map(zones.get(i));
            row(sheet,context.get("sourceJobId"),context.get("eventTimeSeconds"),label,zone.get("xM"),
                zone.get("yM"),zone.get("radiusM"),zone.get("minAltitudeM"),zone.get("maxAltitudeM"));
        }
    }

    private void grid(List<?> layers,String name,String key,String... metrics)
    {
        String[] columns=new String[4+metrics.length];
        System.arraycopy(new String[]{"高度层 (m)","东 (m)","北 (m)","高 (m)"},0,columns,0,4);
        System.arraycopy(metrics,0,columns,4,metrics.length);
        var sheet=sheet(name,columns);
        for(Object item:layers) {
            var layer=map(item);
            var centers=list(layer.get("cellCenters"));var values=list(layer.get(key));var sinr=list(layer.get("sinrDb"));
            for(int i=0;i<centers.size();i++) {
                var p=list(centers.get(i));var v=at(values,i);
                if(key.equals("rssDbm")) row(sheet,layer.get("heightM"),at(p,0),at(p,1),at(p,2),v,at(sinr,i));
                else if(key.equals("interferencePowerW"))
                    row(sheet,layer.get("heightM"),at(p,0),at(p,1),at(p,2),v instanceof Number n && n.doubleValue()>0?10*Math.log10(n.doubleValue())+30:null,v);
                else row(sheet,layer.get("heightM"),at(p,0),at(p,1),at(p,2),v instanceof Number n ? switch(n.intValue()){case 0 -> "低";case 1 -> "中";case 2 -> "高";default -> "未知";}:"未知");
            }
        }
    }

    private Sheet sheet(String name,String... columns)
    {
        var sheet=book.createSheet(name);
        sheet.createFreezePane(0,1);
        var first=sheet.createRow(0);
        for(int i=0;i<columns.length;i++) {
            var cell=first.createCell(i);cell.setCellValue(columns[i]);cell.setCellStyle(header);
            sheet.setColumnWidth(i,256*("任务信息".equals(name)&&i==1?72:20));
        }
        return sheet;
    }

    private static void row(Sheet sheet,Object... values)
    {
        var row=sheet.createRow(sheet.getLastRowNum()+1);
        for(int i=0;i<values.length;i++) {
            Object v=values[i];
            if(v==null) continue;
            if(v instanceof Number n && Double.isFinite(n.doubleValue())) row.createCell(i).setCellValue(n.doubleValue());
            else if(v instanceof Boolean b) row.createCell(i).setCellValue(b);
            else { String s=String.valueOf(v);row.createCell(i).setCellValue(s.length()>32767?s.substring(0,32767):s); }
        }
    }
    private static boolean hasLayer(List<?> layers,String key) { return layers.stream().anyMatch(l->map(l).get(key) instanceof List<?>); }
    private static Map<?,?> map(Object value) { return value instanceof Map<?,?> m?m:Map.of(); }
    private static List<?> list(Object value) { return value instanceof List<?> l?l:List.of(); }
    private static Object at(List<?> values,int i) { return i<values.size()?values.get(i):null; }
}
