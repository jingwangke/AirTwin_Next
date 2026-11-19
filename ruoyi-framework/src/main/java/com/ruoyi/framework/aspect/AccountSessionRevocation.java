package com.ruoyi.framework.aspect;

import java.util.List;
import org.aspectj.lang.JoinPoint;
import org.aspectj.lang.annotation.AfterReturning;
import org.aspectj.lang.annotation.Aspect;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import com.ruoyi.common.core.domain.entity.SysUser;
import com.ruoyi.framework.web.service.TokenService;

/** Invalidate all sessions after successful security-sensitive account mutations. */
@Aspect
@Component
public class AccountSessionRevocation
{
    @Autowired @Lazy private TokenService tokens;//Lazy:在需要使用TokenService时，再通过Spring解析这个依赖
    @AfterReturning(pointcut="execution(* com.ruoyi.system.service.impl.SysUserServiceImpl.resetPwd(..)) || execution(* com.ruoyi.system.service.impl.SysUserServiceImpl.resetUserPwd(..)) || execution(* com.ruoyi.system.service.impl.SysUserServiceImpl.updateUserStatus(..)) || execution(* com.ruoyi.system.service.impl.SysUserServiceImpl.updateUser(..)) || execution(* com.ruoyi.system.service.impl.SysUserServiceImpl.deleteUserById(..)) || execution(* com.ruoyi.system.service.impl.SysUserServiceImpl.deleteUserByIds(..)) || execution(* com.ruoyi.system.service.impl.SysUserServiceImpl.insertUserAuth(..))",returning="result")
    public void revoke(JoinPoint point,Object result)
    {
        if(result instanceof Number n && n.intValue()<=0) return;
        Object argument=point.getArgs()[0];
        List<Long> ids=argument instanceof SysUser user?List.of(user.getUserId()):argument instanceof Long[] values?List.of(values):List.of((Long)argument);
        Runnable action=()->ids.forEach(tokens::revokeUserSessions);
        if(TransactionSynchronizationManager.isSynchronizationActive())
        {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override public void afterCommit() { action.run(); }
            });
        }
        else action.run();
    }
}
