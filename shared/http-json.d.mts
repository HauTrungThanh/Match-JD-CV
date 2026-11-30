export class RequestTimeoutError extends Error { constructor() }
export function fetchJson(input: RequestInfo | URL, init?: RequestInit, options?: {
  timeoutMs?: number; fetcher?: typeof fetch
}): Promise<{ ok: boolean; status: number; result: unknown }>
