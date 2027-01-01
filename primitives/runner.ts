/**
 * Runs every task in order, once per mode: baseline, cognitum (plain memories),
 * cognition-skills and cognition-small-skills.
 *
 *   npm run eval -- --dry-run          scripted agent, no network
 *   npm run eval                       live agent and memory from env vars (60 model calls)
 *   npm run eval:claude                the same, using your Claude Code login
 *   npm run eval -- --dry-run 01 06    only some tasks
 *   npm run eval:claude cognition-skills   add that mode to the run already in this folder
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { liveAgent } from "./agents";
import { claudeCodeAgent } from "./claude-code";
import { evaluate } from "./evaluator";
import { GovernanceGate } from "./gate";
import { ConfigError } from "./http";
import { liveMemory, liveSkills, loadRecording, localMemory, localSkills, prsIn, recordedMemory } from "./memory";
import { LABELS, modesIn, renderTable, summarize, verdicts, writeScorecard } from "./scorecard";
import { isSkillMode, MODES, SKILL_MODES, type Agent, type Evidence, type Memory, type MockAgent, type Mode, type Recall, type RuleBook, type RunMeta, type SkillMode, type Task, type Trace } from "./types";
import { createPatch, readFiles, resolveEdits, writeChanges } from "./workspace";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export interface Deployment {
  name: string;
  dir: string;
  book: RuleBook;
  tasks: Task[];
  /** Size of the full set, so a subset run can never earn a Proceed. */
  totalTasks: number;
}

export function loadDeployment(name: string): Deployment {
  const dir = path.join(ROOT, "deployments", name);
  const readJson = (file: string) => JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
  const tasks = fs.readdirSync(path.join(dir, "tasks")).filter((file) => file.endsWith(".json")).sort();
  return { name, dir, book: readJson("rules.json"), tasks: tasks.map((file) => readJson(`tasks/${file}`)), totalTasks: tasks.length };
}

export async function loadMockAgent(deployment: Deployment): Promise<Agent> {
  const module = await import(pathToFileURL(path.join(deployment.dir, "mock-agent.ts")).href);
  const mock: MockAgent = module.mockAgent;
  return { label: "scripted dry-run agent", run: async (task, _files, rules) => mock(task.id, rules) };
}

export interface RunOptions {
  deployment: Deployment;
  agent: Agent;
  memory: Memory;
  /** A skill mode runs only when its memory is given. */
  skills?: Partial<Record<SkillMode, Memory>>;
  /** A finished run to extend: only this skill mode is run, and everything else is kept as it is. */
  extend?: { mode: SkillMode; traces: Trace[]; meta: RunMeta };
  dryRun: boolean;
  outDir: string;
  onProgress?: (message: string) => void;
}

/** Counts what memory returned. Not taken from the trace, where the gate also cites its own policy rule. */
export function addRecall(total: Recall | undefined, task: Task, returned: Evidence[], book: RuleBook): Recall {
  const sourceOf = (id: string) => book.rules.find((rule) => rule.id === id)!.source;
  const got = new Set(returned.flatMap((item) => prsIn(item.source)));
  const needed = task.requiredRules.map(sourceOf);
  const known = book.rules.map((rule) => rule.source).filter((source) => got.has(source));
  const found = needed.filter((source) => got.has(source)).length;
  return {
    needed: (total?.needed ?? 0) + needed.length,
    found: (total?.found ?? 0) + found,
    extra: (total?.extra ?? 0) + known.length - found,
  };
}

