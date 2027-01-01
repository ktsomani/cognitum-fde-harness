/**
 * Governance gate: Evidence -> Reasoning -> Approval -> Action.
 *
 * Risk is decided from the proposed diff, never from what the task or the agent
 * claims. A high-risk change is written out as a patch and the target repo stays
 * untouched until a named person approves it.
 *
 * CLI:  npm run approve                    list held changes
 *       npm run approve cognitum/06 "Jane Doe"   approve one (the mode is optional when only one mode holds it)
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Approval, Change, Evidence, Files, MemoryItem, RiskPolicy, RuleBook, RunMeta, Task, Trace } from "./types";
import { applyPatch, createPatch, diffLines, readFiles, writeChanges } from "./workspace";

export type Stage = "Evidence" | "Reasoning" | "Approval" | "Action" | "Done";

export const toEvidence = (rule: MemoryItem): Evidence => ({ source: rule.source, rule: rule.rule });

export function classifyRisk(changes: Change[], policies: RiskPolicy[]): RiskPolicy[] {
  return policies.filter((policy) =>
    changes.some((change) => {
      if (policy.paths && !policy.paths.some((pattern) => new RegExp(pattern).test(change.path))) return false;
      if (policy.fileContains && !new RegExp(policy.fileContains).test(`${change.before ?? ""}\n${change.after}`)) {
        return false;
      }
      if (policy.changedLines) {
        const pattern = new RegExp(policy.changedLines);
        return diffLines(change.before ?? "", change.after).some((line) => line.op !== " " && pattern.test(line.text));
      }
      return true;
    }),
  );
}

export class GovernanceGate {
  stage: Stage = "Evidence";
  evidence: Evidence[] = [];
  reasoning = "";
  approval: Approval = { required: false, status: "not_required", approver: null };
  private changes: Change[] = [];

  constructor(
    private readonly repoDir: string,
    private readonly book: RuleBook,
  ) {}

  private advance(from: Stage, to: Stage): void {
    if (this.stage !== from) throw new Error(`gate is at ${this.stage}, expected ${from}`);
    this.stage = to;
  }

  cite(rules: MemoryItem[]): void {
    this.advance("Evidence", "Reasoning");
    this.evidence = rules.map(toEvidence);
  }

  explain(reasoning: string): void {
    if (!reasoning.trim()) throw new Error("a change needs a stated reason");
    this.advance("Reasoning", "Approval");
    this.reasoning = reasoning;
  }

  /** Save the patch and decide whether a person has to sign off. */
  submit(changes: Change[], patchFile: string): Approval {
    if (this.stage !== "Approval") throw new Error(`gate is at ${this.stage}, expected Approval`);
    this.changes = changes;
    fs.mkdirSync(path.dirname(patchFile), { recursive: true });
    fs.writeFileSync(patchFile, createPatch(changes));

    const risks = classifyRisk(changes, this.book.riskPolicy);
    if (risks.length === 0) {
      this.stage = "Action";
      return this.approval;
    }
    // Put the policy behind the pause first, even if memory lookup missed it.
    const cited = [...new Set(risks.map((risk) => risk.ruleId))].map((id) => {
      const rule = this.book.rules.find((candidate) => candidate.id === id);
      if (!rule) throw new Error(`risk policy cites unknown rule ${id}`);
      return toEvidence(rule);
    });
    const seen = new Set(cited.map((item) => item.source));
    this.evidence = [...cited, ...this.evidence.filter((item) => !seen.has(item.source))];
    this.approval = { required: true, status: "pending", approver: null };
    return this.approval;
  }

  approve(approver: string): void {
    if (!approver.trim()) throw new Error("approval needs a named approver");
    if (this.approval.status !== "pending") throw new Error("nothing is waiting for approval");
    this.advance("Approval", "Action");
    this.approval = { required: true, status: "approved", approver: approver.trim() };
  }

  act(): void {
    this.advance("Action", "Done");
    writeChanges(this.repoDir, this.changes);
  }

  /** Pick up a paused change from its trace and patch. */
  static resume(trace: Trace, files: Files, patch: string, repoDir: string, book: RuleBook): GovernanceGate {
    if (trace.approval.status !== "pending") throw new Error(`${trace.taskId} is not waiting for approval`);
    const gate = new GovernanceGate(repoDir, book);
    gate.stage = "Approval";
    gate.evidence = trace.evidence;
    gate.reasoning = trace.reasoning;
    gate.approval = trace.approval;
    gate.changes = applyPatch(files, patch);
    return gate;
  }
}

export function approvePending(outDir: string, target: string, approver: string, book: RuleBook): Trace {
  const tracesFile = path.join(outDir, "traces.json");
  const traces: Trace[] = JSON.parse(fs.readFileSync(tracesFile, "utf8"));
  const [taskPrefix, mode] = target.split("/").reverse() as [string, string | undefined];
  const matches = traces.filter(
    (trace) => trace.approval.status === "pending" && trace.taskId.startsWith(taskPrefix.padStart(2, "0")) && (!mode || trace.mode === mode),
  );
  if (matches.length !== 1) {
    const options = matches.map((trace) => `${trace.mode}/${taskPrefix}`).join(" or ");
    throw new Error(`expected one pending change for "${target}", found ${matches.length}${options && `. Use ${options}`}`);
  }
  const trace = matches[0]!;
  const repoDir = path.join(outDir, ".runs", trace.mode);
  const patch = fs.readFileSync(path.join(outDir, trace.action.diffPath!), "utf8");
  const gate = GovernanceGate.resume(trace, readFiles(repoDir), patch, repoDir, book);
  gate.approve(approver);
  gate.act();
  trace.approval = gate.approval;
  trace.action.executed = true;
  fs.writeFileSync(tracesFile, `${JSON.stringify(traces, null, 2)}\n`);
  return trace;
}

async function main(): Promise<void> {
  const [taskId, ...nameParts] = process.argv.slice(2);
  const approver = nameParts.join(" ");
  const outDir = process.cwd();
  const metaFile = path.join(outDir, ".runs", "meta.json");
  if (!fs.existsSync(metaFile)) throw new Error("no run found. Run `npm run eval -- --dry-run` first.");
  const meta: RunMeta = JSON.parse(fs.readFileSync(metaFile, "utf8"));
  const { loadDeployment } = await import("./runner");
  const { writeScorecard } = await import("./scorecard");
  const deployment = loadDeployment(meta.deployment);

  if (taskId) {
    if (!approver) throw new Error('name the approver: npm run approve cognitum/06 "Jane Doe"');
    const trace = approvePending(outDir, taskId, approver, deployment.book);
    console.log(`Approved ${trace.taskId} as ${trace.approval.approver}. Applied to .runs/${trace.mode}.`);
  }
  const traces: Trace[] = JSON.parse(fs.readFileSync(path.join(outDir, "traces.json"), "utf8"));
  writeScorecard(outDir, traces, deployment.tasks as Task[], meta);
  const pending = traces.filter((trace) => trace.approval.status === "pending");
  console.log(pending.length ? "\nWaiting for approval:" : "\nNothing is waiting for approval.");
  for (const trace of pending) console.log(`  ${trace.mode}/${trace.taskId}  ${trace.action.diffPath}  (${trace.evidence[0]?.source})`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: Error) => {
    console.error(`error: ${error.message}`);
    process.exitCode = 1;
  });
}
