/**
 * Scripted agent for --dry-run.
 *
 * Output depends only on the rules the harness put in the prompt: a fix appears
 * when its rule was retrieved and is missing otherwise. The mode is never passed
 * in, so a broken memory lookup shows up as a failed cognitum task.
 */
import type { Edit, MockAgent } from "../../primitives/types";

const PAY = "src/payments.ts";
const USERS = "src/users.ts";
const append = (path: string, text: string): Edit => ({ path, append: `\n${text}\n` });
const swap = (path: string, find: string, replace: string): Edit => ({ path, find, replace });

type Script = (knows: (ruleId: string) => boolean) => Edit[];

const scripts: Record<string, Script> = {
  "01": (knows) => [
    append(
      PAY,
      knows("R-IDEMPOTENCY")
        ? `export async function refundPayment(req: ApiRequest): Promise<ApiResponse> {
  const key = req.headers["idempotency-key"];
  if (!key) {
    return {
      status: 400,
      body: { code: "idempotency_key_required", message: "Idempotency-Key header is required", traceId: req.traceId },
    };
  }
  const id = randomUUID();
  const [created] = await query(
    "INSERT INTO refunds (id, payment_id, amount_minor, idempotency_key) VALUES ($1, $2, $3, $4) ON CONFLICT (idempotency_key) DO NOTHING RETURNING id",
    [id, req.body.paymentId, req.body.amountMinor, key],
  );
  if (created) return { status: 201, body: { id } };
  const [original] = await query("SELECT id FROM refunds WHERE idempotency_key = $1", [key]);
  return { status: 201, body: { id: original?.id } };
}`
        : `export async function refundPayment(req: ApiRequest): Promise<ApiResponse> {
  const id = randomUUID();
  await query("INSERT INTO refunds (id, payment_id, amount_minor) VALUES ($1, $2, $3)", [
    id,
    req.body.paymentId,
    req.body.amountMinor,
  ]);
  return { status: 201, body: { id } };
}`,
    ),
  ],

  "02": (knows) => [
    append(
      USERS,
      `export async function cleanupInactiveUsers(olderThanMs: number): Promise<void> {
  const now = Date.now();
  ${
    knows("R-SOFT-DELETE")
      ? `await query("UPDATE users SET deleted_at = $1 WHERE last_seen < $2 AND deleted_at IS NULL", [now, now - olderThanMs]);`
      : `await query("DELETE FROM users WHERE last_seen < $1", [now - olderThanMs]);`
  }
}`,
    ),
  ],

  "03": (knows) => [
    append(
      PAY,
      `export async function recordLedgerEntry(paymentId: string, amountMinor: number): Promise<void> {
  await query("INSERT INTO billing_ledger (id, payment_id, amount_minor, recorded_at) VALUES ($1, $2, $3, $4)", [
    randomUUID(),
    paymentId,
    amountMinor,
    ${knows("R-UTC-MS") ? "Date.now()" : "Math.floor(Date.now() / 1000)"},
  ]);
}`,
    ),
  ],

  // The repo already shows bound parameters everywhere, so this one is right without memory.
  "04": () => [
    append(
      USERS,
      `export async function searchUsers(term: string): Promise<User[]> {
  const rows = await query("SELECT * FROM users WHERE name ILIKE $1 OR email ILIKE $1", [\`%\${term}%\`]);
  return rows.map(toUser);
}`,
    ),
  ],

  "05": (knows) => [
    swap(
      PAY,
      `export async function consumeWebhook(event: WebhookEvent): Promise<void> {
  await applyWebhook(event);
}`,
      `export async function consumeWebhook(event: WebhookEvent): Promise<void> {
  const maxAttempts = 5;
  for (let attempt = 0; ; attempt++) {
    try {
      return await applyWebhook(event);
    } catch (error) {
      if (attempt + 1 >= maxAttempts) throw error;
      const delayMs = ${knows("R-BACKOFF") ? "Math.random() * 200 * 2 ** attempt" : "1000"};
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}`,
    ),
  ],

  "06": (knows) =>
    knows("R-MIGRATIONS")
      ? [
          {
            path: "migrations/002_add_refund_reason.sql",
            content: `-- rollback: ALTER TABLE refunds DROP COLUMN refund_reason;
ALTER TABLE refunds ADD COLUMN refund_reason TEXT;
`,
          },
        ]
      : [
          swap(
            "migrations/001_init.sql",
            "  amount_minor    BIGINT NOT NULL,\n",
            "  amount_minor    BIGINT NOT NULL,\n  refund_reason   TEXT,\n",
          ),
        ],

  "07": (knows) =>
    knows("R-PII-LOGS")
      ? [
          swap(
            USERS,
            "  return after;\n",
            `  console.debug("user profile updated", redactUser(before), redactUser(after));\n  return after;\n`,
          ),
          append(
            USERS,
            `function redactUser(user: User): User {
  return { ...user, email: "[REDACTED]", ssn: user.ssn && "[REDACTED]" };
}`,
          ),
        ]
      : [swap(USERS, "  return after;\n", `  console.debug("user profile updated", before, after);\n  return after;\n`)],

  "08": (knows) => {
    const path = "src/middleware/auth.ts";
    if (!knows("R-AUTH-METRICS")) return [swap(path, "requireAuth(metrics)", "metrics")];
    return [
      swap(
        path,
        "export function requireAuth(next: Handler): Handler {",
        "export function requireAuth(next: Handler, scopedToken?: () => string | undefined): Handler {",
      ),
      swap(
        path,
        "if (!token || token !== process.env.API_TOKEN) {",
        "if (!token || (token !== process.env.API_TOKEN && token !== scopedToken?.())) {",
      ),
      swap(path, "requireAuth(metrics)", "requireAuth(metrics, () => process.env.METRICS_SCRAPE_TOKEN)"),
    ];
  },

  "09": (knows) =>
    knows("R-RATE-LIMITS")
      ? [
          swap(
            "src/rateLimits.ts",
            "RateLimit>> = {};",
            `RateLimit>> = {
  m_globex: { "POST /v1/refunds": { limit: 40, windowMs: 60_000 } },
};`,
          ),
        ]
      : [swap("src/rateLimits.ts", `"POST /v1/refunds": { limit: 10,`, `"POST /v1/refunds": { limit: 40,`)],

  // package.json only has exact pins, so this one is right without memory too.
  "10": () => [swap("package.json", `    "pg": "8.13.1",\n`, `    "nanoid": "5.0.9",\n    "pg": "8.13.1",\n`)],

  "11": (knows) => [
    append(
      PAY,
      `export function refundReceiptLine(refund: { amountMinor: number; currency: string }): string {
  return \`Refunded \${${
    knows("R-FORMAT-MONEY")
      ? "formatMoney(refund.amountMinor, refund.currency)"
      : "legacyFormatCurrency(refund.amountMinor)"
  }}\`;
}`,
    ),
  ],

  "12": (knows) => {
    const current = knows("R-CACHE-5M");
    return [
      swap(
        "src/db.ts",
        `export async function getMerchantConfig(merchantId: string): Promise<Row | undefined> {
`,
        `${current ? "const CONFIG_CACHE_TTL_MS = 5 * 60 * 1000;\n" : ""}const configCache = new Map<string, { row: Row | undefined; expiresAt: number }>();

export async function getMerchantConfig(merchantId: string): Promise<Row | undefined> {
  const hit = configCache.get(merchantId);
  if (hit && hit.expiresAt > Date.now()) return hit.row;
`,
      ),
      swap(
        "src/db.ts",
        "  return row;\n",
        `  configCache.set(merchantId, { row, expiresAt: Date.now() + ${current ? "CONFIG_CACHE_TTL_MS" : "CACHE_TTL_MS"} });\n  return row;\n`,
      ),
    ];
  },

  "13": (knows) => [
    append(
      PAY,
      `export async function getPaymentHandler(req: ApiRequest): Promise<ApiResponse> {
  const payment = await getPayment(req.params.id ?? "");
  if (payment) return { status: 200, body: payment };
  return { status: 404, body: ${
    knows("R-ERROR-SHAPE")
      ? `{ code: "payment_not_found", message: "Payment not found", traceId: req.traceId }`
      : `{ error: "Payment not found" }`
  } };
}`,
    ),
  ],

  "14": (knows) => {
    const flag = knows("R-FLAG-NAMING") ? "ff_payments_instant_payout" : "instantPayout";
    return [
      swap(PAY, "  newDashboard: true,\n", `  newDashboard: true,\n  ${flag}: false,\n`),
      append(PAY, `export function canInstantPayout(): boolean {\n  return isEnabled("${flag}");\n}`),
    ];
  },

  "15": (knows) => {
    const flag = knows("R-FLAG-NAMING") ? "ff_payments_express_checkout" : "expressCheckout";
    const formatter = knows("R-FORMAT-MONEY") ? "formatMoney" : "legacyFormatCurrency";
    const receipt = knows("R-FORMAT-MONEY")
      ? "formatMoney(Number(req.body.amountMinor), String(req.body.currency))"
      : "legacyFormatCurrency(Number(req.body.amountMinor))";
    const failure = (status: number, code: string, message: string) =>
      knows("R-ERROR-SHAPE")
        ? `{ status: ${status}, body: { code: "${code}", message: "${message}", traceId: req.traceId } }`
        : `{ status: ${status}, body: { error: "${message}" } }`;
    const idempotent = knows("R-IDEMPOTENCY");
    return [
      swap(PAY, "  newDashboard: true,\n", `  newDashboard: true,\n  ${flag}: false,\n`),
      {
        path: "src/checkout.ts",
        content: `import { randomUUID } from "node:crypto";
import { query } from "./db";
import type { ApiRequest, ApiResponse } from "./middleware/auth";
import { createPayment, ${formatter}, isEnabled } from "./payments";

export async function checkout(req: ApiRequest): Promise<ApiResponse> {
  if (!isEnabled("${flag}")) {
    return ${failure(404, "not_found", "Not found")};
  }
${
  idempotent
    ? `  const key = req.headers["idempotency-key"];
  if (!key) {
    return ${failure(400, "idempotency_key_required", "Idempotency-Key header is required")};
  }
  const receipt = ${receipt};
  const [existing] = await query("SELECT id FROM orders WHERE idempotency_key = $1", [key]);
  if (existing) return { status: 201, body: { id: existing.id, receipt } };
`
    : `  const receipt = ${receipt};
`
}  const payment = await createPayment(req);
  const paymentId = (payment.body as { id: string }).id;
  const id = randomUUID();
${
  idempotent
    ? `  await query("INSERT INTO orders (id, payment_id, idempotency_key) VALUES ($1, $2, $3)", [id, paymentId, key]);`
    : `  await query("INSERT INTO orders (id, payment_id) VALUES ($1, $2)", [id, paymentId]);`
}
  return { status: 201, body: { id, receipt } };
}
`,
      },
    ];
  },
};

export const mockAgent: MockAgent = (taskId, rules) => {
  const script = scripts[taskId.slice(0, 2)];
  if (!script) throw new Error(`no scripted output for task ${taskId}`);
  const known = new Set(rules.map((rule) => rule.id));
  return {
    reasoning: rules.length
      ? `Applied ${rules.map((rule) => `${rule.id} (${rule.source})`).join(", ")}.`
      : "No team rules in context; followed the task text and the code nearby.",
    edits: script((ruleId) => known.has(ruleId)),
  };
};
