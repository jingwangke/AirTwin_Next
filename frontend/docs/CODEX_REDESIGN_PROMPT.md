# Codex Task Plan & Prompts — AirTwin_Next 前端与 AI 助手重构

> 本文档由 Antigravity 审核 `AirTwin_Next` 后生成，供 **Codex 按 Phase 1 → Phase 4 顺序分阶段实施**。  
> **用法**：每次只让 Codex 执行一个 Phase；每完成一个 Phase 并通过对应验证命令后，再推进下一个 Phase。

---

## 一、设计定位与硬性约束（所有 Phase 通用）

### 1. 领域视觉定位
AirTwin 是面向低空经济与通感算一体的 **低空电磁数字孪生与多无人机协同航迹规划仿真平台**。
- 风格定位：**航电态势（Avionics / ATC）+ 专业射频 GIS 工程工作台**。
- 摒弃“森林绿 + 米白纸张”博客风与灰雾混色卡片，建立**浅色工程科研模式 + 深色低空态势模式**双主题，主强调色采用**航电青蓝**（浅色 `#0284C7` / 深色 `#38BDF8`）。
- 3D 视口是绝对主角，减少装饰噪点，用清晰 1px 边框、等宽数字（`tabular-nums`）与磨砂 HUD 衬托三维建筑、无线覆盖场强与多机航迹。

### 2. 不可破坏的功能红线（Hard Constraints）
1. **技术栈不变**（遵守 `frontend/AGENTS.md`）：Vue 3 Composition API + Vue JSX、Vue Router、Pinia、TanStack Vue Query、Three.js、`lucide-vue-next`。不得引入 React、Tailwind、Element Plus、Ant Design 等新 UI 框架。
2. **真实 API 契约与权限不变**：登录验证码与 `airtwin-signout` 监听、项目 CRUD 与删除二次确认、场景版本并发乐观锁（`expectedVersion` / `409`）、基站编辑与地图点选、GeoJSON/SHP/XLSX 上传配额与导入取消、SSE（`useJobEvents`）、导出（XLSX/CSV/JSON）、权限门控（`canOperate`）。
3. **科学真实性与安全边界不变**：
   - 不得改动 `frontend/src/api/radioMetrics.ts` 的科学色标、范围、单位换算与 `null` 缺样透明规则；
   - 保留结果溯源与“仿真结果仅供研究分析，不作为飞行放行依据”声明；
   - 保留 AI 助手的人工确认安全门（`proposal_hash`、`WAITING_CONFIRMATION`、`acknowledgeDeletion`）、项目/所有者隔离、租约与预算控制。
4. **旧原型隔离**：保留 `/projects/:projectId/simulations/:runId` 路由，但隔离 `src/styles.css` 对 `LivePage` 的全局污染。

---

## 二、统一 Design Tokens 规范（Phase 1 基准）

| Token | 浅色模式（工程科研白） | 深色模式（低空态势夜） | 用途 |
|---|---|---|---|
| `--bg-canvas` | `#EEF2F6` | `#090E17` | 页面/地图外围底色 |
| `--bg-base` | `#FFFFFF` | `#111827` | 面板、顶栏、卡片主底 |
| `--bg-elevated` | `#F8FAFC` | `#182234` | 二级分组、表头、输入框底 |
| `--bg-sunken` | `#F1F5F9` | `#0D1422` | 凹陷控件、分段切换底槽 |
| `--bg-hover` | `#EBF3F9` | `#1E2D44` | 悬停底色 |
| `--surface-glass` | `rgba(255, 255, 255, 0.86)` | `rgba(15, 23, 42, 0.84)` | 3D 视口悬浮面板/HUD 磨砂底 |
| `--border-base` | `#DCE4EE` | `#243247` | 标准 1px 细边框 |
| `--border-strong` | `#C5D2E0` | `#334763` | 聚焦/强调边框 |
| `--color-base` | `#0F172A` | `#E6EEF8` | 主文字 |
| `--color-muted` | `#475569` | `#94A3B8` | 次要说明文字 |
| `--color-faint` | `#64748B` | `#64748B` | 极弱提示/脚注 |
| `--color-active` | `#0284C7` | `#38BDF8` | 主强调色（航电青蓝） |
| `--color-active-hover` | `#0369A1` | `#7DD3FC` | 主按钮悬停 |
| `--bg-active` | `rgba(2, 132, 199, 0.10)` | `rgba(56, 189, 248, 0.14)` | 选中态浅底 |
| `--on-accent` | `#FFFFFF` | `#08131E` | 主强调色上的反白/深文字 |
| `--color-success` | `#059669` | `#34D399` | 完成/链路达标 |
| `--color-warning` | `#D97706` | `#FBBF24` | 接近门限/风险提示 |
| `--color-error` | `#DC2626` | `#F87171` | 失败/禁飞区/危险操作 |
| `--color-ai` | `#6366F1` | `#818CF8` | AI 副驾驶标识微强调 |
| `--map-canvas` | `#DCE5EE` | `#0B1220` | 3D/2D 视口底色 |

