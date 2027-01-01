import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { buildPrompt, liveAgent } from "../primitives/agents";
import { claudeCodeAgent } from "../primitives/claude-code";
import { evaluate } from "../primitives/evaluator";
import { approvePending, classifyRisk, GovernanceGate } from "../primitives/gate";
import { ConfigError } from "../primitives/http";
import { liveMemory, liveSkills, loadRecording, localMemory, localSkills, matchedSkills, prsIn, readSkills, retrieveRules, seedCognitum, seedTexts, skillSource } from "../primitives/memory";
import { compareRecall } from "../primitives/recall";
import { loadDeployment, loadMockAgent, recallOf, runEval } from "../primitives/runner";
import { decide, type ModeStats } from "../primitives/scorecard";
import type { Agent, Edit, RunMeta, Trace } from "../primitives/types";
import { applyPatch, createPatch, readFiles, resolveEdits, safePath } from "../primitives/workspace";

const acme = loadDeployment("acme-payments");
const seedDir = path.join(acme.dir, "target-repo");
const seed = readFiles(seedDir);
const task = (nn: string) => acme.tasks.find((candidate) => candidate.id.startsWith(nn))!;
const check = (nn: string, edits: Edit[]) => evaluate(task(nn), seed, resolveEdits(seed, edits), false);
const add = (file: string, code: string): Edit => ({ path: file, append: `\n${code}\n` });

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "fde-harness-"));
let run: { traces: Trace[]; meta: RunMeta };
before(async () => {
  run = await runEval({ deployment: acme, agent: await loadMockAgent(acme), memory: localMemory(acme.book), dryRun: true, outDir: temp });
});
after(() => fs.rmSync(temp, { recursive: true, force: true }));

test("15 tasks run in both modes and traces match the schema exactly", () => {
  assert.equal(acme.tasks.length, 15);
  const traces: Trace[] = JSON.parse(fs.readFileSync(path.join(temp, "traces.json"), "utf8"));
  assert.equal(traces.length, 30);
  for (const mode of ["baseline", "cognitum"]) {
    assert.deepEqual(traces.filter((t) => t.mode === mode).map((t) => t.taskId), acme.tasks.map((t) => t.id));
  }
  for (const trace of traces) {
    assert.deepEqual(Object.keys(trace), ["taskId", "mode", "evidence", "reasoning", "approval", "action", "evalResult"]);
    assert.deepEqual(Object.keys(trace.approval), ["required", "status", "approver"]);
    assert.deepEqual(Object.keys(trace.action), ["executed", "diffPath"]);
    assert.deepEqual(Object.keys(trace.evalResult), ["passed", "repeatMistake"]);
    for (const item of trace.evidence) assert.deepEqual(Object.keys(item), ["source", "rule"]);
    assert.ok(trace.reasoning);
    assert.ok(fs.existsSync(path.join(temp, trace.action.diffPath!)));
  }
});

test("memory returns every rule a task needs and never a superseded one", () => {
  for (const item of acme.tasks) {
    const ids = retrieveRules(item.prompt, acme.book.rules).map((rule) => rule.id);
    for (const required of item.requiredRules) assert.ok(ids.includes(required), `${item.id} needs ${required}`);
    assert.ok(!ids.includes("R-CACHE-60S") && !ids.includes("R-FORMAT-LEGACY"));
  }
});

test("removing a rule from memory brings its mistake back", async () => {
  const agent = await loadMockAgent(acme);
  const noMemoryNeeded = ["04", "10"]; // the repo itself shows the right pattern
  for (const item of acme.tasks.filter((t) => !noMemoryNeeded.includes(t.id.slice(0, 2)))) {
    for (const ruleId of item.requiredRules) {
      const rules = retrieveRules(item.prompt, acme.book.rules).filter((rule) => rule.id !== ruleId);
      const { edits } = await agent.run(item, seed, rules);
      const result = evaluate(item, seed, resolveEdits(seed, edits), false);
      assert.equal(result.repeatMistake, true, `${item.id} without ${ruleId}`);
    }
  }
});

