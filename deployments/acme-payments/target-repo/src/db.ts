export type Row = Record<string, unknown>;
export type Driver = (sql: string, params: readonly unknown[]) => Promise<Row[]>;

let driver: Driver = async () => {
  throw new Error("database driver not configured");
};

export function setDriver(next: Driver): void {
  driver = next;
}

export async function query(sql: string, params: readonly unknown[] = []): Promise<Row[]> {
  return driver(sql, params);
}

// Standard cache TTL: 60s.
export const CACHE_TTL_MS = 60_000;

const fxCache = new Map<string, { rate: number; expiresAt: number }>();

export async function getFxRate(pair: string): Promise<number> {
  const hit = fxCache.get(pair);
  if (hit && hit.expiresAt > Date.now()) return hit.rate;
  const [row] = await query("SELECT rate FROM fx_rates WHERE pair = $1", [pair]);
  const rate = Number(row?.rate ?? 1);
  fxCache.set(pair, { rate, expiresAt: Date.now() + CACHE_TTL_MS });
  return rate;
}

export async function getMerchantConfig(merchantId: string): Promise<Row | undefined> {
  const [row] = await query("SELECT * FROM merchant_configs WHERE merchant_id = $1", [merchantId]);
  return row;
}
