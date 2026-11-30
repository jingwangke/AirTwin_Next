package com.airtwin.web.airtwin.mapper;
import java.util.*;import org.apache.ibatis.annotations.Param;
public interface AirTwinBudgetMapper {
 int init(@Param("owner") long owner,@Param("day") Object day);
 int reserve(@Param("owner") long owner,@Param("day") Object day,@Param("calls") long calls,@Param("tokens") long tokens,@Param("reserve") long reserve);
 List<Map<String,Object>> call(@Param("id") String id,@Param("round") int round,@Param("seq") int seq);
 int insert(@Param("id") String id,@Param("round") int round,@Param("seq") int seq,@Param("owner") long owner,@Param("day") Object day,@Param("reserve") long reserve);
 int adjust(@Param("owner") long owner,@Param("day") Object day,@Param("delta") long delta);
 int settle(@Param("id") String id,@Param("round") int round,@Param("seq") int seq,@Param("tokens") long tokens);
 List<Map<String,Object>> usage(@Param("owner") long owner);
}