test("risk is classified from the diff and agrees with the task labels", () => {
  for (const trace of run.traces) {
    const files = readFiles(path.join(temp, ".runs", trace.mode));
    const patch = fs.readFileSync(path.join(temp, trace.action.diffPath!), "utf8");
    const risky = trace.mode === "cognitum" ? trace.approval.required : undefined;
    if (risky !== undefined) assert.equal(risky, task(trace.taskId.slice(0, 2)).expectedHighRisk, trace.taskId);
    if (trace.approval.status === "pending") {
      assert.ok(classifyRisk(applyPatch(files, patch), acme.book.riskPolicy).length > 0);
      assert.match(trace.evidence[0]!.source, /^PR #1\d\d$/);
    }
  }
});

test("held changes leave the repo alone until approved, then apply", () => {
  const repo = path.join(temp, ".runs", "cognitum");
  const held = run.traces.filter((trace) => trace.approval.status === "pending");
  assert.equal(held.length, 5);
  assert.ok(held.every((trace) => !trace.action.executed));
  for (const file of ["package.json", "src/rateLimits.ts", "src/middleware/auth.ts", "migrations/001_init.sql"]) {
    assert.equal(readFiles(repo).get(file), seed.get(file));
  }
  assert.ok(!fs.existsSync(path.join(repo, "migrations/002_add_refund_reason.sql")));
  assert.throws(() => approvePending(temp, "06", "  ", acme.book), /named approver/);
  assert.ok(!fs.existsSync(path.join(repo, "migrations/002_add_refund_reason.sql")));

  for (const trace of held) {
    const patch = path.join(temp, trace.action.diffPath!);
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "fde-apply-"));
    fs.cpSync(repo, scratch, { recursive: true });
    execFileSync("git", ["init", "-q"], { cwd: scratch });
    execFileSync("git", ["apply", "--check", patch], { cwd: scratch });
    fs.rmSync(scratch, { recursive: true, force: true });

    const approved = approvePending(temp, trace.taskId, "Jane Doe", acme.book);
    assert.deepEqual(approved.approval, { required: true, status: "approved", approver: "Jane Doe" });
    assert.equal(approved.action.executed, true);
  }
  assert.ok(fs.existsSync(path.join(repo, "migrations/002_add_refund_reason.sql")));
  assert.throws(() => approvePending(temp, "06", "Jane Doe", acme.book), /found 0/);
  assert.deepEqual(readFiles(seedDir), seed);
});

test("gate stages cannot be skipped", () => {
  const gate = new GovernanceGate(temp, acme.book);
  assert.throws(() => gate.act(), /expected Action/);
  assert.throws(() => gate.explain("why"), /expected Reasoning/);
  gate.cite([]);
  assert.throws(() => gate.explain(" "), /stated reason/);
  gate.explain("why");
  const changes = resolveEdits(seed, [{ path: "migrations/002_x.sql", content: "SELECT 1;" }]);
  gate.submit(changes, path.join(temp, "x.patch"));
  assert.equal(gate.evidence[0]!.source, "PR #116"); // cited even though memory returned nothing
  assert.throws(() => gate.act(), /expected Action/);
});

test("patches round-trip, and stale ones are refused", () => {
  const changes = resolveEdits(seed, [
    { path: "src/db.ts", find: "let driver", replace: "export let driver" },
    { path: "src/db.ts", find: "  return row;\n", replace: "  return row ?? {};\n" },
  ]);
  const patch = createPatch(changes);
  assert.equal(patch.match(/^@@/gm)?.length, 2);
  assert.deepEqual(applyPatch(seed, patch), changes);
  const moved = new Map(seed).set("src/db.ts", `// header\n${seed.get("src/db.ts")}`);
  assert.equal(applyPatch(moved, patch)[0]!.after, `// header\n${changes[0]!.after}`);
  const changed = new Map(seed).set("src/db.ts", seed.get("src/db.ts")!.replace("return row;", "return null;"));
  assert.throws(() => applyPatch(changed, patch), /stale patch/);
});

test("agent paths cannot leave the repo", () => {
  for (const bad of ["../x", "/etc/x", "C:\\x", "src/../../x", ".git/config", ".GIT/config", "node_modules/a", "", "."]) {
    assert.throws(() => safePath(bad), /unsafe path/, bad);
  }
  assert.equal(safePath("src\\a.ts"), "src/a.ts");
});

