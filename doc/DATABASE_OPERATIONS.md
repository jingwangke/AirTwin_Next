# 数据库备份与隔离恢复演练

这些脚本只服务独立的 AirTwin_Next 项目，不会修改 MySQL 密码。正式项目名称固定为 `airtwin-next`。需要 PowerShell 7、已运行的 Docker Desktop 和本项目已构建镜像；现有 `.env` 保持原样。

## 1. 创建备份

在 AirTwin_Next 项目根目录的 PowerShell 中：

```powershell
$backup = & .\scripts\backup-db.ps1
```

脚本通过容器内环境变量鉴权，不把密码放进宿主机命令参数或日志。结果保存在 `backups/`，包含 SQL 和同名 `.sql.json` 清单（版本、SHA256、字节数、UTC 时间）。不会覆盖已有备份；中途失败只清理本次 `.partial` 文件。

备份覆盖 `airtwin` 数据库的表结构和数据，包括数据库内的建筑/基站原始资产、场景版本、任务及结果和账号密码哈希。使用事务快照和十六进制 BLOB 导出，避免文本编码损坏资产。不要与数据库迁移/DDL 同时运行。

**敏感性**：SQL 含私有业务数据及账号哈希，当前为未加密本地备份。`backups/` 已同时加入 Git 和 Docker 构建忽略规则。不要上传聊天、提交仓库或发给外部人员；应另行配置加密、访问控制、异地保管和保留策略。

不包含 Redis 会话、`.env`、Docker 镜像和外部文件卷。恢复后的用户需要重新登录；不要据此宣称整机灾备已完成。当前项目资产主要存于 MySQL；若后续启用文件/对象存储，需纳入单独备份。

## 2. 恢复到独立临时环境并测试

```powershell
.\scripts\test-fresh-install.ps1 -BackupPath $backup
```

也可以传入之前备份的完整 SQL 路径，旁边必须保留匹配的清单。

流程：验证备份 SHA256/大小 → 生成唯一 `airtwin-verify-*` 项目 → 全新 MySQL/Redis 卷 → 仅向临时 MySQL 导入 → 再次导出并比较完整 SHA256 → 启动临时 API/Worker → 登录、权限、迁移与重启回归 → 清理临时容器及卷。

默认使用 18081 端口，可指定 `-Port 18082`。若端口已占用，测试开始前失败。原 `airtwin-next` 数据卷不删除、不覆盖。不要修改脚本中的项目隔离校验，不要将不可信 SQL 当作备份导入。

如终端被强制关闭而未执行 finally，可能留下临时资源。应先核对 Docker 中 `airtwin-verify-*` 的完整项目名，只清理该测试项目，**不要使用 docker system prune 或删除正式项目数据卷**。

## 3. 验证从零安装

```powershell
.\scripts\test-fresh-install.ps1
```

省略 BackupPath 则不恢复任何数据，从初始化 SQL 和 Flyway 迁移开始测试。

## 目前不提供的操作

尚未提供一键覆盖正式库的恢复脚本，避免误覆盖。正式恢复需要停写窗口、版本兼容检查、另存当前备份、回滚方案和明确授权；不能拿临时库脚本改个项目名直接执行。
