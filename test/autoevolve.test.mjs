import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  aggregateUsage,
  apply,
  buildTools,
  readUsage,
  skillProvider,
  usageFile,
} from "../index.js";

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "dsh-skill-autoevolve-"));
}

test("records skill loads from tools/result with project and error state", () => {
  const dataDir = tempDir();
  let handler;
  const registeredTools = [];
  const ctx = {
    on(event, fn) {
      assert.equal(event, "tools/result");
      handler = fn;
    },
    tools: { register: (tool) => registeredTools.push(tool) },
    skills: { registerProvider: (factory) => factory() },
    logger: { debug() {} },
  };
  apply(ctx, { dataDir });
  handler(
    { name: "skill", arguments: { name: "ui-ux-pro-max" }, agent: { id: "s1", session: { header: { cwd: "D:\\jbcode" } } } },
    { isError: false },
  );
  handler(
    { name: "skill", arguments: { name: "impeccable" }, agent: { id: "s2", session: { header: { cwd: "D:\\jbcode" } } } },
    { isError: true },
  );
  handler({ name: "read", arguments: {} }, { isError: false });
  const rows = readUsage({ dataDir });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].project, "D:\\jbcode");
  assert.equal(rows[1].ok, false);
  const aggregate = aggregateUsage(rows, "D:\\jbcode");
  assert.equal(aggregate.length, 2);
  assert.equal(aggregate.find((row) => row.skill === "impeccable").errors, 1);
  assert.deepEqual(registeredTools.map((tool) => tool.name), ["skill_usage_report", "skill_lesson_record"]);
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test("report and lesson tools use the configured data directory", async () => {
  const dataDir = tempDir();
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(usageFile({ dataDir }), [
    JSON.stringify({ at: "2026-12-06T01:00:00Z", project: "D:\\jbcode", skill: "ui-ux-pro-max", ok: true }),
    JSON.stringify({ at: "2026-12-06T01:01:00Z", project: "D:\\jbcode", skill: "ui-ux-pro-max", ok: false }),
  ].join("\n"), "utf8");
  const tools = buildTools({ dataDir });
  const report = await tools[0].execute({ project: "D:\\jbcode" });
  assert.match(report, /ui-ux-pro-max/);
  assert.match(report, /2/);
  const message = await tools[1].execute({ skill: "ui-ux-pro-max", note: "加载后仍缺焦点规则", project: "D:\\jbcode" });
  assert.match(message, /已记录/);
  const lessons = fs.readFileSync(path.join(dataDir, "lessons.jsonl"), "utf8");
  assert.match(lessons, /缺焦点规则/);
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test("skill provider exposes the usage workflow skill", async () => {
  const list = await skillProvider.list();
  assert.equal(list.length, 1);
  assert.equal(list[0].name, "skill-autoevolve");
  const full = await skillProvider.get(list[0]);
  assert.match(full.content, /skill_usage_report/);
});
