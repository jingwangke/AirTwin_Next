# AirTwin Next — Java 后端与 Python 任务服务

独立后端改造目录；运行时不依赖或改写原 AirTwin 的代码、数据库、Radio Map 或结果文件。
目前完成账号、项目、场景版本、文件与Excel预览、后台任务、建筑解析、可选 Sionna 多高度无线图，以及有界三维多机规划、预设时变无线约束、巡检分配与任务时间窗。不是原平台动态负载/闭环控制服务的完整迁移。下方 Phase 2–5 内容为逐阶段记录，当前能力以最新接口说明为准。

## 技术与来源

- 基础：官方 https://github.com/yangzongzhuan/RuoYi-Vue
- 上游提交：`13db1fcef36bee9ce45d2d636a1d4e8f5ed5bbc3`
- Spring Boot **4.1.2**（实施时通过 Maven Central 元数据核实的最新正式版，排除 RC/SNAPSHOT）。
- Docker Java 21、Spring Security、JWT + Redis、MyBatis、MySQL 8.4。
- 保留上游 LICENSE 和 README。上游管理前端、代码生成器和 Quartz 源码暂保留用于追溯；Docker 不打包前端，代码生成及任务管理接口已禁止访问。后续再独立裁剪，避免在升级时混入大范围删改。

## 启动（Windows PowerShell）

先启动 Docker Desktop，在本目录打开 PowerShell：

```powershell
# 仅第一次；已有 .env 时会拒绝覆盖
.\scripts\init-env.ps1
# 已有旧版.env时，仅补充独立Worker密钥；已有密钥会保持不变
.\scripts\init-worker-secret.ps1
docker compose up -d --build
docker compose logs --tail 80 api
```

本轮实施已经生成 .env和Worker密钥，后续不要再次初始化.env。
API：`http://127.0.0.1:18080`。未接入原来的浏览器前端，不要期待打开这个地址看到原平台。
账号 `airtwin`（管理员ID不变），初始密码在本地 `.env` 的 `BOOTSTRAP_ADMIN_PASSWORD`，不要分享或提交此文件。
数据库种子管理员先使用不可登录标记，启动时才用 BCrypt 写入随机初始密码；后续启动不会覆盖已修改密码。
MySQL/Redis 无主机端口映射，使用专属 `airtwin-next_*` volumes，不连接现有 MySQL。
Worker也无主机端口、没有数据库密码；通过独立机器凭据与Java交互。Java和Python都会由Docker Compose启动，不需要同时打开IDEA和VS Code。
`docker compose down` 保留数据；**不要使用 `down -v`，它会删除本项目持久化数据**。

## 账号接口

1. `GET /captchaImage` 获取验证码和 uuid。
2. `POST /login`，JSON 字段 username/password/code/uuid，成功返回 token。
3. 后续请求发送 `Authorization: Bearer <token>`。
4. `GET /getInfo` 返回用户和权限；`GET /getRouters` 返回管理菜单。
5. 管理员可通过 `/system/user`、`/system/role` 管理账号权限。
6. `POST /logout` 删除 Redis 登录会话，旧 token 失效。
7. 公开注册默认关闭，使用管理员创建账号。
8. `GET /airtwin/capabilities` 必须登录，按子功能返回能力；无线计算可用性还取决于无线 Worker 是否在线。

兼容若依现有协议：除 HTTP 状态外，客户端还必须检查 JSON 的 `code`；部分 401/403 使用 HTTP 200 + 业务码。
已补登录/验证码限流、账号改密/禁用/删除后的会话撤销、文件与任务归属校验。当前仍非生产安全审计版本；上线前需TLS、备份恢复、依赖扫描、可信反向代理配置、持久化容量和性能压测。

## 验证

```powershell
docker compose config --quiet
.\scripts\smoke-auth.ps1
```

冒烟脚本仅针对本地新容器，临时创建并删除一个无权限账号；从本项目 Redis 读取单次验证码完成自动化，不会关闭验证码或增加验证码绕过接口。
管理员改过密码后，请用 `.\scripts\smoke-auth.ps1 -PromptForPassword` 交互输入当前密码，不要把密码写在命令行中。

### 2026-10-26 认证闭环验证

