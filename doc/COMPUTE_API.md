# 文件导入、任务与计算API

## 任务筛选与状态汇总（2026-10-28）

- `GET /airtwin/projects/{projectId}/jobs?page=1&size=20&kind=FLEET_PLAN&state=FAILED`：kind/state 可选、区分大小写；同时传入表示交集。total 对应筛选后的总数，省略两个参数兼容原列表。无匹配时 rows 为 []、total 为 0；非法枚举和空字符串返回业务码 400。
- `GET /airtwin/projects/{projectId}/jobs/summary`：返回 total、active 和 counts。counts 始终包含 QUEUED、RUNNING、CANCEL_REQUESTED、SUCCEEDED、FAILED、CANCELLED（无任务时为 0）；active 为前三项之和。
- 两个接口均要求登录且拥有该项目，跨用户返回 404；不返回任务输入、结果内容或 Worker 租约。汇总只统计该项目，不提供跨用户全站统计。

> 最新扩展：FLEET_PLAN、输入追溯接口和无线结果依赖保护见 FLEET_API.md。已有阶段说明保留作历史记录。

计算任务列表、详情及 SSE 快照的 `created_at`（提交时间）和 `updated_at`（最后更新时间）均为带 `Z` 的 ISO 8601 UTC 字符串；工作台显示时转换为北京时间。

更新：2026-10-27。所有业务请求需Bearer token；继续检查响应JSON.code。工作机接口使用独立WORKER_SECRET，不能用普通登录令牌替代。

## 文件与导入

以 `/airtwin/projects/{projectId}` 为P。

| 方法 | 路径 | 内容 |
|---|---|---|
| POST | P/assets | multipart：kind和file；1至5000000字节 |
| GET | P/assets?page=1&size=20 | 文件元数据列表 |
| GET | P/assets/{id} | 名称、类型、大小和SHA256 |
| GET | P/assets/{id}/content | 鉴权下载，attachment/octet-stream/no-store |
| DELETE | P/assets/{id} | 删除未被历史版本引用的文件；引用中返回409 |
| GET | /airtwin/templates/base-stations.xlsx | 标准Excel模板（需登录） |
| POST | P/scenes/{sceneId}/imports/base-stations/{assetId}/preview | Excel预览，不保存；返回document、expectedVersion和warnings |

文件kind：BASE_STATIONS_XLSX、BUILDINGS_GEOJSON、BUILDINGS_SHP_ZIP。上传只确认类型/大小和保存原件，不代表内容可解析。文件存于专属MySQL MEDIUMBLOB；当前适合小规模部署，没有对象存储或总容量配额。

Excel预览成功后，用原场景PUT接口提交`{expectedVersion,document}`。一个工作簿只允许一个sheet、最多8000行扇区；不接受公式单元格，ZIP展开限制20MB。建议直接使用模板字段。兼容部分原中文表头；缺失机械或电子倾角报错，不猜测；缺失功率/频率/增益/端口数使用预览默认值并逐项警告，必须人工确认。`频点`不自动视作MHz，`MIMO模式`不自动当成端口数。

建筑文件绑定：在场景document中增加`buildingAssetId`后保存新版本。这个字段必须指向同一项目建筑类文件；关联进入该历史版本，不能悄悄覆盖或删除。删除场景历史前必须先删除引用它的任务。

## 任务API

| 方法 | 路径 | 用途 |
|---|---|---|
| POST | P/jobs | 提交固定场景版本任务 |
| POST | P/jobs/{id}/rerun | 用同一类型和同一区域版本重新计算，生成原记录的下一次运行 |
| GET | P/jobs?page=1&size=20 | 按项目分页查看任务 |
| GET | P/jobs/{id} | 状态、进度、attempts、错误信息 |
| GET | P/jobs/{id}/result | 上述元数据加result；未成功时result为空 |
| POST | P/jobs/{id}/cancel | 排队直接取消，运行中发取消请求；终态不变 |
| DELETE | P/jobs/{id} | 只允许删除SUCCEEDED/FAILED/CANCELLED任务 |
| DELETE | P/jobs/{id}/record | 删除整个计算记录（包含所有运行版本），有活动任务或被航线规划引用时返回 409 |
| DELETE | P/jobs/{id}/version | 仅删除指定的已结束运行版本（权限同删除记录），剩余版本保留；只有一个版本或所选版本被航线规划、重规划引用时返回 409 |

