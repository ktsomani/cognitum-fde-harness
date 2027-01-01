/**
 * Uses an installed, signed-in Claude Code as the coding agent, so a live run
 * needs no API key. Calls count toward the signed-in plan's usage limits.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildPrompt, OUTPUT_SCHEMA, parseOutput } from "./agents";
import { ConfigError } from "./http";
import type { Agent } from "./types";

const TIMEOUT_MS = 10 * 60_000;
const KEEP_ENV = ["CLAUDE_CONFIG_DIR", "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CODE_GIT_BASH_PATH"];

/** Drop API keys (which would be billed) and variables from any Claude session this runs inside. */
function cleanEnv(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !/^(claude|anthropic)/i.test(name) || KEEP_ENV.includes(name.toUpperCase())),
  );
}

/** Node cannot start npm's .cmd wrapper without a shell, so find the real executable behind it. */
function findClaude(): string {
  const names =
    process.platform === "win32"
      ? ["claude.exe", "node_modules/@anthropic-ai/claude-code/bin/claude.exe"]
      : ["claude"];
  for (const dir of (process.env.PATH ?? "").split(path.delimiter).filter(Boolean)) {
    for (const name of names) {
      const file = path.join(dir, name);
      if (fs.existsSync(file)) return file;
    }
  }
  throw new ConfigError("Claude Code is not installed. Run: npm install -g @anthropic-ai/claude-code");
}

export function claudeCodeAgent(command: string[] = [findClaude()]): Agent {
  const [file, ...prefix] = command as [string, ...string[]];
  const status = spawnSync(file, [...prefix, "auth", "status"], { env: cleanEnv(), encoding: "utf8", timeout: 30_000 });
  if (!/"loggedIn":\s*true/.test(status.stdout ?? "")) {
    throw new ConfigError("Claude Code is not signed in. Run `claude auth login`, then try again.");
  }
  const model = process.env.ANTHROPIC_MODEL || "sonnet";
  const args = [
    ...prefix,
    "-p",
    // No personal instructions, memory, skills, plugins, MCP servers or tools: the prompt is all the agent gets.
    "--safe-mode",
    "--strict-mcp-config",
    ...["--tools", ""],
    "--no-session-persistence",
    ...["--system-prompt", "You are a coding agent."],
    ...["--model", model, "--effort", "medium"],
    ...["--output-format", "json", "--json-schema", JSON.stringify(OUTPUT_SCHEMA)],
  ];
  return {
    label: `Claude Code (${model})`,
    async run(task, files, rules) {
      // An empty folder, so nothing nearby can leak into the session.
      const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "fde-agent-"));
      try {
        const stdout = await runProcess(file, args, cwd, buildPrompt(task, files, rules));
        let result: { is_error?: boolean; result?: string; structured_output?: unknown };
        try {
          result = JSON.parse(stdout);
        } catch {
          throw new Error(`Claude Code returned no result: ${stdout.slice(0, 200) || "empty output"}`);
        }
        if (result.is_error || !result.structured_output) {
          throw new Error(`Claude Code: ${result.result || "no structured output"}`);
        }
        return parseOutput(result.structured_output);
      } finally {
        fs.rmSync(cwd, { recursive: true, force: true, maxRetries: 5 });
      }
    },
  };
}

function runProcess(file: string, args: string[], cwd: string, input: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { cwd, env: cleanEnv(), timeout: TIMEOUT_MS, windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
    child.stdin.on("error", () => {}); // the process exited early; "close" reports why
    child.on("error", reject);
    child.on("close", (_code, signal) => {
      // Failures also arrive as JSON on stdout, so the caller reads them from there.
      if (signal) reject(new Error(`Claude Code was stopped (${signal}), possibly after the 10 minute limit`));
      else if (!stdout && stderr) reject(new Error(`Claude Code: ${stderr.slice(0, 300)}`));
      else resolve(stdout);
    });
    child.stdin.end(input);
  });
}
