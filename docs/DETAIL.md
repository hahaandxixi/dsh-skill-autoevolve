# Skill auto-evolve

DSH 插件：记录项目实际加载的 skill 与经验，为受控的 skill 自我优化提供证据。

## 能力

- 监听 `tools/result` 中的 `skill` 调用；
- 写入 `%DSH_HOME%\skill-autoevolve\usage.jsonl`；
- 提供 `skill_usage_report` 与 `skill_lesson_record` 工具；
- 注册 `skill-autoevolve` skill，说明证据如何交给 `skill-iteration`；
- 对 `autoApply` 白名单中的本地 skill，使用当前 DSH 模型生成一个小节，经候选、validate、eval、备份后自动应用。

## 自动模式边界

- 只处理项目 `.dsh/skills` 中存在且列入 `autoApply` 的 skill；
- 必须有 `eval`，否则不自动应用；
- 输出被截断、校验失败或 eval 失败时不会应用；
- 自动应用写入 `.skill-iteration/ledger.jsonl` 和 `%DSH_HOME%/skill-autoevolve/automation.log`；
- 不读取对话正文或凭据。

## 数据格式

```json
{"at":"...","session":"...","project":"D:\\jbcode","skill":"ui-ux-pro-max","ok":true}
```

## 配置

默认数据目录为 `%DSH_HOME%\skill-autoevolve`。可以在 bundle 的 config 中设置：

```yaml
config:
  dataDir: "D:/path/to/data"
```

详见 `skills/skill-autoevolve/SKILL.md`。

