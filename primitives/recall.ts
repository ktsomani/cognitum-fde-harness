/**
 * Did Cognitum return the rules each task needs? Compares recorded answers with
 * the task labels. Makes no model or network calls.
 *
 *   npm run recall
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadRecording, prsIn, SKILL_SETS, type Recording } from "./memory";
import { loadDeployment, type Deployment } from "./runner";
import { rate } from "./scorecard";

export interface RecallRow {
  taskId: string;
  needed: string[];
  missing: string[];
  outdated: string[];
  other: string[];
}

export function compareRecall(deployment: Deployment, recording: Recording): RecallRow[] {
  const { rules } = deployment.book;
  const outdatedIds = new Set(rules.flatMap((rule) => rule.supersedes ?? []));
  const sourceOf = (id: string) => rules.find((rule) => rule.id === id)!.source;
  const outdatedSources = new Set([...outdatedIds].map(sourceOf));
  return deployment.tasks.map((task) => {
    const answer = recording.answers.find((candidate) => candidate.prompt === task.prompt);
    if (!answer) throw new Error(`no recorded answer for ${task.id}`);
    const returned = answer.rules.flatMap((rule) => prsIn(rule.source)).filter((source) => rules.some((rule) => rule.source === source));
    const needed = task.requiredRules.map(sourceOf);
    return {
      taskId: task.id,
      needed,
      missing: needed.filter((source) => !returned.includes(source)),
      outdated: returned.filter((source) => outdatedSources.has(source)),
      other: returned.filter((source) => !needed.includes(source) && !outdatedSources.has(source)),
    };
  });
}

export function renderRecall(rows: RecallRow[], recording: Recording, title: string): string {
  const needed = rows.reduce((sum, row) => sum + row.needed.length, 0);
  const missing = rows.reduce((sum, row) => sum + row.missing.length, 0);
  const covered = rows.filter((row) => row.missing.length === 0).length;
  const withOutdated = rows.filter((row) => row.outdated.length > 0).length;
  const list = (sources: string[]) => sources.join(", ") || "-";
  return `## ${title}

These are real answers from Cognitum's \`${recording.tool}\`, recorded on ${recording.recordedAt}. No coding agent was involved.

| | |
|---|---:|
| Needed rules returned | ${rate(needed - missing, needed)} |
| Tasks with every needed rule | ${rate(covered, rows.length)} |
| Tasks given an outdated rule | ${withOutdated} |

| Task | Needed | Missing | Outdated rule returned | Other rules returned |
|---|---|---|---|---|
${rows.map((row) => `| ${row.taskId} | ${list(row.needed)} | ${list(row.missing)} | ${list(row.outdated)} | ${list(row.other)} |`).join("\n")}

**Limits.** ${recording.notes}
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const deployment = loadDeployment(process.env.HARNESS_DEPLOYMENT || "acme-payments");
  const recording = loadRecording(deployment.dir);
  if (!recording) {
    console.error(`error: no cognitum-recording.json in ${deployment.dir}`);
    process.exitCode = 1;
  } else {
    const skills = loadRecording(deployment.dir, SKILL_SETS["cognition-skills"].recording);
    const small = loadRecording(deployment.dir, SKILL_SETS["cognition-small-skills"].recording);
    const report = [
      `# ${deployment.book.customer}: what Cognitum returned for each task\n`,
      renderRecall(compareRecall(deployment, recording), recording, "Rules saved as plain memories"),
      ...(skills ? [renderRecall(compareRecall(deployment, skills), skills, "The same rules saved as six skills")] : []),
      ...(small ? [renderRecall(compareRecall(deployment, small), small, "The same rules saved as 15 small skills")] : []),
    ].join("\n");
    fs.writeFileSync(path.join(process.cwd(), "recall.md"), report);
    console.log(`${report}\nWrote recall.md.`);
  }
}
