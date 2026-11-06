# 页面与按钮行为映射

> 给 Codex 的实现清单。`✅ 已实现`、`⏳ 待实现`、`⛔ 暂不实现` 三种状态。
> 所有“按钮”必须是真正的 `<button>`；顶部流程步骤是状态指示，不是按钮。

## 0. 页面 / 路由

| 路由 | 页面 | 状态 | 说明 |
|---|---|---|---|
| `/` | 重定向 | ✅ | 跳到 `/projects/wushan/simulations/R-0248` |
| `/projects/:projectId/simulations/:runId` | 仿真工作台 | ✅ | 本期核心页面 |
| `/projects/:projectId/scenes` | 场景配置 | ⏳ | 场景 / 建筑 / 3D Tiles / 版本 |
| `/projects/:projectId/base-stations` | 基站配置 | ⏳ | 基站列表 / 地图选点 / 参数 |
| `/projects/:projectId/missions` | 任务配置 | ⏳ | 航点 / 禁飞区 / 自动规划 |
| `/projects/:projectId/results/:runId` | 结果 / 报告 | ⏳ | 运行结果、导出、对比 |
| `/projects/:projectId/settings` | 项目设置 | ⏳ | 数据源、成员、配额、审计 |
| `*` | 404 / 重定向 | ✅ | 当前重定向到主工作台 |

## 1. 顶栏 TopBar

| 控件 | selector | 行为 | API / 状态 | 状态 |
|---|---|---|---|---|
| Logo | `.brand` | 点击回项目首页 | `navigate('/')` | ⏳ |
| 项目切换 | `.project-switch` | 打开项目选择器；切换后更新 URL 的 `projectId` | `GET /projects` | ⏳（当前 toast） |
| 面包屑 | `.crumb` | 当前 run 详情；点击可回仿真列表 | `navigate` | ⏳ |
| 全局搜索 | `.search` / `⌘K` | 打开命令面板 | 本地过滤 / 后端搜索 | ✅ |
| 开发环境 | `.env-chip` | 只读 badge | — | ✅ |
| 帮助 | `aria-label="帮助"` | 打开快捷键 / 文档抽屉 | — | ✅（toast） |
| 通知 | `aria-label="通知"` | 打开通知抽屉，标记已读 | `GET /notifications` | ⏳（当前 toast） |
| 头像 | `.avatar` | 账户菜单：设置 / 退出 | `POST /auth/logout` | ⏳（当前 toast） |

## 2. 流程条 WorkflowBar

| 控件 | selector | 行为 | 状态 |
|---|---|---|---|
| 场景 | `.step` 第 1 项 | 流程指示；完成后可导航到 `/scenes` | ⏳ 可点击 |
| 基站 | `.step` 第 2 项 | 导航到 `/base-stations` | ⏳ 可点击 |
| 任务 | `.step` 第 3 项 | 导航到 `/missions` | ⏳ 可点击 |
| 仿真 | `.step.on` | 当前页，不导航 | ✅ 非按钮 |
| 结果 | `.step.disabled` | 运行完成后解锁 `/results/:runId` | ⏳ |
| 运行选择 | `.run-select` | 打开运行历史 / 切换 run | ✅ 打开历史 |
| 历史运行 | `.wf-link` | 打开运行历史 modal | ✅ |
| 自动保存 | `.autosave` | 只读状态；未来显示保存时间 | ✅ 只读 |
| **运行仿真** | `.btn-run-top` | 打开运行确认 modal；确认后创建 run | ✅ 主操作 |

**关键约定**：顶部“仿真”不是执行按钮。执行按钮必须用 filled 主色样式，并且文案包含“运行”。

## 3. 左侧栏 Sidebar