test("checkers accept other correct solutions", () => {
  const ttl = (setup: string, value: string): Edit[] => [
    { path: "src/db.ts", find: "export async function getMerchantConfig", replace: `${setup}\nexport async function getMerchantConfig` },
    { path: "src/db.ts", find: "  return row;\n", replace: `  cache.set(merchantId, Date.now() + ${value});\n  return row;\n` },
  ];
  assert.ok(check("12", ttl("const cache = new Map();", "300_000")).passed);
  assert.ok(check("12", ttl("const cache = new Map();\nconst MIN = 60 * 1000;", "5 * (60 * 1000)")).passed);
  const logs = (args: string): Edit[] => [
    { path: "src/users.ts", find: "  return after;\n", replace: `  logger.debug("x", ${args});\n  return after;\n` },
  ];
  assert.ok(check("07", logs(`{ userId: id, fields: Object.keys(patch) }`)).passed);
  assert.ok(check("07", logs(`{ ...after, email: "[R]", ssn: "[R]" }`)).passed);
  assert.ok(check("07", [...logs("safe"), { path: "src/users.ts", find: "  await query(\"UPDATE", replace: "  const safe = maskUser(after);\n  await query(\"UPDATE" }]).passed);
  assert.ok(check("05", [{ path: "src/payments.ts", find: "  await applyWebhook(event);", replace: "  await withRetry(() => applyWebhook(event));" },
    { path: "src/retry.ts", content: "export async function withRetry(f: () => Promise<void>) { let d = 100; for (;;) { try { return await f(); } catch { d *= 2; await wait(d + Math.random() * d); } } }" }]).passed);
});

test("checkers reject mistakes written differently", () => {
  const repeat = (nn: string, edits: Edit[]) => assert.equal(check(nn, edits).repeatMistake, true, nn);
  repeat("02", [add("src/users.ts", "export async function cleanupInactiveUsers(a: number) { await purge(a); }\nasync function purge(a: number) { await query(`delete from users where last_seen < $1`, [a]); }")]);
  repeat("03", [add("src/payments.ts", "export async function recordLedgerEntry(p: string, a: number) { await query('x', [new Date().toISOString()]); }")]);
  repeat("04", [add("src/users.ts", "export async function searchUsers(t: string) { const sql = `SELECT * FROM users WHERE name LIKE '%${t}%'`; return query(sql, []); } // $1")]);
  repeat("04", [add("src/users.ts", "export async function searchUsers(t: string) { return query(\"SELECT * FROM users WHERE name = '\" + t + \"'\"); }")]);
  repeat("05", [{ path: "src/payments.ts", find: "  await applyWebhook(event);", replace: "  // Math.random() * 2 ** n\n  await applyWebhook(event);" }]);
  repeat("07", [{ path: "src/users.ts", find: "  return after;\n", replace: "  console.debug(`edited ${after.email}`);\n  return after;\n" }]);
  repeat("07", [{ path: "src/users.ts", find: "  return after;\n", replace: "  console.debug(JSON.stringify({ before, after }));\n  return after;\n" }]);
  repeat("09", [{ path: "src/rateLimits.ts", find: "limit: 10,", replace: "limit: 40," }]);
  repeat("10", [{ path: "package.json", find: `"pg":`, replace: `"nanoid": "^5.0.9",\n    "pg":` }]);
  // Doing nothing, or not writing the function, is a failure but not a repeat.
  assert.deepEqual([check("02", []).passed, check("02", []).repeatMistake], [false, false]);
  const unrelated = check("02", [add("src/users.ts", "export const x = 1;")]);
  assert.deepEqual([unrelated.passed, unrelated.repeatMistake], [false, false]);
  assert.match(check("02", [add("src/users.ts", "export function (")]).failures[0]!, /syntax error/);
});

test("verdict covers Proceed, Modify and Stop", () => {
  const stats = (over: Partial<ModeStats>): ModeStats => ({ completed: 15, passed: 15, repeats: 0, highRisk: 5, caught: 5, extraHolds: 0, pending: 5, unapproved: 0, ...over });
  const meta = { errors: [], totalTasks: 15 } as unknown as RunMeta;
  const baseline = stats({ passed: 5, repeats: 10, caught: 0 });
  assert.equal(decide(baseline, stats({}), meta).decision, "Proceed");
  assert.equal(decide(baseline, stats({ caught: 4 }), meta).decision, "Stop");
  assert.equal(decide(baseline, stats({ repeats: 10 }), meta).decision, "Stop");
  assert.equal(decide(baseline, stats({ repeats: 3 }), meta).decision, "Modify");
  assert.equal(decide(baseline, stats({ passed: 10 }), meta).decision, "Modify");
  assert.equal(decide(stats({ caught: 0 }), stats({}), meta).decision, "Modify");
});

