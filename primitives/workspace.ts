/** File access, edits and unified diffs for a checked-out target repo. */
import fs from "node:fs";
import path from "node:path";
import type { Change, Edit, Files } from "./types";

export const toLf = (text: string) => text.replace(/\r\n/g, "\n");

export function readFiles(root: string): Files {
  const files: Files = new Map();
  for (const entry of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const full = path.join(entry.parentPath, entry.name);
    const relative = path.relative(root, full).replaceAll("\\", "/");
    if (/(^|\/)(node_modules|\.git)\//.test(relative)) continue;
    files.set(relative, toLf(fs.readFileSync(full, "utf8")));
  }
  return new Map([...files].sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** Agent output is untrusted: reject any path that could land outside the repo. */
export function safePath(input: string): string {
  const normalized = path.posix.normalize(input.replaceAll("\\", "/"));
  const segments = normalized.split("/");
  const unsafe =
    normalized.startsWith("/") ||
    /[:\0]/.test(normalized) ||
    segments.some((segment) => ["", ".", "..", "node_modules"].includes(segment) || /^\.git$/i.test(segment));
  if (unsafe) throw new Error(`agent proposed an unsafe path: ${JSON.stringify(input)}`);
  return normalized;
}

export function resolveEdits(files: Files, edits: Edit[]): Change[] {
  const next = new Map<string, string>();
  for (const edit of edits) {
    const file = safePath(edit.path);
    const current = next.get(file) ?? files.get(file);
    if ("content" in edit) {
      next.set(file, toLf(edit.content).replace(/\n*$/, "\n"));
    } else if (current === undefined) {
      throw new Error(`cannot edit ${file}: file does not exist`);
    } else if ("append" in edit) {
      next.set(file, current + edit.append);
    } else {
      if (current.split(edit.find).length !== 2) {
        throw new Error(`cannot edit ${file}: expected exactly one match for ${JSON.stringify(edit.find.slice(0, 60))}`);
      }
      next.set(file, current.replace(edit.find, () => edit.replace));
    }
  }
  return [...next]
    .map(([file, after]) => ({ path: file, before: files.get(file) ?? null, after }))
    .filter((change) => change.before !== change.after);
}

export function writeChanges(root: string, changes: Change[]): void {
  for (const change of changes) {
    const full = path.join(root, safePath(change.path));
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, change.after);
  }
}

type Line = { op: " " | "+" | "-"; text: string };

const splitLines = (text: string) => (text === "" ? [] : text.replace(/\n$/, "").split("\n"));

export function diffLines(before: string, after: string): Line[] {
  const a = splitLines(before);
  const b = splitLines(after);
  // lcs[i][j] = length of the longest common subsequence of a[i..] and b[j..]
  const lcs = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }
  const lines: Line[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      lines.push({ op: " ", text: a[i]! });
      i++;
      j++;
    } else if (i < a.length && (j === b.length || lcs[i + 1]![j]! >= lcs[i]![j + 1]!)) {
      lines.push({ op: "-", text: a[i++]! });
    } else {
      lines.push({ op: "+", text: b[j++]! });
    }
  }
  return lines;
}

const CONTEXT = 3;

/** Git-style patch, usable with `git apply`. */
export function createPatch(changes: Change[]): string {
  return changes.map(filePatch).join("");
}

function filePatch({ path: file, before, after }: Change): string {
  const lines = diffLines(before ?? "", after);
  const changed = lines.flatMap((line, index) => (line.op === " " ? [] : [index]));
  const ranges: { start: number; end: number }[] = [];
  for (const index of changed) {
    const last = ranges.at(-1);
    const start = Math.max(0, index - CONTEXT);
    const end = Math.min(lines.length, index + CONTEXT + 1);
    if (last && start <= last.end) last.end = end;
    else ranges.push({ start, end });
  }

  let out = `diff --git a/${file} b/${file}\n`;
  out += before === null ? `new file mode 100644\n--- /dev/null\n` : `--- a/${file}\n`;
  out += `+++ b/${file}\n`;
  for (const { start, end } of ranges) {
    const count = (from: number, to: number, skip: "+" | "-") =>
      lines.slice(from, to).filter((line) => line.op !== skip).length;
    const side = (skip: "+" | "-") => {
      const length = count(start, end, skip);
      return `${count(0, start, skip) + (length ? 1 : 0)},${length}`;
    };
    out += `@@ -${side("+")} +${side("-")} @@\n`;
    out += lines.slice(start, end).map((line) => `${line.op}${line.text}\n`).join("");
  }
  return out;
}

/**
 * Resolve a patch against the current files. Hunks may have moved, but their
 * context must match exactly and in one place only; otherwise the patch is stale.
 */
export function applyPatch(files: Files, patch: string): Change[] {
  return patch
    .split(/^(?=diff --git )/m)
    .filter((section) => section.startsWith("diff --git "))
    .map((section) => {
      const file = safePath(/^\+\+\+ b\/(.+)$/m.exec(section)?.[1] ?? "");
      const isNew = /^--- \/dev\/null$/m.test(section);
      const before = files.get(file) ?? null;
      if (isNew !== (before === null)) {
        throw new Error(`stale patch: ${file} ${isNew ? "already exists" : "no longer exists"}`);
      }
      let text = `\n${before ?? ""}`;
      for (const hunk of section.split(/^@@ .*@@.*\n/m).slice(1)) {
        const body = hunk.replace(/\n$/, "").split("\n");
        const pick = (skip: string) =>
          body.filter((line) => line[0] !== skip).map((line) => `${line.slice(1)}\n`).join("");
        const from = `\n${pick("+")}`;
        const first = isNew ? 0 : text.indexOf(from);
        if (first === -1 || (!isNew && text.indexOf(from, first + 1) !== -1)) {
          throw new Error(`stale patch: ${file} has changed since this was proposed. Run the eval again.`);
        }
        text = `${text.slice(0, first)}\n${pick("-")}${text.slice(first + from.length)}`;
      }
      return { path: file, before, after: text.slice(1) };
    });
}
