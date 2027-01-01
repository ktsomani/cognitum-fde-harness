/** Bad credentials or settings: stop the whole run instead of failing 30 tasks one by one. */
export class ConfigError extends Error {}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * POST JSON and return the response. Retries rate limits; also retries network and
 * server errors when `safeToRepeat`, since those may have taken effect.
 */
export async function postJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  safeToRepeat: boolean,
): Promise<Response> {
  const init = { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) };
  for (let attempt = 0; ; attempt++) {
    const canRetry = attempt < 4;
    const backoff = Math.random() * 1000 * 2 ** attempt;
    let response: Response;
    try {
      response = await fetch(url, init);
    } catch (error) {
      if (!safeToRepeat || !canRetry) throw error;
      await sleep(backoff);
      continue;
    }
    if (response.ok) return response;
    const detail = (await response.text()).slice(0, 300);
    if ([401, 403, 404].includes(response.status)) throw new ConfigError(`${response.status} from ${url}: ${detail}`);
    const retryable = response.status === 429 || (safeToRepeat && response.status >= 500);
    if (!retryable || !canRetry) throw new Error(`${response.status} from ${url}: ${detail}`);
    await sleep(Number(response.headers.get("retry-after")) * 1000 || backoff);
  }
}