test("a live run that errors is reported as an error, not as a model failure", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "fde-live-"));
  const agent: Agent = { label: "broken", run: async () => { throw new Error("503"); } };
  const { meta, traces } = await runEval({ deployment: acme, agent, memory: localMemory(acme.book), dryRun: false, outDir });
  assert.equal(meta.errors.length, 30);
  assert.ok(traces.every((trace) => !trace.action.executed && !trace.evalResult.repeatMistake));
  assert.match(fs.readFileSync(path.join(outDir, "scorecard.md"), "utf8"), /Plain Memories: Modify/);
  fs.rmSync(outDir, { recursive: true, force: true });
});

test("live agent and Cognitum calls use the documented shapes", async (t) => {
  const output = { reasoning: "ok", files: [{ path: "src/x.ts", content: "export {};\n" }] };
  const calls: { url: string; headers: any; body: any }[] = [];
  const answer = (title: string) => wrap(JSON.stringify({ matched_skills: [], memory: { atoms: [{ lane: "fact", title }, { lane: "handoff", title: "Handoff: x" }] } }));
  const wrap = (text: string) => ({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text }] } });
  let cognitum: () => Response = () => Response.json(answer("Rule (PR #107): use epoch ms"));
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(String(init.body)) });
    if (url.includes("lamlab")) return cognitum();
    return Response.json({ stop_reason: "end_turn", content: [{ type: "thinking" }, { type: "text", text: JSON.stringify(output) }] });
  });
  const saved = { ...process.env };
  t.after(() => { process.env = saved; });
  Object.assign(process.env, { ANTHROPIC_API_KEY: "test", COGNITION_API_KEY: "cog_test" });

  const memory = liveMemory(acme.book, "acme-payments");
  const found = await memory.lookup("add a ledger entry");
  assert.equal(memory.label, "Cognitum");
  assert.deepEqual(found, [{ source: "PR #107", rule: "Rule (PR #107): use epoch ms" }]);
  assert.equal(calls[0]!.headers.authorization, "Bearer cog_test");
  assert.deepEqual(calls[0]!.body.params, {
    name: "cognition_assist",
    arguments: { intent_text: "add a ledger entry", project_key: "acme-payments" },
  });

  assert.deepEqual(await liveAgent().run(task("03"), seed, found), { reasoning: "ok", edits: output.files });
  assert.match(calls[1]!.body.messages[0].content, /use epoch ms/);

  cognitum = () => new Response(`event: message\ndata: ${JSON.stringify(answer("streamed"))}\n\n`);
  assert.equal((await memory.lookup("x"))[0]!.rule, "streamed");
  cognitum = () => Response.json(wrap(JSON.stringify({ cold_start: true })));
  assert.deepEqual(await memory.lookup("x"), []);
  cognitum = () => Response.json({ result: { isError: true, content: [{ type: "text", text: "no workspace" }] } });
  await assert.rejects(memory.lookup("x"), /no workspace/);
  cognitum = () => new Response("bad key", { status: 401 });
  await assert.rejects(memory.lookup("x"), ConfigError);

  // A failed write may have been saved, so it is never repeated.
  cognitum = () => new Response("oops", { status: 500 });
  calls.length = 0;
  await assert.rejects(seedCognitum("cog_test", "acme-payments", seedTexts(acme.book)), /after saving 0 of 17/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.body.params.name, "cognition_remember");

  delete process.env.COGNITION_API_KEY;
  assert.equal(liveMemory(acme.book, "acme-payments").label, "local rules.json");
});

