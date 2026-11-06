# AirTwin 仿真控制台

## 当前版本：Vue 3 工作台

前端已迁移为 Vue 3 Composition API + Vue JSX、TypeScript、Vue Router、Pinia、TanStack Vue Query；三维渲染继续使用 Three.js，任务进度继续使用 SSE。`.tsx` 文件采用 Vue JSX，不是 React。

真实 Spring Boot 工作台入口为 `/` 或 `/live`。下面的 Phase 1 说明是早期演示控制台的历史说明，不代表当前真实工作台的接口配置。

当前推荐使用 npm（`package-lock.json`）：

```powershell
cd D:\Codexroject\AirTwin\AirTwin_Next\frontend
npm install
npm run dev
```

框架迁移后须重启已有 Vite 进程；后端无需因本次前端迁移重新构建。
验证：`npm run build`，以及 `node scripts/test-vue-ui.mjs`。

基于低空数字孪生 / 仿真工作台设计稿实现的可交互前端原型。重点不是 3D 大屏，而是把仿真流程做成一个**可配置、可运行、可查看结果、可对比**的后台工具。

![AirTwin 仿真控制台](docs/console.png)

## 快速启动

### Phase 1：选择数据模式

在本项目目录的 PowerShell 中运行：

```powershell
Copy-Item .env.example .env.local
pnpm install
pnpm dev
```

默认 `VITE_USE_MOCK=true`，界面会明确标注 MOCK。要对接服务，把 `.env.local` 改为：

```dotenv
VITE_USE_MOCK=false
VITE_API_BASE_URL=http://127.0.0.1:8000
VITE_API_TIMEOUT_MS=15000
```

修改后重新启动 Vite；发布构建也需要重新 build。地址是 API origin，不带 `/api/v1`。
真实模式不会在出错时回退到演示数据。未提供后端 OpenAPI，本阶段实现的是
[待后端确认的 API 契约](docs/API_CONTRACT.md)，不能据此认定现有 FastAPI 服务已经兼容。

入口：`http://127.0.0.1:5173/projects/wushan/simulations/R-0248`。
真实模式请替换成服务端实际的项目 ID / 运行 ID。

Phase 1 已接线：运行快照、分页历史、创建/取消/保存、四类结果、对比、AI 依据/应用、产物下载。
整页与各数据面板均有加载、空数据、错误/重试状态；新运行跳转新 ID，旧运行不被覆盖。
结果按运行 ID 缓存，标签切换不重复请求；“刷新”手动更新当前结果。
运行日志 CSV 已与事件 CSV 分开，带 UTF-8 BOM。弹窗支持 Esc、关闭按钮、背景点击、焦点返回。

mock 数据仅保存在当前页面会话内存中，刷新会重置。新任务保持排队状态，用于验证交互，
不执行真实仿真。历史运行没有详细 fixture 时显示空结果，不复用 R-0248 的数据。
mock 没有真实 PDF/COG/Parquet，下载会明确提示待接入。
地图依旧是 SVG 示意图；真实模式显示地图待接入占位，避免把示例地图冒充真实结果。

```bash
pnpm install
pnpm dev
```

默认地址：`http://127.0.0.1:5173`

构建 / 类型检查：

```bash
pnpm typecheck
pnpm build
pnpm preview
```

> 当前仓库使用 `pnpm-workspace.yaml` 的 `nodeLinker: hoisted`，用于避免 Windows 下 Vite / Rollup 的链接解析问题。正常 Linux / macOS 环境可以移除该配置。

## 已实现

- 场景资源树：场景、建筑、基站、无人机、任务、禁飞区、仿真运行
- 运行队列：运行中 / 已完成 / 失败
- 运行工作流步骤条：场景 → 基站 → 任务 → 仿真 → 结果（流程状态，不是按钮）
- 仿真配置检查器：场景模型、参与资源、参数校验、变更对比、预计输出、运行日志
- 运行入口：顶部右侧 **运行仿真**，以及检查器底部 **运行新仿真**
- 运行确认、取消确认、运行历史、运行对比、AI 建议、AI 依据、命令面板
- 结果表：覆盖统计 / 链路明细 / 事件 / 运行日志
- CSV 导出（当前视图）
- 图层开关：建筑、覆盖、链路、禁飞区、航线
- 选中无人机：地图高亮 + 属性面板 + 弱覆盖提示
- 对象检查器：UAV / BS / Mission / NFZ / Scene 的只读属性
- 响应式桌面布局：1440px 起，1800px 为设计基准

## 尚未接入

- **真实 CesiumJS / 3D Tiles**：当前 `SceneMap` 是本地 SVG mock，用来保证无后端、无地图 SDK 时也能演示。生产实现见 `docs/FRONTEND_SPEC.md` 的 Cesium adapter 说明。
- **真实后端联调**：`src/api/client.ts` 已支持 HTTP / mock 双模式；响应契约需与实际后端确认，见 `docs/API_CONTRACT.md`。
- **2D 视图 / 测量 / 指北**：按钮保留，当前给出提示或禁用；接入地图 SDK 后实现。
- **WebSocket / SSE**：当前运行进度是静态数据，接真实任务后改用 `/ws/runs/:runId` 或 `/runs/:runId/events`。
- **运行历史 / 对比 / 报告**的完整页面：当前用 modal + mock 数据覆盖核心交互。

## 目录

```text
src/
  api/client.ts                  HTTP / mock API adapter
  api/types.ts                   临时请求 / 响应契约
  api/validation.ts              JSON 响应结构校验
  api/queries.ts                 Query key 与共享查询
  api/mockAdapter.ts             有状态演示 adapter（不执行真实仿真）
  components/
    inspector/                  右侧参数 / 对象 / AI 面板
    layout/                     顶栏、流程条、状态栏
    map/                        地图容器、图层、UAV 弹卡
    modals/                     运行确认、取消、历史、对比、AI、命令面板
    results/                    结果表、事件、日志、CSV 导出
    scene/                      SVG 场景 mock（未来替换为 Cesium adapter）
    sidebar/                    场景资源树 + 运行队列
  data/mockData.ts              演示数据
  pages/SimulationConsolePage   主工作台页面
  store/consoleStore.ts         Zustand UI 状态
  types.ts                     领域类型
  styles.css                    设计 token + 布局样式
```

## 文档

- [前端技术栈与架构](docs/FRONTEND_SPEC.md)
- [页面 / 按钮行为映射](docs/PAGE_ACTIONS.md)
- [给 Codex 的任务书](docs/CODEX_PROMPT.md)

## 设计原则

1. **工具优先**：地图是工作区，不是海报；结果表和参数校验与地图同等重要。
2. **流程可见**：顶部步骤条表示上下文，不是操作按钮；真正的执行按钮有明确的 filled 样式。
3. **AI 是辅助**：AI 只出现在建议条、AI 标签页和确认弹窗里，不占据主视觉。
4. **可复现**：运行 ID、场景版本、配置哈希、输出产物、日志都在界面里有位置。
5. **先 mock 后接真**：UI 与 API 解耦，mock adapter 可一键替换。
