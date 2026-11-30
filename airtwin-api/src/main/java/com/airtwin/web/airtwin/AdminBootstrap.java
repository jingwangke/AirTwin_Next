package com.airtwin.web.airtwin;

import java.nio.charset.StandardCharsets;
import org.springframework.beans.factory.InitializingBean;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Component;
import com.airtwin.common.core.domain.entity.UserAccount;
import com.airtwin.identity.service.UserAccountService;

/** Initializes only the deliberately locked seed account, never overwrites a real password. */
@Component
public class AdminBootstrap implements InitializingBean
{
    private final UserAccountService users;
    private final String password;
    private final String tokenSecret;

    public AdminBootstrap(UserAccountService users,
            @Value("${airtwin.bootstrap-admin-password:}") String password,
            @Value("${token.secret}") String tokenSecret)
    {
        this.users = users;
        this.password = password;
        this.tokenSecret = tokenSecret;
    }

    @Override
    public void afterPropertiesSet()
    {
        if (tokenSecret.length() < 32)
        {
            throw new IllegalStateException("TOKEN_SECRET must contain at least 32 characters");
        }
        UserAccount admin = users.selectUserById(1L);
        if (admin == null)
        {
            throw new IllegalStateException("Initialize the AirTwin database before starting the API");
        }
        if (!"!AIRTWIN_UNINITIALIZED!".equals(admin.getPassword()))
        {
            return;
        }
        if (password.length() < 6 || password.getBytes(StandardCharsets.UTF_8).length > 72)
        {
            throw new IllegalStateException("BOOTSTRAP_ADMIN_PASSWORD must be at least 6 characters and at most 72 UTF-8 bytes");
        }
        users.resetUserPwd(1L, new BCryptPasswordEncoder().encode(password));
    }
}