- Docker 全模块构建成功，Java API、MySQL、Redis 已运行。
- 发现并修复：初始管理员密码为64位随机字符串，但上游登录限制为20位，导致正确密码也被拒绝。
- 统一新密码/登录校验为至少12字符、UTF-8最多72字节（BCrypt上限）。创建、重置和修改密码共用加密入口校验，不截断密码，不重置现有管理员密码。
- `scripts/smoke-auth.ps1` 实测18项检查通过：匿名拦截、验证码开启、错误密码拒绝、管理员登录、当前身份、真实能力声明、注册关闭、管理员创建账号、MySQL持久化、普通账号登录、短密码/超长ASCII/超长UTF-8拒绝、普通账号越权拒绝、普通账号及管理员退出令牌失效。验证码开启检查覆盖了三次登录。
- 测试账号通过系统删除接口清理（上游使用逻辑删除），登录与操作审计记录保留。
- 此结果不代表仿真迁移、生产安全审计或前端登录页面已完成；本次没有修改原平台。

## 后续阶段（未实现）

- 共享基地地面/空中占用、业务负载自动演化与在线闭环重规划；已有无线图和多机规划的范围见后续阶段记录。
- 前端登录接入及 API adapter；不改现有三维视觉和布局。
- 生产部署安全加固、存储配额、备份恢复、完整新库初始化和负载测试。

不启动原平台的计算进程，也不会直接修复原平台浏览器中的规划问题。

## Phase 2a：个人项目管理（已验证）

所有接口需要 Bearer token，沿用若依 JSON `code` 协议；应检查业务码，不只检查 HTTP 状态。

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | /airtwin/projects?page=1&size=20 | 当前用户项目列表，size为1至100，返回rows/total/page/size |
| POST | /airtwin/projects | 创建项目，JSON字段name、description |
| GET | /airtwin/projects/{id} | 获取自己的项目 |
| PUT | /airtwin/projects/{id} | 修改自己的项目名称和描述 |
| DELETE | /airtwin/projects/{id} | 永久删除自己的项目元数据 |

- name必填、非空白、最多100字符；description可省略、最多2000字符。PUT为完整替换，省略description会清空描述。
- 所有者从登录会话取值，客户端不能指定或修改；查询和写入SQL均包含owner_id条件。管理员没有跨用户项目访问例外。
- 不存在和不属于当前用户的项目均返回业务码404，避免泄露项目是否存在。
- 数据保存在专属MySQL的at_project表；Phase 2b已改用Flyway版本迁移，兼容已有Docker数据卷，不需要清空数据库。
- 项目包含名称、描述、所有者和时间戳，并关联场景；包含场景时删除返回409。项目元数据本身不提供并发版本控制，场景配置提供版本冲突检查。
- 重新构建成功；smoke-auth.ps1共30项检查通过，其中12项覆盖项目输入校验、增删改查和跨用户隔离。测试项目物理删除；测试账号沿用若依逻辑删除。

## Phase 2b：场景、基站与参数版本

- 项目下新增场景，保存地理原点、局部东/北/上坐标范围、基站和扇区参数。
- 方位角、机械下倾角、电子下倾角分别保存；缺字段报错，零值保留。显式区分SECTOR与本契约的各向同性OMNI模型。
- 每次保存追加不可原地修改的历史快照，附版本号、SHA-256摘要及创建者；expectedVersion防止旧页面或并发请求覆盖新版本。
- 所有场景、历史查询及增删改操作继承项目所有者隔离。删除场景同时删除全部历史，属于永久删除；不允许直接删除含场景的项目。
- Flyway迁移V1接管项目表、V2创建场景与历史表；重复启动只校验，不重复迁移。禁用clean。仅操作新项目数据库。
- 详细接口、字段约定、迁移注意事项见 [doc/SCENE_API.md](doc/SCENE_API.md)，可直接发送的示例见 [doc/scene-example.json](doc/scene-example.json)。
- 完整集成测试：`.\scripts\smoke-auth.ps1 -RestartApi`。该选项会短暂重启**新项目API**检查持久化，不重启原平台。
- 2026-10-26实测69项检查全部通过（原账号/项目30项，场景/版本39项），包括真正并发保存和API重启。详见 [doc/VERIFICATION_PHASE2B.md](doc/VERIFICATION_PHASE2B.md)。
- 这不是场景几何/Excel文件导入，也不是热力图或规划服务。改变配置已经可被追踪，但是否影响仿真结果需后续Python adapter接入后验证。

