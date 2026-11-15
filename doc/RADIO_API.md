# Phase 3b：可选 Sionna Radio Map 后端

> 后续 Phase 4 可将已完成的 RADIO_MAP 作为 FLEET_PLAN 的不可变依赖，用于多机时序规划与有序巡检，详见 FLEET_API.md。旧 trajectoryPlanning 标记仍表示完整原平台闭环能力，不代表新增子功能不可用。

本阶段在 AirTwin_Next 中接入原平台同版 Sionna RT 2.0.1，不导入原 pipeline 的全局路径、活动 Excel、共享输出目录或旧 Radio Map 缓存。每次计算只读任务固定的场景版本和关联建筑文件，在一次性子进程及临时目录中执行。

## 启动

在 PowerShell 中执行（需要已运行 Docker Desktop，并完成新项目 `.env` 初始化）：

```powershell
cd D:\Codexroject\AirTwin\AirTwin_Next
.\scripts\start-radio.ps1
```

脚本先构建轻量基础 Worker，再构建带 LLVM、libatomic、Mitsuba、DrJit、Sionna RT 的可选镜像，最后使用 `compose.yml + compose.radio.yml` 启动。Python 子进程地址空间上限 3 GiB，无线 Worker 容器上限 4 GiB；Docker Desktop 应为 Java、MySQL 和 Worker 留足额外内存。仅 API 映射本机 18080；不新增 Python 公网端口。

已有镜像且无需更新代码可使用 `-SkipBuild`。恢复轻量模式：

```powershell
docker compose up -d --no-build api worker
```

不要使用 `down -v`，会删除专属数据库数据卷。启用/切换模式应在无运行任务时进行。不要混用旧平台的 Python 环境。

## 接口

先正常登录取得 Bearer token。`GET /airtwin/capabilities` 提供：

| 字段 | 含义 |
|---|---|
| radioMapEnabled | 管理员部署开关已启用 |
| radioWorkerOnline | 最近 30 秒内有声明无线能力的 Worker 领取/心跳 |
| radioMap | 开关启用且具备无线能力的 Worker 在线 |
| trajectoryPlanning | 仍为 false，完整通信约束多机规划未迁移 |

`POST /airtwin/projects/{projectId}/jobs`：

```json
{
  "sceneId": "已有场景ID",
  "sceneVersion": 2,
  "kind": "RADIO_MAP",
  "requestKey": "radio-v2-height15-80",
  "options": {
    "heightsM": [1.5, 80],
    "gridResolutionM": 10,
    "samplesPerTx": 20000,
    "maxDepth": 2,
    "seed": 41,
    "inputCoordinates": "LOCAL_ENU"
  }
}
```

`inputCoordinates` 仅控制建筑输入坐标，不改变基站局部东/北/上坐标。经纬度 GeoJSON 使用 `WGS84`。建筑文件沿用场景 `buildingAssetId`；无建筑时按平坦空场景计算并返回警告。

提交返回任务 ID，沿用普通任务状态、进度、取消和结果接口。开关未启用/无可用无线 Worker 时返回业务 `code:503`，不会假装成功。请同时检查 HTTP 状态和 JSON `code`，若依部分业务错误使用 HTTP 200 包装。

`GET /airtwin/projects/{projectId}/jobs/{jobId}/result` 返回 `data.result`：

| 字段 | 含义 |
|---|---|
| engine | sionna-rt-2.0.1-cpu |
| sceneId / sceneVersion / sceneSha256 | 实际输入快照来源 |
| layers[].heightM / shape | 高度及二维网格形状 |
| layers[].cellCenters | 按行展平、与数值一一对应的局部 `[x,y,z]` 坐标 |
| layers[].rssDbm | 最强扇区接收功率，单位 dBm；不是标准参考信号 RSRP |
| layers[].sinrDb | Sionna 对应服务扇区的 SINR，单位 dB |
| layers[].interferencePowerW | 同频非服务扇区接收功率之和，单位 W，不含热噪声。前端转换为 dBm；0 表示该仿真单元未采样到干扰，null 表示未知 |
| layers[].communicationRisk | 通信风险分级：0 低、1 中、2 高、null 未知，不是飞行安全等级 |
| radioLayerSchemaVersion / communicationRiskRule | 图层结果版本（5）和风险规则版本及门限 |
| layers[].samplingCoverage | 每个高度独立统计网格总数、室内外有效及缺样数、射线追踪总数、加密追回数及加密采样数 |
| layers[].sampleSource | 与网格一一对应：1 室外 Sionna、4 室内 Sionna、5 室外未求得、6 室内未求得。旧版的 0/2/3 只保留在历史记录中 |
| layers[].servingSector | sectors 数组的零起始下标 |
| sectors | 原发射功率、天线增益、方位角、机械/电子下倾及仿真补偿功率 |
| warnings / limitations | 场景缺失、近似模型及适用边界 |

`null` 表示 Sionna 未求得有效值。历史结果不回填。网格尺寸可能向上取整到整格，边界显示应依据实际 cellCenters 及场景范围裁剪。

