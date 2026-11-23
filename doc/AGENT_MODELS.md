# 模型配置与聊天框选择

模型型号完全由仓库根目录 `.env` 指定。代码、Compose 和前端均不预设具体型号。填写服务商实际提供、且支持工具调用的模型 ID；型号或密钥为空时，该项显示“未配置”，不可发送新任务。

| 聊天框选项 | 型号变量 | 密钥变量 | 完整接口地址变量 |
| --- | --- | --- | --- |
| DeepSeek | `AGENT_MODEL` | `AGENT_MODEL_KEY` | `AGENT_MODEL_URL` |
| OpenAI | `AGENT_OPENAI_MODEL` | `AGENT_OPENAI_KEY` | `AGENT_OPENAI_URL` |
| 通义千问 | `AGENT_QWEN_MODEL` | `AGENT_QWEN_KEY` | `AGENT_QWEN_URL` |
| 自定义 | `AGENT_CUSTOM_MODEL` | `AGENT_CUSTOM_KEY` | `AGENT_CUSTOM_URL` |

配置模板为 [`agent/.env.example`](../agent/.env.example)，合并所需变量，保留现有配置和密钥。比如启用 OpenAI：

```dotenv
AGENT_OPENAI_MODEL=填写你要调用的模型ID
AGENT_OPENAI_KEY=填写该服务商密钥
AGENT_OPENAI_URL=https://api.openai.com/v1/chat/completions
```

`AGENT_DEFAULT_MODEL` 指定默认选中的配置 ID：`default`、`openai`、`qwen` 或 `custom`。未指定时优先选择已配置的 `default`，否则选择首个已配置项。选中不可用的配置不会转而调用其他服务商。

修改 `.env` 后重建容器环境，再刷新页面：

```powershell
docker compose -f compose.yml -f compose.agent.yml up -d --build --no-deps api agent
```

如果部署还启用了 `compose.radio.yml` 等覆盖文件，应在同一条命令中继续带上这些文件。单纯 `docker compose restart` 不会更新环境变量。

聊天框底部显示“服务商 · .env 中配置的型号”。切换后下一轮消息使用选中的模型，原对话保留。正在执行或等待补充的轮次固定使用该轮的模型；历史回复保留其实际配置的型号。服务端持久化配置 ID、型号、接口和协议参数，不保存密钥。恢复时若型号或接口已经改变，会拒绝继续，防止恢复到另一模型；密钥轮换不影响检查点。

`GET /airtwin/agent/models` 需要登录，仅返回配置 ID、服务商、型号及是否配置完整，不返回密钥或接口地址。新任务仅接受配置 ID，不接受浏览器传入的 URL 或密钥。接口地址必须是完整 HTTPS Chat Completions 路径，禁止包含用户名、密码、查询参数和 fragment。

OpenAI 使用 `max_completion_tokens`；DeepSeek 与通义千问采用各自非思考工具调用配置。具体型号须支持所配协议；这里不把同一服务商的所有模型都视为兼容。协议依据：[OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create)、[通义千问 OpenAI 兼容接口](https://www.alibabacloud.com/help/en/model-studio/compatibility-of-openai-with-dashscope)。

需要同一服务商下多个可选型号时，在 `.env` 的 `AGENT_MODELS_JSON` 配置目录，目录只引用环境变量名，型号仍从相应 `modelEnv` 读取，例如：

```dotenv
AGENT_OPENAI_FAST_MODEL=填写第一个型号ID
AGENT_OPENAI_STRONG_MODEL=填写第二个型号ID
AGENT_MODELS_JSON='[{"id":"openai-fast","provider":"OpenAI","modelEnv":"AGENT_OPENAI_FAST_MODEL","urlEnv":"AGENT_OPENAI_URL","keyEnv":"AGENT_OPENAI_KEY","url":"https://api.openai.com/v1/chat/completions","tokenParameter":"max_completion_tokens","options":{"parallel_tool_calls":false}},{"id":"openai-strong","provider":"OpenAI","modelEnv":"AGENT_OPENAI_STRONG_MODEL","urlEnv":"AGENT_OPENAI_URL","keyEnv":"AGENT_OPENAI_KEY","url":"https://api.openai.com/v1/chat/completions","tokenParameter":"max_completion_tokens","options":{"parallel_tool_calls":false}}]'
AGENT_DEFAULT_MODEL=openai-fast
```

自定义目录替换内置目录，最多 32 项。使用额外环境变量时，须通过自己的 Compose 覆盖文件把相应变量同时传给 `api` 和 `agent` 两个服务，避免目录与工作进程配置不一致。普通四种配置的变量已在 `compose.agent.yml` 统一传入。

现有 `AGENT_INPUT_PER_MILLION` / `AGENT_OUTPUT_PER_MILLION` 费率只用于原 `default` 配置，其他服务商保持“费率未配置”，不会套用 DeepSeek 的费用估算。每日调用量、token 预算与限流仍共享。
