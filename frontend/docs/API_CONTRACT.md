# Phase 1 API 契约（待后端确认）

本仓库未提供后端 OpenAPI，以下是前端临时契约，不代表现有 Python 服务已经实现。
类型源为 `src/api/types.ts`，内层 camelCase 领域字段见 `src/types.ts`。
不对未知 JSON 字段做猜测映射；结构不符会显示明确错误，不静默使用 mock。

基础路径 `/api/v1`。JSON 使用 UTF-8，请求 `Accept: application/json`。
标识符会 URL 编码。空列表返回 `{ "items": [] }`，不是 404。

| 接口 | 请求 | 成功响应 |
| --- | --- | --- |
| GET /projects/:projectId/simulations/:runId | — | `SimulationResponse` 或 `null` / 204（无快照） |
| GET /projects/:projectId/runs?cursor= | 不透明游标 | `{items: RunHistoryItem[], next_cursor: string \| null}` |
| POST /projects/:projectId/simulations | `{source_run_id, config: ConfigValues}` | 202 `{run_id}`，必须是新 ID |
| POST /runs/:runId/cancel | 无正文 | 202 `{run_id, status?}` 或空正文；仅明确返回 status 时更新该状态 |
| POST /projects/:projectId/configs | `{source_run_id, config: ConfigValues}` | `{saved_at: string}`，建议 ISO 8601 |
| GET /runs/:runId/coverage | — | `{items: AreaRow[]}` |
| GET /runs/:runId/links | — | `{items: Uav[]}` |
| GET /runs/:runId/events | Accept: application/json | `{items: EventItem[]}` |
| GET /runs/:runId/logs | — | `{items: LogItem[]}` |
| GET /runs/:runId/compare?baseline=:runId | 基线 ID | `{baseline, current, rows: [{label, baseline, current, delta, tone}]}` |
| GET /ai/suggestions/:id/evidence | — | `{suggestion_id, items: string[]}` |
| POST /ai/suggestions/:id/apply | `{project_id, source_run_id}` | 202 `{run_id}`，后端应用建议到新快照 |
| GET /runs/:runId/artifacts/:artifactId/download | — | `{url}`，HTTP(S) 签名下载地址 |

`SimulationResponse` 必须包含 `project, run, config, uavs, queue, outputs, ai, baseline_run_id`。
`ai` 与 `baseline_run_id` 可为 null；集合字段必须为数组（可为空）。
覆盖 / 链路 / 事件 / 日志通过各自接口查询，不把上一运行的数据借给新运行。
接口 404/501 显示“资源不存在或接口待接入”；401/403 显示权限问题。
网络、超时、无效 JSON、结构错误均单独报错，可重试。

## 需要后端明确的三个问题

1. 文档中 coverage 同时表示地图 COG/PMTiles 与统计表。Phase 1 此路径约定返回统计行；地图地址应另加字段或独立资源接口，不能直接返回二进制瓦片。
2. events 在 Phase 4 同时用于 SSE。后端需要按 Accept 区分 `application/json` 与 `text/event-stream`，或改用独立 `/stream` 路径。本阶段只读 JSON，不实现 SSE。
3. `config.power` 不是逐基站功率配置。AI 应用以建议 ID 由后端解析目标基站；前端不能把 BS-06 的 24W 写成全局功率。mock 只记录建议已接受，不伪造射频计算结果。

## 部署边界

- `VITE_API_BASE_URL` 是 API origin，不包含 `/api/v1`；空值时由同源反向代理转发 `/api`。
- 跨域部署需后端 CORS 允许前端 origin。当前凭证策略为 same-origin；跨域 cookie、登录、CSRF 方案待后端认证契约确定。
- 不把数据库密码、Redis 密码或长期 API 密钥写入 VITE_*：它们会公开打包进浏览器代码。
- 取消 202 表示请求受理，不保证任务已终止。无最终状态时保留运行状态并刷新快照；可手动刷新运行页面。自动推送属于 Phase 4。
- 结果标签缓存，不因切换重新请求；提供“刷新”与错误重试。新 run 使用独立缓存键。
- 下载链接只允许 HTTP(S)，由浏览器访问签名 URL。下载端应返回正确 Content-Disposition。
