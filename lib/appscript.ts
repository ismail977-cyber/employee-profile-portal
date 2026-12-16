/**
 * Server-side only helper for calling the Google Apps Script API.
 * API_KEY is read from process.env here — this file must never be
 * imported by client components. Frontend calls only /api/... routes.
 */

export function getApiConfig(): { baseUrl: string; apiKey: string } {
  const baseUrl = (process.env.API_BASE_URL || '').trim();
  const apiKey = (process.env.API_KEY || '').trim();
  return { baseUrl, apiKey };
}

export function isConfigured(): boolean {
  const { baseUrl, apiKey } = getApiConfig();
  return Boolean(baseUrl && apiKey);
}

/** Fetch one Apps Script action, appending the key server-side. */
export async function callAppsScript(
  params: Record<string, string>,
): Promise<{ status: number; json: unknown }> {
  const { baseUrl, apiKey } = getApiConfig();
  if (!baseUrl || !apiKey) {
    return { status: 503, json: { ok: false, error: 'API not configured. Set API_BASE_URL and API_KEY in environment variables.' } };
  }
  const url = new URL(baseUrl);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set('key', apiKey);

  let res: Response;
  try {
    res = await fetch(url.toString(), {
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    return { status: 502, json: { ok: false, error: 'Upstream API unreachable.' } };
  }
  const text = await res.text();
  try {
    return { status: res.status, json: JSON.parse(text) };
  } catch {
    return { status: 502, json: { ok: false, error: 'Upstream API returned a non-JSON response.' } };
  }
}

export function errorResponse(message: string, status = 500) {
  return Response.json({ ok: false, error: message }, { status });
}
