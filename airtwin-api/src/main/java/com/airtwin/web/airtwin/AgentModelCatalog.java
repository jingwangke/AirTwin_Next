package com.airtwin.web.airtwin;

import java.net.URI;
import java.util.*;
import com.airtwin.common.exception.ServiceException;
import org.springframework.core.env.Environment;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;
import tools.jackson.databind.json.JsonMapper;

/** Server-owned routing catalog. Public metadata never contains credentials or endpoints. */
@Service
public class AgentModelCatalog {
    private final List<Map<String,Object>> profiles;
    private final Environment env;
    public AgentModelCatalog(Environment env) {
        this.env=env;
        try {
            var json=JsonMapper.builder().build();
            String configured=env.getProperty("AGENT_MODELS_JSON","");
            String raw=configured.isBlank()?new ClassPathResource("agent-models.json").getContentAsString(java.nio.charset.StandardCharsets.UTF_8):configured;
            profiles=(List<Map<String,Object>>)(List<?>)json.readValue(raw,List.class);
            var ids=new HashSet<String>();
            if(profiles.isEmpty()||profiles.size()>32)throw new IllegalArgumentException();
            for(var p:profiles){
                if(!Objects.toString(p.get("id"),"").matches("[a-z0-9_-]{1,40}")||!ids.add((String)p.get("id")))throw new IllegalArgumentException();
                for(String key:List.of("modelEnv","urlEnv","keyEnv"))if(!Objects.toString(p.get(key),"").matches("AGENT_[A-Z0-9_]{1,80}"))throw new IllegalArgumentException();
                if(!Set.of("max_tokens","max_completion_tokens").contains(p.get("tokenParameter")))throw new IllegalArgumentException();
            }
        } catch(Exception e){throw new IllegalArgumentException("Invalid Agent model catalog configuration");}
    }
    private String setting(Map<String,Object> p,String name){return env.getProperty((String)p.get(name+"Env"),"model".equals(name)?"":Objects.toString(p.get(name),"")).strip();}
    static boolean secureUrl(String url){
        try {var u=URI.create(url);return "https".equals(u.getScheme())&&u.getHost()!=null&&u.getRawUserInfo()==null&&u.getRawQuery()==null&&u.getRawFragment()==null;}
        catch(Exception e){return false;}
    }
    private boolean available(Map<String,Object> p){return !setting(p,"model").isBlank()&&secureUrl(setting(p,"url"))&&!env.getProperty((String)p.get("keyEnv"),"").isBlank();}
    public List<Map<String,Object>> list(){return profiles.stream().map(p->Map.<String,Object>of("id",p.get("id"),"provider",p.get("provider"),"model",setting(p,"model"),"available",available(p))).toList();}
    public String defaultId(){String wanted=env.getProperty("AGENT_DEFAULT_MODEL","default");return profiles.stream().filter(p->wanted.equals(p.get("id"))&&available(p)).map(p->(String)p.get("id")).findFirst().orElseGet(()->profiles.stream().filter(this::available).map(p->(String)p.get("id")).findFirst().orElse(""));}
    public Map<String,Object> bind(String selected){
        String id=selected==null?defaultId():selected;
        var p=profiles.stream().filter(row->id.equals(row.get("id"))).findFirst().orElseThrow(()->new ServiceException("模型不存在",400));
        if(!available(p))throw new ServiceException("所选模型未配置或不可用",400);
        return Map.of("id",id,"provider",p.get("provider"),"model",setting(p,"model"),"url",setting(p,"url"),"tokenParameter",p.get("tokenParameter"),"options",p.getOrDefault("options",Map.of()));
    }
}
