package com.airtwin.framework.aspect;

import java.util.List;
import org.aspectj.lang.JoinPoint;
import org.aspectj.lang.annotation.AfterReturning;
import org.aspectj.lang.annotation.Aspect;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import com.airtwin.common.core.domain.entity.UserAccount;
import com.airtwin.framework.web.service.TokenService;

/** Invalidate all sessions after successful security-sensitive account mutations. */
@Aspect
@Component
public class AccountSessionRevocation
{
    @Autowired @Lazy private TokenService tokens;//Lazy:在需要使用TokenService时，再通过Spring解析这个依赖
    @AfterReturning(pointcut="execution(* com.airtwin.identity.service.impl.UserAccountServiceImpl.resetPwd(..)) || execution(* com.airtwin.identity.service.impl.UserAccountServiceImpl.resetUserPwd(..)) || execution(* com.airtwin.identity.service.impl.UserAccountServiceImpl.updateUserStatus(..)) || execution(* com.airtwin.identity.service.impl.UserAccountServiceImpl.updateUser(..)) || execution(* com.airtwin.identity.service.impl.UserAccountServiceImpl.deleteUserById(..)) || execution(* com.airtwin.identity.service.impl.UserAccountServiceImpl.deleteUserByIds(..)) || execution(* com.airtwin.identity.service.impl.UserAccountServiceImpl.insertUserAuth(..))",returning="result")
    public void revoke(JoinPoint point,Object result)
    {
        if(result instanceof Number n && n.intValue()<=0) return;
        Object argument=point.getArgs()[0];
        List<Long> ids=argument instanceof UserAccount user?List.of(user.getUserId()):argument instanceof Long[] values?List.of(values):List.of((Long)argument);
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