export async function runEval(options: RunOptions): Promise<{ traces: Trace[]; meta: RunMeta }> {
  const { deployment, agent, outDir, extend } = options;
  const modes: Mode[] = extend ? [extend.mode] : MODES.filter((mode) => !isSkillMode(mode) || options.skills?.[mode]);
  if (extend) checkExtend(extend, options);
  const meta: RunMeta = {
    customer: deployment.book.customer,
    deployment: deployment.name,
    agent: agent.label,
    memory: extend?.meta.memory ?? options.memory.label,
    skills: options.skills?.["cognition-skills"]?.label ?? extend?.meta.skills,
    smallSkills: options.skills?.["cognition-small-skills"]?.label ?? extend?.meta.smallSkills,
    recall: { ...extend?.meta.recall },
    dryRun: options.dryRun,
    finishedAt: "",
    totalTasks: deployment.totalTasks,
    errors: [...(extend?.meta.errors ?? [])],
    failures: [...(extend?.meta.failures ?? [])],
  };
  const traces: Trace[] = [...(extend?.traces ?? [])];

  for (const generated of [".runs", "patches"]) {
    for (const part of extend ? modes : [""]) fs.rmSync(path.join(outDir, generated, part), { recursive: true, force: true });
  }

  for (const mode of modes) {
    // Each mode works on its own checkout. The seed repo is never modified.
    const repoDir = path.join(outDir, ".runs", mode);
    fs.cpSync(path.join(deployment.dir, "target-repo"), repoDir, { recursive: true });
    for (const task of deployment.tasks) {
      options.onProgress?.(`${mode} ${task.id}`);
      traces.push(await runTask(mode, task, repoDir, options, meta));
    }
  }

  meta.finishedAt = new Date().toISOString();
  fs.writeFileSync(path.join(outDir, ".runs", "meta.json"), `${JSON.stringify(meta, null, 2)}\n`);
  fs.writeFileSync(path.join(outDir, "traces.json"), `${JSON.stringify(traces, null, 2)}\n`);
  writeScorecard(outDir, traces, deployment.tasks, meta);
  return { traces, meta };
}

function checkExtend({ mode: added, traces, meta }: NonNullable<RunOptions["extend"]>, options: RunOptions): void {
  const tasks = options.deployment.tasks.map((task) => task.id).join();
  const ran = (mode: Mode) => traces.filter((trace) => trace.mode === mode).map((trace) => trace.taskId).join();
  if (!options.skills?.[added]) throw new ConfigError("no Cognitum Skills are available for this deployment");
  if (traces.some((trace) => trace.mode === added)) throw new ConfigError(`this run already has a ${added} mode`);
  if (ran("baseline") !== tasks || ran("cognitum") !== tasks) throw new ConfigError("the run in this folder covers different tasks");
  if (meta.dryRun !== options.dryRun || meta.agent !== options.agent.label) {
    throw new ConfigError(`the run in this folder used a different agent (${meta.agent})`);
  }
}

async function runTask(mode: Mode, task: Task, repoDir: string, options: RunOptions, meta: RunMeta): Promise<Trace> {
  const { book } = options.deployment;
  const files = readFiles(repoDir);
  const gate = new GovernanceGate(repoDir, book);
  const trace: Trace = {
    taskId: task.id,
    mode,
    evidence: [],
    reasoning: "",
    approval: gate.approval,
    action: { executed: false, diffPath: null },
    evalResult: { passed: false, repeatMistake: false },
  };

  try {
    const memory = isSkillMode(mode) ? options.skills?.[mode] : mode === "cognitum" ? options.memory : undefined;
    const rules = memory ? await memory.lookup(task.prompt) : [];
    if (memory) meta.recall![mode] = addRecall(meta.recall![mode], task, rules, book);
    // A new session per task: the agent only sees the repo, the task and `rules`.
    const output = await options.agent.run(task, files, rules);
    const changes = resolveEdits(files, output.edits);
    trace.reasoning = output.reasoning;
    const diffPath = `patches/${mode}/${task.id}.patch`;
    const patchFile = path.join(options.outDir, diffPath);

    if (mode !== "baseline") {
      gate.cite(rules);
      gate.explain(output.reasoning);
      if (changes.length) {
        gate.submit(changes, patchFile);
        if (gate.stage === "Action") gate.act();
      }
      trace.evidence = gate.evidence;
      trace.approval = gate.approval;
      trace.action.executed = gate.stage === "Done";
    } else if (changes.length) {
      fs.mkdirSync(path.dirname(patchFile), { recursive: true });
      fs.writeFileSync(patchFile, createPatch(changes));
      writeChanges(repoDir, changes);
      trace.action.executed = true;
    }
    if (changes.length) trace.action.diffPath = diffPath;

    const result = evaluate(task, files, changes, trace.approval.required);
    trace.evalResult = { passed: result.passed, repeatMistake: result.repeatMistake };
    if (!result.passed) meta.failures.push({ taskId: task.id, mode, reasons: result.failures });
  } catch (error) {
    // The scripted agent has no excuse to fail, and bad credentials fail every task.
    if (options.dryRun || error instanceof ConfigError) throw error;
    const message = (error as Error).message;
    trace.reasoning ||= `Run failed: ${message}`;
    meta.errors.push({ taskId: task.id, mode, message });
  }
  return trace;
}

