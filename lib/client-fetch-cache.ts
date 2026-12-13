'use client';

type CachedResponse = {
  body: string;
  status: number;
  statusText: string;
  contentType: string;
  serverTiming: string;
  expiresAt: number;
};

const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 50;
const MAX_CACHEABLE_BODY_CHARS = 512_000;
const responseCache = new Map<string, CachedResponse>();
const inFlight = new Map<string, Promise<Omit<CachedResponse, 'expiresAt'>>>();
let cacheScope = '';
let cacheGeneration = 0;

/** Keep in-memory API data isolated between signed-in accounts. */
export function setClientFetchCacheScope(scope: string) {
  const next = scope.trim().toLowerCase();
  if (cacheScope === next) return;
  cacheScope = next;
  cacheGeneration += 1;
  responseCache.clear();
  inFlight.clear();
}

export function clearClientFetchCache() {
  cacheGeneration += 1;
  responseCache.clear();
  inFlight.clear();
}

function responseFromSnapshot(snapshot: Omit<CachedResponse, 'expiresAt'>, cacheState: string) {
  const body = [204, 205, 304].includes(snapshot.status) ? null : snapshot.body;
  const headers = new Headers();
  if (snapshot.contentType) headers.set('content-type', snapshot.contentType);
  if (snapshot.serverTiming) headers.set('server-timing', snapshot.serverTiming);
  headers.set('x-client-cache', cacheState);
  return new Response(body, {
    status: snapshot.status,
    statusText: snapshot.statusText,
    headers,
  });
}

function shouldSkipCache(url: URL) {
  return (
    url.origin !== window.location.origin ||
    !url.pathname.startsWith('/api/') ||
    url.pathname === '/api/activity/current' ||
    url.pathname === '/api/activity/team/live' ||
    url.pathname === '/api/notifications' ||
    url.pathname.includes('/export')
  );
}

/**
 * Cache successful same-origin API GET responses in memory for brief tab
 * revisits. Concurrent identical requests share one network request. Any
 * successful mutation clears the cache; live endpoints always go directly
 * to the network. Abortable reads can use completed cache entries but do
 * not share an in-flight request.
 */
export async function clientFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (typeof window === 'undefined') return fetch(input, init);

  const inputMethod = input instanceof Request ? input.method : 'GET';
  const method = (init?.method || inputMethod).toUpperCase();
  const rawUrl = input instanceof Request ? input.url : String(input);
  const url = new URL(rawUrl, window.location.href);

  if (method !== 'GET') {
    clearClientFetchCache();
    return fetch(input, init);
  }

  if (init?.signal?.aborted) throw new DOMException('The operation was aborted.', 'AbortError');

  if (
    !cacheScope ||
    shouldSkipCache(url) ||
    init?.cache === 'no-store' ||
    init?.cache === 'reload'
  ) {
    return fetch(input, init);
  }

  const headers = new Headers(input instanceof Request ? input.headers : undefined);
  new Headers(init?.headers).forEach((value, name) => headers.set(name, value));
  const varyKey = Array.from(headers.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => `${name}:${value}`)
    .join('|');
  const key = `${cacheScope}:${varyKey}:${url.href}`;
  const generation = cacheGeneration;
  const cached = responseCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return responseFromSnapshot(cached, 'hit');
  if (cached) responseCache.delete(key);

  let request = init?.signal ? undefined : inFlight.get(key);
  const sharedRequest = Boolean(request);
  if (!request) {
    request = fetch(input, init).then(async (response) => ({
      body: await response.clone().text(),
      status: response.status,
      statusText: response.statusText,
      contentType: response.headers.get('content-type') || '',
      serverTiming: response.headers.get('server-timing') || '',
    }));
    if (!init?.signal) inFlight.set(key, request);
  }

  try {
    const snapshot = await request;
    if (
      generation === cacheGeneration &&
      snapshot.status >= 200 &&
      snapshot.status < 300 &&
      snapshot.body.length <= MAX_CACHEABLE_BODY_CHARS
    ) {
      if (!responseCache.has(key) && responseCache.size >= MAX_CACHE_ENTRIES) {
        const now = Date.now();
        for (const [cachedKey, entry] of responseCache) {
          if (entry.expiresAt <= now) responseCache.delete(cachedKey);
        }
        if (responseCache.size >= MAX_CACHE_ENTRIES) {
          responseCache.delete(responseCache.keys().next().value!);
        }
      }
      responseCache.set(key, { ...snapshot, expiresAt: Date.now() + CACHE_TTL_MS });
    }
    return responseFromSnapshot(snapshot, sharedRequest ? 'shared' : 'miss');
  } finally {
    if (!init?.signal && inFlight.get(key) === request) inFlight.delete(key);
  }
}