任务列表、详情和 SSE 保留逐次运行的 `id`，并返回 `run_number`；重新计算的运行通过 `record_id` 关联初始运行。前端按该字段归为一张计算记录卡片，打开默认显示最新运行，可在右栏切换历史版本。旧结果仍按各自的运行 ID 查询和导出。旧数据没有关联标记的仍独立显示。重新计算使用原提交结构和提交权限，同一记录不允许并发重算；与所选运行参数等价的提交返回 409。回放中的事件重规划不走此接口。

提交格式：

```json
{
  "sceneId": "场景UUID",
  "sceneVersion": 1,
  "kind": "PLAN_ROUTE",
  "requestKey": "client-generated-unique-key",
  "options": {
    "inputCoordinates": "LOCAL_ENU",
    "heightField": "height_m",
    "start": [10, 50, 30],
    "goal": [90, 50, 30],
    "gridResolutionM": 5,
    "safetyMarginM": 2,
    "speedMps": 12,
    "noFlyZones": []
  }
}
```

requestKey可省略；提供时须为1至64位ASCII字母数字/下划线/短横线。同用户同key同输入返回原任务，不重复计算；同key不同输入返回409。删除任务后该key可复用。该约定用于客户端网络重试，不是永久幂等日志。

| kind | 实际执行 | options |
|---|---|---|
| VALIDATE_SCENE | 校验建筑输入，返回建筑/基站数量 | inputCoordinates、heightField、dbfEncoding |
| IMPORT_BUILDINGS | 返回规范化本地建筑几何和高度 | 同上；场景版本必须绑定建筑文件 |
| PLAN_ROUTE | 单机固定高度避障A* | 上述几何选项加start/goal/gridResolutionM/safetyMarginM/speedMps/noFlyZones |

未知kind或options不提供静默降级。此列表**没有Sionna无线仿真、Radio Map或多机CBS**；`/airtwin/capabilities`仍明确报告radioMap=false和原完整trajectoryPlanning=false，同时单独报告singleUavConstantAltitudePlanning=true。

### 建筑坐标与安全边界

- GeoJSON必须是FeatureCollection，几何仅Polygon/MultiPolygon，保留内环洞；heightField默认height_m，必须存在且是0.1至20000的数值，不从层数猜高。
- 默认inputCoordinates=WGS84；本地米制数据必须明确指定LOCAL_ENU。地理坐标先转WGS84，再用场景原点的局部等距近似转东/北米，与本次Excel导入约定一致，不是精密地形坐标系统。
- SHP ZIP必须是一套同名SHP/DBF和可选SHX/PRJ/CPG。地理坐标必须有PRJ，不猜CRS。无PRJ只有显式LOCAL_ENU才接受。DBF编码默认utf-8，可选gbk/gb18030/latin1；不会自动采用CPG编码。
- ZIP禁止路径穿越、加密、额外任意文件；最多32项，展开合计50MB，单项30MB。不落地解压。
- 最多10000要素、100000顶点；无效或超出场景边界的几何直接失败，不偷偷修补或裁切。
- 没有建筑附件时规划明确返回警告，只能检查禁飞区和边界。

### 规划范围

start/goal是本地[x,y,z]米，必须等高。网格1至1000米、最多250000节点；安全距离0至100米；速度0.1至100m/s。

建筑高度加安全距离达到飞行高度即视为障碍，平面轮廓同时按安全距离膨胀。圆柱禁飞区字段：xM、yM、radiusM、minAltitudeM、maxAltitudeM。规划使用8邻接A*、逐边检查和视线简化，输出再次逐段碰撞审计。无路可走返回FAILED，不退回穿楼直线。

