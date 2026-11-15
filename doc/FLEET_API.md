# 多机规划 API：静态 / 时变无线与巡检分配

## 任务时间窗（Phase 6）

每个 `tasks[]` 可指定 `earliestDepartureSeconds`（默认 0）和 `latestArrivalSeconds`（默认 maxDurationSeconds）。两者须为有限非负数、与时间步对齐、位于规划时间域内，且前者不大于后者。例如设置为 10 和 30，表示前 10 秒在起点等待，所有巡检及最终到达须在第 30 秒前完成（包含第 30 秒）。

无人机从 t=0 起仍在场：释放前不能移动或开始巡检服务，等待也必须满足无线和机间安全间隔。到达期限不是消失时刻，到达后仍占用终点到整个规划时间域结束。因此这个功能不是共享停机坪或地面起降调度，也不允许重复起点。

时间窗进入低层搜索、CBS 重规划、自动分配的时间估计及最终审查；不可行时返回失败，不输出超期路径。结果每条路径的 `timeWindow` 记录归一化时间窗，原输入仍通过 input 接口查询。能力标识为 `fleetTaskTimeWindows`。省略两个字段保持旧行为和引擎名称。

自动分配使用有界启发式搜索，不会穷举其他分配；考虑释放时间与期限后，估计值仍不含实际避障或冲突延误。当前没有每个巡检点的独立预约窗口。

## 未分配巡检点（Phase 5）

可选 `options.unassignedWaypoints` 输入 1–32 个 `{id, position: [x,y,z], dwellSeconds?}`。仍需提供 tasks 中每架无人机的起终点，不能用此选项绕过共享基地间距限制。ID 必填且全局唯一，不能与已有预分配点冲突；坐标与停留时间遵循原校验规则。

