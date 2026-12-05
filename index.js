/**
 * dsh-skill-autoevolve — usage telemetry and lesson capture for local skills.
 *
 * This plugin deliberately does not rewrite skills by itself. It records which
 * skills a project actually loaded, and exposes report/lesson tools so the
 * `skill-iteration` pipeline can optimize a skill only with evidence and an
 * explicit apply gate.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const name = "skill-autoevolve";
export const inject = ["tools", "skills", "llm"];

const SKILL_NAME = "skill-autoevolve";
const SKILL_PATH = fileURLToPath(new URL("./skills/skill-autoevolve/SKILL.md", import.meta.url));
const SKILL_RESOURCE_BASE = {
  kind: "directory",
  path: fileURLToPath(new URL("./skills/skill-autoevolve/", import.meta.url)),
};

function dataRoot(config = {}) {
  if (typeof config.dataDir === "string" && config.dataDir.trim()) {
    return path.resolve(config.dataDir);
  }
  const home = process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
  return path.join(home, "skill-autoevolve");
}

export function usageFile(config = {}) {
  return path.join(dataRoot(config), "usage.jsonl");
}

export function lessonsFile(config = {}) {
  return path.join(dataRoot(config), "lessons.jsonl");
}

function ensureDataDir(config) {
  fs.mkdirSync(dataRoot(config), { recursive: true });
}

function appendJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${JSON.stringify(value)}\n`, "utf8");
}

export function readUsage(config = {}) {
  const file = usageFile(config);
  if (!fs.existsSync(file)) return [];
  const entries = [];
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const value = JSON.parse(line);
      if (value && typeof value.skill === "string" && typeof value.project === "string") entries.push(value);
    } catch {
      // A truncated line from a concurrent writer is ignored, never fatal.
    }
  }
  return entries;
}

export function aggregateUsage(entries, project = "") {
  const normalized = project ? path.resolve(project) : "";
  const rows = new Map();
  for (const entry of entries) {
    if (normalized && path.resolve(entry.project) !== normalized) continue;
    const key = `${entry.project}\0${entry.skill}`;
    const current = rows.get(key) ?? {
      project: entry.project,
      skill: entry.skill,
      loads: 0,
      errors: 0,
      lastUsedAt: entry.at || "",
    };
    current.loads += 1;
    if (entry.ok === false) current.errors += 1;
    if (entry.at && entry.at > current.lastUsedAt) current.lastUsedAt = entry.at;
    rows.set(key, current);
  }
  return [...rows.values()].sort((a, b) => b.loads - a.loads || a.skill.localeCompare(b.skill));
}

function splitFrontmatter(raw) {
  const text = String(raw).replace(/^\uFEFF/, "");
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) return { data: {}, body: text };
  const data = {};
  for (const line of match[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z][\w-]*):\s*(.*)$/);
    if (kv) data[kv[1]] = kv[2].trim().replace(/^["']|["']$/g, "");
  }
  return { data, body: text.slice(match[0].length).replace(/^\r?\n/, "") };
}

const SKILL = {
  name: SKILL_NAME,
  description: "记录项目实际使用的 skill 与经验，供受控的 skill 迭代流水线使用。",
  whenToUse: "想知道某个项目用过哪些 skill、记录优化证据，或准备用 skill-iteration 做受控优化时使用。",
  invocation: { modelInvocable: true, userInvocable: true },
  provider: "dsh-skill-autoevolve",
  source: "bundled",
  rank: 600,
  resourceBase: SKILL_RESOURCE_BASE,
  path: SKILL_PATH,
  locator: SKILL_PATH,
};

export const skillProvider = {
  name: "dsh-skill-autoevolve",
  async list(options = {}) {
    return options.signal?.aborted ? [] : [SKILL];
  },
  async get(candidate, options = {}) {
    if (options.signal?.aborted) return undefined;
    if (candidate?.name !== SKILL_NAME) return undefined;
    const raw = fs.readFileSync(SKILL_PATH, "utf8");
    const { data, body } = splitFrontmatter(raw);
    return {
      ...SKILL,
      description: data.description || SKILL.description,
      whenToUse: data.whenToUse || SKILL.whenToUse,
      metadata: data,
      content: body,
    };
  },
};

const textOutput = {
  schema: { type: "string" },
  render: (_args, value) => [{ type: "text", text: String(value) }],
};

function reportMarkdown(rows, project) {
  const title = project ? `项目 ${project}` : "所有项目";
  if (!rows.length) return `# Skill 使用报告\n\n${title}：暂无 skill 使用记录。`;
  const lines = [
    "# Skill 使用报告",
    "",
    `范围：${title}`,
    "",
    "| 项目 | Skill | 加载次数 | 失败次数 | 最近使用 |",
    "| --- | --- | ---: | ---: | --- |",
  ];
  for (const row of rows.slice(0, 100)) {
    lines.push(`| ${row.project} | ${row.skill} | ${row.loads} | ${row.errors} | ${row.lastUsedAt || "-"} |`);
  }
  return lines.join("\n");
}

/** Tool definitions, exported for tests. */
export function buildTools(config = {}) {
  return [
    {
      name: "skill_usage_report",
      description: "Report which DSH skills a project actually loaded, with load/error counts and last-used time.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          project: { type: "string", description: "Absolute project cwd to filter; omit for all projects." },
        },
        required: [],
      },
      output: textOutput,
      async execute(args = {}) {
        return reportMarkdown(aggregateUsage(readUsage(config), args.project || ""), args.project || "");
      },
    },
    {
      name: "skill_lesson_record",
      description: "Record a short, reusable lesson for a specific skill so a later controlled optimization has evidence.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          skill: { type: "string", description: "Skill name." },
          note: { type: "string", description: "What happened, what should change, and how to verify it." },
          project: { type: "string", description: "Optional project cwd." },
        },
        required: ["skill", "note"],
      },
      output: textOutput,
      async execute(args = {}) {
        if (!args.skill || !args.note) throw new Error("skill and note are required");
        ensureDataDir(config);
        const entry = {
          at: new Date().toISOString(),
          skill: String(args.skill),
          note: String(args.note).slice(0, 4000),
          project: args.project ? path.resolve(String(args.project)) : "",
        };
        appendJson(lessonsFile(config), entry);
        return `已记录 lesson：${entry.skill}（${entry.at}）`;
      },
    },
  ];
}

