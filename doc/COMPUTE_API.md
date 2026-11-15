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

`GET /airtwin/projects/{projectId}/assets/usage` 返回 `fileCount`、`byteSize`、`maxFiles`、`maxBytes`、`remainingFiles`、`remainingBytes`，沿用项目所有者隔离。不存在或他人的项目统一返回业务码 404。

默认每项目最多 100 个文件、累计 100,000,000 字节；单文件仍最多 5,000,000 字节。通过 `ASSET_MAX_PROJECT_FILES` 和 `ASSET_MAX_PROJECT_BYTES` 配置，再重新创建新项目 API 容器使环境变量生效。已有 `.env` 不会被自动覆盖。

上传超过任一配额返回业务码 409，不保存部分文件；检查和插入在同一项目行锁事务中，防止并发超额。删除未引用文件会释放配额，历史场景/任务的引用保护不变。降低配额不会删除已有文件，超额项目只能继续读取/删除，释放足够空间后才可上传。

这只是项目文件载荷配额，不包含任务结果、数据库索引/日志，也不是跨项目的账号总配额或磁盘硬配额。MySQL 删除文件后可能复用已有表空间而不立刻缩小宿主机磁盘占用。

独立空闲开发部署可运行 `scripts/smoke-auth.ps1 -AssetQuotaTest` 检查精确字节边界、文件数、删除释放和最后名额的并发竞争；默认会临时写入最多 100 MB，并清理测试数据，不应在生产实例运行。

