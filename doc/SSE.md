# 前端任务状态 SSE

- GET /airtwin/projects/{projectId}/job-events?page=1&selectedId=任务ID
- 使用 Authorization Bearer 请求头；令牌不放 URL。前端使用 fetch 流读取，而非无法自定义请求头的原生 EventSource。
- snapshot 事件包含当前页 jobs 和选中任务 selected 的元数据，不含热力图/轨迹结果。
- 前端更新查询缓存；任务进入终态时单独拉取结果。连接正常时关闭原 5 秒列表/2.5 秒详情轮询。
- 连接异常自动重连，最长退避 15 秒，并以 15 秒 REST 查询兜底；切换项目/页/任务和退出登录时关闭旧连接。
- 12 秒未收到字节则主动重连；后端每 2 秒发变化或保活，60 秒主动关闭以便重连时重新验证登录。
- 后端当前是 SSE 桥接：每条连接定时通过现有 MyBatis Service 检查元数据，不是消息队列事件驱动。
- 每次读取检查项目归属，连接全局上限 64；Python Worker 的领取、租约与心跳协议不变。
- 反向代理须关闭 SSE 缓冲并允许至少 65 秒连接；接口返回 X-Accel-Buffering: no。

验证：前端 scripts/test-sse.mjs、TypeScript 和 Vite 构建、Java Docker 构建。
未替用户重启在线 API；需更新后端镜像才启用推送，旧后端会自动回退查询。