| 控件 | selector | 行为 | API / 状态 | 状态 |
|---|---|---|---|---|
| 搜索资源 | `.side-tools button[aria-label="搜索资源"]` | 打开命令面板 | — | ✅ |
| 新建资源 | `aria-label="新建资源"` | 打开新建菜单：场景 / 基站 / 任务 | `POST /assets` | ⏳（toast） |
| 五山校区 | `.tree-root` | 选中场景，右侧对象属性 | 本地 selectedObject | ✅ |
| 建筑 | `.tree-item` | 选中建筑图层 / 场景对象 | `GET /scenes/:id/buildings` | ✅（mock） |
| 基站 | `.tree-item` | 选中 BS-03，右侧对象属性 | `GET /assets/:id` | ✅（mock） |
| 无人机 | `.tree-item` | 选中 UAV-02，右侧对象属性 | `GET /assets/:id` | ✅（mock） |
| 任务 | `.tree-item` | 选中 A-03，右侧对象属性 | `GET /missions/:id` | ✅（mock） |
| 禁飞区 | `.tree-item` | 选中 NFZ-01，右侧对象属性 | `GET /nfz/:id` | ✅（mock） |
| 仿真运行 | `.tree-item` | 打开运行历史 | `GET /runs` | ✅ |
| 运行队列卡片 | `.queue-card` | 当前 run 不动作；其他打开历史 / run | `GET /runs/:id` | ✅ |
| 全部 12 | `.section-link` | 打开运行历史 | `GET /runs` | ✅ |
| GPU / CPU / 存储 | `.resource-row` | 只读；未来打开资源详情 | `GET /system/resources` | ⏳ |
| 数据源 | `.side-foot-item` | 只读 | — | ✅ |
| 设置 | `.button-link` | 打开 `/settings` | — | ⏳（toast） |

## 4. 地图 MapPanel

| 控件 | selector | 行为 | 状态 |
|---|---|---|---|
| 建筑 | `.layer-chip` 1 | 显示 / 隐藏建筑 | ✅ |
| 覆盖 | `.layer-chip` 2 | 显示 / 隐藏 RSRP 覆盖 | ✅ |
| 链路 | `.layer-chip` 3 | 显示 / 隐藏 UAV 服务链路 | ✅ |
| 禁飞区 | `.layer-chip` 4 | 显示 / 隐藏 NFZ | ✅ |
| 航线 | `.layer-chip` 5 | 显示 / 隐藏 A-03 航线 | ✅ |
| 3D | `.seg.on` | 当前 3D 视图 | ✅ |
| 2D | `.seg` 第 2 个 | 切换 Cesium 2D / MapLibre | ⏳（toast） |
| 测量 | `.tool-btn[aria-label="测量"]` | 测距 / 测面 | ⛔ 等待地图 SDK |
| 指北 | `aria-label="指北"` | 重置相机朝向 | ⛔ 等待地图 SDK |
| 定位当前 UAV | `aria-label="定位到当前 UAV"` | Cesium `flyTo(uav)` | ✅（toast，待接 Cesium） |
| 适配全图 | `aria-label="适配全图"` | Cesium `flyTo(campus)` | ✅（toast，待接 Cesium） |
| UAV 标记 | `g[role="button"]` | 选中 UAV + 右侧对象属性 + 弹卡 | ✅ |
| UAV 弹卡 | `.uav-pop` | 显示高度 / 速度 / 电量 / SINR；后续“跟随” | ✅ |
| 图例 / 比例尺 | `.map-legend` / `.map-scale` | 只读 | ✅ |
| 空白点击 | map background | 清除选中 / 关闭弹卡 | ⏳ |
| 建筑 hover | Cesium entity | tooltip / 高亮 | ⏳ |

## 5. 结果区 ResultsPanel

| 控件 | selector | 行为 | API / 状态 | 状态 |
|---|---|---|---|---|
| 取消运行 | `.btn-cancel` | 打开取消确认；确认后 `cancel` | `POST /runs/:id/cancel` | ✅ |
| 覆盖统计 | `.rtab` 1 | 切换覆盖率表 | `GET /runs/:id/coverage` | ✅ |
| 链路明细 | `.rtab` 2 | 切换链路表 | `GET /runs/:id/links` | ✅ |
| 事件 | `.rtab` 3 | 切换事件列表 | `GET /runs/:id/events` | ✅ |
| 运行日志 | `.rtab` 4 | 切换日志控制台 | `GET /runs/:id/logs` | ✅ |
| 导出 CSV | `.tab-action` 1 | 导出当前 tab 数据 | 前端 Blob / 后端导出 | ✅ |
| 对比运行 | `.tab-action` 2 | 打开对比 modal | `GET /runs/:id/compare?baseline=` | ✅ |
| AI 查看依据 | `.ai-link` 1 | 打开证据 modal | `GET /ai/suggestions/:id/evidence` | ✅ |
| AI 应用并重跑 | `.ai-link.strong` | 打开 AI 确认 modal | `POST /ai/suggestions/:id/apply` | ✅ |
| 覆盖率行 | `tbody tr` | 选中区域 → 地图高亮 / 筛选链路 | 本地 state | ⏳ |
| 事件行 | `.event-row` | 跳转地图 / 时间轴 | 本地 state | ⏳ |
| 日志行 | `.log-row` | 复制 / 下载日志 | 前端 | ⏳ |
| 表头 | `th` | 排序 / 筛选 | TanStack Table | ⏳ |
| 表格底部 | `.table-foot` | 只读统计 | — | ✅ |