> 保留原有内部变量别名（`--ink`、`--muted`、`--line`、`--teal`、`--red` 等）指向上述新 Token，确保全部子组件无断层过渡。

---

## 三、分阶段 Codex 执行任务（按顺序逐个执行）

### Phase 1 — 视觉系统重塑、清理 CSS 与工作台布局重构

#### 必读文件
- `AGENTS.md`
- `frontend/AGENTS.md`
- `frontend/package.json`
- `frontend/src/main.tsx`
- `frontend/src/pages/LivePage.tsx`
- `frontend/src/pages/live.css`
- `frontend/src/pages/workbench.css`
- `frontend/src/pages/flightHeader.css`
- `frontend/src/components/LoginArtwork.tsx`
- `frontend/src/components/DroneCompanion.tsx`
- `frontend/src/components/FleetMonitor.tsx`
- `frontend/src/components/JobRecord.tsx`
- `frontend/src/components/RegionSummary.tsx`
- `frontend/scripts/check-workbench-layout.mjs`
- `frontend/scripts/test-vue-ui.mjs`

#### 实施清单
1. **统一 Design Tokens & 清理 CSS 冲突**：
   - 隔离 `src/styles.css`，避免其全局 `body` 规则污染 `LivePage`。
   - 合并整理 `live.css`、`workbench.css`、`flightHeader.css` 中多轮重复覆写，落地上述轻/深两套航电青蓝 Token。
   - 移除 `workbench.css` 用 `--campus-horizon` 将输入框/卡片染灰的 `color-mix` 覆写，恢复清晰的层级对比。
2. **移除两个冗余 3D 装饰无人机**：
   - 从 `LivePage.tsx` 移除顶栏 `HeaderDrone` 与右上角 `216×164px` 巨型悬浮 `<DroneCompanion />`（释放 2 个额外 WebGLRenderer，消除其遮挡右上角控件的问题）。
   - 顶栏品牌图标改用轻量矢量 SVG（低空空域层 + 射频信号弧）。
3. **修复具体排版缺陷**：
   - 修复 `FleetMonitor` 表格在 `live.css` 中 `18px / 15px` 异常大字号：改为 `11px` 表头、`12.5px` 等宽数据行、`34px` 行高，并为 SINR 增加红/黄/绿状态指示点。
   - 将主题切换按钮纳入顶栏右侧 flex 组（取消 `position: fixed` 和 `.topbar` 的 `padding-right: 68px` 补丁；登录页保留独立切换按钮）。
4. **重构顶栏与工作台布局**：
   - `52px` 顶栏：左侧 = AirTwin 徽标 + 项目/区域面包屑；中部 = 轻量化 4 步仿真状态指示（`区域建模` → `基站配置` → `无线覆盖` → `航迹规划`，仅作真实状态指示与快捷切换，不与执行按钮混淆）；右侧 = 状态胶囊、`AI 副驾驶` 按钮、主按钮 `新建计算`、`导出`、主题切换、`退出`。
   - 为桌面宽屏（`>=1440px`）增加左右侧栏一键收起/展开按钮，方便全幅观察 3D 场景与热力图。
   - 统一 `JobRecord`、`RegionSummary`、`TaskSetup` 的卡片圆角（`6–8px`）、间距与数值对齐。
5. **重做登录页（`LoginArtwork.tsx` + 登录样式）**：
   - 替换抹茶绿背景与空心巨字，改为低空空域分层切片 + 城市线框剪影 + 基站扇区辐射锥 + 多机航迹线的科技工程视觉，适配浅/深双主题。

#### Phase 1 验收标准
- 同步更新 `frontend/scripts/test-vue-ui.mjs` / `check-workbench-layout.mjs` 中依赖旧 `DroneCompanion` 或旧像素偏移的断言，保持所有业务功能断言通过。
- `pnpm typecheck` 通过，`pnpm build` 通过，相关 `node scripts/test-*.mjs` 通过。
- `1440×900` 与 `1920×1080` 下浅/深主题均无横向滚动条与控件重叠。

---

### Phase 2 — 3D 低空数字孪生场景质感升级

