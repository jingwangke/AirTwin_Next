package com.airtwin.web.airtwin.mapper;

import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Param;

/** SQL is defined in mapper/airtwin/AirTwinProjectMapper.xml. Transactions belong to the service. */
public interface AirTwinProjectMapper
{
    List<Map<String,Object>> lockProject(@Param("id") String id, @Param("owner") long owner);
    Map<String,Object> deletionSummary(@Param("id") String id);
    int deleteDependencies(@Param("id") String id);
    int deleteJobs(@Param("id") String id);
    int deleteScenes(@Param("id") String id);
    int deleteAssets(@Param("id") String id);
    List<Map<String, Object>> selectProjects(@Param("owner") long owner, @Param("size") int size, @Param("offset") long offset);

    long countProjects(@Param("owner") long owner);

    List<Map<String, Object>> selectProject(@Param("id") String id, @Param("owner") long owner);

    int insertProject(@Param("id") String id, @Param("owner") long owner, @Param("name") String name, @Param("description") String description);

    int updateProject(@Param("name") String name, @Param("description") String description, @Param("id") String id, @Param("owner") long owner);

    int deleteProject(@Param("id") String id, @Param("owner") long owner);
}
