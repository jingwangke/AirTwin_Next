package com.airtwin.web.airtwin;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import com.airtwin.common.core.domain.entity.UserAccount;
import com.airtwin.common.core.domain.entity.Role;
import com.airtwin.common.core.domain.model.LoginUser;
import com.airtwin.framework.config.FastJson2JsonRedisSerializer;

/** Verify existing typed Redis login sessions remain readable after package migration. */
public final class RedisCompatibilityCheck
{
    public static void main(String[] args)
    {
        UserAccount account = new UserAccount();
        account.setUserId(7L); account.setDeptId(103L); account.setUserName("migration-check");
        account.setRemark("com.ruoyi.common.core.domain.entity.SysUser must stay user text");
        Role role = new Role(); role.setRoleId(8L); role.setRoleName("planner");
        account.setRoles(new ArrayList<>(List.of(role)));
        LoginUser login = new LoginUser(7L, 103L, account, new HashSet<>(List.of("airtwin:job:submit")));
        FastJson2JsonRedisSerializer<Object> serializer = new FastJson2JsonRedisSerializer<>(Object.class);
        String current = new String(serializer.serialize(login), StandardCharsets.UTF_8);
        String old = current
            .replace("\"@type\":\"com.airtwin.common.core.domain.model.LoginUser\"", "\"@type\":\"com.ruoyi.common.core.domain.model.LoginUser\"")
            .replace("\"@type\":\"com.airtwin.common.core.domain.entity.UserAccount\"", "\"@type\":\"com.ruoyi.common.core.domain.entity.SysUser\"")
            .replace("\"@type\":\"com.airtwin.common.core.domain.entity.Role\"", "\"@type\":\"com.ruoyi.common.core.domain.entity.SysRole\"");
        if (old.equals(current)) throw new AssertionError("Fixture did not contain typed session data");
        Object decoded = serializer.deserialize(old.getBytes(StandardCharsets.UTF_8));
        if (!(decoded instanceof LoginUser restored)
            || !Long.valueOf(7).equals(restored.getUserId())
            || !"planner".equals(restored.getUser().getRoles().get(0).getRoleName())
            || !restored.getPermissions().contains("airtwin:job:submit")
            || !account.getRemark().equals(restored.getUser().getRemark()))
            throw new AssertionError("Historical Redis session or nested account/role was not preserved");
        System.out.println("PASS: historical Redis sessions, nested types and user text remain compatible");
    }
}
