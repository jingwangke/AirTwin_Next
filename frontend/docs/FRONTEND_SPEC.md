# AirTwin 前端技术栈与架构说明

## 1. 目标与范围

当前实现的是 **仿真工作台** 的第 4 步（仿真运行），也是整个产品最核心的页面：

> 场景资源 → 配置参数 → 运行仿真 → 查看覆盖 / 链路 / 事件 / 日志 → 对比 / AI 建议 → 复盘。

设计原则：

- **工具优先**：地图是工作区的一部分，不是全屏展示大屏。
- **数据优先**：覆盖率、RSRP、SINR、运行状态、配置差异必须可读、可查、可导出。
- **流程可见**：顶部 Stepper 表示当前上下文，不是操作按钮；真正的执行动作有明确按钮。
- **AI 辅助**：AI 以“建议条 / 标签页 / 确认弹窗”出现，不抢主视觉。
- **可复现**：run id、场景版本、config hash、artifact、日志都要有落点。

## 2. 技术栈

### 2.1 当前已落地

| 层 | 选型 | 用途 |
|---|---|---|
| 框架 | React 19 + TypeScript 5.9 | UI 与类型安全 |
| 构建 | Vite 7 | 开发 / 生产构建 |
| 路由 | React Router 7 | 页面路由、run id 参数 |
| 服务端状态 | TanStack Query 5 | 拉取 console data、启动/取消 mutation、缓存更新 |
| UI 状态 | Zustand 5 | 图层、当前 tab、选中 UAV、弹窗、toast |
| 图标 | Lucide React | 统一的线性图标 |
| 样式 | CSS variables + 单一 `styles.css` | 精确还原设计稿，不引入 Tailwind 的额外抽象 |
| 地图 | SVG mock（`SceneMap`） | 无 Cesium / 无后端时的可演示地图 |
| 数据 | `src/api/client.ts` mock adapter | 延迟、成功/失败、mutation 演示 |

### 2.2 生产环境建议加

| 层 | 建议 | 说明 |
|---|---|---|
| 真实地图 | CesiumJS + 3D Tiles | 替换 `SceneMap`，保留 `MapPanel` 外壳、图层、图例、UAV 弹卡 |
| API 类型 | `openapi-typescript` + `openapi-fetch` | 后端 FastAPI 生成 OpenAPI，前端生成 typed client，避免手写类型漂移 |
| 图表 | ECharts 或 uPlot | 运行对比、时序曲线；当前先用表格，避免装饰性图表 |
| 表格增强 | TanStack Table | 排序、筛选、列显隐、虚拟滚动（运行历史 / 链路明细变多后） |
| 开发 mock | MSW | 与真实 API 同契约的请求拦截 |
| 测试 | Vitest + Testing Library + Playwright | 单测、组件测试、E2E |
| 可观测 | Sentry + OpenTelemetry | 前端错误、API trace、run id 关联 |
| 代码质量 | ESLint + Prettier | 统一风格 |
| 2D 降级 | MapLibre GL | 低配设备 / 2D 规划模式 |

### 2.3 不建议一开始引入

- 不要为了“像大厂”上微前端、GraphQL、Kafka、K8s。
- 不要用 Three.js 自己写 GIS 渲染；地理坐标、3D Tiles、LOD 用 Cesium。
- 不要把整张地图做成一个巨大的 React 组件树；真实地图用命令式 Cesium adapter，React 只管理外壳和选中态。

## 3. 信息架构与路由

```text
/
└── projects/:projectId/simulations/:runId        当前实现：仿真工作台
    ├── /scenes                                   下一步：场景配置
    ├── /base-stations                            下一步：基站配置
    ├── /missions                                 下一步：任务配置
    ├── /results/:runId                           下一步：结果 / 报告页
    └── /settings                                 下一步：项目设置
```

当前实现只注册了：

- `/` → 重定向到 `/projects/wushan/simulations/R-0248`
- `/projects/:projectId/simulations/:runId`
- `*` → 重定向

**Stepper 说明**

顶部“场景 / 基站 / 任务 / 仿真 / 结果”是流程状态，不是执行按钮：

| 步骤 | 状态 | 是否可点击 | 行为 |
|---|---|---|---|
| 场景 | done | 下一步 | 回到 `/scenes` 修改场景 |
| 基站 | done | 下一步 | 回到 `/base-stations` |
| 任务 | done | 下一步 | 回到 `/missions` |
| 仿真 | active | 否（当前页） | 留在当前工作台 |
| 结果 | disabled | 运行完成后 | 进入 `/results/:runId` |

真正执行动作：

- 顶部右侧 **运行仿真**
- 右侧检查器底部 **运行新仿真**
- 结果条右侧 **取消运行**