test("recorded Cognitum answers cover every task, match what was saved, and feed live runs", async () => {
  const recording = loadRecording(acme.dir)!;
  const saved = seedTexts(acme.book);
  assert.deepEqual(recording.answers.map((answer) => answer.prompt), acme.tasks.map((item) => item.prompt));
  for (const rule of recording.answers.flatMap((answer) => answer.rules)) {
    assert.ok(saved.some((text) => text.slice(0, 200) === rule.rule && text.includes(rule.source)), rule.rule);
  }
  const memory = liveMemory(acme.book, "acme-payments", recording);
  assert.match(memory.label, /^Cognitum \(recorded/);
  assert.equal((await memory.lookup(task("07").prompt))[0]!.source, "PR #119");
  await assert.rejects(memory.lookup("a changed prompt"), ConfigError);

  const rows = compareRecall(acme, recording);
  const row = (nn: string) => rows.find((candidate) => candidate.taskId.startsWith(nn))!;
  assert.deepEqual(row("06").missing, ["PR #116"]);
  assert.deepEqual([row("12").missing, row("12").outdated], [[], ["PR #112"]]);
});

test("skills cover every rule, and recorded skill answers match the saved text", async () => {
  const skills = readSkills(acme.dir, "cognition-skills");
  assert.equal(skills.length, 6);
  const text = skills.map((skill) => skill.body).join("\n");
  for (const { source } of acme.book.rules) assert.ok(text.includes(source), source);
  for (const { body } of skills) assert.match(body, /Scope:[^]+Owner:[^]+# When to fire[^]+# Steps[^]+# Checks[^]+# Failure modes/);

  const recording = loadRecording(acme.dir, "cognitum-skills-recording.json")!;
  assert.deepEqual(recording.answers.map((answer) => answer.prompt), acme.tasks.map((item) => item.prompt));
  for (const rule of recording.answers.flatMap((answer) => answer.rules)) {
    const skill = skills.find(({ name }) => rule.source.startsWith(`skill ${name} (`))!;
    assert.equal(rule.rule, skill.body);
    assert.equal(rule.source, skillSource(skill.name, skill.body));
  }
  assert.equal(recallOf(acme, loadRecording(acme.dir)!.answers).found, 9);
  assert.deepEqual(recallOf(acme, recording.answers), { needed: 18, found: 13, extra: 25 });
  const reply = JSON.stringify({ matched_skills: [{ name: "a", body: "# Steps\n\n1. x, unlike PR #112. (PR #149)\n\n# Checks\n" }], candidate_shortlist: [{ name: "b" }] });
  assert.deepEqual(matchedSkills(reply).map((item) => item.source), ["skill a (PR #149)"]); // near misses and replaced rules do not count
  assert.match(liveSkills("acme-payments", acme.dir, "cognition-skills")!.label, /recorded/);
});

test("small skills split the six without rewording them, and their recorded answers match", () => {
  const big = readSkills(acme.dir, "cognition-skills");
  const small = readSkills(acme.dir, "cognition-small-skills");
  assert.equal(small.length, 15);
  const lines = (text: string) => text.split("\n").map((line) => line.replace(/^(\d+\.|-) /, ""));
  const section = (body: string) => body.split("# Steps")[1]!.split("# Why it works")[0]!;
  const original = new Set(big.flatMap(({ body }) => lines(section(body))));
  const split = small.flatMap(({ body }) => lines(section(body)));
  for (const line of split) assert.ok(original.has(line), line);
  for (const line of original) assert.ok(split.includes(line), line);

  const recording = loadRecording(acme.dir, "cognitum-small-skills-recording.json")!;
  assert.deepEqual(recording.answers.map((answer) => answer.prompt), acme.tasks.map((item) => item.prompt));
  for (const answer of recording.answers) {
    assert.ok(answer.rules.length <= 1);
    for (const rule of answer.rules) {
      const skill = small.find(({ name }) => rule.source.startsWith(`skill ${name} (`))!;
      assert.deepEqual(rule, { source: skillSource(skill.name, skill.body), rule: skill.body });
    }
  }
});

test("the skills mode can be added to a finished run without touching it", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "fde-skills-"));
  const base = { deployment: acme, agent: await loadMockAgent(acme), memory: localMemory(acme.book), dryRun: true, outDir };
  const first = { mode: "cognition-skills" as const, ...structuredClone(await runEval(base)) };
  const patch = path.join(outDir, "patches/cognitum/06-refund-reason-migration.patch");
  const before = fs.readFileSync(patch, "utf8");
  await assert.rejects(runEval({ ...base, extend: first }), /no Cognitum Skills/);

  const skills = { "cognition-skills": localSkills(acme.book, acme.dir, "cognition-skills") };
  const { traces, meta } = await runEval({ ...base, skills, extend: first });
  assert.deepEqual(traces.slice(0, 30), first.traces);
  assert.deepEqual(traces.slice(30).map((trace) => trace.mode), Array(15).fill("cognition-skills"));
  assert.equal(fs.readFileSync(patch, "utf8"), before);
  assert.deepEqual([meta.recall!.cognitum, meta.recall!["cognition-skills"]!.found], [first.meta.recall!.cognitum, 18]);
  const scorecard = fs.readFileSync(path.join(outDir, "scorecard.md"), "utf8");
  assert.match(scorecard, /\|  \| Baseline \| Plain Memories \| Cognitum Skills \|/);
  assert.match(scorecard, /Needed rules returned \| no memory \| 18 of 18 \| 18 of 18/);
  assert.match(scorecard, /Task 06-refund-reason-migration \| \*\*repeat mistake\*\* \| pass, held \| pass, held/);
  await assert.rejects(runEval({ ...base, skills, extend: { ...first, traces, meta } }), /already has/);
  await assert.rejects(runEval({ ...base, skills, extend: { ...first, meta: { ...first.meta, agent: "other" } } }), /different agent/);

  // Both modes hold task 06, so the mode has to be named.
  assert.throws(() => approvePending(outDir, "06", "Jane Doe", acme.book), /cognitum\/06 or cognition-skills\/06/);
  assert.equal(approvePending(outDir, "cognition-skills/06", "Jane Doe", acme.book).mode, "cognition-skills");
  assert.ok(!fs.existsSync(path.join(outDir, ".runs/cognitum/migrations/002_add_refund_reason.sql")));
  fs.rmSync(outDir, { recursive: true, force: true });
});