## Phase 3（2026-10-27）

Phase 2b以上条目是历史阶段记录；本阶段已在其上增加：

- 文件：XLSX、GeoJSON和SHP ZIP保存、下载、SHA256校验、项目所有者隔离。文件不通过公开目录访问。
- Excel：下载标准模板、解析预览、默认值警告、显式确认后保存新版本；机械/电子下倾角不混用。
- 建筑：Python解析GeoJSON及含配套DBF/PRJ的SHP ZIP，保留Polygon/MultiPolygon和洞，校验高度、边界、坐标系；不执行压缩包内代码，不解压到任意路径。
- 任务：MySQL持久队列、输入场景版本固定、请求幂等键、进度、取消、结果、180秒执行超时、30秒执行租约、最多3次领取、15分钟排队超时。租约过期由Java独立回收，不依赖Worker存活。
- 规划：单机固定高度A*，考虑建筑膨胀安全距离、圆柱禁飞区、逐段碰撞检查。没有通信约束、多机避碰、地形/起降模型；不能用于真实飞行放行。
- 账号：改密、禁用、删除、授权修改后旧会话失效；每次请求读取当前权限，重新启用账号不会复活旧会话。自身改密也需重新登录。
- 健康：匿名`GET /health/live`；登录后`GET /airtwin/health`检查MySQL、Redis及Worker在线状态。
- 限流：直接连接IP每分钟最多60次登录、120次验证码，HTTP429含Retry-After；不信任客户端伪造的X-Forwarded-For。通过同一反向代理的用户目前共享该IP额度，生产需专门配置可信代理。

详见 [文件与任务API](doc/COMPUTE_API.md)。
验证结果和下一轮续接点见 [Phase 3验证记录](doc/VERIFICATION_PHASE3.md)。

完整验证（在无业务任务的开发部署执行）：

```powershell
docker compose exec -T worker python -m unittest -v test_engine
.\scripts\smoke-auth.ps1 -RestartApi -RecoveryTest -RateLimitTest
```

`RecoveryTest`先检查没有活跃任务，然后暂时停止Worker，真实等待租约超时后恢复。`RateLimitTest`会触发本机登录限流，最多等60秒恢复。不要对有人使用的生产实例运行这些破坏性测试。

## Phase 3b：可选无线计算及任务隔离加固

- 可选 Sionna RT 2.0.1 CPU 多高度 Radio Map，走相同的场景版本、异步任务、用户隔离、取消与结果持久化链路；不是读取旧平台的共享缓存。
- 方位角、机械/电子下倾、功率、天线增益均有真实数值回归。建筑中庭/凹形屋顶使用正确三角化；绝对功率增加自由空间 Friis 基准检查。
- 默认轻量模式不启用无线计算；用 `.\scripts\start-radio.ps1` 启动可选无线模式，详细范围和接口见 [RADIO_API.md](doc/RADIO_API.md)。当前工作目录开发部署已验证无线模式。
- 旧若依共享文件上传/下载和 `/profile/**` 已封禁，头像上传暂不可用；使用项目所有者隔离的 assets 接口。账号登录、改密与用户管理不受影响。
- 子进程输入不再包含任务租约令牌，环境使用允许列表；异常结果、原生崩溃、超时、取消及后代进程回收有专项测试。
- 这仍不是完整多机 CBS/通信约束规划的迁移，前端未连接新 API，也不能据此作为真实飞行放行系统。

## Phase 4：多机时序规划与有序巡检（历史阶段）

Phase 3b 以上为历史阶段记录。当前新增 FLEET_PLAN：以已完成、同场景版本的 Radio Map 为输入，执行三维时序多机冲突搜索，支持有序任务点、停留和返航；不读取原平台的全局缓存。

- 连续时间机间距离检查，建筑/禁飞区连续航段检查、硬 SINR 网格约束。
- 到达终点后仍占用至规划时间域结束，不靠消失绕过碰撞；共享基地的地面停放/起降调度暂不支持。
- MySQL V6 迁移建立任务依赖外键，源无线结果被引用时不可删除；跨项目、跨版本引用拒绝。
- 规划可使用轻量 Worker，只有生成新无线图需要原生 Sionna 镜像。
- 新增任务 input 查询接口，便于复现、排错和前端回填，不暴露 Worker 租约。
- 此版本是有界、静态无线约束规划，不承诺全局最优；动态负载、自动任务分配和闭环重规划尚未接入。