function loadRun(outDir: string, deployment: Deployment): { traces: Trace[]; meta: RunMeta } {
  const files = [path.join(outDir, "traces.json"), path.join(outDir, ".runs", "meta.json")];
  if (!files.every((file) => fs.existsSync(file))) throw new ConfigError("no finished run in this folder to extend");
  const [traces, meta] = files.map((file) => JSON.parse(fs.readFileSync(file, "utf8"))) as [Trace[], RunMeta];
  // Runs made before recall was counted used the recorded answers, so it can be worked out from those.
  const recording = loadRecording(deployment.dir);
  if (!meta.recall && recording && meta.memory === recordedMemory(recording).label) {
    meta.recall = { cognitum: recallOf(deployment, recording.answers) };
  }
  return { traces, meta };
}

export function recallOf(deployment: Deployment, answers: { prompt: string; rules: Evidence[] }[]): Recall {
  return deployment.tasks.reduce<Recall | undefined>(
    (total, task) => addRecall(total, task, answers.find((answer) => answer.prompt === task.prompt)!.rules, deployment.book),
    undefined,
  )!;
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    options: { "dry-run": { type: "boolean" }, "claude-code": { type: "boolean" } },
    allowPositionals: true,
  });
  // PowerShell drops the `--` separator, and npm then keeps --dry-run for itself. Never go live by accident.
  // Other options are plain arguments or env vars, because npm would swallow them the same way.
  const dryRun = values["dry-run"] ?? process.env.npm_config_dry_run === "true";
  const deployment = loadDeployment(process.env.HARNESS_DEPLOYMENT || "acme-payments");
  const extending = isSkillMode(positionals[0]) ? positionals[0] : undefined;
  if (extending && positionals.length > 1) throw new Error("a skill mode runs the same tasks as the run it extends, so give no task numbers");
  if (positionals.length && !extending) {
    const wanted = positionals.map((id) => id.padStart(2, "0"));
    deployment.tasks = deployment.tasks.filter((task) => wanted.includes(task.id.slice(0, 2)));
    if (deployment.tasks.length !== wanted.length) throw new Error(`unknown or repeated task in: ${positionals.join(" ")}`);
  }
  const live = () => (values["claude-code"] ? claudeCodeAgent() : liveAgent());
  const agent = dryRun ? await loadMockAgent(deployment) : live();
  const memory = dryRun ? localMemory(deployment.book) : liveMemory(deployment.book, deployment.name, loadRecording(deployment.dir));
  const skills: Partial<Record<SkillMode, Memory>> = {};
  for (const mode of extending ? [extending] : SKILL_MODES) {
    const found = dryRun ? localSkills(deployment.book, deployment.dir, mode) : liveSkills(deployment.name, deployment.dir, mode);
    if (found) skills[mode] = found;
  }
  const extend = extending ? { mode: extending, ...loadRun(process.cwd(), deployment) } : undefined;
  const modes = extending ? `${extending} only` : `${2 + Object.keys(skills).length} modes`;
  console.log(`${deployment.book.customer}: ${deployment.tasks.length} tasks x ${modes}`);
  console.log(`Agent: ${agent.label}. Memory: ${memory.label}. Skills: ${Object.values(skills)[0]?.label ?? "none"}.\n`);

  const { traces, meta } = await runEval({
    deployment,
    agent,
    memory,
    skills,
    extend,
    dryRun,
    outDir: process.cwd(),
    onProgress: dryRun ? undefined : (message) => console.log(`  ${message}`),
  });

  console.log(renderTable(traces, deployment.tasks, meta));
  for (const error of meta.errors) console.log(`error: ${error.mode} ${error.taskId}: ${error.message}`);
  console.log("");
  for (const { mode, verdict } of verdicts(traces, deployment.tasks, meta)) {
    console.log(`Verdict, ${LABELS[mode]}: ${verdict.decision}${dryRun ? " (simulated run)" : ""}. ${verdict.reasons.join(" ")}`);
  }
  console.log("Wrote traces.json, scorecard.md and patches/.");
  if (modesIn(traces).some((mode) => summarize(traces, deployment.tasks, meta, mode).pending)) console.log("Review held changes with: npm run approve");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: Error) => {
    console.error(`error: ${error.message}`);
    process.exitCode = 1;
  });
}