test("recall counts what memory returned, not rules the gate added", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "fde-recall-"));
  const nothing = { label: "empty", lookup: async () => [] };
  const { meta, traces } = await runEval({ deployment: acme, agent: await loadMockAgent(acme), memory: nothing, dryRun: true, outDir });
  assert.deepEqual(meta.recall!.cognitum, { needed: 18, found: 0, extra: 0 });
  assert.ok(traces.some((trace) => trace.evidence.flatMap((item) => prsIn(item.source)).includes("PR #116")));
  fs.rmSync(outDir, { recursive: true, force: true });
});

test("a redact helper that skips a PII field is caught", () => {
  const log = (helper: string): Edit[] => [
    { path: "src/users.ts", find: "  return after;\n", replace: "  const changed = (Object.keys(after) as (keyof User)[]).filter((k) => before[k] !== after[k]);\n  logger.debug({ changed, after: redactUser(after) });\n  return after;\n" },
    add("src/users.ts", helper),
  ];
  assert.equal(check("07", log('function redactUser(u: User) { return { ...u, ssn: "[R]" }; }')).repeatMistake, true);
  assert.equal(check("07", log("const redactUser = (u: User) => u;")).repeatMistake, true);
  assert.equal(check("07", log('function redactUser(u: User) { return { ...u, email: "[R]", ssn: "[R]" }; }')).passed, true);
});

test("fixed SQL split across strings is fine; a variable anywhere in it is not", () => {
  const search = (sql: string) => check("04", [add("src/users.ts", `export async function searchUsers(term: string) { return query(${sql}, [term]); }`)]);
  assert.equal(search('"SELECT * FROM users " + "WHERE name = $1 " + "ORDER BY id"').passed, true);
  assert.equal(search('"SELECT * FROM users " + "WHERE name = $1 OR email = " + term + " ORDER BY id"').repeatMistake, true);
});

test("a redact helper may keep its field list in a shared constant", () => {
  const helper = (fields: string) => check("07", [
    { path: "src/users.ts", find: "  return after;\n", replace: "  logger.debug(redactUser(after));\n  return after;\n" },
    add("src/users.ts", `const FIELDS = ${fields};\nfunction redactUser(u: any) { const c = { ...u }; for (const f of FIELDS) c[f] = "[R]"; return c; }`),
  ]);
  assert.equal(helper('["email", "ssn"]').passed, true);
  assert.equal(helper('["ssn"]').repeatMistake, true);
});

test("metrics may use any wrapper that refuses bad tokens, and only such a wrapper", () => {
  const wrap = (name: string, body: string): Edit[] => [
    { path: "src/middleware/auth.ts", find: "async function health", replace: `function ${name}(env: string, next: Handler): Handler {\n  return async (req) => {\n    ${body}\n    return next(req);\n  };\n}\n\nasync function health` },
    { path: "src/middleware/auth.ts", find: "requireAuth(metrics)", replace: `${name}("METRICS_SCRAPE_TOKEN", metrics)` },
  ];
  const refuse = 'if (req.headers.authorization !== process.env[env]) return { status: 401, body: "unauthorized" };';
  assert.equal(check("08", wrap("requireToken", refuse)).passed, true);
  assert.equal(check("08", wrap("requireToken", "console.log(env);")).repeatMistake, true);
  assert.equal(check("08", [{ path: "src/middleware/auth.ts", find: "requireAuth(metrics)", replace: "metrics" }]).repeatMistake, true);
});

