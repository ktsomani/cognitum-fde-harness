export interface ApiRequest {
  headers: Record<string, string | undefined>;
  params: Record<string, string>;
  body: Record<string, unknown>;
  traceId: string;
}

export interface ApiResponse {
  status: number;
  body: unknown;
}

export type Handler = (req: ApiRequest) => Promise<ApiResponse>;

export function requireAuth(next: Handler): Handler {
  return async (req) => {
    const token = req.headers.authorization?.replace(/^Bearer /, "");
    if (!token || token !== process.env.API_TOKEN) {
      return { status: 401, body: "unauthorized" };
    }
    return next(req);
  };
}

async function health(): Promise<ApiResponse> {
  return { status: 200, body: "ok" };
}

async function metrics(): Promise<ApiResponse> {
  return { status: 200, body: `process_uptime_seconds ${process.uptime()}` };
}

export const routes: Record<string, Handler> = {
  "GET /health": health,
  "GET /metrics": requireAuth(metrics),
};
