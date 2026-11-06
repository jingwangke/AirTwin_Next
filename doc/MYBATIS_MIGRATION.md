# AirTwin MyBatis 数据访问约定

AirTwin 新增 Java 业务沿用若依的 MyBatis，不再在 Service 中拼接 SQL。

| 业务入口 | Mapper | SQL 文件 |
|---|---|---|
| ProjectStore | AirTwinProjectMapper | mapper/airtwin/AirTwinProjectMapper.xml |
| SceneService | AirTwinSceneMapper | mapper/airtwin/AirTwinSceneMapper.xml |
| AssetService | AirTwinAssetMapper | mapper/airtwin/AirTwinAssetMapper.xml |
| JobService | AirTwinJobMapper | mapper/airtwin/AirTwinJobMapper.xml |
| HealthController | AirTwinHealthMapper | mapper/airtwin/AirTwinHealthMapper.xml |

Mapper 在 `ruoyi-admin/src/main/java/com/ruoyi/web/airtwin/mapper`；XML 在
`ruoyi-admin/src/main/resources/mapper/airtwin`。复用已有 MapperScan、SqlSessionFactory
和 Spring 事务管理器，不引入第二套数据源或 ORM。

服务保留权限检查、业务校验、JSON 转换及事务边界。Mapper 使用命名参数绑定，
XML 使用 if 条件实现筛选和可选大字段，不接收任意 SQL。现有接口仍使用下划线字段名。
查询显式禁用二级缓存并刷新本地缓存，避免锁查询及可修改 Map 受到会话缓存影响。

项目行锁、用户提交串行锁、任务 SKIP LOCKED、租约有效期、版本校验及依赖检查均保留。
本次不更改表结构、不迁移已有数据、不改账号或密码。

唯一保留 JdbcTemplate 的位置是 DatabaseMigrations：Flyway 初始化前检查系统表，
属于数据库引导而非业务查询。不要将数据库迁移改成业务 Mapper 的职责。

`MapperContractCheck` 是不依赖数据库的实际 MyBatis XML 解析和动态 SQL 检查入口，
覆盖接口绑定、参数名、筛选、锁、可选结果与二进制内容。另需用现有
scripts/test-scenes.ps1、test-jobs.ps1、test-worker-recovery.ps1、test-asset-quota.ps1
在隔离测试数据库执行接口与并发回归，不应对用户生产数据直接运行测试脚本。

运行 `powershell -File scripts/test-mybatis.ps1` 可构建并执行无数据库契约检查。
本次已通过 Java 编译及 242 项映射/动态 SQL 断言；尚未运行真实数据库接口及并发回归。
为保留原 JdbcTemplate Map 中值为 null 的字段，MyBatis 配置启用了 callSettersOnNulls。