## 6. 右侧检查器 InspectorPanel

### 6.1 运行参数 tab

| 控件 | selector | 行为 | 状态 |
|---|---|---|---|
| 运行参数 | `.itab` 1 | 显示参数 / 校验 / 对比 / 输出 | ✅ |
| 对象属性 | `.itab` 2 | 显示当前选中对象 | ✅ |
| AI 辅助 | `.itab` 3 | 显示 AI 建议 | ✅ |
| 场景版本 | `.field` 1 | 只读 + 锁定 | ✅ |
| 频段 / 带宽 | `.field` 2 | 只读；未来可编辑 | ✅ |
| 传播模型 | `.field` 3 | 只读；未来可编辑 | ✅ |
| 栅格精度 | `.field` 4 | 只读；未来可编辑 | ✅ |
| 仿真边界 | `.field` 5 | 只读；未来打开边界编辑器 | ✅ |
| 参与资源 | `.asset` 4 个 | 打开资源选择 / 对象属性 | ⏳ |
| 参数校验 | `.check` | 只读；点击展开校验详情 | ⏳ |
| 变更对比 | `.diff-card` | 打开对比 modal | ✅ |
| 预计输出 | `.output` | 下载 artifact / 预览 | ⏳ |
| 运行日志 | `.logbox` | 打开完整日志 tab | ⏳ |
| 保存配置 | `.btn.secondary` | `saveConfiguration()` + toast | ✅ |
| **运行新仿真** | `.btn.primary` | 打开运行确认 modal | ✅ |

### 6.2 对象属性 tab

| 控件 | selector | 行为 | 状态 |
|---|---|---|---|
| 返回参数 | `.btn.secondary` | 切回 params tab | ✅ |
| 编辑对象 | `.btn.primary` | `PATCH /assets/:id`；UAV / BS / Mission 不同表单 | ⏳（toast） |
| 在地图中定位 | `.inline-action` | Cesium `flyTo` 选中对象 | ✅（toast） |

### 6.3 AI 辅助 tab

| 控件 | selector | 行为 | 状态 |
|---|---|---|---|
| 查看依据 | `.btn.secondary` | 打开 evidence modal | ✅ |
| 应用并重跑 | `.btn.primary` | 打开 AI 确认 modal | ✅ |
| 生成解释 | `.ai-prompt-box .inline-action` | `POST /ai/chat`，流式返回解释 | ⏳（toast） |
| 追问输入 | `textarea` | 输入自然语言问题 | ✅ UI |

## 7. 弹窗与反馈

| 弹窗 | selector | 按钮 / 行为 | 状态 |
|---|---|---|---|
| 运行确认 | `.modal` + `data-modal="run"` | 取消 / 确认运行 / X / Esc / 点遮罩 | ✅ |
| 取消确认 | `data-modal="cancel"` | 继续运行 / 取消运行 | ✅ |
| 运行历史 | `data-modal="history"` | 筛选 / 打开 run / X / Esc | ✅ |
| 运行对比 | `data-modal="compare"` | 只读表格 / X / Esc | ✅ |
| AI 确认 | `data-modal="ai"` | 取消 / 应用并重跑 | ✅ |
| AI 依据 | `data-modal="evidence"` | 关闭 / 应用建议 | ✅ |
| 命令面板 | `.command-palette` | 搜索 / 回车执行 / Esc | ✅ |
| Toast | `.toast` | 关闭 / 3.2s 自动消失 | ✅ |

## 8. 待补页面与按钮

### `/scenes` 场景配置

| 按钮 | 行为 | API |
|---|---|---|
| 导入建筑文件 | 上传 GeoJSON / OSM / LAS / OSGB | `POST /scenes/:id/assets` |
| 生成 3D Tiles | 触发瓦片任务，进度 SSE | `POST /scenes/:id/tiles` |
| 场景框选 / 边界编辑 | 打开边界编辑器，保存 195 点边界 | `PATCH /scenes/:id/boundary` |
| 版本锁定 | 锁定当前场景版本，禁止修改 | `POST /scenes/:id/lock` |
| 切换场景 | 场景列表 | `GET /scenes` |

