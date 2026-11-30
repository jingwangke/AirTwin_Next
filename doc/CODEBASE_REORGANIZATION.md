# AirTwin 代码结构整理

## 当前模块

| 模块 | 职责 |
| --- | --- |
| airtwin-api | AirTwinApplication、业务接口、Service、Mapper、迁移与契约检查 |
| airtwin-framework | Security、JWT 会话、AOP、MyBatis 与 Redis 基础配置 |
| airtwin-identity | 用户、角色、权限菜单、部门、字典配置与审计的数据访问 |
| airtwin-common | 公共实体、DTO、注解、工具与返回结构 |
| compute | Python 科学计算与任务父子进程 |
| agent | Python Agent 模型交互、工具循环与恢复 |
| frontend | Vue 3 / TypeScript / Three.js 工作台 |

Java 包名统一为 `com.airtwin`。入口是
`airtwin-api/src/main/java/com/airtwin/AirTwinApplication.java`。
身份服务包为 `com.airtwin.identity`，切面统一放在 `framework/aspect`。

## 主要名称映射

| 旧名称 | 新名称 |
| --- | --- |
| ruoyi-admin / ruoyi-system | airtwin-api / airtwin-identity |
| ruoyi-framework / ruoyi-common | airtwin-framework / airtwin-common |
| RuoYiConfig / ruoyi 配置前缀 | PlatformConfig / platform |
| SysLoginController / SysLoginService | AuthenticationController / AuthenticationService |
| SysUser / ISysUserService / SysUserServiceImpl | UserAccount / UserAccountService / UserAccountServiceImpl |
| SysRole / SysMenu / SysDept | Role / PermissionMenu / Department |
| SysPermissionService / SysPasswordService | AuthorizationService / PasswordAuthenticationService |
| SysConfig / SysDictType / SysDictData | SystemSetting / DictionaryType / DictionaryEntry |
| SysOperLog / SysLogininfor | OperationAudit / LoginAudit |
| ry.sh / ry.bat | airtwin.sh / airtwin.bat |
| sql/ry_20260417.sql | sql/identity.sql |

具体以新的类和文件为准；Controller 到 Service/Mapper 的调用关系保持一致。
操作审计入口 `SysOperlogController` 同步改为 `OperationAuditController`。

## 裁剪内容

移除未用于 AirTwin 工作台的代码生成器和 Quartz 模块，以及演示接口、
旧共享文件上传下载 Controller、独立缓存/服务器监控页、公告及公告已读模块、
独立岗位管理 Controller。用户岗位关联服务仍被账号管理使用，因此保留并改名。
身份、角色、菜单、部门、字典、配置、在线会话、登录与操作审计及个人资料继续保留。
移除 Quartz 不影响 JobMaintenance、AgentMaintenance 和 AssetImportWorker 使用的
Spring `@Scheduled` 调度。

## 数据与协议兼容

已有 `/system/**` 等身份管理 HTTP 路径和 JSON 属性保持兼容，避免改坏前端和内部工具。
`sys_*`、`at_*` 数据库表名不做破坏性重命名；V1–V19 迁移文件字节保持不变。
V20 仅隐藏并禁用被移除功能的菜单，不删除业务数据。新库初始化不再创建
Quartz、生成器和公告表；旧库遗留表不自动 DROP。

历史 Redis JSON 类型通过精确的 `@type` 别名映射读取为新类，保留已有会话和
嵌套用户/角色数据，不扩大 AutoType 白名单。用户文本不参与替换。
JWT、Worker、Agent 的协议、租约、幂等和项目所有者隔离保持原规则。

许可证和上游作者标注保留在 LICENSE、NOTICE 和源文件中，这是合法来源说明，
不是运行时命名残留。

## 回退与验证

整理前的 tracked 源码和用户当时的本地修改已打包到忽略目录
`runtime/airtwincleanup/before-refactor.zip`；该包不包含 `.env`。
不使用 `git reset --hard` 或覆盖用户已有改动来回退。

验证入口：`scripts/test-mybatis.ps1`、前端 `typecheck/build`、
`scripts/test-fresh-install.ps1`、`scripts/smoke-auth.ps1`、Compute 与 Agent 回归脚本。
历史 Word 学习手册的源码名仍可能是重构前名称，阅读时按本页映射定位。

## 本次验证结果（2026-11-30）

- Java 四模块打包成功；655 项 Mapper 检查、工作簿导出、任务记录、19 项 Agent 工具检查、12 项 Agent 执行检查和历史 Redis 会话兼容检查通过。
- 前端 TypeScript 类型检查和 Vite 生产构建通过。
- Python 计算回归 122 项、Agent 回归 49 项、无线原生依赖及集成回归 13 项通过；Agent 工具目录核对为 19 个查询、18 个操作。
- 全新数据库及旧数据库副本各完成 212 项集成检查，覆盖认证授权、所有者隔离、场景修订、资源导入、任务执行、会话撤销和 API 重启。
- 本地 API 已更新；更新前 JWT/Redis 会话继续有效，原有项目、任务摘要及 Worker 就绪状态正常。
- 真实模型的 Agent 双机巡检流程成功，包括提案确认、准备无线覆盖、航线计算、幂等和计算记录删除后的 Agent 历史读取。
- V1–V19 迁移与快照逐字节一致；用户已有的 Compute 与前端改动逐字节保留。

数据库备份为 `backups/airtwin-20261130T072140Z-f6be29fe.sql`，配有 SHA256 清单；
旧 API 镜像保留为 `airtwin-api-before-refactor:local`。备份包含私有数据，不提交仓库。

旧库验证中发现已有 MySQL dump/restore 的 JSON 双精度数值往返差异：
少量历史任务结果数值相差最多两个 ULP（双精度浮点的最小间隔），出现在新 API 启动前。
原严格恢复脚本仍会拒绝这类非逐字节一致的副本；本次另用隔离测试核对表结构、
非数值内容完全一致且数值差异受此界限约束后，再运行旧库业务回归。
现有数据库未经过该导入导出过程，其历史计算数据保持原样。

更新 IDE 中的 Maven 项目后，从 `AirTwinApplication` 启动；
`bin/run.bat` 使用 `airtwin-api/target/airtwin-api.jar`。
`airtwin.sh` / `airtwin.bat` 使用放在脚本同级的同名 JAR；JVM 参数已改为当前 Java 支持的形式。