参数和示例见 [FLEET_API.md](doc/FLEET_API.md)，本轮验证及后续边界见 [VERIFICATION_PHASE4.md](doc/VERIFICATION_PHASE4.md)。

## Phase 4b：无线场景与部署验收（2026-10-28）

- Radio Map 可选保存分扇区接收功率（瓦），并保存引擎热噪声；有明确矩阵数量上限，旧请求默认不增加矩阵。
- FLEET_PLAN 可指定固定扇区活动率并重算干扰；这是静态条件场景，不等于动态业务负载/吞吐量模型。
- 支持原校园 GeoJSON 明确的 CRS84 声明；仍拒绝不明或与 LOCAL_ENU 冲突的坐标声明。
- `compute/benchmark_geometry.py` 提供真实建筑索引/全量对照及可选三机规划基准，合成无线值始终明确标注，不上传为真实无线结果。
- `scripts/test-fresh-install.ps1` 使用唯一临时 Compose 项目和新数据卷验证首次安装；默认端口 18081，结束仅清理该临时项目，不修改现有 .env。
- `scripts/backup-db.ps1` 生成 SQL 与哈希清单；通过 `test-fresh-install.ps1 -BackupPath` 在独立测试库验证恢复，绝不直接覆盖当前数据库。参见 [数据库操作说明](doc/DATABASE_OPERATIONS.md)。
- 任务列表增加 kind/state 筛选，`jobs/summary` 提供所有者隔离的项目状态汇总。

详细记录见 [VERIFICATION_PHASE4B.md](doc/VERIFICATION_PHASE4B.md)。

完整计算回归（独立、无网络测试容器，不占用正在运行的 Worker）：

```powershell
.\scripts\test-compute.ps1 -Build
.\scripts\test-compute.ps1 -Radio -Build
```

第一条验证轻量模式，第二条增加真实原生无线求解；不自动跳过未安装的无线依赖，缺少镜像或构建失败会明确报错。

## Phase 5：预设时变无线场景与巡检分配

FLEET_PLAN 支持 `sectorActivitySchedule`：按仿真时间切换扇区活动率，移动、等待、巡检停留及到达后的占用均检查对应时刻的通信约束。固定活动率与旧静态请求继续兼容。该功能是外部指定的时变场景，不等于自动动态负载或在线闭环重规划。接口规则见 [FLEET_API.md](doc/FLEET_API.md)。

- `unassignedWaypoints` 支持确定性的平衡插入分配，再进行完整避障/通信/多机约束验证；不保证全局最优。
- 终点最后时段无法维持覆盖时提前失败；临时中断则允许规划延迟最终到达。
- Java/Python 构建基础镜像固定到已测试摘要，无线 Python 间接依赖有版本约束及运行时清单测试。系统 apt 软件源、Maven 仓库与包哈希未完全锁定，不宣称全链路字节级可复现。
- API 构建只复制后端模块，使用 Maven 缓存；编辑文档/测试脚本不再触发 Java 重新编译。

最新交付与验证记录见 [VERIFICATION_PHASE5.md](doc/VERIFICATION_PHASE5.md)。

## Phase 6：任务时间窗与文件配额

- 每架 UAV 可配置最早出发与最晚到达时间，规划、巡检服务、自动分配估计及最终审查均考虑时间窗。等待期间仍占用起点并检查无线，不能借时间窗规避碰撞。
- 文件新增项目累计数量/字节配额和 `assets/usage` 查询；上传与删除沿用项目行锁，已有数据不自动删除。默认 100 文件 / 100,000,000 字节，单文件仍限制 5,000,000 字节。
- 原始请求、结果及用户隔离继续使用现有数据库和任务流程，不增加迁移、不修改 MySQL 密码。
- 详细语义见 [FLEET_API.md](doc/FLEET_API.md) 与 [COMPUTE_API.md](doc/COMPUTE_API.md)。共享基地、在线闭环重规划和前端接入仍未完成。

本阶段验证记录见 [VERIFICATION_PHASE6.md](doc/VERIFICATION_PHASE6.md)。