任务对 `heightsM` 中的每个高度执行计算。建筑足迹和高度只用来区分室内、室外，不删除 Sionna 已求得的室内值；当前建筑模型不包含室内隔墙和楼层。每扇区首轮最多 100 万射线，按扇区数及高度数分摊整任务 800 万的首轮预算。额外 200 万射线预算允许低采样任务按需加密，每层最多一次；已有有效值不被替换，不将两轮功率相加。

RSS 热力图按原 AirTwin 的方式显示：未求得的网格使用至少两个有效邻格的均值补色，最多三轮；仍无邻格支持时使用当前色标下限。补色不写回结果、不进入导出、点查询、覆盖统计或航线规划。室外 RSS 达标率使用室外达门限数除以全部室外网格；有缺样时作为下限。室内样本单列，航线规划仍只使用有效室外样本。

风险规则 v1（演示默认）：RSS < -100 dBm 或 SINR < 0 dB 为高；否则 RSS < -90 dBm 或 SINR < 5 dB 为中；其余有效样本为低。正式验收前需确认门限。两种图层不依赖导出分扇区功率选项；历史结果缺字段时需要重新计算，快捷应用不会复用已完成的旧版结果。

## 当前支持范围与物理约定

| 项目 | 当前实现 |
|---|---|
| 尺寸限制 | 每任务 1–5 个不同高度，总计不超过 100,000 个网格；1–32 个扇区；保存分扇区功率时最多 1,000,000 个值 |
| 频率/带宽 | 同一任务全部扇区必须相同；不同频段混合明确报错 |
| 天线 | 全部为 OMNI 或全部为 SECTOR，且 txPorts 相同；不支持混合阵列 |
| OMNI | 本契约中为各向同性，不等同实际垂直偶极子；方位角/下倾必须为 0 |
| SECTOR | 使用原工程端口配置近似面板，支持 1/2/4/8/16/32/64T；不是厂家实测方向图 |
| 方位角 | 北为 0°，东为 90° |
| 机械下倾 | 旋转整个面板朝向，正角指向下方 |
| 电子下倾 | 单位范数阵列相位权重，正角为 RET 下倾；1 阵元不能实现非零 RET，明确拒绝 |
| 增益 | antennaGainDbi 解释为未扫描时面板峰值增益，通过零 dBi 阵元模型与阵列增益补偿实现；simulatorPowerDbm 是数值补偿值，不是原始设备功率 |
| 建筑 | 保留凹形、多多边形及中庭孔洞；封闭三角网格 |
| 材料 | 地面/建筑统一混凝土，无地形、树木、车辆、材料标定 |
| 传播 | 直达、镜面反射、折射；无漫反射/绕射，maxDepth 0–3 |
| 随机性 | 固定 seed；samplesPerTx 至少 1,000、最多 1,000,000，并受首轮任务总预算限制；稀疏采样可能存在空单元 |
| 生命周期 | 180 秒墙钟超时；取消/崩溃回收子进程组；30 秒租约及最多 3 次领取 |

无线能力 Worker 领取时显式声明能力，轻量 Worker 不会误领无线任务。该声明必须使用服务密钥，普通用户 token 不具备权限。此设计是任务隔离与资源控制，不是允许执行不可信用户代码的安全沙箱。

## 验证

### 可选分扇区功率（2026-10-28）

RADIO_MAP 的 options 可传 `includeSectorPower: true`，默认 false，旧请求不增加矩阵字段。
启用后每层新增 `sectorPowerW`：二维数组 `[扇区索引][网格索引]`，单位瓦；扇区顺序严格对应结果 `sectors`，网格顺序严格对应该层 `cellCenters`。例如 `sectorPowerW[1][3]` 为第二扇区在第四网格的接收功率。

总计最多 100,000 个扇区功率值（扇区数 × 各层网格数），超过时明确拒绝，需增大网格尺寸。原有 20,000 总网格限制及任务结果体积限制仍生效。非有限或负的求解结果拒绝输出。

零表示蒙特卡洛求解没有记录到接收功率，不保证物理上绝对无信号。该数据提供后续干扰/负载模型的输入基础，**并不代表已实现动态负载规划**；现有 sinrDb 和规划行为保持不变。

```powershell
.\scripts\smoke-auth.ps1 -RadioTest -RestartApi -RecoveryTest
docker compose -f compose.yml -f compose.radio.yml exec -T worker python -m unittest -v test_engine test_process_runner test_radio_scene test_radio_adapter test_radio_integration
```

RecoveryTest 只允许空闲开发部署，暂时停止 Worker，并真实等待多次 30 秒租约过期，可能耗时约 3 分钟。验证完成恢复 Worker，删除本次测试场景/任务，不清空数据卷。

原生依赖依据 [Sionna 官方安装说明](https://nvlabs.github.io/sionna/installation.html)：独立 Sionna RT 可运行于 CPU，DrJit CPU 后端需要 LLVM。当前选用原项目 2.0.1 以减少算法迁移时的版本变量，没有顺带升级无线引擎。
