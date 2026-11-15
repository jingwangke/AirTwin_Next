# 场景和基站配置 API（Phase 2b）

此阶段只提供结构化配置保存和历史版本查询。没有解析 SHP/Excel，没有建筑模型上传，没有运行 Radio Map 或无人机规划，也没有改动原平台页面。

## 身份与响应

- 请求头：`Authorization: Bearer <token>`。
- 数据访问取决于当前用户对项目的所有权，管理员也不例外；部分操作还需若依角色授权，见 [AirTwin 操作权限](OPERATION_PERMISSIONS.md)。请求中的 owner 字段不起作用。
- 继续使用若依协议：检查 JSON `code`；业务404/409等不一定对应HTTP状态。
- 404表示资源不存在或不属于当前用户；409表示版本冲突或项目包含场景而不能删除。
- Bean Validation字段校验失败沿用上游错误格式，业务code非200；不要只处理400。

## 路径

以下 `P` 表示 `/airtwin/projects/{projectId}/scenes`。

| 方法 | 路径 | 请求 | 返回data |
|---|---|---|---|
| GET | P?page=1&size=20 | 无 | rows/total/page/size；rows仅为场景摘要 |
| POST | P | 完整配置，见scene-example.json | 初始版本1及document |
| GET | P/{id} | 无 | 当前配置版本 |
| GET | P/{id}?version=1 | 无 | 指定历史配置版本 |
| PUT | P/{id} | expectedVersion与完整document | 新版本及document |
| GET | P/{id}/revisions?page=1&size=20 | 无 | 历史版本摘要，倒序分页 |
| DELETE | P/{id}?expectedVersion=3 | 无 | 删除成功；同时永久删除全部历史版本 |

分页page>=1，size为1至100。返回的`version`是本次查询版本，`current_version`是场景当前版本，两者可能不同。

## 保存示例

创建时直接发送 `doc/scene-example.json` 的内容。修改时必须发送完整配置，不是局部PATCH：

```json
{
  "expectedVersion": 1,
  "document": {
    "name": "空场景",
    "description": "待添加基站",
    "bounds": {
      "originLongitude": 113.35,
      "originLatitude": 23.15,
      "widthM": 1500,
      "lengthM": 2600,
      "maxAltitudeM": 200
    },
    "baseStations": []
  }
}
```

这会将当前基站配置替换为空列表，故客户端必须保留并提交想保留的基站。收到409后应重新加载并让用户确认合并，不要自动用新版本号覆盖。

工作台「场景数据 → 编辑基站」使用同一 PUT 接口，更新现有基站的场景局部坐标 X（东向）、Y（北向）、高度 Z（上方），以及方向性扇区的方位角、机械下倾角、电子下倾角，随请求保留其余场景配置及建筑文件关联。修改保存后新任务使用新版本，历史任务仍引用原快照；编辑历史任务所关联的区域前需要先打开当前场景版本。编辑不回写原始 XLSX。

## 坐标和无线参数约定

| 字段 | 单位与约定 | 校验 |
|---|---|---|
| originLongitude/originLatitude | WGS84经纬度，局部平面原点 | 经度[-180,180]，纬度[-90,90] |
| widthM/lengthM | 局部东向x、北向y长度，米 | 0.1至100000 |
| maxAltitudeM | 局部基准平面上方z上限，米；不是海拔或地形AGL模型 | 0.1至20000 |
| xM/yM/heightM | 基站局部东/北/上坐标，米 | 不可为负，且不可越出场景范围 |
| azimuthDeg | 地理北0°，顺时针东90° | [0,360) |
| mechanicalTiltDeg/electricalTiltDeg | 度；正值下倾，负值上倾 | 各[-90,90]，代数和也需在[-90,90] |
| pattern | SECTOR定向；本契约OMNI特指各向同性模型 | OMNI要求方位角和两种下倾角为0 |
| txPowerDbm | 扇区总发射功率，尚不代表每端口功率或RSRP | [-100,100] dBm |
| antennaGainDbi | 配置天线峰值增益；未执行方向图计算 | [-30,60] dBi |
| frequencyMhz/bandwidthMhz | MHz | 频率1至100000，带宽0.001至2000且不超过频率 |
| txPorts | 发射端口数，尚未定义阵列排列/预编码权重 | 1至256整数 |

- 所有无线数值字段必填；0不会因“假值”判断被丢弃，缺字段不会被悄悄改为0。
- 每个场景最多500基站，每站1至16扇区。基站ID在场景内唯一，扇区ID在站内唯一；只允许1至64位ASCII字母、数字、下划线、短横线。
- name最多100字符且不可全空白，description最多2000字符。序列化后的单个配置最多2 MB。
- API只是声明并保存上述约定；坐标投影、阵列模型和功率分配需在后续Python adapter中显式实现与测试。机械倾角与电子倾角不能在物理模型中简单视为完全等价。

## 数据一致性

- MySQL `at_scene`保存当前版本指针；`at_scene_revision`保存不可原地修改的历史配置、schema_version=1、创建者和SHA-256摘要。
- 摘要针对服务器规范化并序列化的UTF-8配置生成，不是MySQL JSON字符串显示顺序或任意客户端JSON文本的摘要。
- 同一项目内写操作先锁项目行、再锁场景；保存采用expectedVersion检查并在事务内追加快照、更新指针。两个相同旧版本的并发保存只允许一个成功。
- 历史记录没有修改API，但显式删除场景会删除它的全部历史；这不是永久审计存档。包含场景的项目禁止直接删除，需先删除场景。
- 没有共享/转移所有权、建筑文件、仿真任务或结果表；后续加入任务引用时需要新增迁移并重新定义删除限制。

## 数据库升级

Flyway由Spring Boot BOM管理版本，使用专用表 `at_schema_history` 和 `db/airtwin/V*` 脚本；V8 在若依菜单表登记 AirTwin 操作权限，不改变若依系统表结构。

1. 启动必须已有若依系统表和管理员种子（Docker正常初始化即可）。
2. 首次接管已有数据库时建立基线0；V1以IF NOT EXISTS接管已有项目表，保留项目数据；V2新建场景及历史表。
3. 重启时校验已执行脚本摘要，不重复执行。后续只能增加V3、V4等脚本，不应编辑已执行脚本。
4. 禁用Flyway clean，不使用root账号。迁移用与API相同账号的独立JDBC连接，避免连接池对可选权限探测的误判。
5. MySQL DDL并非整批事务回滚；迁移失败应查看日志和history状态，备份后人工修复，不能清空数据卷或盲目repair。

参考：[Flyway Java API](https://documentation.red-gate.com/flyway/reference/usage/api-java)、[Baseline](https://documentation.red-gate.com/flyway/reference/commands/baseline)。

## 集成测试

```powershell
.\scripts\smoke-auth.ps1 -RestartApi
```

会创建临时普通账号、项目与场景，检查两种身份的隔离、参数校验、倾角变化和历史保存、并发更新、删除限制，并重启新项目API验证持久化。通常仅数十秒；不停止MySQL/Redis，不修改原AirTwin。结束清理测试场景/项目、逻辑删除临时账号，保留系统审计记录。
