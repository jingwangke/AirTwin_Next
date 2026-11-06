package com.ruoyi.web.airtwin;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import com.ruoyi.web.airtwin.mapper.AirTwinSceneMapper;
import org.springframework.context.annotation.DependsOn;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;
import com.ruoyi.common.exception.ServiceException;

@Service
@DependsOn("airTwinFlyway")
public class SceneService
{
    private final AirTwinSceneMapper mapper;
    private final JsonMapper json = JsonMapper.builder().build();

    public SceneService(AirTwinSceneMapper mapper) { this.mapper = mapper; }

    private void project(long owner, String projectId, boolean lock)
    {
        var rows = mapper.selectOwnedProject(projectId, owner, lock);
        if (rows.isEmpty()) throw missing();
    }

    private Map<String, Object> scene(long owner, String projectId, String id, boolean lock)
    {
        project(owner, projectId, lock);
        var rows = mapper.selectScene(id, projectId, lock);
        if (rows.isEmpty()) throw missing();
        return rows.get(0);
    }

    @Transactional(readOnly=true)
    public Map<String, Object> list(long owner, String projectId, int page, int size)
    {
        project(owner, projectId, false);
        return Map.of("rows", mapper.selectScenes(projectId, size, (long) (page - 1) * size), "total",
                mapper.countScenes(projectId), "page", page, "size", size);
    }

    @Transactional
    public Map<String, Object> create(long owner, String projectId, SceneModels.Document document)
    {
        project(owner, projectId, true);
        SceneModels.validate(document);
        String id = UUID.randomUUID().toString();
        mapper.insertScene(id, projectId, document.name().strip());
        revision(owner, id, 1, document);
        return get(owner, projectId, id, 1);
    }

    @Transactional
    public Map<String, Object> update(long owner, String projectId, String id, SceneModels.Update update)
    {
        var current = scene(owner, projectId, id, true);
        int version = ((Number) current.get("current_version")).intValue();
        if (version != update.expectedVersion()) throw new ServiceException("Scene changed; reload before saving", 409);
        SceneModels.validate(update.document());
        int next = Math.addExact(version, 1);
        revision(owner, id, next, update.document());
        mapper.updateScene(update.document().name().strip(), next, id, projectId);
        return get(owner, projectId, id, next);
    }

    private void revision(long owner, String id, int version, SceneModels.Document document)
    {
        if (document.buildingAssetId() != null)
        {
            var assets = mapper.selectBuildingAsset(id, document.buildingAssetId());
            if (assets.isEmpty()) throw new ServiceException("Building asset must belong to this project and have a building kind",400);
        }
        var normalized = new SceneModels.Document(document.name().strip(), document.description() == null ? "" : document.description(), document.bounds(), document.baseStations(),document.buildingAssetId(),document.geometrySettings());
        String content = json.writeValueAsString(normalized);
        byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > 2_000_000) throw new ServiceException("Scene configuration exceeds 2 MB", 400);
        String hash;
        try { hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)); }
        catch (NoSuchAlgorithmException ex) { throw new IllegalStateException(ex); }
        mapper.insertRevision(id, version, content, hash, owner);
        if (document.buildingAssetId()!=null) mapper.insertRevisionAsset(id, version, document.buildingAssetId());
    }

    @Transactional(readOnly=true)
    public Map<String, Object> get(long owner, String projectId, String id, Integer version)
    {
        var current = scene(owner, projectId, id, false);
        int selected = version == null ? ((Number) current.get("current_version")).intValue() : version;
        var rows = mapper.selectRevision(id, selected);
        if (rows.isEmpty()) throw missing();
        var result = rows.get(0);
        result.put("document", json.readValue((String) result.remove("content"), SceneModels.Document.class));
        result.put("id", id);
        result.put("project_id", projectId);
        result.put("current_version", current.get("current_version"));
        return result;
    }

    @Transactional(readOnly=true)
    public Map<String, Object> history(long owner, String projectId, String id, int page, int size)
    {
        scene(owner, projectId, id, false);
        List<Map<String, Object>> rows = mapper.selectHistory(id, size, (long) (page - 1) * size);
        return Map.of("rows", rows, "total", mapper.countRevisions(id), "page", page, "size", size);
    }

    @Transactional
    public void delete(long owner, String projectId, String id, int expectedVersion)
    {
        var current = scene(owner, projectId, id, true);
        if (((Number) current.get("current_version")).intValue() != expectedVersion)
            throw new ServiceException("Scene changed; reload before deleting", 409);
        mapper.deleteScene(id, projectId);
    }

    private static ServiceException missing() { return new ServiceException("Scene or project not found", 404); }
}
