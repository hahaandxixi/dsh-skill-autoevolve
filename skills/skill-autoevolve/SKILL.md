---
name: skill-autoevolve
description: 记录项目实际使用的 skill 与经验，供受控的 skill 迭代流水线使用。
whenToUse: 想知道某个项目用过哪些 skill、记录优化证据，或准备用 skill-iteration 做受控优化时使用。
---

# Skill Auto-evolve

本插件记录每个 DSH Session 通过 `skill` 工具实际加载的 skill：

- 时间
- Session ID
- 项目 cwd
- skill 名称
- 是否报错

数据在：

```text
%DSH_HOME%\skill-autoevolve\usage.jsonl
```

以及手工记录的经验：

```text
%DSH_HOME%\skill-autoevolve\lessons.jsonl
```

## 用途

1. 用 `skill_usage_report` 查看某项目实际用了哪些 skill。
2. 用 `skill_lesson_record` 记录一次真实经验（触发场景、要保留的行为、验证方式）。
3. 将高频/高失败 skill 交给 `skill-iteration` 流水线：

```powershell
node tools/skill-iteration/cli.mjs iterate --skill <name> --note "使用证据..."
```

## 自动优化边界

- 只对 `autoApply` 白名单且位于项目 `.dsh/skills` 的 skill 自动优化；
- 使用当前 DSH 会话的模型服务，不额外读取或保存 API key；
- 必须有 `eval`，否则不会自动应用；
- 自动生成的内容先进入候选，再 validate/eval/备份/应用；
- 输出被截断、校验失败或 eval 失败时不会应用；
- 只读取 usage/lessons 与目标 skill，不读取对话正文。

