export interface RateLimit {
  limit: number;
  windowMs: number;
}

export const defaultLimits: Record<string, RateLimit> = {
  "POST /v1/payments": { limit: 100, windowMs: 60_000 },
  "POST /v1/refunds": { limit: 10, windowMs: 60_000 },
  "GET /v1/users": { limit: 50, windowMs: 60_000 },
};

export const merchantOverrides: Record<string, Record<string, RateLimit>> = {};

export function limitFor(route: string, merchantId: string): RateLimit | undefined {
  return merchantOverrides[merchantId]?.[route] ?? defaultLimits[route];
}
