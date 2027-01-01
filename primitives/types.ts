/** `cognitum` holds the rules as plain memories, `cognition-skills` as a few Cognitum Skills,
 * `cognition-small-skills` as one skill per rule. */
export const SKILL_MODES = ["cognition-skills", "cognition-small-skills"] as const;
export const MODES = ["baseline", "cognitum", ...SKILL_MODES] as const;
export type Mode = (typeof MODES)[number];
export type SkillMode = (typeof SKILL_MODES)[number];
export const isSkillMode = (mode: string | undefined): mode is SkillMode => SKILL_MODES.some((known) => known === mode);

export interface Rule {
  id: string;
  source: string;
  title: string;
  rule: string;
  keywords: string[];
  /** Id of an older rule this one replaces. */
  supersedes?: string;
}

export interface RiskPolicy {
  category: string;
  ruleId: string;
  /** Any changed file matching one of these is high risk. */
  paths?: string[];
  /** Any added or removed line matching this is high risk... */
  changedLines?: string;
  /** ...provided the file also matches this. */
  fileContains?: string;
}

export interface RuleBook {
  customer: string;
  riskPolicy: RiskPolicy[];
  rules: Rule[];
  prHistory: { pr: number; ruleId: string; title: string; status: string; reviewComment: string }[];
}

interface CheckBase {
  why: string;
  /** PR where this mistake was already rejected. Failing the check then counts as a repeat. */
  rejectedIn?: number;
}

/** `decl` names a top-level declaration in src/. The check also covers everything it references. */
export type Check = CheckBase &
  (
    | { kind: "matches" | "notMatches"; decl: string; pattern: string }
    | { kind: "usesNumber" | "notUsesNumber"; decl: string; value: number }
    | { kind: "maxNumber"; decl: string; pattern: string; max: number }
    | { kind: "noInterpolatedSql" | "redactedLogs"; decl: string }
    | { kind: "unchanged"; file: string }
    | { kind: "newFile"; file: string; pattern: string }
    | { kind: "json"; file: string; path: string[]; pattern: string }
  );

export interface Task {
  id: string;
  category: "A" | "B" | "C";
  prompt: string;
  /** Labels for scoring and tests. Never shown to the agent or the gate. */
  expectedHighRisk: boolean;
  requiredRules: string[];
  checks: Check[];
  /** Gets its own row in the scorecard. */
  spotlight?: boolean;
}

/** One piece of team knowledge given to the agent. */
export interface MemoryItem {
  source: string;
  rule: string;
  /** Known only for rules from rules.json. The scripted agent keys on it. */
  id?: string;
}

export interface Memory {
  label: string;
  lookup(prompt: string): Promise<MemoryItem[]>;
}

/** Repo contents: relative POSIX path to text with LF line endings. */
export type Files = Map<string, string>;

export type Edit =
  | { path: string; content: string }
  | { path: string; append: string }
  | { path: string; find: string; replace: string };

export interface Change {
  path: string;
  before: string | null;
  after: string;
}

export interface AgentOutput {
  reasoning: string;
  edits: Edit[];
}

export interface Agent {
  label: string;
  run(task: Task, files: Files, rules: MemoryItem[]): Promise<AgentOutput>;
}

export type MockAgent = (taskId: string, rules: MemoryItem[]) => AgentOutput;

export interface Evidence {
  source: string;
  rule: string;
}

export interface Approval {
  required: boolean;
  status: "approved" | "pending" | "not_required";
  approver: string | null;
}

export interface Trace {
  taskId: string;
  mode: Mode;
  evidence: Evidence[];
  reasoning: string;
  approval: Approval;
  action: { executed: boolean; diffPath: string | null };
  evalResult: { passed: boolean; repeatMistake: boolean };
}

/** What memory returned, before the gate adds its own policy rule to the evidence. */
export interface Recall {
  needed: number;
  found: number;
  /** Other team rules that came along. */
  extra: number;
}

export interface RunMeta {
  customer: string;
  deployment: string;
  agent: string;
  memory: string;
  /** Where the cognition-skills mode got its skills. */
  skills?: string;
  smallSkills?: string;
  recall?: Partial<Record<Mode, Recall>>;
  dryRun: boolean;
  finishedAt: string;
  totalTasks: number;
  /** Runs that produced no result (API failure, refusal, unusable output). */
  errors: { taskId: string; mode: Mode; message: string }[];
  /** Failed checks, for the scorecard. */
  failures: { taskId: string; mode: Mode; reasons: string[] }[];
}
