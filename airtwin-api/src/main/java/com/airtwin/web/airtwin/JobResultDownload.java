package com.airtwin.web.airtwin;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import com.airtwin.common.exception.ServiceException;
import tools.jackson.databind.json.JsonMapper;

final class JobResultDownload
{
    private static final JsonMapper JSON=JsonMapper.builder().build();
    private static final Pattern FORMULA=Pattern.compile("^[\\s\\uFEFF]*[=+@-]|^[\\t\\r\\n]",Pattern.UNICODE_CHARACTER_CLASS);

    record Download(String contentType,byte[] bytes) {}

    static Download create(Map<String,Object> job,String format,String sheets) throws IOException
    {
        if(!"SUCCEEDED".equals(job.get("state")) || !(job.get("result") instanceof Map<?,?> result) || result.isEmpty())
            throw new ServiceException("仅已完成且有结果的任务可以导出",409);
        return switch(format) {
            case "xlsx" -> {
                var buffer=new ByteArrayOutputStream();
                JobWorkbook.write(job,new HashSet<>(Arrays.asList(sheets.split(",",-1))),buffer);
                yield new Download(JobWorkbook.MIME,buffer.toByteArray());
            }
            case "csv" -> new Download("text/csv;charset=UTF-8",trackCsv(result));
            case "json" -> new Download("application/json",JSON.writeValueAsBytes(job));
            default -> throw new ServiceException("不支持的导出格式",400);
        };
    }

    private static byte[] trackCsv(Map<?,?> result)
    {
        if(!(result.get("paths") instanceof List<?> paths) || paths.isEmpty() || paths.size()>8) throw invalidTracks();
        var csv=new StringBuilder("\uFEFF无人机,点序号,仿真时间 (s),东 X (m),北 Y (m),高度 Z (m)\r\n");
        var ids=new HashSet<String>();
        for(Object raw:paths) {
            if(!(raw instanceof Map<?,?> track) || !(track.get("uavId") instanceof String id) || !ids.add(id)
                || !(track.get("points") instanceof List<?> points) || points.isEmpty() || points.size()>10000
                || !(track.get("timesSeconds") instanceof List<?> times) || times.size()!=points.size()) throw invalidTracks();
            String escaped=csvText(id);
            double previous=-1;
            for(int i=0;i<points.size();i++) {
                var time=number(times.get(i));
                double seconds=time.doubleValue();
                if(seconds<0 || seconds<=previous || !(points.get(i) instanceof List<?> p) || p.size()!=3) throw invalidTracks();
                previous=seconds;
                csv.append(escaped).append(',').append(i+1).append(',').append(time)
                    .append(',').append(number(p.get(0))).append(',').append(number(p.get(1))).append(',').append(number(p.get(2))).append("\r\n");
            }
        }
        return csv.toString().getBytes(StandardCharsets.UTF_8);
    }

    private static Number number(Object value)
    {
        if(!(value instanceof Number number) || !Double.isFinite(number.doubleValue())) throw invalidTracks();
        return number;
    }

    private static String csvText(String value)
    {
        if(FORMULA.matcher(value).find()) value="'"+value;
        return '"'+value.replace("\"","\"\"")+'"';
    }

    private static ServiceException invalidTracks() { return new ServiceException("当前任务没有可导出的有效航迹",400); }
}
