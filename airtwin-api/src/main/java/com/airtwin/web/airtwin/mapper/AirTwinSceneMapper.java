package com.airtwin.web.airtwin.mapper;

import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Param;

/** SQL is defined in mapper/airtwin/AirTwinSceneMapper.xml. Transactions belong to the service. */
public interface AirTwinSceneMapper
{
    List<Map<String, Object>> selectOwnedProject(@Param("projectId") String projectId, @Param("owner") long owner, @Param("lock") boolean lock);

    List<Map<String, Object>> selectScene(@Param("id") String id, @Param("projectId") String projectId, @Param("lock") boolean lock);

    List<Map<String, Object>> selectScenes(@Param("projectId") String projectId, @Param("size") int size, @Param("offset") long offset);

    long countScenes(@Param("projectId") String projectId);

    int insertScene(@Param("id") String id, @Param("projectId") String projectId, @Param("name") String name);

    int updateScene(@Param("name") String name, @Param("version") int version, @Param("id") String id, @Param("projectId") String projectId);

    List<Map<String, Object>> selectBuildingAsset(@Param("sceneId") String sceneId, @Param("assetId") String assetId);

    int insertRevision(@Param("sceneId") String sceneId, @Param("version") int version, @Param("content") String content, @Param("hash") String hash, @Param("owner") long owner);

    int insertRevisionAsset(@Param("sceneId") String sceneId, @Param("version") int version, @Param("assetId") String assetId);

    List<Map<String, Object>> selectRevision(@Param("sceneId") String sceneId, @Param("version") int version);

    List<Map<String, Object>> selectHistory(@Param("sceneId") String sceneId, @Param("size") int size, @Param("offset") long offset);

    long countRevisions(@Param("sceneId") String sceneId);

    int deleteScene(@Param("id") String id, @Param("projectId") String projectId);
}