这是新后端基础计算模块，不等同原平台的通信感知多机规划；未实现地形、起降、爬升、通信质量约束及真实飞行安全认证。

## 运行、取消与故障恢复

QUEUED → RUNNING → SUCCEEDED/FAILED；运行中取消先变CANCEL_REQUESTED，Worker收到后结束子进程并变CANCELLED；即使同时回传成功，取消优先。

- 每用户最多10个活跃任务；MySQL为队列事实来源，不依赖进程内全局变量。
- Worker持30秒租约，每3秒续约。Java每5秒独立检查；租约过期重排，最多领取3次后FAILED；排队超过15分钟FAILED。
- 每次领取产生新随机leaseToken。所有心跳、读取附件和结果提交必须同时通过工作机凭据与当前租约验证。旧进程无法覆盖新一轮结果。
- 每任务独立Python子进程和临时目录；父进程180秒墙钟超时、CPU180秒、子进程地址空间1GB、结果8MB上限。Worker容器只读、临时盘128MB、内存1.5GB、2CPU，无root权限及对外端口。
- 结果带输入sceneId/version/SHA256及具体engine名。任务固定引用旧版本，不随后续编辑改变。
- 进度为阶段/搜索进度估计，不是可靠剩余时间。
- 目前单Worker串行计算。可扩展部署需要继续验证多实例抢占、总配额和幂等结果等行为，不把本次单实例测试等同集群验收。

## 账号与健康

- 登录令牌保存在Redis；会话认证代数在账号安全修改后递增，所有旧会话下一请求失效；旧Redis记录随TTL清理。
- 每请求还检查数据库中的当前账号状态和密码指纹，并刷新权限，避免旧角色权限继续使用。代价是每认证请求会查数据库，需要上线前压测。
- 自身改密也退出；管理员重置密码、禁用/删除、账号编辑和授权修改后需要重新登录。重新启用不会复活旧会话。
- 登录每直接IP60次/分钟、验证码120次/分钟；HTTP429与Retry-After。Redis不可用时认证入口503，不绕过限制。
- `/health/live`匿名仅报告API存活；`/airtwin/health`需登录，返回MySQL/Redis及Worker状态，依赖异常业务503，不返回凭据或堆栈。

## 验证与限制

```powershell
docker compose exec -T worker python -m unittest -v test_engine
.\scripts\smoke-auth.ps1 -RestartApi -RecoveryTest -RateLimitTest
```

故障测试只应在空闲专属开发部署运行。不会访问原AirTwin；会重启新API、暂停并恢复新Worker、触发本机限流。尚未做生产安全审计、备份恢复、真实数据大规模性能或集群故障测试。

