# Skill auto-evolve

记录项目实际使用的 skill 与经验，为受控的 skill 优化提供证据。

## 数据

```text
%DSH_HOME%\skill-autoevolve\usage.jsonl
%DSH_HOME%\skill-autoevolve\lessons.jsonl
```

`usage.jsonl` 每条记录包含：

```json
{
  "at": "2026-12-06T01:20:00.000Z",
  "session": "session-id",
  "project": "D:\\jbcode",
  "skill": "ui-ux-pro-max",
  "ok": true
}
```

## 工具

- `skill_usage_report`：按项目汇总 skill 加载次数、失败次数和最近使用时间。
- `skill_lesson_record`：记录一条可复用经验，供后续生成候选。

## 自动优化

插件监听 `tools/result` 中的真实 `skill` 调用，并写入 usage。

对满足以下条件的 skill，插件会在加载后使用**当前 DSH 会话的 LLM 服务**自动生成一个补充小节：

- skill 位于项目 `.dsh/skills/<name>/SKILL.md`；
- skill 在项目 `.skill-iteration/config.json` 的 `autoApply` 中；
- 该 skill 配置了至少一条 `eval`；
- 同一个 skill 10 分钟内最多触发一次。

生成后自动走：

```text
propose → 写入候选 → validate → eval → backup → apply
```

输出截断、校验失败或 eval 失败都不会应用。自动应用写入 ledger 和 `automation.log`。

## 社区索引安装

这个插件以社区插件形式发布。打开 DSH 的 **插件 → 发现**，添加索引源：

```text
https://raw.githubusercontent.com/hahaandxixi/dsh-skill-autoevolve/main/market/index.json
```

确认来源后即可安装。官方 DSH 仓库暂不接受外部 PR，因此这里使用官方支持的社区插件索引方式。

## 与流水线配合

也可以手动运行：

```powershell
# 查看项目实际使用的 skill
# 通过 skill_usage_report 工具查询，或直接读取 usage.jsonl

# 为高频/高失败 skill 生成候选
node tools/skill-iteration/cli.mjs iterate --skill <name> --note "usage: 12 loads, 3 errors; ..."

# 人工批准
node tools/skill-iteration/cli.mjs approve <candidate-id> --yes
```

插件只负责观察和记录，不自动改 skill；应用仍由 `skill-iteration` 的 `approve` 控制。

