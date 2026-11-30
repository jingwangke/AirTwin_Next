package com.airtwin.web.airtwin.mapper;
import java.util.*;
import org.apache.ibatis.annotations.Param;
public interface AirTwinCapacityMapper {
 List<Map<String,Object>> available(@Param("lane") String lane,@Param("limit") int limit);
 int occupy(@Param("lane") String lane,@Param("position") int position,@Param("job") String job,@Param("run") String run,@Param("importId") String importId);
}