## 4. 布局与组件树

```text
AppShell (52px / 44px / 1fr / 28px)
├── TopBar
├── WorkflowBar
├── Workspace (260px / 1fr / 372px)
│   ├── Sidebar
│   │   ├── ResourceTree
│   │   ├── RunQueue
│   │   └── ResourceUsage
│   ├── Center (57% / 43%)
│   │   ├── MapPanel
│   │   │   ├── SceneMap (SVG mock → Cesium adapter)
│   │   │   ├── LayerToolbar
│   │   │   ├── MapTools
│   │   │   ├── UavPopover
│   │   │   └── Legend / Scale
│   │   └── ResultsPanel
│   │       ├── RunStrip
│   │       ├── ResultTabs
│   │       ├── AiSuggestionStrip
│   │       ├── CoverageTable / LinksTable / EventList / LogConsole
│   │       └── TableFoot
│   └── InspectorPanel
│       ├── ParamsTab
│       ├── ObjectTab
│       └── AiTab
└── StatusBar
```

所有 Modal 由 `ModalLayer` 统一挂载：

`run`、`cancel`、`history`、`compare`、`ai`、`evidence`、`command`。

## 5. 状态与数据流

### 5.1 服务端状态：TanStack Query

Query key：

```ts
['console', projectId, runId]
```

Mutation：

| 动作 | 函数 | 成功后 |
|---|---|---|
| 运行仿真 | `startSimulation(input)` | 更新 cache：`run.status = queued`，toast，关闭 modal |
| 取消运行 | `cancelSimulation(runId)` | 更新 cache：`status = canceled`，toast |
| 保存配置 | `saveConfiguration()` | toast，不阻塞页面 |
| 应用 AI 建议 | `applySuggestion(id)` | 更新 cache：power=24，run queued，toast |

真实实现中建议：

- `POST /simulations` 返回 `202 + { run_id }`，随后通过 SSE/WS 订阅进度。
- 不要用轮询 1s 一次；用事件流。
- 断线重连后 `GET /runs/:id` 补齐快照，再恢复订阅。

### 5.2 UI 状态：Zustand

```ts
layers: { buildings, coverage, links, nfz, route }
resultTab: 'coverage' | 'links' | 'events' | 'logs'
inspectorTab: 'params' | 'object' | 'ai'
selectedUavId: string
selectedObject: { type, id, name }
modal: 'run' | 'cancel' | 'history' | 'compare' | 'ai' | 'evidence' | 'command' | null
toast: { id, title, detail, tone } | null
```

UI 状态不放进 Query cache；URL 参数只放 `projectId` / `runId`。未来把 step 也放 URL，便于分享深链。

## 6. 真实 API 契约建议

### 6.1 读取

| 方法 | 路径 | 返回 |
|---|---|---|
| GET | `/api/v1/projects/:projectId/simulations/:runId` | 工作台聚合数据（run + config + uavs + areas + events + logs + queue + ai） |
| GET | `/api/v1/projects/:projectId/runs?cursor=` | 运行历史分页 |
| GET | `/api/v1/runs/:runId/coverage?bbox=&grid=` | COG / PMTiles 或 GeoJSON 摘要 |
| GET | `/api/v1/runs/:runId/links` | 链路明细 |
| GET | `/api/v1/runs/:runId/events` | 事件 |
| GET | `/api/v1/runs/:runId/logs?cursor=` | 运行日志 |
| GET | `/api/v1/ai/suggestions/:id/evidence` | AI 依据 |
| GET | `/api/v1/runs/:runId/artifacts/:artifactId/download` | 预签名下载地址 |

