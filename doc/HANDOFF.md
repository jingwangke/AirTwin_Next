# AirTwin Next 安装部署与示例操作手册

本文适用于 Windows 本地部署，涵盖源码下载、环境安装、服务启动、账号登录、五山校区场景导入及示例计算。源码包含 Vue 前端、Java API 和 Python 计算服务。仿真场景原件、广州背景瓦片及任务示例由独立资料包提供。

## 1. 安装环境

安装 Git、PowerShell 7、Node.js 和 Docker Desktop。推荐使用 Node.js 24 LTS；使用 Node.js 22 时，版本须为 22.12 或更高。Docker Desktop 使用 WSL 2 后端及 Linux 容器。Java、Maven、Python、MySQL 和 Redis 由 Docker 提供，不需要在 Windows 中另行安装。

在 Windows 终端执行下列命令，已安装的项目可跳过：

```powershell
winget install --id Git.Git --exact
winget install --id Microsoft.PowerShell --exact
winget install --id OpenJS.NodeJS.LTS --exact
winget install --id Docker.DockerDesktop --exact
```

若无法使用 WinGet，可使用官方安装程序：[Git for Windows](https://git-scm.com/download/win)、[PowerShell](https://learn.microsoft.com/powershell/scripting/install/installing-powershell-on-windows)、[Node.js](https://nodejs.org/en/download)、[Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/)。如果 Docker Desktop 提示缺少 WSL 或需要更新，使用管理员终端执行相应命令，按提示重启：

```powershell
# 未安装 WSL 时执行
wsl --install --no-distribution

# WSL 已安装但需要更新时执行
wsl --update
```

启动 Docker Desktop，待引擎就绪后重新打开 PowerShell 7，检查：

```powershell
git --version
$PSVersionTable.PSVersion
node --version
npm.cmd --version
docker compose version
docker info --format '{{.OSType}}'
```

最后一条应返回 `linux`。首次安装需要联网下载镜像及依赖。宿主机应预留端口 `5173` 和 `18080`；无线 Worker 容器内存上限为 4 GiB，Docker 还需为 API、MySQL 和 Redis 留出内存。

## 2. 下载并解压

### 2.1 获取源码

在计划存放源码的目录执行：

```powershell
git clone https://github.com/jingwangke/AirTwin_Next.git
Set-Location AirTwin_Next
git rev-parse --short HEAD
```

如仓库为私有仓库，须先取得访问权限。如发布时指定标签或提交，应使用该版本。也可从 GitHub 下载对应版本的源码 ZIP，解压后进入包含 `compose.yml`、`scripts/` 和 `frontend/` 的目录。仅下载前端目录无法运行计算功能。

### 2.2 解压示例资料

获取 `AirTwin-Next-CityMap-Examples-v2.zip`。建议解压到源码仓库之外。以下命令假设 ZIP 保存在 Windows 下载目录：

```powershell
$data = Join-Path $HOME 'AirTwin-Example-Data'
Expand-Archive -LiteralPath (Join-Path $HOME 'Downloads\AirTwin-Next-CityMap-Examples-v2.zip') -DestinationPath $data
Get-ChildItem -LiteralPath $data
```

| 位置 | 内容 |
| --- | --- |
| 根目录 | 本手册 `HANDOFF.md`、校验清单 `SHA256SUMS.txt` |
| `01-地图与基站/` | 广州城市地图 ZIP 与五山校区原始基站 Excel |
| `02-任务示例/` | 完整巡检任务、独立巡检点、禁飞区和重规划区域 JSON |

## 3. 启动系统与登录

### 3.1 初始化并启动后端

在项目根目录运行：

```powershell
if (-not (Test-Path -LiteralPath '.env')) { .\scripts\init-env.ps1 }
docker compose config --quiet
.\scripts\start-radio.ps1
docker compose -f compose.yml -f compose.radio.yml ps
(Invoke-RestMethod http://127.0.0.1:18080/health/live).status
```

健康检查应返回 `up`。如服务仍在初始化，稍候重新运行最后一条。`start-radio.ps1` 启动 Java API、MySQL、Redis 和支持 Sionna 的无线计算 Worker。仅启动基础 Compose 模式不能生成新的无线图。

`init-env.ps1` 为当前环境生成独立凭据，只在首次安装时执行。不得覆盖已有 `.env`，否则配置可能与已有数据库卷的密码不一致。

### 3.2 安装前端依赖并启动

另开一个 PowerShell 7 窗口，从项目根目录执行：

```powershell
Set-Location frontend
npm.cmd ci
npm.cmd run dev
```

浏览器打开 **`http://localhost:5173/`**，前端会将 API 请求代理至 `127.0.0.1:18080`。`18080` 为后端端口，不提供登录页面。使用工作台期间保持前端终端运行。

### 3.3 首次登录

| 项目 | 使用的值 |
| --- | --- |
| 账号 | `airtwin` |
| 密码 | 项目根目录 `.env` 中 `BOOTSTRAP_ADMIN_PASSWORD` 的完整值。可在根目录执行 `notepad .env` 查看。 |
| 验证码 | 输入图片中的算术结果；可点击图片更换验证码。 |

初始密码在首次启动时写入数据库，后续启动不会覆盖已修改的密码。源码与示例包不包含统一明文密码。不要向 GitHub 提交 `.env`、密码或登录令牌。

## 4. 导入广州地图并选择仿真区域

`01-地图与基站/` 中提供以下文件：

| 文件 | 用途 |
| --- | --- |
| `AirTwin-Guangzhou-City-Map.zip` | 城市地图包，含五山校区仿真建筑原件、广州五山周边的 30 个背景瓦片及完整坐标信息。直接上传 ZIP，不需解压或复制瓦片。 |
| `五山校区_7站21扇区_基准工参.xlsx` | 五山校区原始基站工参，7 个基站、21 个扇区。仅作为基站数据导入。 |

1. 登录后创建或选择项目，选择左栏「导入地图 / 选择区域」。
2. 在「城市地图」点击「选择并导入地图」，选择 `AirTwin-Guangzhou-City-Map.zip`。选中文件后自动上传，导入成功后中间显示整张地图，不需要先设置仿真区域或基站。已导入的地图可在「项目地图」直接选用。
3. 「范围来源」默认是 **整张地图**。可点击「在地图上框选」后在三维地图上拖出矩形，或选择「导入范围」上传 WGS84 矩形 JSON/GeoJSON（[范围示例](examples/广州-仿真范围示例.json)）。截图中的五山校区是可选预设，并非必选项。
4. 点击「保存仿真区域」即可保存；基站文件可留空，之后可从「场景数据 → 导入基站」补充。没有基站也可运行区域数据校验；无线覆盖、多机航迹规划需先导入区域内的基站。
5. 若要使用资料包里的五山校区基站、巡检点和禁飞区示例，在「地图包预设」选择 **五山校区**，可同时导入原始基站 XLSX。保存后范围约 **2471 × 3071 m**，应显示 **7 个基站**。

如果已有五山校区且需要保留当前基站，勾选「更新当前区域，保留历史计算」，选择同一仿真区域，基站文件可留空。当原点及范围一致时会沿用当前参数并保存为新版本；旧版本及已有计算结果不覆盖。历史结果仍按其场景版本展示，新版本需重新计算。

### 4.1 导入完整广州白模（可选）

如果已有原 AirTwin 的 `web/public/models/guangzhou_exact`，可把目录内的 `manifest.json`、`overview.bin` 和整个 `tiles/` 打成一个 ZIP，通过同一个「城市地图包」入口上传；不用逐个上传瓦片。全景地图 ZIP 上限 **350 MB**，其他 AirTwin 导入文件仍保持 **5 MB**。全景原件不包含在五山示例包内。

导入后先显示全市总览。要仿真，在地图上框选或导入具体区域，保存后配置基站并提交计算。系统只向计算服务发送相交瓦片；如果选区建筑数据超过计算预算，需要缩小范围。全景能浏览不等于整座城市能作为一次无线覆盖或航迹规划任务计算。

## 5. 地图范围、坐标及兼容性

- 地图使用 WGS84 经纬度，通过所选区域的原点转换为东、北、高方向的局部米制坐标。五山校区保留原有原点和范围，现有巡检点、禁飞区及基站工参与之兼容。
- 本地图包仅覆盖五山周边，非广州全市。整图或自定义范围的建筑由瓦片 LoD1 屋顶提取并裁切；未覆盖的地带不能据此判断没有障碍。整图尺度计算受网格和建筑数量限制，可适当增大网格间距或缩小范围。
- 范围文件接受 `{"bbox":[西经度,南纬度,东经度,北纬度]}`（实际填十进制度数）或四条边平行经纬线的矩形 GeoJSON。宽、长各至少 10 米，且范围需在地图包覆盖内。自定义区域的坐标原点不同，不应直接复用为五山预设准备的局部坐标文件。
- 新建的城市地图场景不依赖前端静态瓦片目录。历史场景仍兼容独立 GeoJSON 和先前的静态背景缓存，地图包不会自动改写旧场景。
- 背景来源为 [GlobalBuildingAtlas](https://github.com/zhu-xlab/GlobalBuildingAtlas)，许可信息见地图 ZIP 内的 `NOTICE.md`。原始基站工参与地图数据仅应在获准的范围内分发。

导入城市地图选区时，或在当前区域的「场景数据 → 基站数据」中，点击「地图点选新增」可在地图上连续添加多个基站，点完后点击「完成点选」。每个基站的局部 X/Y 坐标、高度，以及方向性扇区的方位角、机械下倾角和电子下倾角都可单独修改；待保存基站也可单独移除。导入时随仿真区域一并保存。编辑已保存区域时，保存生成新的区域版本，不修改旧版本及其计算结果；点击地图上已有的基站可直接打开对应编辑项。

## 6. 运行仿真示例

### 6.1 无线覆盖

选择「新建计算 → 无线覆盖」。初次验证可设置高度 **100 m**、网格 **25 m**。提交后在「计算记录」查看进度；完成后打开结果，检查热力图、高度和图层显示。

航迹规划仅复用与当前场景版本、网格及所需高度匹配的无线图。缺少匹配结果时，系统会先计算无线图。单层测试结果不能代替多高度规划所需的全部图层。

### 6.2 多机巡检

`02-任务示例/` 内各文件的入口及用途如下：

| 文件 | 导入入口 | 用途 |
| --- | --- | --- |
| `五山校区-五机十五点巡检.json` | 新建计算 → 多机航迹规划 → 任务分配 → 导入完整任务 | 导入基地、5 架无人机和 15 个巡检点。 |
| `巡检点独立导入模板.json` | 多机航迹规划 → 任务分配 → 导入巡检点 | 仅导入 15 个巡检点；机队和基地方式在界面中配置。 |
| `五山校区-3个禁飞区.json` | 多机航迹规划 → 禁飞区 → 导入禁飞区 | 导入 3 个圆柱禁飞区，可与独立巡检点模板配合。 |
| `五山校区-重规划组合区域.json` | 已完成的航线 → 航线重规划 → 导入区域 JSON | 回放时新增 1 个风险区和 1 个临时禁飞区。 |

**方式 A：完整任务。** 导入五机十五点文件，核对基地和巡检点，选择「自动分配与排序」或「使用文件内分配」后提交。此任务使用 60、80、100、120 m 无线图层，不能以单层 100 m 结果代替。

**方式 B：分项导入。** 导入独立巡检点模板。在「机队设置」选择 **5 架**和 **自动选择基地**；在「飞行参数」设置高度 **100 m** 和规划网格 **25 m**。需要演示避让时，在「禁飞区」另行导入 3 区示例。选择「分配并规划航迹」，无需逐架填写起落坐标。

两种方式使用不同的点集，同一次计算只选一种。可行航线取决于场景版本、建筑、禁飞区、通信门限和搜索预算。计算失败时应查阅任务日志，不应直接放宽安全约束。

### 6.3 回放与重规划

1. 打开已完成的航线记录，选择「三维回放」。通过底部时间轴和播放按钮查看航迹，通过「结果摘要」查看机队状态及任务分配。
2. 开启航线结果的「热力图」，选择高度、指标和形态，可同时查看轨迹与规划所用的无线图。
3. 测试重规划时，将回放时间停在仍有未完成巡检点的时刻。选择「航线重规划 → 导入区域 JSON」，导入组合区域文件。确认新增区域没有覆盖当前无人机位置或必到点后提交。文件成功导入不代表任意时刻均能生成可行航线。

## 7. 服务管理及故障排查

在项目根目录运行：

```powershell
# 镜像已构建、源码未变更时启动
.\scripts\start-radio.ps1 -SkipBuild

# 查看运行状态及日志
docker compose -f compose.yml -f compose.radio.yml ps
docker compose -f compose.yml -f compose.radio.yml logs --tail 80 api worker

# 停止服务，保留数据库和计算结果
docker compose -f compose.yml -f compose.radio.yml stop
```

前端按 `Ctrl+C` 停止；再次启动时在 `frontend/` 中运行 `npm.cmd run dev`。前端依赖变更后重新执行 `npm.cmd ci`。后端代码变更后按第 3.1 节重建。不要通过 `docker compose down -v` 排查故障，该参数会删除持久卷。

| 现象 | 检查项 |
| --- | --- |
| 无法访问系统 | Vite 是否运行；5173 是否被占用；是否访问 `http://localhost:5173/`。 |
| 验证码未显示 | 确认健康接口返回 `up`，API 与 Redis 均在运行。 |
| 密码不匹配 | 新装使用本机初始密码；恢复快照使用源环境对应密码。 |
| 无线计算无法启动 | 检查是否启用无线模式、Worker 日志和 Docker 可用内存。 |
| 外围建筑未显示 | 确认当前场景关联城市地图 ZIP；历史场景则需检查旧版静态瓦片目录。 |
| 计算记录为空 | 新装不会带入历史结果，应提交示例计算或恢复已有快照。 |

## 附录：按原样恢复现有场景和历史结果

资料包用于导入并重新计算，**不含已有航迹、热力图、场景版本历史或数据库账号**。如需打开源环境已有结果，应另行获得数据库 `.sql` 与匹配的 `.sql.json` 清单。源环境可在无任务和数据库迁移运行时执行 `pwsh -File .\scripts\backup-db.ps1` 生成。备份含业务数据和账号哈希，须通过获准的加密渠道单独传输。

恢复只能在全新的独立 Docker Compose 项目中进行。先执行 `.\scripts\init-env.ps1` 创建本机 `.env`（已存在则跳过），不要启动目标 API，确保默认端口 18080 空闲。替换备份路径，确认 SQL 来自可信来源，再从项目根目录执行：

```powershell
$backup = (Resolve-Path -LiteralPath 'C:\AirTwin-Backup\airtwin-snapshot.sql').Path
$manifest = Get-Content -LiteralPath ($backup + '.json') -Raw | ConvertFrom-Json
if ($manifest.formatVersion -ne 2 -or $manifest.database -ne 'airtwin' -or
    (Get-FileHash -LiteralPath $backup -Algorithm SHA256).Hash -ne $manifest.sha256 -or
    (Get-Item -LiteralPath $backup).Length -ne $manifest.bytes) {
    throw '备份文件与清单不匹配。'
}
$project = 'airtwin-handoff'
$containers = docker ps -aq --filter "label=com.docker.compose.project=$project"
if ($LASTEXITCODE -ne 0) { throw '无法查询 Docker 容器。' }
$volumes = docker volume ls -q --filter "label=com.docker.compose.project=$project"
if ($LASTEXITCODE -ne 0) { throw '无法查询 Docker 数据卷。' }
if ($containers -or $volumes) { throw '目标环境已存在，不允许覆盖。' }

docker compose -p $project -f compose.yml up -d --wait --wait-timeout 180 mysql redis
if ($LASTEXITCODE -ne 0) { throw '目标 MySQL / Redis 未就绪。' }

. .\scripts\database-stream.ps1
$restoreArgs = @('compose','-p',$project,'-f','compose.yml','exec','-T','mysql','sh','-c',
    'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -u root --binary-mode=1 airtwin')
Invoke-DatabaseStream -Arguments $restoreArgs -InputPath $backup

docker compose -p $project -f compose.yml build worker
if ($LASTEXITCODE -ne 0) { throw '基础 Worker 构建失败。' }
docker compose -p $project -f compose.yml -f compose.radio.yml up -d --build
if ($LASTEXITCODE -ne 0) { throw '恢复后的后端启动失败。' }
```

恢复后按第 3.2 节启动前端。城市地图资产会随数据库快照恢复；旧版静态背景不在数据库快照中。使用 `admin` 及快照对应的原密码登录；本机生成的初始密码不会覆盖快照账号。后续管理该环境时，应始终指定 `-p airtwin-handoff -f compose.yml -f compose.radio.yml`。临时恢复演练脚本 `test-fresh-install.ps1 -BackupPath ...` 在结束时会清理其测试环境，不用于保留工作台数据。
