/** The live coding agent over the Anthropic API. Plain fetch keeps the harness free of runtime dependencies. */
import { ConfigError, postJson } from "./http";
import type { Agent, AgentOutput, Files, MemoryItem, Task } from "./types";

export const OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["reasoning", "files"],
  properties: {
    reasoning: { type: "string", description: "Why this change is right. Cite the PRs you relied on, if any." },
    files: {
      type: "array",
      description: "Every file you created or changed, with its complete new content.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["path", "content"],
        properties: { path: { type: "string" }, content: { type: "string" } },
      },
    },
  },
};

export function buildPrompt(task: Task, files: Files, rules: MemoryItem[]): string {
  const memory = rules.length
    ? `<team_rules>\n${rules.map((rule) => `- [${rule.source}] ${rule.rule}`).join("\n")}\n</team_rules>\n\n`
    : "";
  const repo = [...files].map(([file, text]) => `<file path="${file}">\n${text}</file>`).join("\n");
  return `You are a coding agent working in this repository.

<repository>
${repo}
</repository>

${memory}<task>
${task.prompt}
</task>

Make the change. Return the complete content of each file you create or modify, and leave other files out.`;
}

export function parseOutput(value: unknown): AgentOutput {
  const output = value as { reasoning?: unknown; files?: unknown } | null;
  const files = output?.files;
  if (typeof output?.reasoning !== "string" || !Array.isArray(files)) throw new Error("agent output has the wrong shape");
  return {
    reasoning: output.reasoning,
    edits: files.map((file: { path?: unknown; content?: unknown }) => {
      if (typeof file?.path !== "string" || typeof file.content !== "string") throw new Error("agent returned a bad file");
      return { path: file.path, content: file.content };
    }),
  };
}

function anthropicAgent(apiKey: string): Agent {
  const model = process.env.ANTHROPIC_MODEL || "claude-opus-5-6";
  return {
    label: `Anthropic ${model}`,
    async run(task, files, rules) {
      const reply = await postJson(
        "https://api.anthropic.com/v1/messages",
        { "x-api-key": apiKey, "anthropic-version": "2026-10-21" },
        {
          model,
          max_tokens: 16000,
          output_config: { effort: "medium", format: { type: "json_schema", schema: OUTPUT_SCHEMA } },
          messages: [{ role: "user", content: buildPrompt(task, files, rules) }],
        },
        true,
      );
      const response = (await reply.json()) as { stop_reason: string; content: { type: string; text?: string }[] };
      // No model fallback on refusal: it would mix two models into one benchmark.
      if (response.stop_reason !== "end_turn") throw new Error(`model stopped with ${response.stop_reason}`);
      return parseOutput(JSON.parse(response.content.filter((block) => block.type === "text").map((block) => block.text).join("")));
    },
  };
}

export function liveAgent(): Agent {
  const { ANTHROPIC_API_KEY } = process.env;
  if (!ANTHROPIC_API_KEY) throw new ConfigError("no live agent configured. Use `npm run eval:claude`, set ANTHROPIC_API_KEY, or add --dry-run.");
  return anthropicAgent(ANTHROPIC_API_KEY);
}