### 6.2 写入

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/v1/projects/:projectId/simulations` | 202，返回 run_id；body 含 scenario_version、channel、bs_ids、mission_id |
| POST | `/api/v1/runs/:runId/cancel` | 202，协作式取消 |
| POST | `/api/v1/projects/:projectId/configs` | 保存草稿配置 |
| POST | `/api/v1/ai/suggestions/:id/apply` | 应用建议并创建新 run |
| PATCH | `/api/v1/assets/:assetId` | 编辑基站 / 任务 / 对象 |
| POST | `/api/v1/scenes/:sceneId/tiles` | 触发 3D Tiles 生成任务 |

### 6.3 实时

```text
GET /api/v1/runs/:runId/events        SSE：phase / progress / log / alert
WS  /api/v1/ws/telemetry?runId=...    WebSocket：UAV 遥测 5-10Hz
```

前端：

- 进度用 SSE（单向、自动重连简单）。
- 遥测用 WebSocket，按 UAV id 归一化，不要整页 setState。
- 所有事件都带 `run_id`，方便日志 / trace 关联。

## 7. 地图 adapter 设计

当前 `SceneMap` 是 SVG mock，不能用于生产。建议保留：

- `MapPanel` 的布局、图层 chips、图例、比例尺、UAV popover。
- `layers` 状态与 `onSelectUav` 回调。
- `getDroneScreen` 之类的坐标转换接口。

替换为 Cesium：

```ts
interface MapAdapter {
  mount(element: HTMLElement): void
  destroy(): void
  setLayers(layers: Record<LayerKey, boolean>): void
  flyToUav(uavId: string): void
  fitCampus(): void
  onSelectUav(cb: (id: string) => void): () => void
}
```

实现要点：

- 3D Tiles：`Cesium3DTileset`，限制 `maximumScreenSpaceError`，校区级别足够。
- 覆盖：COG 转 XYZ/PMTiles，`ImageryLayer` 叠加，透明度可调。
- 基站 / UAV：`PointPrimitiveCollection` / `BillboardCollection`，不要每个对象一个 Entity。
- 航线：`PolylineCollection` + `CallbackProperty`，不要每帧重建。
- 点击：`ScreenSpaceEventHandler` + `scene.pick`。
- 回放：`Cesium.Clock`，与底部/结果表时间联动。
- 2D 模式：`SceneMode.SCENE2D` 或 MapLibre 降级。

## 8. 设计 token

| token | 值 | 用途 |
|---|---|---|
| 背景 | `#F3F6F8` | 工作区底色 |
| 面板 | `#FFFFFF` | 侧栏 / 结果区 / 检查器 |
| 边框 | `#DDE4E8` | 1px 分隔 |
| 主色 | `#0F6B78` | 运行、选中、链接 |
| 主色浅 | `#EAF5F5` | 当前步骤、选中行 |
| 成功 | `#15803D` | 正常状态 |
| 警示 | `#B45309` | 弱覆盖 / 关注 |
| 危险 | `#B91C1C` | 失败 / 取消 / 禁飞区 |
| AI | `#6D5BD0` | AI 建议、AI tab |
| 正文字号 | 10–11px | 工具密度 |
| 标题字号 | 12–14px | 面板标题 |
| 圆角 | 4–6px | 卡片 / 输入 |
| 间距 | 4 / 8 / 12 / 16px | 8pt 体系 |

## 9. 可访问性与交互约定

- 所有操作按钮使用 `<button>`，不是可点击的 `<div>`。
- 图标按钮必须有 `aria-label`。
- 图层 chips 使用 `aria-pressed`。
- Tabs 使用 `role="tablist"` / `role="tab"` / `aria-selected`。
- Modal 使用 `role="dialog"` / `aria-modal` / `Esc` 关闭。
- Toast 使用 `role="status"`。
- 关闭弹窗后焦点回到触发按钮（下一步实现）。
- 状态不能只用颜色表达，必须带文字或图标。
- 最低支持 1440px 桌面；手机端只读告警视图（不在本期范围）。

## 10. Codex 实施顺序

1. **先跑通当前 mock**：`pnpm install && pnpm dev`，确认页面、弹窗、表格、图层开关。
2. **替换 API**：按 `docs/PAGE_ACTIONS.md` 的 API 表接入真实接口；保留 mock adapter 作为 fallback。
3. **真实地图**：实现 `CesiumMapAdapter`，替换 `SceneMap`，保持 `MapPanel` 接口不变。
4. **补页面**：`/scenes`、`/base-stations`、`/missions`、`/results/:runId`、`/settings`。
5. **补数据**：TanStack Table、筛选、排序、分页、导出。
6. **实时**：SSE 进度 + WS 遥测 + 断线重连。
7. **质量**：Vitest 组件测试、Playwright E2E、ESLint/Prettier、Sentry。
8. **验收**：见 `docs/PAGE_ACTIONS.md` 的 Acceptance Criteria。

## 11. 验收标准

- `pnpm typecheck` 通过。
- `pnpm build` 通过。
- 主工作台在 1440×900、1800×1120 下不出现横向滚动（1440 以下可横向滚动）。
- 顶部 **运行仿真**、检查器 **运行新仿真**、结果区 **取消运行** 均有明确反馈。
- 运行确认 / 取消确认 / 历史 / 对比 / AI 依据 / 命令面板可打开、可关闭、Esc 可退出。
- 图层开关至少对建筑 / 覆盖 / 链路 / 禁飞区 / 航线 生效。
- 表格 tab 切换、CSV 导出、对象 tab、AI tab 可用。
- 没有未捕获的 console error。
- 所有列表 / 详情均有 loading / empty / error 状态。
