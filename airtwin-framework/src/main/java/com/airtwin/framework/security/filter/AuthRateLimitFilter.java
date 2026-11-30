package com.airtwin.framework.security.filter;

import java.io.IOException;
import java.util.List;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.data.redis.core.RedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
//认证接口限流过滤器，统计同一个来源IP在一段时间内访问登录和验证码接口的次数，超过上限就直接拒绝请求
/** Deliberately uses the direct peer address; untrusted Forwarded headers cannot bypass limits. */
@Component
@Order(Ordered.LOWEST_PRECEDENCE-10)
public class AuthRateLimitFilter extends OncePerRequestFilter
{
    private final RedisTemplate<Object,Object> redis;
    //Lua脚本
    private final DefaultRedisScript<Long> script=new DefaultRedisScript<>(
            "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60); end; return n",Long.class);
    public AuthRateLimitFilter(RedisTemplate<Object,Object> redis) { this.redis=redis; }
    @Override protected void doFilterInternal(HttpServletRequest request,HttpServletResponse response,FilterChain chain) throws IOException,ServletException
    {
        String path=request.getServletPath();
        boolean login="/login".equals(path) && "POST".equals(request.getMethod());
        boolean captcha="/captchaImage".equals(path) && "GET".equals(request.getMethod());
        if(login || captcha)
        {
            try
            {
                Long count=redis.execute(script,List.of("airtwin:auth_rate:"+request.getRemoteAddr()+":"+(login?"login":"captcha")));
                if(count==null || count>(login?60:120)) { reject(response,429,"Too many authentication requests; retry later"); return; }
            }
            catch(Exception ex) { reject(response,503,"Authentication service temporarily unavailable"); return; }
        }
        chain.doFilter(request,response);
    }
    private void reject(HttpServletResponse response,int status,String message) throws IOException
    {
        response.setStatus(status);response.setContentType("application/json;charset=UTF-8");
        if(status==429) response.setHeader("Retry-After","60");
        response.getWriter().write("{\"code\":"+status+",\"msg\":\""+message+"\"}");
    }
}
