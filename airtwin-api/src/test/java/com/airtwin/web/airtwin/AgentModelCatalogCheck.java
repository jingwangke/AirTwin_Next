package com.airtwin.web.airtwin;

import java.util.*;
import org.springframework.core.env.MapPropertySource;
import org.springframework.core.env.StandardEnvironment;

public class AgentModelCatalogCheck {
    private static int checks;
    private static void require(boolean value,String message){checks++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args){
        var env=new StandardEnvironment();
        var settings=new HashMap<String,Object>();settings.put("AGENT_MODEL_KEY","fixture-deepseek");settings.put("AGENT_MODEL","fixture-deepseek-model");
        settings.put("AGENT_OPENAI_KEY","fixture-openai");settings.put("AGENT_OPENAI_MODEL","fixture-openai-model");
        settings.put("AGENT_QWEN_KEY","");settings.put("AGENT_CUSTOM_KEY","");settings.put("AGENT_MODELS_JSON","");settings.put("AGENT_DEFAULT_MODEL","default");
        env.getPropertySources().addFirst(new MapPropertySource("fixture",settings));
        var catalog=new AgentModelCatalog(env);
        require(catalog.list().size()==4,"Shared built-in catalog");
        require(catalog.defaultId().equals("default"),"Legacy provider remains default");
        require(catalog.bind("openai").get("model").equals("fixture-openai-model"),"Server resolves selected model");
        require(catalog.bind("openai").get("tokenParameter").equals("max_completion_tokens"),"OpenAI token parameter");
        require(!catalog.bind("openai").containsKey("key")&&!catalog.bind("openai").containsKey("keyEnv"),"No credentials in persisted binding");
        for(var row:catalog.list())require(row.keySet().equals(Set.of("id","provider","model","available")),"Public metadata allowlist");
        for(String id:List.of("qwen","custom","arbitrary")){
            boolean rejected=false;try{catalog.bind(id);}catch(com.airtwin.common.exception.ServiceException e){rejected=true;}
            require(rejected,"Unknown/unconfigured providers rejected");
        }
        settings.put("AGENT_DEFAULT_MODEL","openai");require(catalog.bind(null).get("id").equals("openai"),"Configured default applied");
        settings.put("AGENT_OPENAI_MODEL","");
        require(!(Boolean)catalog.list().get(1).get("available"),"No implicit fixed model when environment model is blank");
        require(catalog.list().get(1).get("model").equals(""),"Blank model is not replaced with a preset");
        settings.put("AGENT_OPENAI_MODEL","second-env-model");
        require(catalog.bind("openai").get("model").equals("second-env-model"),"Changed environment model is used");
        settings.put("AGENT_OPENAI_URL","https://user:password@example.com/path");
        require(!(Boolean)catalog.list().get(1).get("available"),"Credentialed URL unavailable");
        for(String url:List.of("http://example.com","https://example.com/path?key=x","https://example.com/#secret"))require(!AgentModelCatalog.secureUrl(url),"Unsafe endpoints rejected");
        System.out.println("Agent model catalog checks passed: "+checks);
    }
}
