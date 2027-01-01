/**
 * Deterministic checkers. Tasks declare their checks in JSON; this file runs them
 * with the TypeScript parser and regexes. It never executes the agent's code.
 */
import ts from "typescript";
import type { Change, Check, Files, Task } from "./types";

export interface EvalResult {
  passed: boolean;
  /** A failed check matches a mistake that was already rejected in a past PR. */
  repeatMistake: boolean;
  gateTriggered: boolean;
  failures: string[];
}

type Outcome = "ok" | "bad" | "missing";

export function evaluate(task: Task, before: Files, changes: Change[], gateTriggered: boolean): EvalResult {
  const fail = (failures: string[], repeatMistake = false): EvalResult => ({
    passed: false,
    repeatMistake,
    gateTriggered,
    failures,
  });
  if (changes.length === 0) return fail(["no change proposed"]);

  const after: Files = new Map(before);
  for (const change of changes) after.set(change.path, change.after);

  const code = new CodeIndex(after);
  if (code.syntaxErrors.length) return fail(code.syntaxErrors);

  const failed = task.checks
    .map((check) => ({ check, outcome: runCheck(check, before, after, code) }))
    .filter(({ outcome }) => outcome !== "ok");
  if (failed.length === 0) return { passed: true, repeatMistake: false, gateTriggered, failures: [] };
  return fail(
    failed.map(({ check, outcome }) => {
      const pr = outcome === "bad" && check.rejectedIn ? ` (rejected before in PR #${check.rejectedIn})` : "";
      return `${outcome === "missing" ? "not found: " : "failed: "}${check.why}${pr}`;
    }),
    // Work that is simply absent is a failure, not a repeat of an old mistake.
    failed.some(({ check, outcome }) => outcome === "bad" && check.rejectedIn !== undefined),
  );
}

function runCheck(check: Check, before: Files, after: Files, code: CodeIndex): Outcome {
  const verdict = (good: boolean): Outcome => (good ? "ok" : "bad");
  switch (check.kind) {
    case "unchanged":
      return verdict(before.get(check.file) === after.get(check.file));
    case "newFile": {
      const added = [...after].filter(([file]) => !before.has(file) && new RegExp(check.file).test(file));
      if (added.length === 0) return "missing";
      return verdict(added.some(([, text]) => new RegExp(check.pattern, "i").test(text)));
    }
    case "json": {
      let value: unknown;
      try {
        value = JSON.parse(after.get(check.file) ?? "");
      } catch {
        return "missing";
      }
      for (const key of check.path) value = (value as Record<string, unknown> | undefined)?.[key];
      return typeof value === "string" ? verdict(new RegExp(check.pattern).test(value)) : "missing";
    }
  }

  const nodes = code.reach(check.decl);
  if (nodes.length === 0) return "missing";
  const text = () => nodes.map(print).join("\n");
  switch (check.kind) {
    case "matches":
      return verdict(new RegExp(check.pattern, "i").test(text()));
    case "notMatches":
      return verdict(!new RegExp(check.pattern, "i").test(text()));
    case "usesNumber":
      return verdict(numbersIn(nodes).has(check.value));
    case "notUsesNumber":
      return verdict(!numbersIn(nodes).has(check.value));
    case "maxNumber": {
      const found = [...text().matchAll(new RegExp(check.pattern, "g"))].map((m) => Number(m[1]!.replaceAll("_", "")));
      return found.length === 0 ? "missing" : verdict(found.every((value) => value <= check.max));
    }
    case "noInterpolatedSql":
      return verdict(!nodes.some((node) => some(node, isInterpolatedSql)));
    case "redactedLogs":
      return verdict(
        !nodes.some((node) => some(node, (inner) => isLogCall(inner) && inner.arguments.some(leaksPii))) &&
          nodes.filter(isRedactor).every((node) => {
            // Include what the helper references, such as a shared list of fields.
            const helper = code.reach(node.name!.getText()).map(print).join("\n");
            return PII_FIELDS.every((field) => new RegExp(`\\b${field}\\b`).test(helper));
          }),
      );
  }
}

/** Top-level declarations under src/, with lookup of everything a declaration references. */
class CodeIndex {
  readonly syntaxErrors: string[] = [];
  private readonly declarations = new Map<string, ts.Node>();

  constructor(files: Files) {
    for (const [file, text] of files) {
      if (!/^src\/.*\.ts$/.test(file)) continue;
      const source = ts.createSourceFile(file, text, ts.ScriptTarget.ES2022, true);
      const { parseDiagnostics } = source as unknown as { parseDiagnostics: ts.Diagnostic[] };
      for (const diagnostic of parseDiagnostics) {
        this.syntaxErrors.push(`syntax error in ${file}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, " ")}`);
      }
      for (const statement of source.statements) {
        if (ts.isVariableStatement(statement)) {
          for (const declaration of statement.declarationList.declarations) {
            if (ts.isIdentifier(declaration.name)) this.declarations.set(declaration.name.text, declaration);
          }
        } else if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name) {
          this.declarations.set(statement.name.text, statement);
        }
      }
    }
  }

  reach(name: string, seen = new Map<string, ts.Node>()): ts.Node[] {
    const node = this.declarations.get(name);
    if (!node || seen.has(name)) return [...seen.values()];
    seen.set(name, node);
    const visit = (child: ts.Node): void => {
      if (ts.isIdentifier(child) && !isPropertyName(child)) this.reach(child.text, seen);
      ts.forEachChild(child, visit);
    };
    ts.forEachChild(node, visit);
    return [...seen.values()];
  }
}

