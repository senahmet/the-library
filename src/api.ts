/** An API failure. code: unavailable (server unreachable or failing), unauthorized, bad_login, invalid, too_large, rate_limited, upstream. */
export class ApiError extends Error {
  status = 0;
  code = 'unavailable';
}

export async function api<T = any>(path: string, init: { method?: string; body?: unknown; timeout?: number } = {}): Promise<T> {
  const hasBody = init.body !== undefined;
  let res: Response;
  try {
    res = await fetch('/api' + path, {
      method: init.method || 'GET',
      headers: hasBody ? { 'Content-Type': 'application/json' } : undefined,
      body: hasBody ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(init.timeout ?? 15_000)
    });
  } catch {
    throw new ApiError('The library server could not be reached.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new ApiError(data.error || res.statusText);
    err.status = res.status;
    (err as any).noUsers = !!data.noUsers;
    // the session ended (expired, signed out elsewhere, password changed): reload to show the sign-in plate
    if (res.status === 401 && path !== '/login' && path !== '/me') setTimeout(() => location.reload(), 1500);
    err.code = data.code || (res.status === 401 ? 'unauthorized' : res.status === 413 ? 'too_large' : res.status === 429 ? 'rate_limited' : res.status >= 500 ? 'unavailable' : 'invalid');
    throw err;
  }
  return data as T;
}
