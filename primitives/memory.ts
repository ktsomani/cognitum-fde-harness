/**
 * Where the cognitum mode gets its team rules.
 *
 * Live runs ask Cognitum (https://www.lamlab.ai/cognitum) when COGNITION_API_KEY is
 * set. Without a key they use the deployment's cognitum-recording.json, which holds
 * answers Cognitum gave earlier. Dry runs always use the local rules.json.
 *
 * CLI:  npm run seed           show what would be saved to Cognitum
 *       npm run seed confirm   save it
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ConfigError, postJson } from "./http";
import type { Evidence, Memory, MemoryItem, Rule, RuleBook } from "./types";

// Cognitum's API and env var are spelled "cognition".
const COGNITUM_URL = "https://www.lamlab.ai/api/integrations/claude-code/mcp/v1";

/** Keyword match on the prompt, with superseded rules removed. */
export function retrieveRules(prompt: string, rules: Rule[]): Rule[] {
  const words = prompt
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replaceAll("_", " ")
    .toLowerCase();
  const superseded = new Set(rules.flatMap((rule) => rule.supersedes ?? []));
  return rules.filter(
    (rule) =>
      !superseded.has(rule.id) &&
      rule.keywords.some((keyword) => new RegExp(`\\b${keyword.toLowerCase()}\\b`).test(words)),
  );
}

export function localMemory(book: RuleBook): Memory {
  return { label: "local rules.json", lookup: async (prompt) => retrieveRules(prompt, book.rules) };
}

export function cognitumMemory(apiKey: string, projectKey: string): Memory {
  return {
    label: "Cognitum",
    async lookup(prompt) {
      const text = await callTool(apiKey, "cognition_assist", { intent_text: prompt, project_key: projectKey }, true);
      return savedRules(text);
    },
  };
}

/**
 * cognition_assist returns about 35 KB of routing and status data. The saved
 * memories are in memory.atoms, and that field is absent when nothing matched.
 */
export function savedRules(text: string): MemoryItem[] {
  const reply = JSON.parse(text) as { memory?: { atoms?: { lane?: string; title?: string }[] } };
  return (reply.memory?.atoms ?? [])
    .filter((atom) => atom.title && atom.lane !== "handoff")
    .map((atom) => ({ source: /PR #\d+/.exec(atom.title!)?.[0] ?? "Cognitum", rule: atom.title! }));
}

export interface Recording {
  recordedAt: string;
  tool: string;
  notes: string;
  answers: { taskId: string; prompt: string; rules: Evidence[] }[];
}

export function loadRecording(deploymentDir: string): Recording | undefined {
  const file = path.join(deploymentDir, "cognitum-recording.json");
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : undefined;
}

export function recordedMemory(recording: Recording): Memory {
  return {
    label: `Cognitum (recorded ${recording.recordedAt})`,
    async lookup(prompt) {
      const answer = recording.answers.find((candidate) => candidate.prompt === prompt);
      if (!answer) throw new ConfigError("a task changed since Cognitum's answers were recorded");
      return answer.rules;
    },
  };
}

export function liveMemory(book: RuleBook, projectKey: string, recording?: Recording): Memory {
  const { COGNITION_API_KEY } = process.env;
  if (COGNITION_API_KEY) return cognitumMemory(COGNITION_API_KEY, projectKey);
  return recording ? recordedMemory(recording) : localMemory(book);
}

interface RpcReply {
  error?: { message?: string };
  result?: { isError?: boolean; content?: { type: string; text?: string }[] };
}

async function callTool(apiKey: string, name: string, args: object, safeToRepeat: boolean): Promise<string> {
  const response = await postJson(
    COGNITUM_URL,
    { accept: "application/json, text/event-stream", authorization: `Bearer ${apiKey}` },
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
    safeToRepeat,
  );
  const reply = parseReply(await response.text());
  const text = (reply.result?.content ?? []).flatMap((block) => (block.type === "text" ? (block.text ?? "") : [])).join("\n");
  // MCP reports failures inside a 200 response.
  if (reply.error || !reply.result || reply.result.isError) {
    throw new Error(`Cognitum ${name} failed: ${reply.error?.message ?? (text || "no result")}`);
  }
  return text;
}

/** The MCP transport may answer with plain JSON or with server-sent events. */
function parseReply(body: string): RpcReply {
  if (body.trimStart().startsWith("{")) return JSON.parse(body);
  const messages = body.split(/\r?\n/).flatMap((line) => (line.startsWith("data:") ? [JSON.parse(line.slice(5))] : []));
  return messages.find((message) => "result" in message || "error" in message) ?? {};
}

/** Oldest first and including replaced rules, so the run also tests whether Cognitum prefers the current one. */
export function seedTexts(book: RuleBook): string[] {
  const sourceOf = (id: string) => book.rules.find((rule) => rule.id === id)!.source;
  return book.rules.map(
    (rule) =>
      `${book.customer} engineering rule (${rule.source}): ${rule.title}. ${rule.rule}` +
      (rule.supersedes ? ` This replaces the rule from ${sourceOf(rule.supersedes)}.` : ""),
  );
}

export async function seedCognitum(apiKey: string, projectKey: string, texts: string[]): Promise<void> {
  for (const [index, text] of texts.entries()) {
    try {
      await callTool(apiKey, "cognition_remember", { text, project_key: projectKey }, false);
    } catch (error) {
      throw new Error(`stopped after saving ${index} of ${texts.length} rules: ${(error as Error).message}`);
    }
  }
}

async function main(): Promise<void> {
  const { loadDeployment } = await import("./runner");
  const deployment = loadDeployment(process.env.HARNESS_DEPLOYMENT || "acme-payments");
  const texts = seedTexts(deployment.book);
  if (process.argv[2] !== "confirm") {
    texts.forEach((text) => console.log(`- ${text}`));
    console.log(`\n${texts.length} rules. To save them to your Cognitum workspace: npm run seed confirm`);
    return;
  }
  const { COGNITION_API_KEY } = process.env;
  if (!COGNITION_API_KEY) throw new ConfigError("set COGNITION_API_KEY to a key with write permission");
  await seedCognitum(COGNITION_API_KEY, deployment.name, texts);
  console.log(`Sent ${texts.length} rules to Cognitum, project ${deployment.name}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: Error) => {
    console.error(`error: ${error.message}`);
    process.exitCode = 1;
  });
}