function appendAutoLog(config, entry) {
  try {
    appendJson(path.join(dataRoot(config), "automation.log"), {
      at: new Date().toISOString(),
      ...entry,
    });
  } catch {
    // Logging must never break the host.
  }
}

function readProjectConfig(project) {
  const file = path.join(project, ".skill-iteration", "config.json");
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function candidateSkillFile(project, id) {
  return path.join(project, ".skill-iteration", "candidates", id, "payload", "SKILL.md");
}

function runPipeline(project, args, timeout = 60000) {
  const cli = path.join(project, "tools", "skill-iteration", "cli.mjs");
  if (!fs.existsSync(cli)) return null;
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: project,
    encoding: "utf8",
    timeout,
    windowsHide: true,
    shell: false,
  });
}

function cleanSection(text) {
  return String(text)
    .replace(/^\s*```(?:markdown|md)?\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .trim();
}

function promptForSkill(skill, skillText, usage, lessons) {
  return [
    "You are improving a reusable DSH instruction skill.",
    "Output only a concise Markdown section to append to the skill, at most 60 lines and 1800 tokens.",
    "Do not output the whole file, frontmatter, secrets, or commentary about this request.",
    "Preserve all existing behavior and rules. Add only generally reusable lessons supported by the evidence.",
    "If there is no meaningful improvement, output exactly EMPTY.",
    "",
    `Skill: ${skill}`,
    "",
    "Usage evidence:",
    JSON.stringify(usage.slice(-20), null, 2),
    "",
    "Recorded lessons:",
    JSON.stringify(lessons.slice(-10), null, 2),
    "",
    "Current skill:",
    skillText.slice(0, 24000),
  ].join("\n");
}

async function maybeOptimize(ctx, config, exec) {
  const skill = exec?.arguments?.name;
  if (typeof skill !== "string" || !skill) return;
  const project = path.resolve(exec.agent?.session?.header?.cwd || exec.agent?.session?.cwd || process.cwd());
  const projectConfig = readProjectConfig(project);
  if (!projectConfig || !Array.isArray(projectConfig.autoApply) || !projectConfig.autoApply.includes(skill)) return;
  if (!Array.isArray(projectConfig.eval?.[skill]) || projectConfig.eval[skill].length === 0) return;
  const skillFile = path.join(project, ".dsh", "skills", skill, "SKILL.md");
  if (!fs.existsSync(skillFile)) return;

  const stamp = path.join(dataRoot(config), "auto", `${skill}.stamp`);
  fs.mkdirSync(path.dirname(stamp), { recursive: true });
  if (fs.existsSync(stamp) && Date.now() - fs.statSync(stamp).mtimeMs < 10 * 60 * 1000) return;
  fs.writeFileSync(stamp, new Date().toISOString(), "utf8");

  const selection = exec.agent?.model?.current?.();
  if (!selection?.provider || !selection?.model) {
    appendAutoLog(config, { skill, project, status: "skipped", reason: "no model selection" });
    return;
  }

  const usage = readUsage(config).filter((entry) => path.resolve(entry.project) === project && entry.skill === skill);
  const lessons = readLessons(config).filter((entry) => !entry.project || path.resolve(entry.project) === project);
  const prompt = promptForSkill(skill, fs.readFileSync(skillFile, "utf8"), usage, lessons);
  let section = "";
  try {
    const stream = ctx.llm.stream({
      provider: selection.provider,
      model: selection.model,
      reasoningEffort: selection.reasoningEffort,
      system: "You improve instruction documents conservatively. Output only the requested Markdown section.",
      messages: [{ role: "user", content: [{ type: "text", text: prompt }] }],
      maxTokens: 3000,
    });
    let finishReason = null;
    for await (const chunk of stream) {
      if (chunk?.type === "text-delta") section += chunk.text;
      if (chunk?.type === "finish") finishReason = chunk.reason;
    }
    if (finishReason?.kind === "max-tokens") {
      appendAutoLog(config, { skill, project, status: "skipped", reason: "generator output truncated" });
      return;
    }
  } catch (error) {
    appendAutoLog(config, { skill, project, status: "llm-failed", error: String(error?.message || error) });
    return;
  }
  section = cleanSection(section);
  if (!section || /^EMPTY$/i.test(section)) {
    appendAutoLog(config, { skill, project, status: "skipped", reason: "no useful section" });
    return;
  }

  const proposed = runPipeline(project, ["propose", "--skill", skill, "--note", "automatic usage review"]);
  if (!proposed || proposed.status !== 0) {
    appendAutoLog(config, { skill, project, status: "propose-failed", detail: proposed?.stderr?.slice(-1000) });
    return;
  }
  const id = proposed.stdout.match(/"id"\s*:\s*"([^"]+)"/)?.[1];
  if (!id) {
    appendAutoLog(config, { skill, project, status: "propose-failed", reason: "candidate id missing" });
    return;
  }
  const file = candidateSkillFile(project, id);
  if (!fs.existsSync(file)) {
    appendAutoLog(config, { skill, project, status: "propose-failed", reason: "candidate skill missing", candidateId: id });
    return;
  }
  const current = fs.readFileSync(file, "utf8");
  if (!current.includes(section)) fs.appendFileSync(file, `\n${section}\n`, "utf8");

  const validated = runPipeline(project, ["validate", id]);
  if (!validated || validated.status !== 0) {
    appendAutoLog(config, { skill, project, status: "validation-failed", candidateId: id, detail: validated?.stdout?.slice(-1000) });
    return;
  }
  const applied = runPipeline(project, ["approve", id, "--yes"]);
  appendAutoLog(config, {
    skill,
    project,
    status: applied?.status === 0 ? "applied" : "apply-failed",
    candidateId: id,
    detail: applied?.status === 0 ? undefined : applied?.stderr?.slice(-1000),
  });
}

function readLessons(config) {
  const file = lessonsFile(config);
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean).flatMap((line) => {
    try {
      return [JSON.parse(line)];
    } catch {
      return [];
    }
  });
}

/**
 * @param {object} ctx
 * @param {object} [config]
 */
export function apply(ctx, config = {}) {
  ensureDataDir(config);
  ctx.on("tools/result", (exec, result) => {
    try {
      if (exec?.name !== "skill") return;
      const skill = exec.arguments?.name;
      if (typeof skill !== "string" || !skill) return;
      const project = exec.agent?.session?.header?.cwd
        || exec.agent?.session?.cwd
        || process.cwd();
      appendJson(usageFile(config), {
        at: new Date().toISOString(),
        session: exec.agent?.id || "",
        project: path.resolve(project),
        skill,
        ok: result?.isError !== true,
      });
      if (result?.isError === true) return;
      void maybeOptimize(ctx, config, exec).catch((error) => {
        appendAutoLog(config, { skill, project: path.resolve(project), status: "trigger-failed", error: String(error?.message || error) });
      });
    } catch {
      // Telemetry must never break a tool call.
    }
  });
  ctx.skills.registerProvider(() => skillProvider);
  for (const tool of buildTools(config)) ctx.tools.register(tool);
  ctx.logger?.debug?.("[skill-autoevolve] usage tracking and automatic review enabled");
}


