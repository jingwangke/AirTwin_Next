package com.ruoyi.web.airtwin;

import java.io.IOException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Map;
import java.util.UUID;
import com.ruoyi.web.airtwin.mapper.AirTwinAssetMapper;
import org.springframework.context.annotation.DependsOn;
import org.springframework.stereotype.Service;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import com.ruoyi.common.exception.ServiceException;

@Service
@DependsOn("airTwinFlyway")
public class AssetService
{
    private final AirTwinAssetMapper mapper;
    private final long maxFiles, maxBytes;
    public AssetService(AirTwinAssetMapper mapper,
            @Value("${airtwin.assets.max-project-files:100}") long maxFiles,
            @Value("${airtwin.assets.max-project-bytes:100000000}") long maxBytes)
    {
        if(maxFiles<1 || maxFiles>100000 || maxBytes<1 || maxBytes>1_000_000_000_000L)
            throw new IllegalArgumentException("Invalid project asset quota configuration");
        this.mapper = mapper; this.maxFiles=maxFiles; this.maxBytes=maxBytes;
    }

    private Map<String,Object> usage(String project)
    {
        var totals=mapper.selectUsage(project);
        long files=((Number)totals.get("files")).longValue(), bytes=((Number)totals.get("bytes")).longValue();
        return Map.of("fileCount",files,"byteSize",bytes,"maxFiles",maxFiles,"maxBytes",maxBytes,
                "remainingFiles",Math.max(0,maxFiles-files),"remainingBytes",Math.max(0,maxBytes-bytes));
    }

    @Transactional(readOnly=true)
    public Map<String,Object> usage(long owner,String project)
    { project(owner,project,false); return usage(project); }

    private void project(long owner, String project, boolean lock)
    {
        if (mapper.selectOwnedProject(project, owner, lock).isEmpty())
            throw new ServiceException("Project or asset not found", 404);
    }

    @Transactional
    public Map<String,Object> upload(long owner, String project, String kind, MultipartFile file) throws IOException
    {
        project(owner, project, true);
        if (file.isEmpty() || file.getSize() > 5_000_000) throw new ServiceException("File must contain 1..5000000 bytes", 400);
        String filename = file.getOriginalFilename();
        if (filename == null || filename.isBlank() || filename.length()>200 || filename.contains("/") || filename.contains("\\")
                || filename.chars().anyMatch(c -> c<32 || c==127)) throw new ServiceException("Invalid filename", 400);
        String suffix = filename.toLowerCase(java.util.Locale.ROOT);
        String type = switch(kind) {
            case "BASE_STATIONS_XLSX" -> { if (!suffix.endsWith(".xlsx")) throw bad(); yield "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"; }
            case "BUILDINGS_GEOJSON" -> { if (!suffix.endsWith(".geojson") && !suffix.endsWith(".json")) throw bad(); yield "application/geo+json"; }
            case "BUILDINGS_SHP_ZIP" -> { if (!suffix.endsWith(".zip")) throw bad(); yield "application/zip"; }
            case CityMapArchive.KIND -> { if (!suffix.endsWith(".zip")) throw bad(); yield "application/zip"; }
            default -> throw bad();
        };
        byte[] content = file.getBytes();
        if (content.length>5_000_000) throw bad();
        if (CityMapArchive.KIND.equals(kind)) CityMapArchive.read(content);
        // The project row lock serializes uploads and deletes across all API instances.
        var usage=usage(project);
        if((long)usage.get("remainingFiles")<1 || (long)usage.get("remainingBytes")<content.length)
            throw new ServiceException("Project asset quota exceeded; remove unreferenced assets or contact the administrator",409);
        String id = UUID.randomUUID().toString();
        mapper.insertAsset(id, project, filename, kind, type, content.length, hash(content), content);
        return get(owner, project, id, false);
    }

    @Transactional(readOnly=true)
    public Map<String,Object> get(long owner, String project, String id, boolean content)
    {
        project(owner, project, false);
        var rows = mapper.selectAsset(id, project, content);
        if (rows.isEmpty()) throw new ServiceException("Project or asset not found",404);
        return rows.get(0);
    }

    @Transactional(readOnly=true)
    public Map<String,Object> list(long owner, String project, int page, int size)
    {
        project(owner, project, false);
        if (page<1 || size<1 || size>100) throw new ServiceException("Invalid pagination",400);
        return Map.of("rows",mapper.selectAssets(project, size, (long)(page-1)*size),
                "total",mapper.countAssets(project));
    }

    @Transactional
    public void delete(long owner, String project, String id)
    {
        project(owner,project,true);
        if (mapper.deleteAsset(id, project)==0) throw new ServiceException("Asset not found",404);
    }

    public static String hash(byte[] bytes)
    {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)); }
        catch(NoSuchAlgorithmException ex) { throw new IllegalStateException(ex); }
    }
    private static ServiceException bad() { return new ServiceException("Unsupported file kind or extension",400); }
}
