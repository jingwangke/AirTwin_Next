# 新版真实服务入口

本目录是原 React 前端的独立副本；没有回写原前端或原平台。首页 `/` 为 Spring 工作台，旧 `/projects/wushan/simulations/R-0248` 为历史原型，不代表真实服务。

后端在父目录运行 `docker compose -f compose.yml -f compose.radio.yml up -d --build`。

前端在本目录运行 `pnpm dev --port 5174`。普通 PowerShell 找不到 pnpm 时，已有依赖可用：

```powershell
& "D:\Program Files\nodejs\node.exe" ".\node_modules\vite\bin\vite.js" --host 127.0.0.1 --port 5174
```

打开 http://127.0.0.1:5174/ 。后端 `.env` 的 ALLOWED_ORIGINS 必须包含该完整来源；修改后重新创建 API 容器。不要改数据库密码，不要覆盖现有 .env。

无线图已有高度、网格间距、分扇区功率表单，按选中场景的版本计算 `ceil(width/grid) × ceil(length/grid) × heights`，检查 20,000 网格和 100,000 分扇区值上限。建议间距只有点击确认才应用，不会静默修改输入。后端仍执行完整校验，预检不保证实际无线计算必然成功。

多机任务仍使用 JSON；场景仍使用 JSON 导入。三维地图、完整基站编辑器未完成。轨迹回放是实际规划结果的二维投影，不是实时飞行遥测。

建筑文件面板支持 GeoJSON / SHP ZIP 上传、项目配额显示、文件分页及删除。绑定建筑时读取选定历史配置，以 expectedVersion 保存新版本；并发版本冲突会明确失败，不自动覆盖。上传只代表文件保存，几何校验由 VALIDATE_SCENE / 后续计算执行。绑定新版本后需重新生成无线图。

成功的 RADIO_MAP 在中心显示真实二维网格，可切换高度、RSS / SINR，点击查询网格数值。采用固定色标便于比较，null 网格显示灰色，不填充为零。RSS 不等同于标准 RSRP。暂不叠加建筑或地理底图。

上述新增组件已通过 TypeScript 和生产构建，尚未完成真实浏览器下上传、场景绑定、热力图点击的端到端验收，不能将构建通过当作完整功能验收。

验证：`node scripts/test-preflight.mjs`、`pnpm typecheck`、`pnpm build`。这些不替代真实浏览器端到端验收。
