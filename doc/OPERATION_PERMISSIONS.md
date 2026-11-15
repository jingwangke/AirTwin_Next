# AirTwin 操作权限

Spring Security 校验登录身份后，AirTwin 的指定操作同时检查若依操作权限和项目归属。角色权限不扩大数据范围，不提供项目共享，管理员也不能跨项目所有者访问数据。

| 操作 | 若依权限 | 后端入口 |
| --- | --- | --- |
| 提交计算 | `airtwin:job:submit` | `POST /airtwin/projects/{projectId}/jobs`，普通提交 |
| 航线重规划 | `airtwin:job:replan` | 同一 POST，`FLEET_PLAN` 且包含 `options.replanContext`；即使传空值也不能绕过权限 |
| 导出结果 | `airtwin:job:export` | `GET /airtwin/projects/{projectId}/jobs/{id}/export`；`format=xlsx`（默认，带 `sheets`）、`csv`（航迹）或 `json`（完整任务结果） |
| 删除记录 | `airtwin:job:delete` | `DELETE /airtwin/projects/{projectId}/jobs/{id}` |
| 删除项目 | `airtwin:project:delete` | 项目删除预览和 DELETE；确认删除会按现有规则一并删除项目内的计算记录和文件 |

V8 迁移在若依的菜单权限树中新增「AirTwin 操作权限」，不会给普通账号自动授权，也不会改动已有项目或任务。管理员仍有若依通配权限。若要给普通账号开放功能，可在若依「系统管理 → 角色管理」创建或编辑角色，在该节点下勾选需要的操作，再在用户管理中分配该角色。若当前部署只打开 AirTwin 工作台，管理员可用现有的 `GET /system/menu/list` 查权限节点、`POST /system/role` 创建角色并设置 `menuIds`，再用 `PUT /system/role/authUser/selectAll?roleId=...&userIds=...` 分配用户。

工作台从 `GET /airtwin/permissions` 读取权限并控制按钮显示。角色撤销或停用后，后端从当前若依授权重新判断，旧令牌不能继续操作；刷新工作台可更新按钮。未获授权的业务请求返回若依 `code: 403`，通过操作授权但访问不属于自己的项目仍返回 `code: 404`。普通项目浏览、结果查看、回放及所有者取消自己正在运行的任务不受这五项权限影响。导出权限限制平台提供的文件下载功能，不阻止用户复制其已有权查看的数据。
