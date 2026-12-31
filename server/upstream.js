// Helpers for calling outside services politely: cache, rate limit, time out.

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * Remembers results for `ttl` ms, and failures for `failTtl` ms (by default not at all).
 * Callers asking at the same time share one request.
 */
export function createCache({ ttl, failTtl = 0, max = 500 }) {
  const entries = new Map();
  return async function cached(key, load) {
    const hit = entries.get(key);
    if (hit && hit.expires > Date.now()) return hit.value;

    const value = load();
    entries.delete(key);
    entries.set(key, { value, expires: Date.now() + ttl });
    if (entries.size > max) entries.delete(entries.keys().next().value);
    try {
      return await value;
    } catch (err) {
      const entry = entries.get(key);
      if (entry?.value === value) {
        if (failTtl) entry.expires = Math.min(entry.expires, Date.now() + failTtl);
        else entries.delete(key);
      }
      throw err;
    }
  };
}

/** Runs jobs at least `interval` ms apart and turns callers away if too many are waiting. */
export function createThrottle(interval, maxWaiting = 20) {
  let nextStart = 0;
  let waiting = 0;
  return async function throttled(job) {
    if (waiting >= maxWaiting) {
      throw new HttpError(503, 'Too many people are searching right now. Try again in a few seconds.');
    }
    const now = Date.now();
    const start = Math.max(now, nextStart);
    nextStart = start + interval;
    waiting += 1;
    try {
      if (start > now) await new Promise((resolve) => setTimeout(resolve, start - now));
    } finally {
      waiting -= 1;
    }
    return job();
  };
}

export async function request(url, { config, service, accept = 'application/json' }) {
  try {
    const res = await fetch(url, {
      headers: { Accept: accept, 'User-Agent': config.userAgent },
      signal: AbortSignal.timeout(config.timeout),
    });
    if (res.status >= 500 || res.status === 429) console.error(`${service} service answered ${res.status}`);
    return { status: res.status, ok: res.ok, body: await res.text() };
  } catch (err) {
    console.error(`${service} request failed:`, err.cause?.code || err.message);
    throw new HttpError(502, `The ${service} service is not responding. Try again in a minute.`);
  }
}