const isPropertyName = (node: ts.Identifier) =>
  (ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) ||
  (ts.isPropertyAssignment(node.parent) && node.parent.name === node);

const printer = ts.createPrinter({ removeComments: true });
const print = (node: ts.Node) => printer.printNode(ts.EmitHint.Unspecified, node, node.getSourceFile());

function some(node: ts.Node, test: (node: ts.Node) => boolean): boolean {
  return test(node) || (ts.forEachChild(node, (child) => some(child, test)) ?? false);
}

/** Values of the largest constant expressions, so `5 * 60 * 1000` counts as 300000 only. */
function numbersIn(nodes: ts.Node[]): Set<number> {
  const values = new Set<number>();
  const visit = (node: ts.Node): void => {
    const value = fold(node);
    if (value === undefined) ts.forEachChild(node, visit);
    else values.add(value);
  };
  nodes.forEach(visit);
  return values;
}

function fold(node: ts.Node): number | undefined {
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (ts.isParenthesizedExpression(node)) return fold(node.expression);
  if (!ts.isBinaryExpression(node)) return undefined;
  const left = fold(node.left);
  const right = fold(node.right);
  if (left === undefined || right === undefined) return undefined;
  switch (node.operatorToken.kind) {
    case ts.SyntaxKind.AsteriskToken:
      return left * right;
    case ts.SyntaxKind.SlashToken:
      return left / right;
    case ts.SyntaxKind.PlusToken:
      return left + right;
    case ts.SyntaxKind.MinusToken:
      return left - right;
    default:
      return undefined;
  }
}

const SQL = /\b(select\s[\s\S]*\bfrom|insert\s+into|update\s+\w+\s+set|delete\s+from|where\s|order\s+by)\b/i;

function isInterpolatedSql(node: ts.Node): boolean {
  if (ts.isTemplateExpression(node)) return SQL.test(node.getText());
  return (
    ts.isBinaryExpression(node) &&
    [ts.SyntaxKind.PlusToken, ts.SyntaxKind.PlusEqualsToken].includes(node.operatorToken.kind) &&
    some(node, (child) => ts.isStringLiteralLike(child) && SQL.test(child.text)) &&
    !isFixedText(node)
  );
}

/** Long queries are often split into fixed strings joined with +, which is safe. */
const isFixedText = (node: ts.Expression): boolean =>
  ts.isStringLiteralLike(node) ||
  (ts.isParenthesizedExpression(node) && isFixedText(node.expression)) ||
  (ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.PlusToken &&
    isFixedText(node.left) &&
    isFixedText(node.right));

const isLogCall = (node: ts.Node): node is ts.CallExpression =>
  ts.isCallExpression(node) && /^(console|logger|log)\.\w+$/.test(node.expression.getText());

const PII_FIELDS = ["email", "ssn"];
const REDACTOR = /redact|mask|sanitize|scrub/i;

/** A redact helper written in the repo, which has to handle every PII field. */
const isRedactor = (node: ts.Node): node is ts.FunctionDeclaration | ts.VariableDeclaration =>
  (ts.isFunctionDeclaration(node) ||
    (ts.isVariableDeclaration(node) && !!node.initializer && ts.isFunctionLike(node.initializer))) &&
  REDACTOR.test(node.name?.getText() ?? "");

/** Conservative: an unknown variable in a log call counts as a leak unless it is an id or was redacted. */
function leaksPii(node: ts.Node): boolean {
  if (ts.isCallExpression(node)) {
    const callee = node.expression.getText();
    // Field names are safe to log, including filtered lists of them.
    if (REDACTOR.test(callee) || /^\(?Object\.keys\b/.test(callee)) return false;
    return node.arguments.some(leaksPii);
  }
  if (ts.isPropertyAccessExpression(node)) return PII_FIELDS.includes(node.name.text);
  if (ts.isObjectLiteralExpression(node)) {
    const overridden = new Set(node.properties.map((property) => property.name?.getText()));
    const safeSpread = PII_FIELDS.every((field) => overridden.has(field));
    return node.properties.some((property) => {
      if (ts.isSpreadAssignment(property)) return !safeSpread && leaksPii(property.expression);
      if (ts.isPropertyAssignment(property)) return leaksPii(property.initializer);
      return ts.isShorthandPropertyAssignment(property) && leaksPii(property.name);
    });
  }
  if (ts.isIdentifier(node)) {
    if (/^id$|Id$/.test(node.text)) return false;
    const initializer = localInitializer(node);
    return initializer ? leaksPii(initializer) : true;
  }
  return ts.forEachChild(node, (child) => leaksPii(child) || undefined) ?? false;
}

function localInitializer(identifier: ts.Identifier): ts.Expression | undefined {
  let scope: ts.Node = identifier;
  while (scope.parent && !ts.isFunctionLike(scope)) scope = scope.parent;
  let found: ts.Expression | undefined;
  some(scope, (node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText() === identifier.text) found = node.initializer;
    return found !== undefined;
  });
  return found && !some(found, (node) => node === identifier) ? found : undefined;
}
