package com.airtwin.web.airtwin;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import com.airtwin.web.airtwin.mapper.AirTwinProjectMapper;
import org.springframework.context.annotation.DependsOn;
import org.springframework.stereotype.Repository;

/** Every query is scoped by the authenticated owner, including writes. */
@Repository//Spring提供的组件注解，表示这个类主要负责数据访问操作
@DependsOn("airTwinFlyway")//@DependsOn表示当前Bean依赖另一个Bean的初始化
public class ProjectStore
{
    private final AirTwinProjectMapper mapper;

    public ProjectStore(AirTwinProjectMapper mapper)
    {
        this.mapper = mapper;
    }

    public List<Map<String, Object>> list(long owner, int page, int size)
    {
        return mapper.selectProjects(owner, size, (long) (page - 1) * size);
    }

    public long count(long owner)
    {
        return mapper.countProjects(owner);
    }

    public Map<String, Object> get(long owner, String id)
    {
        var rows = mapper.selectProject(id, owner);
        return rows.isEmpty() ? null : rows.get(0);
    }

    public String create(long owner, String name, String description)
    {
        //UUID由128位构成的标识符，通常用来生成唯一ID
        String id = UUID.randomUUID().toString();
        mapper.insertProject(id, owner, name, description);
        return id;
    }

    public int update(long owner, String id, String name, String description)
    {
        return mapper.updateProject(name, description, id, owner);
    }

    public int delete(long owner, String id)
    {
        return mapper.deleteProject(id, owner);
    }

    public Map<String,Object> deletionSummary(long owner, String id)
    {
        if (get(owner,id)==null) throw new com.airtwin.common.exception.ServiceException("Project not found",404);
        return mapper.deletionSummary(id);
    }

    @org.springframework.transaction.annotation.Transactional
    public int deleteContents(long owner, String id, String confirmation)
    {
        var rows=mapper.lockProject(id,owner);
        if(rows.isEmpty()) return 0;
        if(!java.util.Objects.equals(rows.get(0).get("name"),confirmation))
            throw new com.airtwin.common.exception.ServiceException("项目名称确认不匹配",400);
        if(((Number)mapper.deletionSummary(id).get("activeJobs")).longValue()>0)
            throw new com.airtwin.common.exception.ServiceException("项目存在排队、运行或取消中的任务，请先取消并等待停止",409);
        mapper.deleteDependencies(id);
        mapper.deleteJobs(id);
        mapper.deleteScenes(id);
        mapper.deleteAssets(id);
        return mapper.deleteProject(id,owner);
    }
}