后端使用容量约束的 min-max VRP 启发式 `balanced-vrp-local-search-v2`：先用确定性平衡插入得到初始解，再用至多 8 轮局部搜索，尝试区段反转（2-opt）、点位移和跨机交换。优先缩短机队预计最晚完成时间，其次降低各机预计完成时刻之和。已有巡检点不换机、相对顺序不变，新点可插在中间；每机最多 8 个点（含已有点）。估计使用起飞时间、飞行/爬升/下降速度、时间步与停留时间。参考 [OR-Tools 的车辆路径问题](https://developers.google.com/optimization/routing/vrp) 与[插入和局部搜索策略](https://developers.google.com/optimization/routing/routing_options)，本项目未引入 OR-Tools 依赖。

分配完成后才运行完整几何、无线和多机冲突规划。结果 `assignment` 包含模型、初始与最终预计最晚完成时间、改进轮数及各机顺序；实际访问时间在 `paths[].waypointVisits` 中。输入不被改写；任务 input 接口仍返回原始未分配请求。

限制：估计阶段不考虑障碍和无线，不保证全局最优或完备。若下游规划失败，会返回失败，不输出部分成功路径，也不自动枚举其他任务分配。需要人工指定分配时，继续使用 tasks[].waypoints 并省略此字段。

## 预设时变活动率（Phase 5，2026-10-28）

FLEET_PLAN 新增 `options.sectorActivitySchedule`，与 `sectorActivityFactors` 互斥。例如：

```json
"sectorActivitySchedule": [
  {"startSeconds": 0, "factors": [1, 1]},
  {"startSeconds": 20, "factors": [1, 0.3]},
  {"startSeconds": 60, "factors": [1, 1]}
]
```

规则：1–16 项；首项必须从 0 秒开始，时间严格递增且小于 maxDurationSeconds；切换时间须为 timeStepSeconds 的整数倍。每项只允许 startSeconds/factors，活动率数组按源无线扇区顺序，仍要求源结果包含功率矩阵和热噪声。最后一项持续至规划时间域结束。

规划对每条移动航段、等待、巡检停留、到达后悬停逐段检查：在时间切换处先计算无人机的实际空间位置，再分别检查各时间段所用的无线网格。切换瞬间保守地同时满足前后两个场景，不能跳过瞬间弱覆盖。开始时无覆盖会失败；未来全域断联也不能通过提前到达终点规避。

新结果引擎为 `bounded-3d-time-cbs-scheduled-radio-v1`；radioScenario 中保存完整计划，能力标识为 `scheduledSectorActivityPlanning`。省略时间计划则保持旧引擎名称与静态行为。

这是**已知、外部指定的分段时变场景**，不是从无人机业务量自动计算负载，不包含排队/调度吞吐量，也不是实时在线重规划。通信软代价按航段内最差 SINR 保守计价，不声称时间积分最优。

## 固定扇区活动率场景（2026-10-28）

可选 `options.sectorActivityFactors` 为按源无线结果 `sectors` 顺序排列的数值数组，每项在 0–1。必须先以 `includeSectorPower: true` 生成含 `sectorPowerW` 和 `thermalNoisePowerW` 的 Radio Map；老结果缺少这些数据时明确失败，不能自动退回原 SINR。

例如两个扇区可传 `[1, 0.5]`。每个网格选择活动率大于零的最强接收功率扇区，计算 `SINR = P_serving / (thermalNoise + Σ activity_j × P_j)`，求和排除服务扇区。活动率为零的扇区既不提供服务也不贡献干扰。全部关闭时网格不可用，规划失败。

这是**服务扇区正在发射条件下的固定干扰场景**：服务信号不乘自身活动率，因此不代表平均吞吐量、可用率、容量或时变业务负载；不根据无人机数量自动推导活动率。结果 `radioScenario` 记录模型名和输入数组，原始无线结果保持不变。省略此选项仍直接使用源 `sinrDb`，旧接口兼容。

新增能力标识为 `fixedSectorActivityPlanning`。真正的动态负载/闭环规划仍未完成。

本阶段新增 `FLEET_PLAN`，使用原规划器的连续圆柱安全间隔判定和轨迹约束分支思想，重写为任务级、无共享文件/全局缓存的三维时序搜索。它不是原平台动态负载与闭环控制服务的完整复制。

## 使用顺序

1. 登录，在项目中保存场景版本及建筑、基站参数。
2. 提交 `RADIO_MAP` 并等待 `SUCCEEDED`，至少覆盖全部计划飞行高度；保存该任务 ID。
3. 以同项目、同场景、同版本提交 `FLEET_PLAN`，引用这个 `radioJobId`。
4. 轮询任务状态/进度；成功读取 result，失败读取 error_message。可取消运行中的任务。

已有 Radio Map 时，规划不需要 Sionna 原生库，也不需要重新生成无线图。轻量 Worker 可直接消费数据库中保存的结果。要生成新的 Radio Map 则仍需开启无线部署，参见 RADIO_API.md。

## 请求示例

`POST /airtwin/projects/{projectId}/jobs`，带 Bearer token：

```json
{
  "sceneId": "场景ID",
  "sceneVersion": 2,
  "kind": "FLEET_PLAN",
  "requestKey": "inspection-v2-a",
  "options": {
    "radioJobId": "已成功的无线任务ID",
    "altitudeLayersM": [20, 40],
    "gridResolutionM": 10,
    "timeStepSeconds": 1,
    "maxDurationSeconds": 120,
    "speedMps": 10,
    "climbSpeedMps": 3,
    "descentSpeedMps": 3,
    "safetyMarginM": 2,
    "horizontalSeparationM": 5,
    "verticalSeparationM": 3,
    "minSinrDb": -8,
    "tasks": [
      {
        "uavId": "UAV1",
        "start": [10, 50, 20],
        "goal": [90, 50, 20],
        "waypoints": [
          {"id": "P1", "position": [30, 30, 20], "dwellSeconds": 2}
        ]
      },
      {"uavId": "UAV2", "start": [50, 10, 20], "goal": [50, 90, 20]}
    ],
    "noFlyZones": []
  }
}
```

坐标采用场景局部东/北/上米制坐标。起终点和任务点不要求落在网格上，输出保留精确输入坐标；连接网格的航段同样进行建筑、禁飞区、无线及机间冲突检查。返航任务可以令某架 UAV 的 goal=start；只要包含 waypoints，就不会误判为无需飞行。

## 参数及限制

| 参数 | 默认值 | 支持范围/说明 |
|---|---:|---|
| radioJobId | 必填 | 已成功 RADIO_MAP，必须同项目和精确场景版本 |
| tasks | 必填 | 1–8 架，uavId 唯一 |
| tasks[].waypoints | [] | 每架最多 8 个点；已有相对顺序保留，可插入未分配点 |
| unassignedWaypoints | 不启用 | 1–32 点，按上文的有界平衡插入规则分配 |
| sectorActivitySchedule | 不启用 | 1–16 个预设时段，与固定活动率互斥 |
| dwellSeconds | 0 | 0–120 秒，必须是 timeStepSeconds 的整数倍 |
| altitudeLayersM | 必填 | 1–8 个不同高度，必须在源无线图高度范围内 |
| gridResolutionM | 10 | 2–100 米，总空间网格最多 100,000 节点 |
| timeStepSeconds | 1 | 0.5–10 秒 |
| maxDurationSeconds | 120 | 1–600 秒，时间步长的正整数倍 |
| speedMps | 10 | 0.1–100，水平速度上限 |
| climbSpeedMps / descentSpeedMps | 3 / 3 | 0.1–10，上升/下降速度上限 |
| safetyMarginM | 2 | 0–100，建筑、禁飞区、场景边界及上下高度安全余量 |
| horizontalSeparationM / verticalSeparationM | 5 / 3 | 0.1–100，连续时间圆柱安全间隔 |
| minSinrDb | -8 | -50–100，硬性 SINR 下限（按选定的静态或时变场景检查） |
| communicationWeight | 0 | 0–100，弱于 5 dB 的额外时间代价权重；不会放宽硬下限 |
| maxCbsNodes | 80 | 1–200，高层冲突搜索预算 |
| maxLowLevelExpansions | 30000 | 1–100000，每次低层搜索预算；全任务累计最多 300000 次展开 |
| noFlyZones | [] | 最多 100 个圆柱，各含 xM/yM/radiusM，可选 minAltitudeM/maxAltitudeM |

未知参数明确失败。例如 `loadAware` 或自动共享基地调度不是当前接口支持的功能。巡检点分配只通过明确的 `unassignedWaypoints` 契约启用。

## 时间与无线语义

| 事项 | 当前规则 |
|---|---|
| 共同时间轴 | 所有 UAV 从 t=0 起就在场；可搜索等待动作 |
| 到达终点 | 持续占用到 maxDurationSeconds，不能通过“到达即消失”规避冲突 |
| 共用基地 | 多架起点或终点违反安全间隔时明确拒绝；尚无停机坪/地面停放/起降时间窗模型 |
| 机间冲突 | 分段匀速轨迹的解析连续时间判定，覆盖航点之间、停留和到达后的占用；相切也按冲突处理 |
| 建筑/禁飞区 | 检查线段穿过三维棱柱/圆柱的整个有效高度区间，不只检查端点 |
| 无线约束 | XY 按每个穿越的网格单元检查，垂直取相邻高度层的保守最小值；遇 null 或范围外直接不可行 |
| 建筑解释方式 | 自动继承源 RADIO_MAP 的 inputCoordinates/heightField/dbfEncoding，规划请求不能覆盖这些参数 |
| 搜索结果 | 仅返回通过最终审查的完整机群方案；预算不足、不可行或超时返回 FAILED，不生成假直线/部分计划 |
| 优化保证 | 有限网格、有限时间域与保守轨迹约束分支，不承诺全局最优或完备性；失败不等于物理世界绝对不可行 |

建筑解释方式继承可避免同一个建筑文件在无线计算和避障阶段被不同坐标系解释。更改基站角度、建筑或场景配置后，必须用新版本重新计算 Radio Map；不能把旧结果强行用于新版本。

## 查询与依赖保护

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | jobs/{id} | 状态、进度、失败信息 |
| GET | jobs/{id}/input | 原始 options、scene_id、scene_version、content_sha256、radio_job_id，不含 Worker 租约 |
| GET | jobs/{id}/result | 已完成结果 |
| POST | jobs/{id}/cancel | 持久化取消请求 |
| DELETE | jobs/{id} | 删除终态任务；仍被规划引用的 Radio Map 返回 409 |

以上均位于 `/airtwin/projects/{projectId}/` 下，均检查项目所有者。另一项目即使属于同一账号，也不能直接引用本项目 Radio Map。先删除依赖的 FLEET_PLAN，再删除源 RADIO_MAP，最后才可以删除场景历史。MySQL 外键在 API 重启之后仍保护依赖。

Worker 下载源结果使用单独机器密钥和当前任务有效租约；用户 token 不能调用该内部接口。没有新增公开文件路径或额外 Python 服务端口。

## 成功结果

| 字段 | 说明 |
|---|---|
| engine | 静态为 bounded-3d-time-cbs-static-radio-v1；时变为 bounded-3d-time-cbs-scheduled-radio-v1 |
| radioScenario / assignment | 选定的无线计划；自动分配顺序与估计时间（未启用时 assignment 为 null） |
| paths[].uavId / points / timesSeconds | UAV 及对应时刻的三维航点，包含必要等待 |
| paths[].waypointVisits | 顺序任务点、arrivalSeconds、departureSeconds、dwellSeconds |
| paths[].arrivalSeconds / minSinrDb | 最终到达时刻、保守网格模型下最小 SINR |
| cbsExpandedNodes / totalLowLevelExpandedNodes | 实际搜索规模 |
| continuousSeparationAuditPassed / geometryAndRadioAuditPassed | 最终审查标志 |
| radioJobId / radioSceneSha256 / sceneVersion | 可追溯的无线和场景输入 |
| settings / limitations | 归一化参数及模型边界 |

此阶段不含自动演化的业务负载、吞吐率调度、在线重规划、全局最优任务分配、地形、加速度/转弯半径或真实起降模型。结果是规划仿真，不是飞行授权。

## 航线回放中的重规划

从已完成的静态无线图巡检结果进入「航线重规划」。事件时刻对两类新增区域共同生效；可以同时添加多个圆柱形风险区和禁飞区，也可以不添加区域、只按原约束重规划。新增风险区和禁飞区均作为避让约束。原区域版本、无线图、既有区域和已完成巡检不变。

「导入区域 JSON」接受 `riskZones`、`noFlyZones` 或两者。每个区域至少提供 `radiusM` 和一组中心坐标：`LOCAL_ENU`（默认）使用 `xM` / `yM`，`WGS84` 使用 `longitude` / `latitude`。可选 `minAltitudeM` / `maxAltitudeM`，默认从 0 到场景最高高度。可参考 [五山校区组合示例](examples/五山校区-重规划组合区域.json)。该文件用于验证导入格式，实际是否有解取决于事件时刻、剩余航线及任务约束。

接口 `replanContext` 包含 `sourceJobId`、`eventTimeSeconds`、`eventKind`（`normal`、`risk`、`nofly`、`combined`）及本次分别追加的数量 `addedRiskZones`、`addedNoFlyZones`。旧版三字段格式仍支持正常续飞或单一区域事件。新增区域应附在继承列表末尾，Excel 的「重规划事件」工作表仅列出本次新增区域。

## 启动与验证

```powershell
cd D:\Codexroject\AirTwin\AirTwin_Next
.\scripts\start-radio.ps1
.\scripts\smoke-auth.ps1 -RadioTest -FleetTest -RestartApi
```

专用空闲开发部署还可加 `-FleetLightweightTest`，它会暂时切换到轻量模式，验证 Radio Map 复用后恢复无线模式。不得在有他人任务运行的生产部署执行切换测试。

能力接口提供 `staticRadioMultiUavPlanning`、`orderedWaypointPlanning`、`fixedSectorActivityPlanning`、`scheduledSectorActivityPlanning` 和 `boundedWaypointAssignment`；`dynamicLoadAwarePlanning=false`，旧的完整平台能力标记 `trajectoryPlanning` 仍为 false，前端应依据所需子功能判断。