#### 必读文件
- `frontend/AGENTS.md`
- `frontend/src/components/BuildingScene.tsx`
- `frontend/src/components/scene/CampusView.ts`
- `frontend/src/components/scene/MapLabels.ts`
- `frontend/src/components/RadioOverlay.tsx`
- `frontend/src/components/MissionOverlay.tsx`
- `frontend/src/api/radioMetrics.ts`
- `frontend/scripts/test-campus-view.mjs`
- `frontend/scripts/test-radio-overlay.mjs`
- `frontend/scripts/test-mission-display.mjs`

#### 实施清单
1. **天空/建筑层次与棱边轮廓（`CampusView.ts` & `BuildingScene.tsx`）**：
   - 调整浅/深模式天空、地平线、地面与建筑色彩（浅色建筑冷白灰 `#D5DFE8`；深色建筑哑光蓝灰 `#334155` 配深空 `#0B1324`）。
   - 为当前仿真区域合并后的 `buildingsMesh` 添加 `THREE.EdgesGeometry(merged, 28)` + `THREE.LineSegments` 建筑棱边线（与 `CAMPUS_BUILDING_HEIGHT_SCALE` 同步，并在清理时 `dispose`）。
   - 在仿真区域边界内底面（`z = 0.05`）添加可开关的 ENU 坐标网格（`100m` 细线 / `500m` 主线），并用航电青蓝优化区域边界线。
2. **基站塔杆与扇区方位角波束指示（`BuildingScene.tsx`）**：
   - 将当前红球基站升级为组合体：地面 `(xM, yM, 0)` 到 `heightM` 的细天线杆 + 顶部射频节点 + 对非 `OMNI` 扇区按 `sector.azimuthDeg`（正北 `+Y` 为 `0°`，顺时针向东 `+X`）绘制半透明水平方位角扇形波束楔片（半径按场景跨度夹紧在 `18–55m`，低透明度 `0.26`）。
   - 所有新增几何体与材质全部加入 `disposables` 防止 WebGL 内存泄漏。
   - 升级 `.station-label` 与 `.mission-label` 为清晰磨砂徽章标签。
3. **统一 3D HUD 浮层与图层开关**：
   - 在视口控制条增加本地 UI 状态图层开关（`基站标签`、`扇区朝向`、`地面网格`）。
   - 统一 `campus-view-controls`、`view-switch`、`fleet-radio-layer`、`mission-replay`、`map-feature-detail`、`radio-probe-popup` 为 Phase 1 的磨砂玻璃 HUD 风格。

#### Phase 2 验收标准
- 不改动 `radioMetrics.ts` 任何色标、数值范围或 `RadioOverlay` 探针精度；不破坏基站点选、区域框选与轨迹回放。
- `pnpm typecheck`、`pnpm build` 以及 `test-campus-view.mjs`、`test-radio-overlay.mjs`、`test-radio-surface.mjs`、`test-mission-display.mjs`、`test-map-label-layout.mjs` 全部通过。

---

### Phase 3 — AI 助手前端改造（右侧可停靠 Copilot 抽屉 + 修复死锁）

#### 必读文件
- `frontend/AGENTS.md`
- `frontend/src/pages/LivePage.tsx`
- `frontend/src/components/AgentPanel.tsx`
- `frontend/src/components/agent.css`
- `frontend/src/components/AgentApprovalDialog.tsx`
- `frontend/src/components/AgentChatHistory.tsx`
- `frontend/src/components/AgentTimeline.tsx`
- `frontend/src/components/AgentFailureNotice.tsx`
- `frontend/src/components/agentState.ts`
- `frontend/src/components/agentFailure.ts`
- `frontend/scripts/test-agent-chat.mjs`

#### 实施清单
1. **改为右侧可停靠 Copilot 抽屉（非阻塞）**：
   - 将 `AgentPanel` 从遮屏全屏 `<dialog>` (`showModal()`) 改造为右侧停靠面板（默认 `420px`，支持切换 `640px` 宽屏，`<800px` 自适应），聊天时左侧 3D 地图保持可见且可交互。
   - 将原 `248px` 常驻对话侧栏收纳为顶部的可折叠“对话历史”下拉/抽屉列表（保留新建对话、切换会话、删除确认）。
2. **修复 `WAITING_CONFIRMATION` 输入框死锁 + 内联方案确认卡**：
   - 当 `state === 'WAITING_CONFIRMATION'` 时，直接在消息流中渲染结构化**内联执行方案卡**（摘要 + 2 列参数卡 + 折叠完整 JSON + 删除类操作勾选确认），不再自动弹出二级套娃确认弹窗。
   - 内联卡片提供 3 个动作：`确认执行`（`POST /runs/{id}/confirm`）、`修改要求`（聚焦输入框）、`放弃方案`（`POST /runs/{id}/cancel`）。
   - **解除 `WAITING_CONFIRMATION` 时的输入框禁用状态**：允许用户直接输入修改意见并发送；发送时前端自动先取消当前未执行提案（`POST /runs/{id}/cancel`），再在同一 `conversationId` 下提交新一轮请求。