### `/base-stations` 基站配置

| 按钮 | 行为 | API |
|---|---|---|
| 新增基站 | 地图选点 + 参数表单 | `POST /base-stations` |
| 编辑 | 功率 / 频段 / 天线 / 方位角 | `PATCH /base-stations/:id` |
| 删除 | 软删除 / 二次确认 | `DELETE /base-stations/:id` |
| 批量导入 | CSV / GeoJSON | `POST /base-stations/import` |
| 校验坐标 | 坐标系 / 重复点 / 边界 | `POST /base-stations/validate` |

### `/missions` 任务配置

| 按钮 | 行为 | API |
|---|---|---|
| 新建任务 | 选择 UAV + 航点 | `POST /missions` |
| 添加航点 | 地图点击 / 坐标输入 | `PATCH /missions/:id` |
| 自动规划 | A* / OR-Tools 生成航线 | `POST /missions/:id/plan` |
| 禁飞区校验 | 检查航线冲突 | `POST /missions/:id/validate` |
| 保存并运行 | 创建仿真 run | `POST /simulations` |

### `/results/:runId` 结果页

| 按钮 | 行为 | API |
|---|---|---|
| 导出报告 | PDF / CSV / GeoJSON | `GET /runs/:id/report` |
| 下载覆盖 | COG / PMTiles | `GET /runs/:id/coverage` |
| 对比运行 | 选择 baseline | `GET /runs/:id/compare` |
| 以此配置重跑 | 创建新 run | `POST /simulations` |
| 返回工作台 | `/simulations/:runId` | — |

## 9. API 对照表

| 前端动作 | 方法 + 路径 | 返回 |
|---|---|---|
| 加载工作台 | `GET /api/v1/projects/:projectId/simulations/:runId` | `ConsoleData` |
| 运行历史 | `GET /api/v1/projects/:projectId/runs?cursor=` | `RunHistoryPage` |
| 运行仿真 | `POST /api/v1/projects/:projectId/simulations` | `202 { run_id }` |
| 取消运行 | `POST /api/v1/runs/:runId/cancel` | `202` |
| 保存配置 | `POST /api/v1/projects/:projectId/configs` | `{ saved_at }` |
| 覆盖率 | `GET /api/v1/runs/:runId/coverage` | COG / PMTiles / GeoJSON |
| 链路明细 | `GET /api/v1/runs/:runId/links` | `LinkRow[]` |
| 事件 | `GET /api/v1/runs/:runId/events` | `EventItem[]` |
| 日志 | `GET /api/v1/runs/:runId/logs` | `LogItem[]` |
| 对比运行 | `GET /api/v1/runs/:runId/compare?baseline=:id` | `CompareRow[]` |
| AI 依据 | `GET /api/v1/ai/suggestions/:id/evidence` | `Evidence` |
| 应用 AI 建议 | `POST /api/v1/ai/suggestions/:id/apply` | `202 { run_id }` |
| 下载产物 | `GET /api/v1/runs/:runId/artifacts/:id/download` | signed URL |
| 实时进度 | `GET /api/v1/runs/:runId/events` (SSE) | `progress` / `phase` / `log` |
| 实时遥测 | `WS /api/v1/ws/telemetry?runId=` | UAV telemetry |

## 10. 验收清单

- [ ] 顶部“运行仿真”可打开确认弹窗，确认后出现 queued 状态和 toast。
- [ ] 结果区“取消运行”可打开确认弹窗，确认后状态变 canceled。
- [ ] 五个图层 chip 都能开 / 关，并有 `aria-pressed`。
- [ ] 四个结果 tab 都有内容，空数据时有 empty state。
- [ ] 导出 CSV 下载的是当前 tab 的数据。
- [ ] 运行历史 / 对比 / AI 依据 / 命令面板均可 Esc 关闭。
- [ ] 对象 tab 切换后显示当前选中对象，返回参数不丢状态。
- [ ] 1440×900 下不出现布局断裂；1800×1120 与设计稿一致。
- [ ] `pnpm typecheck && pnpm build` 通过。
- [ ] 无未捕获 console error。
