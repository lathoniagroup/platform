// Thin client for @oip/api. The actor header is the prototype stand-in for real sign-in.
export const ACTOR_HEADER = 'x-oip-actor';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: { error?: string; reasons?: string[]; message?: string; issues?: unknown[] },
  ) {
    super(body.error ?? `HTTP ${status}`);
  }
}

export async function api<T>(path: string, actor?: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (actor) headers[ACTOR_HEADER] = actor;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const json = (await res.json().catch(() => ({}))) as unknown;
  if (!res.ok) throw new ApiError(res.status, json as ApiError['body']);
  return json as T;
}

export function describeError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.body.reasons?.length) return `Odbijeno politikom: ${e.body.reasons.join(', ')}`;
    return e.body.message ? `${e.body.error}: ${e.body.message}` : (e.body.error ?? e.message);
  }
  return e instanceof Error ? e.message : String(e);
}

export const eur = (cents: number) =>
  new Intl.NumberFormat('bs-BA', { style: 'currency', currency: 'EUR' }).format(cents / 100);
