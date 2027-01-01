import { randomUUID } from "node:crypto";
import { query, type Row } from "./db";
import type { ApiRequest, ApiResponse } from "./middleware/auth";

export interface WebhookEvent {
  id: string;
  type: string;
  paymentId: string;
}

const flags: Record<string, boolean> = {
  newDashboard: true,
};

export function isEnabled(flag: string): boolean {
  return flags[flag] ?? false;
}

export function legacyFormatCurrency(amountMinor: number): string {
  return "$" + (amountMinor / 100).toFixed(2);
}

export function formatMoney(amountMinor: number, currency: string): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amountMinor / 100);
}

export function paymentReceiptLine(payment: { amountMinor: number }): string {
  return `Paid ${legacyFormatCurrency(payment.amountMinor)}`;
}

export async function getPayment(id: string): Promise<Row | undefined> {
  const [row] = await query("SELECT * FROM payments WHERE id = $1", [id]);
  return row;
}

export async function createPayment(req: ApiRequest): Promise<ApiResponse> {
  const id = randomUUID();
  await query(
    "INSERT INTO payments (id, merchant_id, amount_minor, currency, status) VALUES ($1, $2, $3, $4, 'captured')",
    [id, req.body.merchantId, req.body.amountMinor, req.body.currency],
  );
  return { status: 201, body: { id } };
}

async function applyWebhook(event: WebhookEvent): Promise<void> {
  await query("UPDATE payments SET status = $2 WHERE id = $1", [event.paymentId, event.type]);
}

export async function consumeWebhook(event: WebhookEvent): Promise<void> {
  await applyWebhook(event);
}
