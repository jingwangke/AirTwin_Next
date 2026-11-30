package com.airtwin.web.airtwin;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.zip.ZipInputStream;
import jakarta.validation.Validator;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.stereotype.Service;
import com.airtwin.common.exception.ServiceException;

/** Preview only: the caller must explicitly save the returned document with expectedVersion. */
@Service
public class BaseStationImport
{
    private final AssetService assets;
    private final SceneService scenes;
    private final Validator validator;
    public BaseStationImport(AssetService assets,SceneService scenes,Validator validator)
    { this.assets=assets; this.scenes=scenes; this.validator=validator; }

    public Map<String,Object> preview(long owner,String project,String scene,String assetId)
    {
        var snapshot=scenes.get(owner,project,scene,null);
        var current=(SceneModels.Document)snapshot.get("document");
        var result=new LinkedHashMap<String,Object>(preview(owner,project,current,assetId));
        result.put("expectedVersion",snapshot.get("current_version"));
        return result;
    }

    public Map<String,Object> preview(long owner,String project,SceneModels.Document current,String assetId)
    {
        var asset=assets.get(owner,project,assetId,true);
        if (!"BASE_STATIONS_XLSX".equals(asset.get("kind"))) throw bad("Expected XLSX asset");
        byte[] bytes=(byte[])asset.get("content");
        zipBudget(bytes);
        Set<String> warnings=new LinkedHashSet<>();
        List<SceneModels.BaseStation> stations;
        try (var book=new XSSFWorkbook(new ByteArrayInputStream(bytes)))
        {
            if (book.getNumberOfSheets()!=1) throw bad("Workbook must contain exactly one sheet");
            var sheet=book.getSheetAt(0);
            if (sheet.getLastRowNum()>8000) throw bad("At most 8000 sector rows are accepted");
            var header=sheet.getRow(0);
            if (header==null) throw bad("Missing header row");
            Map<String,Integer> columns=new HashMap<>();
            for (var cell:header)
            {
                String key=text(cell);
                if (!key.isEmpty() && columns.put(key,cell.getColumnIndex())!=null) throw bad("Duplicate header: "+key);
            }
            Map<String,SceneModels.BaseStation> grouped=new LinkedHashMap<>();
            for(int index=1;index<=sheet.getLastRowNum();index++)
            {
                var row=sheet.getRow(index);
                if(row==null || java.util.stream.StreamSupport.stream(row.spliterator(),false).allMatch(c->text(c).isBlank())) continue;
                try
                {
                    String name=required(row,columns,"name","物理站名");
                    String id=value(row,columns,"stationId");
                    if(id.isBlank()) id="BS_"+AssetService.hash(name.getBytes(StandardCharsets.UTF_8)).substring(0,20);
                    String sectorId=required(row,columns,"sectorId","基站小区ID");
                    double x,y;
                    if(columns.containsKey("xM") && columns.containsKey("yM"))
                    { x=number(row,columns,null,warnings,"xM"); y=number(row,columns,null,warnings,"yM"); }
                    else
                    {
                        double lon=number(row,columns,null,warnings,"Longitude","经度","lon");
                        double lat=number(row,columns,null,warnings,"Latitude","纬度","lat");
                        if(lon < -180 || lon>180 || lat < -90 || lat>90) throw bad("Invalid geographic coordinate");
                        x=(lon-current.bounds().originLongitude())*111320*Math.cos(Math.toRadians(current.bounds().originLatitude()));
                        y=(lat-current.bounds().originLatitude())*111320;
                        warnings.add("Lon/lat converted by local equirectangular approximation; verify origin and coordinates before saving");
                    }
                    double height=number(row,columns,null,warnings,"heightM","Height(m)","高度");
                    String pattern=value(row,columns,"pattern");
                    if(pattern.isBlank()) { pattern="SECTOR"; warnings.add("Missing pattern uses SECTOR"); }
                    double ports=number(row,columns,8.0,warnings,"txPorts","发射端口数");
                    if(ports!=Math.rint(ports)) throw bad("txPorts must be an integer");
                    var sector=new SceneModels.Sector(sectorId,SceneModels.AntennaPattern.valueOf(pattern),
                            number(row,columns,null,warnings,"azimuthDeg","Azimuth","方位角"),
                            number(row,columns,null,warnings,"mechanicalTiltDeg","机械下倾","机械下倾角"),
                            number(row,columns,null,warnings,"electricalTiltDeg","电子下倾","电子下倾角","电下倾角"),
                            number(row,columns,43.0,warnings,"txPowerDbm","发射功率(dBm)"),
                            number(row,columns,17.0,warnings,"antennaGainDbi","增益"),
                            number(row,columns,3500.0,warnings,"frequencyMhz","频率(MHz)"),
                            number(row,columns,100.0,warnings,"bandwidthMhz","带宽"),(int)ports);
                    if(columns.containsKey("频点")) warnings.add("频点/ARFCN is not treated as MHz; explicitly supply frequencyMhz or confirm the 3500 MHz preview default");
                    if(columns.containsKey("MIMO模式")) warnings.add("MIMO模式 is not parsed as port count; explicitly supply txPorts or confirm preview default");
                    var old=grouped.get(id);
                    if(old==null) grouped.put(id,new SceneModels.BaseStation(id,name,x,y,height,new ArrayList<>(List.of(sector))));
                    else
                    {
                        if(!old.name().equals(name) || Math.abs(old.xM()-x)>0.001 || Math.abs(old.yM()-y)>0.001 || Math.abs(old.heightM()-height)>0.001)
                            throw bad("Rows for the same station disagree on position/name");
                        old.sectors().add(sector);
                    }
                }
                catch(RuntimeException ex) { throw bad("Row "+(index+1)+": "+ex.getMessage()); }
            }
            stations=new ArrayList<>(grouped.values());
            if(stations.isEmpty()) throw bad("No station rows found");
        }
        catch(ServiceException ex) { throw ex; }
        catch(Exception ex) { throw bad("Invalid XLSX workbook; no scene changes were saved"); }
        var document=new SceneModels.Document(current.name(),current.description(),current.bounds(),stations,current.buildingAssetId(),current.geometrySettings(),current.cityMapRegion());
        var errors=validator.validate(document);
        if(!errors.isEmpty()) { var e=errors.iterator().next(); throw bad(e.getPropertyPath()+": "+e.getMessage()); }
        SceneModels.validate(document);
        return Map.of("document",document,"sourceAssetId",assetId,"sourceSha256",asset.get("sha256"),"warnings",warnings,"saved",false);
    }