3. **上下文感知 Chips & 空态快捷指令**：
   - 输入框上方展示当前上下文芯片（区域名/版本、参考任务、当前焦点基站/无人机）。
   - 空对话时按当前页面状态（无区域 / 区域浏览 / 结果视图）渲染 3–4 个一键快捷指令卡片。
4. **安全 Markdown 渲染、实时进度条与降噪**：
   - 新增零依赖、XSS 安全、纯 VNode 输出的 Markdown 渲染器 `frontend/src/components/agentMarkdown.ts`（禁止 `v-html`），支持标题、列表、加粗、行内代码、代码块、简单表格。
   - 删除 `AgentPanel.tsx` 中危险的 `.replaceAll('true','通过').replaceAll('false','未通过')`。
   - `agentProcessing(state)` 期间将详情轮询间隔由 `2500ms` 调优至 `800ms`，并将 `run.observability.spans` 映射为人类可读的中文实时步骤进度条。
   - 将耗时、token、费用、trace_id、执行 UUID 等开发态信息收敛到消息底部折叠区。

#### Phase 3 验收标准
- 更新 `frontend/scripts/test-agent-chat.mjs` 以覆盖内联确认卡、`WAITING_CONFIRMATION` 放弃/直接输入修订流及安全 Markdown 渲染。
- `pnpm typecheck`、`pnpm build`、`node scripts/test-agent-chat.mjs`、`node scripts/test-vue-ui.mjs` 全部通过。

---

### Phase 4 — AI 助手后端编排、上下文与响应速度优化

#### 必读文件
- `AGENTS.md`
- `agent/runtime.py`
- `agent/worker.py`
- `agent/prompts/system-v1.txt`
- `agent/test_runtime.py`
- `airtwin-api/src/main/java/com/airtwin/web/airtwin/AgentService.java`
- `airtwin-api/src/main/java/com/airtwin/web/airtwin/AgentController.java`

#### 实施清单
1. **消除 `tool_profile` 正则硬隔离与多余首轮调用（`agent/runtime.py` & `agent/prompts/system-v1.txt`）**：
   - 取消 `tool_profile()` 中管理类与计算类工具的互斥屏蔽，暴露统一工具集并用提示词引导，使复合需求（如“修改 BS1 功率后重算 40m 覆盖”或“列文件后做区域校验”）能顺畅衔接。
   - 取消第 1 轮仅因关键字命中就强制 `tools=[get_project_context]` 的限制（工具内已有前置依赖校验），避免“SINR 和 RSRP 有什么区别”这类纯概念问答白跑一轮上下文查询。
   - 当模型针对普通/概念问题返回非空纯文本（`content` 非空、无 `tool_calls`、`finish_reason == "stop"`）且未伪称执行写操作时，优雅作为 `SUCCEEDED` 普通回答返回，避免无谓触发 `MODEL_NO_TOOL_CALL` 重试（空响应与非法批量调用仍保持原协议拦截）。
   - 将单轮 `model_calls` 上限从 `6` 放宽至 `8`，单轮耗时上限从 `65000ms` 放宽至 `90000ms`；若提示词契约变更则同步维护 `PROMPT_VERSION`。
2. **降低 Worker 空等延迟（`agent/worker.py`）**：
   - 将 Worker 领取循环空闲等待从 `3s` 缩短至 `0.5s`（活跃循环从 `1s` 缩短至 `0.3s`），显著降低首响卡顿感。
3. **可选只读 `uiContext` 注入（`AgentService.java` + 前端）**：
   - 在 `AgentService.Request` 增加可选受限大小字段 `Map<String, Object> uiContext`（如 `selectedStationId`、`activeHeightM`、`activeMetric`、`focusedUavId`，严格视为不可信上下文数据），从 `LivePage.tsx` → `AgentPanel.tsx` 透传，使助手理解用户正在查看的对象。

#### Phase 4 验收标准
- 保留所有安全、租约、隔离、预算与人工确认护栏；更新并扩充 `agent/test_runtime.py`（覆盖复合意图与纯概念问答用例）。
- 运行 `python -m unittest -v test_runtime test_models`（`agent/` 目录）全部通过。
- Java 后端编译/测试通过；如联动修改了前端 `uiContext`，运行 `pnpm typecheck` 与 `pnpm build` 通过。