库行为参考：[Shapely几何操作](https://shapely.readthedocs.io/en/stable/manual.html)、[PyProj坐标变换](https://pyproj4.github.io/pyproj/latest/api/transformer.html)、[PyShp](https://github.com/GeospatialPython/pyshp)。
# 后续版本说明

Phase 3b 新增可选 `RADIO_MAP` 任务及无线 Worker 能力分流，见 [RADIO_API.md](RADIO_API.md)。下文 Phase 3 中 Radio Map 未接入的说明属于历史状态；完整多机 CBS 仍未迁移。旧 `/common/**`、`/profile/**` 与头像上传入口现已封禁，请使用项目 assets API。

# 项目文件容量配额（Phase 6）

> 2026-11-20 的并发审查、改动与验收见本文末尾“队列与并发审查”。

`GET /airtwin/projects/{projectId}/assets/usage` 返回 `fileCount`、`byteSize`、`maxFiles`、`maxBytes`、`remainingFiles`、`remainingBytes`，沿用项目所有者隔离。不存在或他人的项目统一返回业务码 404。

默认每项目最多 100 个文件、累计 100,000,000 字节；单文件仍最多 5,000,000 字节。通过 `ASSET_MAX_PROJECT_FILES` 和 `ASSET_MAX_PROJECT_BYTES` 配置，再重新创建新项目 API 容器使环境变量生效。已有 `.env` 不会被自动覆盖。

上传超过任一配额返回业务码 409，不保存部分文件；检查和插入在同一项目行锁事务中，防止并发超额。删除未引用文件会释放配额，历史场景/任务的引用保护不变。降低配额不会删除已有文件，超额项目只能继续读取/删除，释放足够空间后才可上传。

这只是项目文件载荷配额，不包含任务结果、数据库索引/日志，也不是跨项目的账号总配额或磁盘硬配额。MySQL 删除文件后可能复用已有表空间而不立刻缩小宿主机磁盘占用。

独立空闲开发部署可运行 `scripts/smoke-auth.ps1 -AssetQuotaTest` 检查精确字节边界、文件数、删除释放和最后名额的并发竞争；默认会临时写入最多 100 MB，并清理测试数据，不应在生产实例运行。

# 队列与并发审查（2026-11-20）

## 2026-11-22 实施更新：异步导入、背压、Agent预算与实测

下述实现替代后文审查中仍列为待办的对应事项；长期多机容量验收仍不在这些小规模测试的结论范围内。

### 大地图异步导入

大于5MB的城市地图不再走同步 assets 写入，网页区域导入与 AI 附件统一调用 `POST /airtwin/projects/{project}/asset-imports`，multipart 字段为 file、requestKey。返回持久导入任务，`GET /asset-imports`、`GET /asset-imports/{id}` 查询状态与进度，`POST /asset-imports/{id}/cancel` 取消。上述路径均以项目路径为前缀、验证当前用户所有权。小文件原接口保持兼容，大地图继续调用旧接口会明确拒绝。

状态为 UPLOADING → QUEUED → RUNNING → SUCCEEDED/FAILED/CANCELLED，运行时取消经过 CANCEL_REQUESTED。预留配额的短事务先锁用户、项目并检查已用+预留容量；读取、摘要和解压在事务之外。源ZIP写入 artifacts 持久卷，原子重命名后进入队列；后台最多两个解析线程，并以数据库 SKIP LOCKED 和120秒租约互斥。每个条目有解压大小/路径校验，文件写入按租约分目录；发布前核对源文件 SHA256，再用短事务插入资源清单及瓦片路径元数据。事务中不写入数百MB的瓦片载荷。

读取接口兼容原数据库 BLOB 与新文件载荷。部分解析不产生可用资产；同请求键及相同文件摘要不会重复发布，相同键不同内容拒绝。失败/取消终态释放预留，成功终态将预留转换为正式资产用量，不双重计算。崩溃后从原ZIP重新解析，最多三次；本实现不宣称按解压字节断点续传。关闭浏览器停止本地轮询，不取消服务器任务；重新进入区域导入可继续查进度、取消或选择完成地图。

维护每分钟回收超时任务并清理失败/取消目录、成功源ZIP及非获胜租约目录；项目已删除的孤儿目录保留30分钟后清理。清理是最终一致的，取消不等于立即回收磁盘字节。项目配额以压缩文件大小计，解压上限独立限制为420MB；单次ZIP仍最多350MB。

**部署与备份边界**：API实例必须共享同一个 artifacts 卷；跨宿主机部署需共享存储。新地图文件是正式数据，不再全部包含于 MySQL dump。备份/恢复必须同时覆盖数据库与该卷，并在停止发布/删除写入或一致性快照下进行。现有 backup-db.ps1 已明确警告其只备份数据库。不能只恢复SQL就声称恢复了整个平台。V18/V19已迁移，旧资产不被重写。

### 全局容量背压

容量槽与任务插入在同一事务内占用，满载返回业务429；不采用进程内计数器或无锁 COUNT 后 INSERT。四类限制由 Compose 环境变量配置：QUEUE_MAX_ACTIVE=100（全部活动计算）、QUEUE_MAX_RADIO=8（其中无线任务）、QUEUE_MAX_AGENT=32、QUEUE_MAX_IMPORTS=8，每项支持1..400。它们是保守初始值，不是压测推导出的生产容量。

全局额度覆盖排队和运行；Agent 等待用户补充/确认也占用活动槽。自动规划创建的内部无线任务同样占用计算和无线槽，父任务创建失败会一起回滚。完成/失败/取消的槽可被下一事务复用，删除对象通过外键清空槽引用。候选槽被其他事务持锁时可能暂时拒绝，这属于保守背压；不为提高接受率放松并发上限。已有每用户10个计算、3个Agent限制继续保留。

### Agent 每日预算

GET /airtwin/agent/budget 只返回当前用户的今日UTC用量与限制。默认 AGENT_DAILY_CALLS=100、AGENT_DAILY_TOKENS=2000000、AGENT_CALL_TOKEN_RESERVE=64000。模型请求的 RUNNING 检查点与预算预留同时提交，预留失败时 Python 在发起模型请求前停止，任务显示预算错误；重发同一检查点不重复扣费。

使用 `(run_id,execution_round,seq)` 账本，实际用量已知后只结算一次；请求结果未知则保留预留额度，不假装没花钱。日期在预留时固定为同一UTC日期，跨午夜完成仍记入原日。初始化预算行使用排他 upsert，避免 INSERT IGNORE 的共享锁升级死锁。

预算中的 tokens 含尚未结算/未知调用的预留，不是精确账单。若服务商实际回报超过预留，会如实补记并阻止后续调用；调用硬上限与token预留不能宣称为服务商货币账单的绝对上限。价格未配置仍显示费用未知。删除对话/项目不退回已经消耗的预算。

### 评测与容量探测入口

`python scripts/evaluate-agent.py` 校验50条独立标注任务集；加 `--live --limit 10` 才会使用真实模型，支持 --category、--ids。任务涵盖概念、无线方案参数、场景校验、非法参数与引文注入；脚本创建公开合成场景，只评测方案/澄清，不调用确认。输出逐条状态、参数匹配、工具选择、步数、token、P95和费用可用性，保留失败案例。它不等于50条真实仿真全部跑通，零提交也不等于全面的越权安全证明。

`python scripts/load-backend.py --run --requests 40 --concurrency 8` 在临时项目做25%列表读取、75%小型校验提交，输出HTTP时延分位数、200/429分布、计算终态、Docker CPU/内存采样、Druid实际连接池与MySQL行锁增量。测试限制最大200请求、16并发，不调用模型，不对无线仿真吞吐作外推。报告保存在 runtime/capacity，Agent报告在 runtime/evaluations；默认不纳入Git。

本轮结果：异步导入16项通过（含实际暂存目录回收）；真实MySQL并发18项通过（含容量争抢、预算并发/幂等结算、导入重领）；后端209项接口回归通过；Java/MyBatis 655项契约与现有工具/执行检查通过；Python Agent42项通过；前端异步上传交互、既有聊天回归、类型检查和构建通过。

独立评测初次抽测10条为9/10，发现显式 VALIDATE_SCENE 未进入计算工具组；修复任务类型路由后同组复测10/10，补充内容判分后的最新P95=8.302秒，33524 tokens，费用费率未配置故不报货币成本。这里只执行了10条子集，不能作为完整50条成功率。

本地8并发40请求探测：20个业务200、20个429，HTTP P95约147.5ms，10个接受的校验任务全部成功。429主要来自每用户10个活动任务限制；请求包含列表和拒绝响应，约109次/秒不是计算吞吐。容器采样为测试窗口的观察值而非峰值，MySQL行锁数据为共享本地实例增量，可能包含同时进行的其他测试。

这轮围绕真实竞争条件改动后端，没有引入 MQ、Redis 分布式锁或额外线程池。计算任务与 Agent 的 SQL 队列、事务内提交和确认哈希仍是当前架构。数据库是任务状态与执行权的权威来源；Worker 横向增加只增加消费者，不绕过业务权限、配额或物理约束。

## 已修复的问题

原计算领取事务依次更新共享的 `at_worker_status.compute` 行、执行全队列回收，再调用 `FOR UPDATE SKIP LOCKED`。共享心跳行会先串行化领取者，实际削弱 SKIP LOCKED 的作用；回收 SQL 也扩大领取事务的扫描与持锁范围。

现在每个计算进程启动时生成独立 UUID，通过 `X-AirTwin-Worker-Id` 报告。`WorkerPresenceService.seen` 在独立的 REQUIRES_NEW 短事务中更新 `at_compute_worker`，提交完成后才进入任务领取/任务续租事务。领取和续租不再更新全局心跳行，领取不再调用全队列回收。旧 Worker 不传新头时仍可工作，使用兼容身份；准确的进程计数要求使用新版 Worker。超过一天未活跃的身份由维护任务清理。

计算与 Agent 的领取事务使用 READ_COMMITTED，限制 InnoDB 在队列扫描中的间隙锁影响；任务行仍通过排他锁与令牌更新实现互斥，其他业务事务未整体更换隔离级别。SKIP LOCKED 的空结果可能表示当前可见候选行都被锁住，不可解释为队列已永久清空；消费者需要稍后再领。

V17 增加 `(created_by,state)`、`(owner_id,state)` 配额计数索引，以及计算和 Agent 的 `(state,lease_until)` 过期扫描索引。任务回收仍由独立的五秒维护任务执行，因此异常恢复存在“租约到期 + 维护间隔”的延迟。重试最多三次的原规则保留。

计算 Worker 空轮询增加随机抖动，API 访问异常采用最高15秒基数的指数退避加抖动，避免多个进程在恢复时同步冲击 API。模型 API 的重试与计费语义未因此变成 exactly-once。

## 现有的一致性边界

| 竞争场景 | 保证方式 | 边界 |
| --- | --- | --- |
| 同用户并发提交超过10个计算任务 | 先锁用户行，再检查配额并插入；数据库唯一约束兜底请求键 | 同用户不同项目的提交仍被串行化，属于有意选择的粗粒度配额锁 |
| 重发同一 requestKey | 用户锁内读取既有记录，比较项目、场景、类型与参数 | 相同键不同内容拒绝；幂等提交不代表计算只执行一次 |
| 多个计算/Agent Worker 同时领取 | SKIP LOCKED + 同事务更新令牌与状态 | 持锁中的候选任务可被跳过，不能承诺绝对 FIFO |
| 进程崩溃后旧 Worker 回写 | 状态、令牌、数据库时间判定租约，过期前后都校验 | 计算可能被重新执行；仅有效租约能提交到状态机 |
| 用户取消与完成同时到达 | 同一任务行锁；取消先取得锁时完成落为 CANCELLED | 完成先提交时，取消看到终态；不回滚已经完成的任务 |
| 多窗口保存场景 | 项目/场景锁及 expectedVersion 检查，不可变修订 | 旧版本保存返回409；运行中的任务使用原快照 |
| 重复确认 Agent 方案 | 原 proposal_hash、状态检查、agent_ 开头的稳定计算请求键、同事务链接任务 | 数据库内的计算提交可防重；外部模型调用仍可能重复计费 |
| Agent 跨轮次恢复 | 当前租约 + 检查点 seq + execution_round + 已完成 span 不可覆盖 | 模型请求已发出但检查点未落库的窗口不能保证零重复 |

## 可观测性

新增 Micrometer/Prometheus 指标：`airtwin_queue_jobs{state}`、`airtwin_queue_oldest_wait_seconds`、`airtwin_compute_workers_online`、`airtwin_radio_workers_online`、`airtwin_claims_total{queue,outcome}`、`airtwin_claim_latency_seconds`。queue 仅有 compute/agent，outcome 仅有 claimed/empty/error，不使用用户ID、任务ID等高基数标签。领取耗时包含控制器内的心跳登记与领取服务调用，不包含网络全链路时延。

队列 gauge 每五秒采样并缓存在内存中，抓取时不重复执行统计 SQL；`airtwin_queue_observed_timestamp_seconds` 可识别数据库异常导致的陈旧采样。最老等待时间包含等待无线依赖的任务，不能单凭它断言 Worker 卡死。现有受保护的 Prometheus 抓取入口继续使用独立指标密钥，未向匿名访问者开放。

`GET /internal/worker/status` 在原布尔状态外增加 onlineWorkers/onlineRadioWorkers。心跳在线数是租约窗口内的近期活跃进程数，不是精确的空闲计算槽数。

## 本地验收证据

`powershell -NoProfile -File scripts/test-concurrency.ps1` 编译 Java 后创建独立 `at_concurrency_` 临时数据库及专用临时账号，使用生产 Mapper XML 与真实 MySQL，结束时删除测试库和账号；不会将测试任务投递到用户的运行队列。

12项检查覆盖：持锁头任务被跳过、8线程领取32个计算任务不重复、过期计算令牌被拒绝、重新指派后旧令牌失效、取消状态可见、32次竞争提交最多10个活动任务、32次相同请求键只插入一条、不同 Worker 心跳互不持锁阻塞、进程/能力计数、8线程领取24个 Agent 执行不重复、Agent 原令牌过期后不能续租或写入、重新指派后旧 Agent 令牌仍被拒绝。这是竞争正确性测试，不是32个API实例、多机压测或生产吞吐成绩。

本轮另通过后端209项接口集成回归、MyBatis 544项契约检查、Java平台工具19项与执行存储10项检查；真实 DeepSeek → 确认 → RADIO_MAP → SUCCEEDED 链路通过，包含请求/确认幂等及删除计算后保留 Agent 审计。Prometheus 已实际采集新指标。

## 2026-11-20 审查时的待办（前3项已有11-22实施更新）

1. **大文件事务拆分（P1）**：城市地图导入仍在持有项目锁的事务里解析/写入大文件。应引入上传预留配额、暂存文件与异步导入状态，解析放在短事务之外；失败需释放预留配额并清理暂存物，不能只把锁删掉。
2. **多租户容量与压测（P1）**：目前有每用户活动任务上限、SSE总连接上限和物理网格上限，但没有经过容量测试的全局排队水位及分租户计算预算。先在隔离部署测数据库锁等待、连接池、队列等待P95/P99、计算子进程CPU/内存，再确定背压阈值；不把增加HTTP线程数当作提升仿真吞吐。
3. **Agent 评测与费用治理（P1）**：需要独立自然语言评测集、注入/越权用例、按任务类型成功率与用户级用量预算。现有单元及链路测试不能替代任务成功率评测；费用费率未配置时不编造成本。
4. **SSE共享查询与慢客户端（P2）**：当前64连接、2线程并有超时清理，但每连接独立查询。同项目同筛选可复用快照、向多个订阅者分发；需保留所有者隔离、慢客户端淘汰与重连快照。
5. **多API维护协调（P2）**：状态条件使回收可重入，但多API副本会重复扫描。可加短期数据库维护租约分片/选主，并保持实例失联后可接管；当前未宣称完成多API集群长期验收。

## 面试时可以展开的实际问题

- 为什么用了 SKIP LOCKED，原实现仍会串行？共享心跳行在前面持锁；它与队列行锁的范围和事务生命周期有什么区别？
- 为什么只调整领取事务的隔离级别？READ_COMMITTED 改变什么，为什么仍需要行锁？
- 先 COUNT 再 INSERT 为什么有时安全、有时不安全？用户锁解决了什么，代价是什么？
- 租约与幂等各解决什么？为什么不能说端到端 exactly-once？
- Worker 超时却仍在执行，凭什么拒绝它的结果？取消与完成谁先持锁会怎样？
- 进度心跳为什么不能代表任务成功？为什么完成后不能继续用原令牌改结果？
- Agent 确认如何绑定原方案？场景版本变化后为什么必须拒绝旧方案？
- 故障恢复如何兼顾检查点、模型上下文与重复计费？哪个故障窗口尚未消除？
- 怎么证明并发正确？临时数据库测试覆盖了哪些不变量，哪些还必须用HTTP/多实例压测证明？
- 队列延迟、计算耗时、模型耗时如何区分？指标标签为什么不能使用 run_id？