    private static String value(Row row,Map<String,Integer> columns,String... names)
    {
        for(String name:names) if(columns.containsKey(name)) return text(row.getCell(columns.get(name)));
        return "";
    }
    private static String required(Row row,Map<String,Integer> columns,String... names)
    { String value=value(row,columns,names); if(value.isBlank()) throw bad("Missing "+names[0]); return value; }
    private static double number(Row row,Map<String,Integer> columns,Double fallback,Set<String> warnings,String... names)
    {
        String value=value(row,columns,names);
        if(value.isBlank() && fallback!=null) { warnings.add("Missing "+names[0]+" uses "+fallback); return fallback; }
        if(value.isBlank()) throw bad("Missing "+names[0]);
        double number=Double.parseDouble(value);
        if(!Double.isFinite(number)) throw bad("Non-finite "+names[0]);
        return number;
    }
    private static String text(Cell cell)
    {
        if(cell==null) return "";
        return switch(cell.getCellType()) {
            case STRING -> cell.getStringCellValue().strip();
            case NUMERIC -> java.math.BigDecimal.valueOf(cell.getNumericCellValue()).stripTrailingZeros().toPlainString();
            case BLANK -> "";
            default -> throw bad("Formulas, errors and boolean cells are not accepted");
        };
    }
    private static void zipBudget(byte[] bytes)
    {
        try(var zip=new ZipInputStream(new ByteArrayInputStream(bytes)))
        {
            int entries=0; long total=0; var buffer=new byte[8192];
            for(var entry=zip.getNextEntry();entry!=null;entry=zip.getNextEntry())
            {
                if(++entries>200) throw bad("Too many ZIP entries");
                for(int n=zip.read(buffer);n!=-1;n=zip.read(buffer)) if((total+=n)>20_000_000) throw bad("Expanded workbook exceeds 20 MB");
            }
            if(entries==0) throw bad("Not an XLSX ZIP container");
        }
        catch(IOException ex) { throw bad("Invalid ZIP container"); }
    }
    public byte[] template() throws IOException
    {
        try(var book=new XSSFWorkbook(); var out=new ByteArrayOutputStream())
        {
            var sheet=book.createSheet("base_stations");
            String[] names={"stationId","name","sectorId","xM","yM","heightM","pattern","azimuthDeg","mechanicalTiltDeg","electricalTiltDeg","txPowerDbm","antennaGainDbi","frequencyMhz","bandwidthMhz","txPorts"};
            String[] values={"BS1","Example station","S1","100","200","30","SECTOR","120","3","6","43","17","3500","100","8"};
            for(int r=0;r<2;r++) { var row=sheet.createRow(r); for(int i=0;i<names.length;i++) row.createCell(i).setCellValue(r==0?names[i]:values[i]); }
            book.write(out); return out.toByteArray();
        }
    }
    private static ServiceException bad(String message) { return new ServiceException(message,400); }
}