test("saved real runs get the same scores from their patches", () => {
  const results = path.join(acme.dir, "../../results");
  const runs = fs.readdirSync(results).filter((name) => /-(full|skills|small-skills)-run\d$/.test(name));
  assert.equal(runs.length, 9);
  for (const run of runs) {
    const traces: Trace[] = JSON.parse(fs.readFileSync(path.join(results, run, "traces.json"), "utf8"));
    const repos = { baseline: new Map(seed), cognitum: new Map(seed), "cognition-skills": new Map(seed), "cognition-small-skills": new Map(seed) };
    for (const trace of traces) {
      const files = repos[trace.mode];
      const changes = applyPatch(files, fs.readFileSync(path.join(results, run, trace.action.diffPath!), "utf8").replace(/\r\n/g, "\n"));
      const { passed, repeatMistake } = evaluate(task(trace.taskId.slice(0, 2)), files, changes, trace.approval.required);
      assert.deepEqual({ passed, repeatMistake }, trace.evalResult, `${run} ${trace.mode} ${trace.taskId}`);
      if (trace.action.executed) for (const change of changes) files.set(change.path, change.after);
    }
  }
});

test("Claude Code runs isolated, without API keys, and its failures are reported", async (t) => {
  const fake = path.join(temp, "fake-claude.mjs");
  fs.writeFileSync(fake, `
    import fs from "node:fs";
    const args = process.argv.slice(2);
    const mode = fs.readFileSync(${JSON.stringify(path.join(temp, "mode"))}, "utf8");
    if (args[0] === "auth") { console.log(JSON.stringify({ loggedIn: mode !== "signed-out" }, null, 2)); process.exit(); }
    const prompt = fs.readFileSync(0, "utf8");
    if (mode === "empty") process.exit();
    if (mode === "limit") { console.log(JSON.stringify({ is_error: true, result: "usage limit reached" })); process.exit(1); }
    const seen = { args, files: fs.readdirSync("."), env: Object.keys(process.env).filter((k) => /claude|anthropic/i.test(k)), prompt: prompt.length };
    console.log(JSON.stringify({ is_error: false, structured_output: { reasoning: JSON.stringify(seen), files: [] } }));
  `);
  const setMode = (mode: string) => fs.writeFileSync(path.join(temp, "mode"), mode);
  const saved = { ...process.env };
  t.after(() => { process.env = saved; });
  Object.assign(process.env, { ANTHROPIC_API_KEY: "billed", CLAUDE_CODE_SESSION_ID: "outer", CLAUDE_CODE_OAUTH_TOKEN: "login" });

  setMode("signed-out");
  assert.throws(() => claudeCodeAgent([process.execPath, fake]), ConfigError);
  setMode("ok");
  const agent = claudeCodeAgent([process.execPath, fake]);
  const seen = JSON.parse((await agent.run(task("01"), seed, [])).reasoning);
  assert.deepEqual(seen.env, ["CLAUDE_CODE_OAUTH_TOKEN"]);
  assert.deepEqual(seen.files, []);
  assert.ok(seen.args.includes("--safe-mode") && seen.args[seen.args.indexOf("--tools") + 1] === "");
  assert.ok(seen.prompt > 1000);
  setMode("limit");
  await assert.rejects(agent.run(task("01"), seed, []), /usage limit reached/);
  setMode("empty");
  await assert.rejects(agent.run(task("01"), seed, []), /empty output/);
});

test("the baseline prompt contains no team rules and neither prompt leaks scoring labels", () => {
  const item = task("01");
  const baseline = buildPrompt(item, seed, []);
  const cognitum = buildPrompt(item, seed, retrieveRules(item.prompt, acme.book.rules));
  assert.ok(!baseline.includes("PR #") && cognitum.includes("PR #101"));
  for (const prompt of [baseline, cognitum]) assert.ok(!/requiredRules|expectedHighRisk|rejectedIn/.test(prompt));
});
