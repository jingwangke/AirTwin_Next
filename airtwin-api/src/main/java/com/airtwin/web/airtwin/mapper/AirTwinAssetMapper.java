package com.airtwin.web.airtwin.mapper;

import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Param;

/** SQL is defined in mapper/airtwin/AirTwinAssetMapper.xml. Transactions belong to the service. */
public interface AirTwinAssetMapper
{
    int insertFileEntries(@Param("id") String id,@Param("base") String base,@Param("entries") List<String> entries);
    Map<String, Object> selectUsage(@Param("projectId") String projectId);

    List<Map<String, Object>> selectOwnedProject(@Param("projectId") String projectId, @Param("owner") long owner, @Param("lock") boolean lock);

    int insertAsset(@Param("id") String id, @Param("projectId") String projectId, @Param("filename") String filename, @Param("kind") String kind, @Param("mediaType") String mediaType, @Param("byteSize") long byteSize, @Param("hash") String hash, @Param("content") byte[] content);

    int insertMapEntry(@Param("id") String id,@Param("path") String path,@Param("content") byte[] content);

    int indexMap(@Param("id") String id,@Param("projectId") String projectId,@Param("manifest") byte[] manifest);

    List<Map<String,Object>> selectMapEntry(@Param("id") String id,@Param("path") String path);

    List<Map<String, Object>> selectAsset(@Param("id") String id, @Param("projectId") String projectId, @Param("content") boolean content);

    List<Map<String, Object>> selectAssets(@Param("projectId") String projectId, @Param("size") int size, @Param("offset") long offset);

    long countAssets(@Param("projectId") String projectId);

    int deleteAsset(@Param("id") String id, @Param("projectId") String projectId);
}
